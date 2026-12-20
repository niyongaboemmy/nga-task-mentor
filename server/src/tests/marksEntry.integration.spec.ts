import request from "supertest";
import axios from "axios";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { setStudentsForTerm } from "../services/reportCardStudentsOff";
import { QueryTypes } from "sequelize";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import { Assignment, ManualAssessment, ManualAssessmentScore, ReportCard, ReportCardAssessment, Role, Submission, SubjectAssessmentMapping } from "../models";
import * as tenantSettings from "../services/tenantSettings";
import { clearMisBearerCache } from "../middleware/misBearerAuth";
import { integrationLimiter, marksIntegrationLimiter } from "../middleware/rateLimiter.middleware";
import { clearInstructorOverviewCache, clearMarksAttentionCache } from "../controllers/instructorOverview.controller";
import { forgetSubjectTerms, setSubjectsForTerm } from "../services/reportCardSubjectTerms";
import { clearMarksEntryCache, clearMarksPerformanceCache } from "../integration/marksEntry";
import { loadTermAssessments } from "../services/marksAttention";
import { flushShadowWork } from "../access/policy";

/**
 * /api/integration/marks/* (the MIS "Record marks" shortcut) against the dev
 * DB and the real middleware chain, every MIS call mocked: assigned subjects
 * only, roster students only, the MIS's period only, the end-of-term exam in
 * CA, and the term summary. Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn() } };
});
const mockedGet = axios.get as jest.Mock;

const RUN = crypto.randomBytes(3).toString("hex");
const SLOT = (parseInt(RUN, 16) % 4000) * 50;
const MIS = { teacher: 6_000_000 + SLOT + 1, other: 6_000_000 + SLOT + 2, s1: 6_000_000 + SLOT + 3, s2: 6_000_000 + SLOT + 4, outsider: 6_000_000 + SLOT + 5 };
const MINE = 7_000_000 + SLOT + 1;
const NOT_MINE = 7_000_000 + SLOT + 2;
const TERM = `MARKS-T-${RUN}`;
const YEAR = `MARKS-Y-${RUN}`;

const token = (id: number) =>
  jwt.sign(
    { userId: id, currentAcademicYear: { academic_year_id: 55, name: YEAR }, currentAcademicTerms: [{ academic_term_id: 66, name: TERM, is_current: 1 }] },
    "not-the-mis-secret",
  );
const T = { teacher: token(MIS.teacher), other: token(MIS.other) };

function misRouter(url: string, cfg: any) {
  const tok = String(cfg?.headers?.Authorization ?? "").replace(/^Bearer /, "");
  const ok = (data: any) => ({ status: 200, data: { success: true, data } });
  const who = tok === T.teacher ? "teacher" : tok === T.other ? "other" : null;
  if (url.endsWith("/auth/verify")) {
    if (!who) throw Object.assign(new Error("Unauthorized"), { response: { status: 401 } });
    return ok({ userId: MIS[who], access_version: 1 });
  }
  if (url.endsWith("/academics/my-assigned-subjects")) {
    return ok(who === "teacher" ? [{ id: MINE, name: "Marks Maths", grades: [{ class_group_id: 1, class_group_name: "S1 A", academic_year_id: 55 }] }] : []);
  }
  if (new RegExp(`/academics/subjects/${MINE}/terms/66/students$`).test(url)) {
    return ok([
      { user_id: MIS.s1, first_name: "Ana", last_name: "One" },
      { user_id: MIS.s2, first_name: "Ben", last_name: "Two" },
    ]);
  }
  if (/\/academics\/class-groups\/\d+\/students$/.test(url)) return ok([{ user_id: MIS.s1 }, { user_id: MIS.s2 }]);
  if (url.endsWith("/users/me")) return ok({ currentAcademicTerms: [], currentAcademicYear: null });
  if (url.endsWith("/academics/subjects")) return ok([{ id: MINE, name: "Marks Maths" }]);
  return ok([]);
}

let app: ReturnType<typeof buildTestApp>;
const userIds: number[] = [];
const savedBase = process.env.NGA_MIS_BASE_URL;
let builder: "normal" | "tvet" = "tvet";

async function user(roleName: string, misUserId: number) {
  const role = await Role.findOne({ where: { name: roleName } });
  if (!role) throw new Error(`Role '${roleName}' not found`);
  const [id] = await sequelize.query(
    "INSERT INTO users (first_name, last_name, email, password, role, role_id, mis_user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())",
    { replacements: ["Marks", RUN, `marks-${misUserId}-${RUN}@test.local`, "x", roleName, role.id, misUserId], type: QueryTypes.INSERT },
  );
  userIds.push(Number(id));
}

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = "http://mis.test/api";
  await ensureModelsRegistered();
  jest.spyOn(tenantSettings, "getReportCardScheme").mockImplementation(async () => ({ ...tenantSettings.DEFAULT_REPORT_CARD_SCHEME, builder }) as tenantSettings.ReportCardScheme);
  app = buildTestApp();
  await user("instructor", MIS.teacher);
  await user("instructor", MIS.other);
});

beforeEach(() => {
  delete process.env.ACCESS_V2_MODE;
  mockedGet.mockReset();
  mockedGet.mockImplementation(async (url: string, cfg: any) => misRouter(url, cfg));
  clearMisBearerCache();
  clearMarksEntryCache();
  clearInstructorOverviewCache();
  clearMarksAttentionCache();
  for (const id of Object.values(MIS)) {
    integrationLimiter.resetKey(`t1:mis:${id}`);
    marksIntegrationLimiter.resetKey(`t1:mis-marks:${id}`);
  }
});

afterAll(async () => {
  jest.restoreAllMocks();
  process.env.NGA_MIS_BASE_URL = savedBase;
  await flushShadowWork();
  const ids = (await ManualAssessment.findAll({ where: { academic_year: YEAR }, attributes: ["id"] })).map((a) => a.id!);
  if (ids.length) await ManualAssessmentScore.destroy({ where: { manual_assessment_id: ids } });
  await ManualAssessment.destroy({ where: { academic_year: YEAR } });
  const asg = (await Assignment.findAll({ where: { course_id: MINE }, attributes: ["id"] })).map((a) => a.id!);
  if (asg.length) {
    await Submission.destroy({ where: { assignment_id: asg } });
    await Assignment.destroy({ where: { id: asg }, force: true } as any);
  }
  await SubjectAssessmentMapping.destroy({ where: { academic_year: YEAR } });
  if (userIds.length) {
    await sequelize.query("DELETE FROM access_shadow_diffs WHERE user_id IN (?)", { replacements: [userIds] });
    await sequelize.query("DELETE FROM users WHERE id IN (?)", { replacements: [userIds] });
  }
  await sequelize.close();
});

const as = (who: keyof typeof T) => ({ Authorization: `Bearer ${T[who]}` });

describe("record marks from the MIS", () => {
  let examId: number;

  it("creates an assessment in the MIS's term for an assigned subject only; the end-of-term exam lands in CA", async () => {
    const res = await request(app)
      .post("/api/integration/marks/assessments")
      .set(as("teacher"))
      .send({ course_id: MINE, title: "End of term exam", assessment_type: "ca_end_of_term", max_score: 50, assessment_date: "2026-12-01", term: "Term 9", academic_year: "1999" });
    expect(res.status).toBe(201);
    expect(res.body.report_card_category).toBe("CA");
    examId = res.body.data.id;
    const saved = await ManualAssessment.findByPk(examId);
    // The body's period is ignored: the MIS token's term and year.
    expect([saved?.term, saved?.academic_year]).toEqual([TERM, YEAR]);

    const refused = await request(app).post("/api/integration/marks/assessments").set(as("teacher")).send({ course_id: NOT_MINE, title: "x", assessment_type: "class_work", max_score: 10 });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("NOT_YOUR_SUBJECT");
  });

  it("serves the roster and marks, and saves marks for enrolled students only", async () => {
    const save = await request(app)
      .post(`/api/integration/marks/assessments/${examId}/scores`)
      .set(as("teacher"))
      .send({ scores: [{ student_id: MIS.s1, score: 40 }, { student_id: MIS.s2, score: 0, status: "absent" }] });
    expect(save.status).toBe(200);

    const off = await request(app)
      .post(`/api/integration/marks/assessments/${examId}/scores`)
      .set(as("teacher"))
      .send({ scores: [{ student_id: MIS.outsider, score: 10 }] });
    expect(off.status).toBe(400);
    expect(off.body.code).toBe("NOT_ON_ROSTER");
    expect(await ManualAssessmentScore.count({ where: { manual_assessment_id: examId, student_id: MIS.outsider } })).toBe(0);

    const over = await request(app).post(`/api/integration/marks/assessments/${examId}/scores`).set(as("teacher")).send({ scores: [{ student_id: MIS.s1, score: 60 }] });
    expect(over.status).toBe(400);

    const read = await request(app).get(`/api/integration/marks/assessments/${examId}`).set(as("teacher"));
    expect(read.status).toBe(200);
    expect(read.body.data.assessment.category).toBe("CA");
    expect(read.body.data.students.map((s: any) => s.name)).toEqual(["Ana One", "Ben Two"]);
    expect(read.body.data.scores).toEqual(
      expect.arrayContaining([
        { student_id: MIS.s1, score: 40, status: "scored" },
        { student_id: MIS.s2, score: 0, status: "absent" },
      ]),
    );
  });

  it("refuses another teacher's subject on every route", async () => {
    for (const r of [
      request(app).get(`/api/integration/marks/assessments/${examId}`).set(as("other")),
      request(app).post(`/api/integration/marks/assessments/${examId}/scores`).set(as("other")).send({ scores: [{ student_id: MIS.s1, score: 1 }] }),
      request(app).get(`/api/integration/marks/subjects/${MINE}/assessments`).set(as("other")),
    ]) {
      const res = await r;
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("NOT_YOUR_SUBJECT");
    }
    expect(Number((await ManualAssessmentScore.findOne({ where: { manual_assessment_id: examId, student_id: MIS.s1 } }))?.score)).toBe(40);
  });

  it("lists the subject's assessments with marks recorded and category", async () => {
    const res = await request(app).get(`/api/integration/marks/subjects/${MINE}/assessments`).set(as("teacher"));
    expect(res.status).toBe(200);
    expect(res.body.data.students).toBe(2);
    expect(res.body.data.assessments).toEqual([expect.objectContaining({ id: examId, recorded: 2, category: "CA", max_score: 50 })]);
  });

  it("summarises the term per assigned subject, with the card's categories still empty (IA left out)", async () => {
    const res = await request(app).get("/api/integration/marks/summary?fresh=1").set(as("teacher"));
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect([d.term, d.academic_year, d.builder]).toEqual([TERM, YEAR, "tvet"]);
    expect(d.categories.map((c: any) => c.key)).toEqual(["FA", "CA"]);
    expect(d.subjects).toHaveLength(1);
    const s = d.subjects[0];
    expect(s).toEqual(expect.objectContaining({ subject_id: MINE, assessments: 1, class_groups: ["S1 A"] }));
    expect(s.categories.map((c: any) => [c.category, c.status])).toEqual([
      ["FA", "none"],
      ["CA", "complete"],
    ]);
    expect(s.gaps).toBe(1);

    const none = await request(app).get("/api/integration/marks/summary").set(as("other"));
    expect(none.status).toBe(200);
    expect(none.body.data.subjects).toEqual([]);
  });

  it("rates recording completion per card category for the teacher's subjects (IA skipped)", async () => {
    const res = await request(app).get("/api/integration/marks/completion?fresh=1").set(as("teacher"));
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect([d.scope, d.builder, d.term]).toEqual(["assigned", "tvet", TERM]);
    expect(d.categories.map((c: any) => c.key)).toEqual(["FA", "CA"]);
    expect(d.excluded.map((c: any) => c.key)).toEqual(["IA"]);
    const s = d.subjects[0];
    expect(s.subject_id).toBe(MINE);
    expect(s.categories.map((c: any) => [c.category, c.rate, c.status])).toEqual([
      ["FA", 0, "not_started"],
      ["CA", 100, "complete"],
    ]);
    expect(s.rate).toBe(50);
    const other = await request(app).get("/api/integration/marks/completion").set(as("other"));
    expect(other.body.data.subjects).toEqual([]);
  });

  it("works out each enrolled student's subject total the report card's way, for the caller's subjects only", async () => {
    clearMarksPerformanceCache();
    const res = await request(app).get("/api/integration/marks/performance?fresh=1").set(as("teacher"));
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect([d.scope, d.builder, d.term, d.academic_year, d.rosters_available]).toEqual(["assigned", "tvet", TERM, YEAR, true]);
    expect(d.rules.pass_mark).toBe(50);
    expect(d.rules.categories.map((c: any) => c.key)).toEqual(["FA", "CA", "IA"]);
    expect(d.rules.bands.length).toBeGreaterThan(2);
    expect(d.subjects.map((s: any) => [s.subject_id, s.students, s.mapped, s.class_groups])).toEqual([[MINE, 2, true, ["S1 A"]]]);
    const byId = new Map<number, any>(d.students.map((s: any) => [s.student_id, s]));
    expect([...byId.keys()].sort()).toEqual([MIS.s1, MIS.s2].sort());
    // 40 out of 50 in the end-of-term exam, the only mapped work: 80 in CA, 80 overall.
    expect(byId.get(MIS.s1).results).toEqual([{ subject_id: MINE, total: 80, categories: { CA: 80 }, counted: 1 }]);
    expect(byId.get(MIS.s1).class_group).toBe("S1 A");
    expect(byId.get(MIS.s1).subjects).toBe(1);

    const one = await request(app).get(`/api/integration/marks/performance/students/${MIS.s1}`).set(as("teacher"));
    expect(one.status).toBe(200);
    expect(one.body.data.marks).toEqual([expect.objectContaining({ subject_id: MINE, kind: "manual", id: examId, category: "CA", pct: 80 })]);
    // The exam has a date (a Date from the database): it reaches the page as ISO text.
    expect(one.body.data.marks[0].date).toMatch(/^2026-12-01T/);

    // Another teacher has no subject here: no student, and no marks through an id.
    const other = await request(app).get("/api/integration/marks/performance?fresh=1").set(as("other"));
    expect([other.body.data.subjects, other.body.data.students]).toEqual([[], []]);
    const peek = await request(app).get(`/api/integration/marks/performance/students/${MIS.s1}`).set(as("other"));
    expect(peek.status).toBe(404);
    const outsider = await request(app).get(`/api/integration/marks/performance/students/${MIS.outsider}`).set(as("teacher"));
    expect(outsider.status).toBe(404);
  });

  describe("a subject switched off for the term (Report card settings)", () => {
    const flip = async (enabled: boolean) => {
      await setSubjectsForTerm([MINE], TERM, YEAR, enabled, null);
      forgetSubjectTerms();
      clearInstructorOverviewCache();
      clearMarksAttentionCache();
    };
    afterAll(async () => {
      await flip(true);
    });

    it("leaves the marks summary, the completion dashboard and the reminders, and takes no new assessment", async () => {
      await flip(false);
      const summary = await request(app).get("/api/integration/marks/summary?fresh=1").set(as("teacher"));
      expect(summary.status).toBe(200);
      expect(summary.body.data.subjects).toEqual([]);
      expect(summary.body.data.totals).toEqual(expect.objectContaining({ subjects: 0, assessments: 0, missing_marks: 0, unmapped: 0, gaps: 0 }));

      const completion = await request(app).get("/api/integration/marks/completion?fresh=1").set(as("teacher"));
      expect(completion.status).toBe(200);
      expect(completion.body.data.subjects).toEqual([]);
      expect(completion.body.data.totals.subjects).toBe(0);

      const attention = await request(app).get("/api/dashboard/instructor/marks-attention?fresh=1").set(as("teacher"));
      if (attention.status === 200) expect((attention.body.data?.items ?? []).filter((i: any) => i.subject_id === MINE)).toEqual([]);

      const before = await ManualAssessment.count({ where: { course_id: MINE, academic_year: YEAR } });
      const created = await request(app)
        .post("/api/integration/marks/assessments")
        .set(as("teacher"))
        .send({ course_id: MINE, title: "Quiz while off", assessment_type: "class_work", max_score: 20 });
      expect([created.status, created.body.code]).toEqual([409, "SUBJECT_OFF"]);
      expect(await ManualAssessment.count({ where: { course_id: MINE, academic_year: YEAR } })).toBe(before);
    });

    it("comes back with its marks when it is switched on again", async () => {
      await flip(true);
      const summary = await request(app).get("/api/integration/marks/summary?fresh=1").set(as("teacher"));
      expect(summary.body.data.subjects.map((x: any) => x.subject_id)).toEqual([MINE]);
      expect(summary.body.data.subjects[0].assessments).toBeGreaterThan(0);
      const completion = await request(app).get("/api/integration/marks/completion?fresh=1").set(as("teacher"));
      expect(completion.body.data.subjects.map((x: any) => x.subject_id)).toEqual([MINE]);
    });
  });

  it("does not expect a mark from a student who gets no report card this term", async () => {
    const made = await request(app)
      .post("/api/integration/marks/assessments")
      .set(as("teacher"))
      .send({ course_id: MINE, title: "No card check", assessment_type: "class_work", max_score: 10 });
    expect(made.status).toBe(201);
    const id = made.body.data.id as number;
    await ManualAssessmentScore.create({ manual_assessment_id: id, student_id: MIS.s1, score: 7 } as any);
    const itemOf = async () => {
      clearInstructorOverviewCache();
      clearMarksAttentionCache();
      const res = await request(app).get("/api/integration/marks/completion?fresh=1").set(as("teacher"));
      return res.body.data.subjects[0].categories.flatMap((c: any) => c.items).find((i: any) => i.id === id && i.kind === "manual");
    };
    try {
      expect(await itemOf()).toEqual(expect.objectContaining({ recorded: 1, expected: 2, missing: 1 }));
      await setStudentsForTerm([MIS.s2], TERM, YEAR, false, null);
      expect(await itemOf()).toEqual(expect.objectContaining({ recorded: 1, expected: 1, missing: 0 }));
      // The marks sheet the teacher fills has no row for that student either.
      const sheet = await request(app).get(`/api/integration/marks/subjects/${MINE}/matrix`).set(as("teacher"));
      expect(sheet.status).toBe(200);
      expect(JSON.stringify(sheet.body.data)).not.toContain(`"student_id":${MIS.s2}`);
      expect(JSON.stringify(sheet.body.data)).toContain(`"student_id":${MIS.s1}`);
      await setStudentsForTerm([MIS.s2], TERM, YEAR, true, null);
      expect(await itemOf()).toEqual(expect.objectContaining({ expected: 2, missing: 1 }));
    } finally {
      await setStudentsForTerm([MIS.s2], TERM, YEAR, true, null);
      await ManualAssessmentScore.destroy({ where: { manual_assessment_id: id } });
      await ManualAssessment.destroy({ where: { id } });
      await SubjectAssessmentMapping.destroy({ where: { assessment_type: "manual", assessment_id: id } });
    }
  });

  it("counts only enrolled students' marks: a mark of a student who left doesn't hide a missing one", async () => {
    const made = await request(app)
      .post("/api/integration/marks/assessments")
      .set(as("teacher"))
      .send({ course_id: MINE, title: "Roster check", assessment_type: "class_work", max_score: 10 });
    expect(made.status).toBe(201);
    const id = made.body.data.id as number;
    // One enrolled student has a mark; the other mark belongs to someone no longer in the class.
    await ManualAssessmentScore.bulkCreate([
      { manual_assessment_id: id, student_id: MIS.s1, score: 7 },
      { manual_assessment_id: id, student_id: MIS.outsider, score: 9 },
    ] as any[]);
    try {
      const res = await request(app).get("/api/integration/marks/completion?fresh=1").set(as("teacher"));
      const item = res.body.data.subjects[0].categories.flatMap((c: any) => c.items).find((i: any) => i.id === id && i.kind === "manual");
      expect(item).toEqual(expect.objectContaining({ recorded: 1, expected: 2, missing: 1 }));
    } finally {
      await ManualAssessmentScore.destroy({ where: { manual_assessment_id: id } });
      await ManualAssessment.destroy({ where: { id } });
      await SubjectAssessmentMapping.destroy({ where: { assessment_type: "manual", assessment_id: id } });
    }
  });

  it("accepts a mark settled as absent on the student's report card: completion and the details no longer ask for it", async () => {
    const made = await request(app)
      .post("/api/integration/marks/assessments")
      .set(as("teacher"))
      .send({ course_id: MINE, title: "Settled on the card", assessment_type: "class_work", max_score: 10 });
    const id = made.body.data.id as number;
    await ManualAssessmentScore.create({ manual_assessment_id: id, student_id: MIS.s1, score: 7 } as any);
    const find = async () => {
      const res = await request(app).get("/api/integration/marks/completion?fresh=1").set(as("teacher"));
      return res.body.data.subjects[0].categories.flatMap((c: any) => c.items).find((i: any) => i.id === id && i.kind === "manual");
    };
    // The teacher submits the subject and resolves the second student as absent: a card row, no score.
    const card = await ReportCard.create({ student_id: MIS.s2, term: TERM, academic_year: YEAR, status: "draft", attendance_present: 0, attendance_absent: 0, attendance_late: 0 } as any);
    const row = await ReportCardAssessment.create({ report_card_id: card.id, subject_id: MINE, assessment_type: "manual", assessment_id: id, category: "FA", mark_status: "auto" } as any);
    try {
      expect(await find()).toEqual(expect.objectContaining({ recorded: 1, expected: 2, missing: 1 }));
      await row.update({ mark_status: "absent" });
      expect(await find()).toEqual(expect.objectContaining({ recorded: 2, expected: 2, missing: 0 }));
      clearMarksEntryCache();
      const m = await request(app).get(`/api/integration/marks/subjects/${MINE}/matrix`).set(as("teacher"));
      const cell = m.body.data.students.find((st: any) => st.student_id === MIS.s2).cells[`manual:${id}`];
      expect(cell).toEqual(expect.objectContaining({ state: "absent" }));
      // A settled mark and a recorded one for the same student count once.
      await ManualAssessmentScore.create({ manual_assessment_id: id, student_id: MIS.s2, score: 5 } as any);
      const { assessments } = await loadTermAssessments([MINE], 66, TERM, YEAR, new Date(), new Map([[MINE, new Set([MIS.s1, MIS.s2])]]));
      expect(assessments.find((a) => a.kind === "manual" && a.id === id)?.recorded).toBe(2);
    } finally {
      await ReportCardAssessment.destroy({ where: { report_card_id: card.id } });
      await ReportCard.destroy({ where: { id: card.id } });
      await ManualAssessmentScore.destroy({ where: { manual_assessment_id: id } });
      await ManualAssessment.destroy({ where: { id } });
      await SubjectAssessmentMapping.destroy({ where: { assessment_type: "manual", assessment_id: id } });
    }
  });

  describe("marks details (students x every assessment)", () => {
    let assignmentId: number;
    const matrix = (who: keyof typeof T = "teacher") => request(app).get(`/api/integration/marks/subjects/${MINE}/matrix`).set(as(who));
    const grade = (body: object, who: keyof typeof T = "teacher") => request(app).post(`/api/integration/marks/assignments/${assignmentId}/grade`).set(as(who)).send(body);

    beforeAll(async () => {
      await user("student", MIS.s1); // Ana has opened Task Mentor; Ben never has
      const a = await Assignment.create({
        title: `Essay ${RUN}`,
        description: "marks matrix spec",
        due_date: new Date(Date.now() - 86_400_000),
        max_score: 20,
        submission_type: "text",
        course_id: MINE,
        academic_term_id: null,
        created_by: userIds[0],
        status: "published",
      } as any);
      assignmentId = a.id!;
    });

    it("lays every assessment against the roster and counts what is missing", async () => {
      const res = await matrix();
      expect(res.status).toBe(200);
      const d = res.body.data;
      expect(d.assessments.map((a: any) => [a.kind, a.category, a.editable])).toEqual([
        ["manual", "CA", true],
        ["assignment", null, true],
      ]);
      expect(d.students.map((s: any) => s.name)).toEqual(["Ana One", "Ben Two"]);
      const [ana, ben] = d.students;
      expect(ana.cells[`manual:${d.assessments[0].id}`]).toEqual({ state: "scored", score: 40 });
      expect(ben.cells[`manual:${d.assessments[0].id}`]).toEqual({ state: "absent", score: null });
      expect(ana.cells[`assignment:${assignmentId}`]).toEqual({ state: "missing", score: null });
      expect(d.totals).toEqual(expect.objectContaining({ students: 2, assessments: 2, recorded: 2, expected: 4, missing: 2, students_with_gaps: 2 }));
      expect(d.can_edit).toBe(true);
    });

    it("stores a missing assignment mark for an enrolled student, once, within the maximum", async () => {
      expect((await grade({ student_id: MIS.s1, score: 25 })).body.code).toBe("VALIDATION");
      expect((await grade({ student_id: MIS.s1, score: "15" })).body.code).toBe("VALIDATION");
      expect((await grade({ student_id: MIS.outsider, score: 10 })).body.code).toBe("NOT_ON_ROSTER");
      expect((await grade({ student_id: MIS.s2, score: 10 })).body.code).toBe("NO_ACCOUNT");
      const other = await grade({ student_id: MIS.s1, score: 10 }, "other");
      expect([other.status, other.body.code]).toEqual([403, "NOT_YOUR_SUBJECT"]);
      expect(await Submission.count({ where: { assignment_id: assignmentId } })).toBe(0);

      const ok = await grade({ student_id: MIS.s1, score: 15.5 });
      expect(ok.status).toBeLessThan(300);
      const again = await grade({ student_id: MIS.s1, score: 9 });
      expect([again.status, again.body.code]).toEqual([409, "ALREADY_GRADED"]);

      const d = (await matrix()).body.data;
      expect(d.students[0].cells[`assignment:${assignmentId}`]).toEqual({ state: "scored", score: 15.5 });
      expect(d.totals.missing).toBe(1);
    });

    it("keeps an assignment the teacher marked completed: its missing marks still count", async () => {
      // Closed by the teacher before its due date: finished, so marks are due.
      await Assignment.update({ status: "completed", due_date: new Date(Date.now() + 7 * 86_400_000) } as any, { where: { id: assignmentId } });
      try {
        const d = (await matrix()).body.data;
        const col = d.assessments.find((a: any) => a.kind === "assignment" && a.id === assignmentId);
        expect(col).toEqual(expect.objectContaining({ closed: true }));
        expect(d.totals.missing).toBe(1);
        const { assessments } = await loadTermAssessments([MINE], null, TERM, YEAR);
        expect(assessments.find((a) => a.kind === "assignment" && a.id === assignmentId)).toEqual(expect.objectContaining({ closed: true, recorded: 1 }));
        const again = await grade({ student_id: MIS.s1, score: 9 });
        expect(again.body.code).toBe("ALREADY_GRADED");
      } finally {
        await Assignment.update({ status: "published", due_date: new Date(Date.now() - 86_400_000) } as any, { where: { id: assignmentId } });
      }
    });

    it("is closed to a teacher the subject isn't assigned to", async () => {
      const res = await matrix("other");
      expect([res.status, res.body.code]).toEqual([403, "NOT_YOUR_SUBJECT"]);
    });
  });
});
