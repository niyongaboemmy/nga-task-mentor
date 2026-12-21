import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import { buildTestApp, ensureModelsRegistered, findSeededUserByRole, signTokenFor } from "./testApp";
import { sequelize } from "../config/database";
import {
  ManualAssessment,
  ManualAssessmentScore,
  ReportCard,
  ReportCardAssessment,
  ReportCardAttribute,
  ReportCardSnapshot,
  ReportCardTransition,
  ReportCycle,
  ReportCycleSubjectSignoff,
  ReportCardScopeSetting,
  ReportCardControlEvent,
  SubjectAssessmentMapping,
  User,
} from "../models";
import { AppSetting } from "../models/AiSettings.model";
import { clearSchoolDirectoryCache } from "../services/schoolDirectory";
import { clearSubjectNameCache } from "../services/reportCardDocument";
import { clearReportAnalyticsCache } from "../controllers/reportAnalytics.controller";
import { NGA_ATTRIBUTES, REPORT_CARD_SCHEME_KEY, clearTenantSettingsCache } from "../services/tenantSettings";
import { setStudioEnabled } from "../services/reportCardTemplates/flags";
import { ReportCardNotification } from "../models/ReportCardTemplate.models";
import { staffReportCardAlerts } from "../services/reportCardAlerts";
import { forgetStudentsOff, setStudentsForTerm } from "../services/reportCardStudentsOff";

/**
 * Report card controls end to end (REPORT_CARD_CONTROLS_PLAN.md), MIS mocked:
 * complete marks only, leaving a student out of a round, the approve
 * re-check, release settings per class, audiences, the view / download /
 * print holds, the class PDF, subject weights, the audit trail and the
 * validation fixes. Three students: the seeded one and two invented MIS ids.
 * Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});
const stored = new Map<string, Buffer>();
jest.mock("../utils/fileServer", () => ({
  __esModule: true,
  default: {
    uploadFile: jest.fn(async (buf: Buffer, path: string) => void stored.set(path, buf)),
    downloadToBuffer: jest.fn(async (path: string) => {
      const b = stored.get(path);
      if (!b) throw new Error("missing");
      return b;
    }),
    fileExists: jest.fn(async (p: string) => stored.has(p)),
    deleteFile: jest.fn(async (p: string) => void stored.delete(p)),
  },
}));

const mockedGet = axios.get as jest.Mock;
const RUN = crypto.randomBytes(3).toString("hex");
const TERM = `RC Term ${RUN}`;
const YEAR = `RC Year ${RUN}`;
const CG = 870000 + Math.floor(Math.random() * 9999);
const GRADE = 660000 + Math.floor(Math.random() * 9999);
const SUBJ = 992200 + Math.floor(Math.random() * 99);
const STUDENT_B = 77100000 + Math.floor(Math.random() * 99999);
const STUDENT_C = STUDENT_B + 100000;
const MIS_HEADER = { "x-mis-token": "test-mis-token" };

let app: ReturnType<typeof buildTestApp>;
let adminToken: string;
let studentToken: string;
let student: User;
let misId: number;
let examId: number;
let testId: number;
let schemeBefore: string | null = null;
let studioBefore: string | null = null;
const STUDIO_FLAG_KEY = "studio.enabled";
const cardOf: Record<number, number> = {};
// The subject's teacher in MIS: nobody Task Mentor knows, until a test points it at the admin.
let teacherMis = 434343;
let adminUser: User;

const auth = (r: request.Test, token = adminToken) => r.set("Authorization", `Bearer ${token}`).set(MIS_HEADER);
const q = `term=${encodeURIComponent(TERM)}&academic_year=${encodeURIComponent(YEAR)}`;
const period = { term: TERM, academic_year: YEAR };
const workbench = async () => (await auth(request(app).get(`/api/report-cycles/workbench?class_group_id=${CG}&${q}`))).body.data;
const transition = (action: string, card_ids: number[], extra: Record<string, unknown> = {}) =>
  auth(request(app).post("/api/report-cards/transition").send({ card_ids, action, ...extra }));
const resultFor = (res: any, cardId: number) => res.body?.data?.results?.find((r: any) => r.report_card_id === cardId);
const holds = (card_ids: number[], h: Record<string, boolean>, reason?: string) =>
  auth(request(app).put("/api/report-cards/holds").send({ card_ids, holds: h, ...(reason ? { reason } : {}) }));
const release = (scope: string, settings: Record<string, boolean | null>, scope_id?: number) =>
  auth(request(app).put("/api/report-cycles/release-settings").send({ scope, ...(scope_id ? { scope_id } : {}), ...period, settings }));
const asStudent = (r: request.Test) => auth(r, studentToken);
const myCard = () => asStudent(request(app).get(`/api/report-cards/student/${misId}?${q}`));
const staffCard = (id: number) => auth(request(app).get(`/api/report-cards/student/${id}?${q}`));
const pdfOf = (cardId: number, token = adminToken) => auth(request(app).post("/api/report-cards/generate-pdf").send({ report_card_id: cardId }), token);
const attributesBody = (student_id: number) => ({
  student_id,
  ...period,
  class_teacher_comment: "A steady, hard-working term.",
  attendance_present: 50,
  attendance_absent: 1,
  attendance_late: 0,
  attendance_excused: 0,
  attendance_sick: 0,
  attributes: NGA_ATTRIBUTES.map((a) => ({ attribute_name: a, rating: "Good" })),
});

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  const admin = await findSeededUserByRole("admin");
  adminUser = admin;
  student = await findSeededUserByRole("student");
  if (!student.mis_user_id) throw new Error("The seeded student needs a mis_user_id for this spec");
  misId = Number(student.mis_user_id);
  adminToken = signTokenFor(admin.id);
  studentToken = signTokenFor(student.id);
  schemeBefore = (await AppSetting.findByPk(REPORT_CARD_SCHEME_KEY))?.value ?? null;
  // A known starting point: Normal builder, plain mean, default release.
  await AppSetting.destroy({ where: { key: REPORT_CARD_SCHEME_KEY } });
  clearTenantSettingsCache();
  // The Studio's own approval gate (required items of a bound template) is another spec's subject.
  studioBefore = (await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value ?? null;
  await setStudioEnabled(false, null);

  mockedGet.mockImplementation(async (url: string) => {
    const u = String(url);
    const ok = (data: any) => ({ data: { success: true, data } });
    if (u.endsWith("/users/me")) {
      return ok({
        currentAcademicYear: { academic_year_id: 78, name: YEAR },
        currentAcademicTerms: [{ academic_term_id: 6, name: TERM, is_current: true }],
      });
    }
    if (u.endsWith("/academics/years")) return ok([{ academic_year_id: 78, id: 78, name: YEAR }]);
    if (u.endsWith("/academics/terms")) return ok([{ academic_term_id: 6, id: 6, name: TERM }]);
    if (u.endsWith("/academics/class-groups")) {
      return ok([{ class_group_id: CG, name: `RC Class ${RUN}`, grade_id: GRADE, grade_name: `RC Grade ${RUN}`, program_name: "SPES" }]);
    }
    if (u.endsWith("/academics/teacher-assignments")) {
      return ok([{ subject_id: SUBJ, class_group_id: CG, user_id: teacherMis, teacher_name: "Teacher Mutesi", academic_year_id: 78 }]);
    }
    if (u.endsWith(`/academics/class-groups/${CG}/students`)) {
      return ok([
        { user_id: misId, first_name: "Aline", last_name: `Controls ${RUN}`, gender: "F", registration_number: `RA-${RUN}`, status: "active" },
        { user_id: STUDENT_B, first_name: "Bosco", last_name: `Controls ${RUN}`, gender: "M", registration_number: `RB-${RUN}`, status: "active" },
        { user_id: STUDENT_C, first_name: "Claire", last_name: `Controls ${RUN}`, gender: "F", registration_number: `RC-${RUN}`, status: "active" },
      ]);
    }
    if (u.match(/\/academics\/class-groups\/\d+\/students$/)) return ok([]);
    if (u.endsWith("/academics/subjects")) return ok([{ id: SUBJ, name: `RC Maths ${RUN}`, code: "SPERM301_1789738744651" }]);
    if (u.includes(`/academics/subjects/${SUBJ}/terms/`)) return ok([misId, STUDENT_B, STUDENT_C].map((id) => ({ id, status: "active" })));
    if (u.includes("/enrolled-subjects")) return ok([{ subject_id: SUBJ, subject_name: `RC Maths ${RUN}` }]);
    throw Object.assign(new Error(`unmocked ${u}`), { response: { status: 404 } });
  });

  // An exam everyone sat, and a class test Claire has no mark for.
  const exam = await ManualAssessment.create({ course_id: SUBJ, title: `RC exam ${RUN}`, assessment_type: "end_of_term", max_score: 100, ...period, created_by: admin.id } as any);
  const test = await ManualAssessment.create({ course_id: SUBJ, title: `RC class test ${RUN}`, assessment_type: "class_work", max_score: 20, ...period, created_by: admin.id } as any);
  examId = exam.id!;
  testId = test.id!;
  await ManualAssessmentScore.bulkCreate([
    { manual_assessment_id: examId, student_id: misId, score: 70 },
    { manual_assessment_id: examId, student_id: STUDENT_B, score: 90 },
    { manual_assessment_id: examId, student_id: STUDENT_C, score: 40 },
    { manual_assessment_id: testId, student_id: misId, score: 14 },
    { manual_assessment_id: testId, student_id: STUDENT_B, score: 18 },
  ] as any);
  await SubjectAssessmentMapping.bulkCreate([
    { subject_id: SUBJ, ...period, assessment_type: "manual", assessment_id: examId, category: "EOT", created_by: admin.id },
    { subject_id: SUBJ, ...period, assessment_type: "manual", assessment_id: testId, category: "CW", created_by: admin.id },
  ] as any);
});

beforeEach(() => {
  clearSchoolDirectoryCache();
  clearSubjectNameCache();
  clearReportAnalyticsCache();
});

afterAll(async () => {
  const cards = await ReportCard.findAll({ where: period });
  const ids = cards.map((c) => c.id!);
  if (ids.length) {
    await ReportCardTransition.destroy({ where: { report_card_id: ids } });
    await ReportCardSnapshot.destroy({ where: { report_card_id: ids } });
    await ReportCardAttribute.destroy({ where: { report_card_id: ids } });
    await ReportCardAssessment.destroy({ where: { report_card_id: ids } });
  }
  await ReportCard.destroy({ where: period });
  const cycles = await ReportCycle.findAll({ where: period });
  if (cycles.length) await ReportCycleSubjectSignoff.destroy({ where: { cycle_id: cycles.map((c) => c.id) } });
  await ReportCycle.destroy({ where: period });
  await ReportCardScopeSetting.destroy({ where: period });
  await ReportCardControlEvent.destroy({ where: period });
  await ReportCardNotification.destroy({ where: { kind: "marks_reminder", user_id: adminUser.id } });
  await SubjectAssessmentMapping.destroy({ where: period });
  await ManualAssessmentScore.destroy({ where: { manual_assessment_id: [examId, testId] } });
  await ManualAssessment.destroy({ where: { id: [examId, testId] } });
  if (schemeBefore == null) await AppSetting.destroy({ where: { key: REPORT_CARD_SCHEME_KEY } });
  else await AppSetting.upsert({ key: REPORT_CARD_SCHEME_KEY, value: schemeBefore, updated_at: new Date() } as any);
  if (studioBefore == null) await AppSetting.destroy({ where: { key: STUDIO_FLAG_KEY } });
  else await AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: studioBefore, updated_at: new Date() } as any);
  await sequelize.close();
});

describe("report card controls", () => {
  it("opens the class: every student counts by default, and the cards carry their class and grade", async () => {
    const d = await workbench();
    expect(d.students).toHaveLength(3);
    for (const s of d.students) cardOf[s.student_id] = s.card.id;
    expect(d.release.settings).toMatchObject({ complete_marks_only: false, audience_student: true, audience_parent: true, audience_teacher: true, student_download: true });
    expect(d.release.sources.complete_marks_only).toBe("school");
    const claire = d.students.find((s: any) => s.student_id === STUDENT_C);
    expect(claire).toMatchObject({ missing_marks: 1, counted: true });
    expect(claire.card.holds).toMatchObject({ view: false, download: false, print: false, approval: false });
    expect(d.counts).toMatchObject({ incomplete: 1, left_out: 0, print_held: 0 });
    const card = await ReportCard.findByPk(cardOf[misId]);
    expect(card).toMatchObject({ class_group_id: CG, grade_id: GRADE });
  });

  it("gives no position to the card of a student who is no longer on the class list", async () => {
    const GONE = STUDENT_C + 9;
    const card = await ReportCard.create({ student_id: GONE, ...period, status: "draft", attendance_present: 0, attendance_absent: 0, attendance_late: 0, class_group_id: CG, grade_id: GRADE } as any);
    await ManualAssessmentScore.create({ manual_assessment_id: examId, student_id: GONE, score: 100 } as any);
    // The same assessments on the card as a classmate's.
    const { default: ReportCardAssessment } = await import("../models/ReportCardAssessment.model");
    const theirs = (await ReportCardAssessment.findAll({ where: { report_card_id: cardOf[STUDENT_B] }, raw: true })) as any[];
    await ReportCardAssessment.bulkCreate(theirs.map(({ id: _id, ...row }) => ({ ...row, report_card_id: card.id })) as any);
    try {
      // Top mark in the class, yet the class is still its three listed students.
      const res = await staffCard(misId);
      expect(res.body.data.document.summary).toMatchObject({ position: 2, position_of: 3 });
      const pdf = await auth(request(app).get(`/api/report-cycles/class-pdf?class_group_id=${CG}&${q}`));
      expect([pdf.status, pdf.headers["x-card-count"]]).toEqual([200, "3"]);
      const { buildCardDocuments } = await import("../services/reportCardDocument");
      const cohort = await ReportCard.findAll({ where: { class_group_id: CG, ...period } });
      const doc = (await buildCardDocuments({ headers: {}, user: {} } as any, [card], { cohort, directory: { rosters: new Map([[CG, [misId, STUDENT_B, STUDENT_C]]]), class_groups: [], students: [], class_group_subjects: new Map(), class_subject_teachers: new Map(), subject_teachers: new Map() } as any })).get(card.id!)!;
      expect(doc.summary.average).not.toBeNull();
      expect(doc.summary.position).toBeNull();
    } finally {
      await ManualAssessmentScore.destroy({ where: { manual_assessment_id: examId, student_id: GONE } });
      await ReportCardAssessment.destroy({ where: { report_card_id: card.id } });
      await card.destroy();
    }
  });

  it("ranks all three while incomplete students count", async () => {
    const res = await staffCard(misId);
    expect(res.status).toBe(200);
    expect(res.body.data.document.summary).toMatchObject({ position: 2, position_of: 3 });
    expect(res.body.data.document.completeness).toMatchObject({ complete_marks_only: false, counted: true, missing_marks: 0 });
    // Claire: her exam alone (40), still ranked last of three.
    const claire = await staffCard(STUDENT_C);
    expect(claire.body.data.document.summary).toMatchObject({ position: 3, position_of: 3 });
  });

  describe("complete marks only", () => {
    it("is refused to a student", async () => {
      const res = await asStudent(request(app).put("/api/report-cycles/release-settings").send({ scope: "class_group", scope_id: CG, ...period, settings: { complete_marks_only: true } }));
      expect(res.status).toBe(403);
    });

    it("validates the request: a scope needs its id, a setting is on / off / inherit, unknown settings are refused", async () => {
      expect((await auth(request(app).put("/api/report-cycles/release-settings").send({ scope: "class_group", ...period, settings: { complete_marks_only: true } }))).status).toBe(400);
      expect((await release("class_group", { complete_marks_only: "yes" as any }, CG)).status).toBe(400);
      expect((await release("class_group", { made_up: true } as any, CG)).status).toBe(400);
      expect((await release("class_group", {}, CG)).status).toBe(400);
      expect((await release("class_group", { complete_marks_only: true }, 999999991)).status).toBe(404);
      const school = await release("school", { complete_marks_only: null });
      expect(school.status).toBe(400);
      expect(school.body.code).toBe("SCHOOL_NEEDS_VALUE");
    });

    it("is retired: switched on for the grade, Claire still counts with a mark missing", async () => {
      const res = await release("grade", { complete_marks_only: true }, GRADE);
      expect(res.status).toBe(200);
      expect(res.body.data.effective.complete_marks_only).toBe(false);
      const d = await workbench();
      expect(d.release.settings.complete_marks_only).toBe(false);
      const claire = d.students.find((s: any) => s.student_id === STUDENT_C);
      expect(claire.counted).toBe(true);
      expect(claire.missing_marks).toBe(1);
      expect(d.students.find((s: any) => s.student_id === misId).counted).toBe(true);
    });

    it("positions and the class average are over all three cards, in both calculations", async () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
      try {
        const res = await staffCard(misId);
        expect(res.body.data.document.summary).toMatchObject({ position: 2, position_of: 3 });
        const claire = await staffCard(STUDENT_C);
        // A mark missing: she is ranked with the class all the same, and the card says a mark is missing.
        expect(claire.body.data.document.summary).toMatchObject({ position: 3, position_of: 3 });
        expect(claire.body.data.document.completeness).toMatchObject({ complete_marks_only: false, counted: true, missing_marks: 1 });
        expect(claire.body.data.document.summary.average).toBe(40);
        expect(claire.body.data.document.summary.class_average).toBe(res.body.data.document.summary.class_average);
        // The shared engine (shadow mode) agrees with the served numbers.
        const diffs = warn.mock.calls.filter((c) => String(c[0]).includes("[engine-v2] diff"));
        expect(diffs).toEqual([]);
      } finally {
        warn.mockRestore();
      }
    });

    it("the class keeps its own stored value, and back to inherit", async () => {
      expect((await release("class_group", { complete_marks_only: false }, CG)).body.data.sources.complete_marks_only).toBe("class_group");
      expect((await staffCard(misId)).body.data.document.summary.position_of).toBe(3);
      const back = await release("class_group", { complete_marks_only: null }, CG);
      expect(back.body.data.sources.complete_marks_only).toBe("grade");
      expect(back.body.data.own.complete_marks_only).toBeNull();
      // Either way all three students are ranked.
      expect((await staffCard(misId)).body.data.document.summary.position_of).toBe(3);
    });

    it("the class PDF prints the card with marks missing like any other", async () => {
      const res = await auth(request(app).get(`/api/report-cycles/class-pdf?class_group_id=${CG}&${q}`)).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
      expect(res.status).toBe(200);
      expect(res.headers["x-card-count"]).toBe("3");
      expect(res.headers["x-cards-incomplete"]).toBe("0");
    });

    it("a draft copy of the class PDF brings the incomplete card too", async () => {
      const res = await auth(request(app).get(`/api/report-cycles/class-pdf?class_group_id=${CG}&include_incomplete=1&${q}`)).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
      expect(res.status).toBe(200);
      expect(res.headers["x-card-count"]).toBe("3");
      expect(res.headers["x-cards-incomplete"]).toBe("0");
      expect((res.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
    });
  });

  describe("reminding teachers about marks", () => {
    const remind = (body: Record<string, unknown>, token = adminToken) => auth(request(app).post("/api/report-cycles/remind-marks").send(body), token);

    it("is refused to a student, and validates the request", async () => {
      expect((await remind({ class_group_id: CG, ...period }, studentToken)).status).toBe(403);
      expect((await remind({ class_group_id: "x", ...period })).status).toBe(400);
      expect((await remind({ class_group_id: CG, ...period, subject_ids: ["a"] })).status).toBe(400);
    });

    it("says so when the teacher has no Task Mentor account", async () => {
      const res = await remind({ class_group_id: CG, ...period });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ teachers: 0, unreachable: 1, subjects: 1 });
      expect(res.body.message).toMatch(/no Task Mentor account yet/);
    });

    it("sends the teacher one notice naming the subject and what is missing, once a day, and it reaches the bell", async () => {
      // Make the seeded admin the subject's teacher: a MIS id of their own for the length of the test.
      const linkBefore = adminUser.mis_user_id ?? null;
      const link = linkBefore ?? 66100000 + Math.floor(Math.random() * 99999);
      if (linkBefore == null) await User.update({ mis_user_id: link } as any, { where: { id: adminUser.id } });
      teacherMis = Number(link);
      clearSchoolDirectoryCache();
      try {
        const first = await remind({ class_group_id: CG, ...period });
        expect(first.body.data).toMatchObject({ teachers: 1, unreachable: 0 });
        expect(first.body.message).toBe("Reminder sent to 1 teacher.");
        await remind({ class_group_id: CG, ...period, subject_ids: [SUBJ] });
        const rows = await ReportCardNotification.findAll({ where: { kind: "marks_reminder", user_id: adminUser.id } });
        expect(rows).toHaveLength(1);
        expect(rows[0].title).toBe(`RC Class ${RUN}: your marks are needed for the report cards`);
        expect(rows[0].message).toContain(`RC Maths ${RUN} (1 missing)`);
        expect(rows[0].link).toBe(`/report-cards/${CG}?term=${encodeURIComponent(TERM)}&year=${encodeURIComponent(YEAR)}`);
        // The Studio is off here: the reminder still shows in the bell.
        const alerts = await staffReportCardAlerts({ user: { id: adminUser.id, permissions: new Set<string>() }, headers: {} } as any);
        expect(alerts.some((a) => a.title === rows[0].title)).toBe(true);
        // A subject that isn't the teacher's own is not theirs to be reminded of.
        const none = await remind({ class_group_id: CG, ...period, subject_ids: [SUBJ + 5000] });
        expect(none.body.data.teachers).toBe(0);
      } finally {
        teacherMis = 434343;
        if (linkBefore == null) await User.update({ mis_user_id: null } as any, { where: { id: adminUser.id } });
        clearSchoolDirectoryCache();
      }
    });
  });

  describe("audiences wait for a published card", () => {
    it("can't be chosen for a class with nothing published", async () => {
      const res = await release("class_group", { audience_student: false }, CG);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("NOTHING_PUBLISHED");
      // Download is part of the same release decision.
      const dl = await release("class_group", { student_download: false }, CG);
      expect(dl.status).toBe(409);
      expect(dl.body.code).toBe("NOTHING_PUBLISHED");
    });
    it("the school's default can always be set", async () => {
      const res = await release("school", { audience_parent: false });
      expect(res.status).toBe(200);
      expect((await workbench()).release.settings.audience_parent).toBe(false);
      await release("school", { audience_parent: true });
    });
  });

  describe("leaving a student out of a round", () => {
    it("readies the class: Claire's missing test is marked exempt, marks submitted, comments saved", async () => {
      const signoff = await auth(
        request(app)
          .post("/api/report-cycles/signoff")
          .send({ class_group_id: CG, subject_id: SUBJ, ...period, action: "submit", resolutions: [{ report_card_id: cardOf[STUDENT_C], assessment_type: "manual", assessment_id: testId, status: "exempt" }] }),
      );
      expect(signoff.status).toBe(200);
      for (const sid of [misId, STUDENT_B, STUDENT_C]) {
        const save = await auth(request(app).post("/api/report-cards/attributes/save").send(attributesBody(sid)));
        expect(save.status).toBe(200);
      }
      expect((await workbench()).counts.ready).toBe(3);
    });

    it("a sign-off resolution for a card of another class is ignored, never applied", async () => {
      const other = await ReportCard.create({ student_id: STUDENT_C + 5, ...period, status: "draft", attendance_present: 0, attendance_absent: 0, attendance_late: 0, class_group_id: CG + 1 } as any);
      const row = await ReportCardAssessment.create({ report_card_id: other.id, subject_id: SUBJ, assessment_type: "manual", assessment_id: testId, category: "CW" } as any);
      await auth(
        request(app)
          .post("/api/report-cycles/signoff")
          .send({ class_group_id: CG, subject_id: SUBJ, ...period, action: "submit", resolutions: [{ report_card_id: other.id, assessment_type: "manual", assessment_id: testId, status: "absent" }] }),
      );
      expect((await ReportCardAssessment.findByPk(row.id))!.mark_status).not.toBe("absent");
      await row.destroy();
      await other.destroy();
    });

    it("needs a reason", async () => {
      const res = await holds([cardOf[STUDENT_C]], { approval: true });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/why this student is left out/);
    });

    it("leaves Claire out; the round reviews the others and says why she stayed", async () => {
      const res = await holds([cardOf[STUDENT_C]], { approval: true }, "Fees query with the bursar");
      expect(res.status).toBe(200);
      expect(res.body.data.results[0].holds).toMatchObject({ approval: true, approval_reason: "Fees query with the bursar" });
      const d = await workbench();
      expect(d.counts).toMatchObject({ left_out: 1, ready: 2 });
      const round = await transition("review", [cardOf[misId], cardOf[STUDENT_B], cardOf[STUDENT_C]]);
      expect(round.status).toBe(200);
      expect(resultFor(round, cardOf[misId])).toMatchObject({ ok: true, status: "reviewed" });
      expect(resultFor(round, cardOf[STUDENT_B])).toMatchObject({ ok: true, status: "reviewed" });
      expect(resultFor(round, cardOf[STUDENT_C])).toMatchObject({ ok: false, code: "LEFT_OUT", status: "draft", message: "Left out: Fees query with the bursar" });
    });

    it("a mark that went missing after review does not stop the approval", async () => {
      const extra = await ManualAssessment.create({ course_id: SUBJ, title: `RC late quiz ${RUN}`, assessment_type: "class_work", max_score: 10, ...period, created_by: null } as any);
      const row = await ReportCardAssessment.create({ report_card_id: cardOf[STUDENT_B], subject_id: SUBJ, assessment_type: "manual", assessment_id: extra.id, category: "CW" } as any);
      try {
        const res = await transition("approve", [cardOf[STUDENT_B]]);
        expect(res.status).toBe(200);
        expect(resultFor(res, cardOf[STUDENT_B])).toMatchObject({ ok: true, status: "approved" });
      } finally {
        await row.destroy();
        await extra.destroy();
      }
    });

    it("approves the two reviewed cards and leaves the third where it is", async () => {
      // Bosco's card was approved just above, marks missing or not.
      const res = await transition("approve", [cardOf[misId]]);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ ok: 1, failed: 0 });
      const d = await workbench();
      expect(d.counts).toMatchObject({ approved: 2, draft: 1 });
    });

    it("includes Claire again: the reason goes with the hold", async () => {
      const res = await holds([cardOf[STUDENT_C]], { approval: false });
      expect(res.status).toBe(200);
      expect(res.body.data.results[0].holds).toMatchObject({ approval: false, approval_reason: null });
    });
  });

  describe("approved is not visible; publishing chooses who sees", () => {
    it("the approved card is still hidden from the student", async () => {
      expect((await myCard()).status).toBe(404);
    });

    it("publishing with students switched off keeps it from the student, with the reason", async () => {
      const res = await transition("publish", [cardOf[misId], cardOf[STUDENT_B]], { audience: { student: false, parent: true, teacher: true } });
      expect(res.status).toBe(200);
      expect(res.body.data.ok).toBe(2);
      const row = await ReportCardScopeSetting.findOne({ where: { scope: "class_group", scope_id: CG, ...period } });
      // Only the switch that differs from the school's becomes the class's own; the rest keeps following the school.
      expect(row).toMatchObject({ audience_student: false, audience_parent: null, audience_teacher: null });
      const mine = await myCard();
      expect(mine.status).toBe(403);
      expect(mine.body.code).toBe("AUDIENCE_OFF");
      expect((await pdfOf(cardOf[misId], studentToken)).status).toBe(403);
    });

    it("publishing with the switches as the class already has them saves nothing for the class", async () => {
      const row = await ReportCardScopeSetting.findOne({ where: { scope: "class_group", scope_id: CG, ...period } });
      const before = { s: row!.audience_student, p: row!.audience_parent, t: row!.audience_teacher };
      expect((await transition("unpublish", [cardOf[misId]], { reason: "Checking the audience again" })).body.data.ok).toBe(1);
      const res = await transition("publish", [cardOf[misId]], { audience: { student: false, parent: true, teacher: true } });
      expect(res.body.data.ok).toBe(1);
      await row!.reload();
      expect({ s: row!.audience_student, p: row!.audience_parent, t: row!.audience_teacher }).toEqual(before);
    });

    it("the publish audience is validated", async () => {
      const res = await transition("publish", [cardOf[misId]], { audience: { everyone: true } });
      expect(res.status).toBe(400);
    });

    it("switching students on shows the card, with a download", async () => {
      const res = await release("class_group", { audience_student: true }, CG);
      expect(res.status).toBe(200);
      const mine = await myCard();
      expect(mine.status).toBe(200);
      expect(mine.body.data.report_card.status).toBe("published");
      expect(mine.body.data.access).toMatchObject({ audience: "student", can_download: true, download_code: null });
      expect((await pdfOf(cardOf[misId], studentToken)).status).toBe(200);
    });
  });

  describe("the whole school, for one term or one year", () => {
    const mine = () => asStudent(request(app).get("/api/report-cards/mine"));
    const mineOf = async () => (await mine()).body.data.cards.find((c: any) => c.term === TERM && c.academic_year === YEAR);
    const myTerm = () => asStudent(request(app).get(`/api/report-cards/mine/card?${q}`));

    it("the student's own list has the open card, with its download", async () => {
      // The class follows the levels above from here on.
      expect((await release("class_group", { audience_student: null }, CG)).status).toBe(200);
      const res = await mine();
      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toContain("no-store");
      expect(await mineOf()).toMatchObject({ state: "open", code: null, can_download: true, report_card_id: cardOf[misId] });
      const card = await myTerm();
      expect(card.status).toBe(200);
      expect(card.body.data).toMatchObject({ term: TERM, academic_year: YEAR, report_card_id: cardOf[misId], access: { audience: "student", can_download: true } });
      expect(Array.isArray(card.body.data.groups)).toBe(true);
    });

    it("closing students' access for the term closes the card, the list and the PDF, and says why", async () => {
      const res = await release("term", { audience_student: false });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ scope: "term", own: { audience_student: false }, effective: { audience_student: false }, sources: { audience_student: "term" } });
      expect((await myCard()).body.code).toBe("AUDIENCE_OFF");
      const listed = await mineOf();
      expect(listed).toMatchObject({ state: "blocked", code: "AUDIENCE_OFF", can_download: false, report_card_id: null, published_at: null });
      const card = await myTerm();
      expect(card.status).toBe(403);
      expect(card.body.code).toBe("AUDIENCE_OFF");
      expect((await pdfOf(cardOf[misId], studentToken)).status).toBe(403);
      // Staff still read it.
      expect((await staffCard(misId)).status).toBe(200);
    });

    it("the term follows the year when it has no value, and beats it when it has", async () => {
      expect((await release("term", { audience_student: null })).status).toBe(200);
      expect((await myTerm()).status).toBe(200);
      expect((await release("year", { audience_student: false })).status).toBe(200);
      expect((await myTerm()).body.code).toBe("AUDIENCE_OFF");
      expect((await release("term", { audience_student: true })).status).toBe(200);
      expect((await myTerm()).status).toBe(200);
    });

    it("a class's own setting beats the term's", async () => {
      expect((await release("term", { audience_student: false })).status).toBe(200);
      expect((await myTerm()).status).toBe(403);
      expect((await release("class_group", { audience_student: true }, CG)).status).toBe(200);
      expect((await myTerm()).status).toBe(200);
      expect((await release("class_group", { audience_student: null }, CG)).status).toBe(200);
    });

    it("the settings page shows the year's and the term's own values and where a class takes its value from", async () => {
      const d = (await auth(request(app).get(`/api/report-cycles/release-settings?${q}`))).body.data;
      expect(d.period.year).toMatchObject({ own: { audience_student: false, student_download: null }, effective: { audience_student: false } });
      expect(d.period.term).toMatchObject({ own: { audience_student: false }, sources: { audience_student: "term", student_download: "school" } });
      const cls = d.classes.find((c: any) => c.class_group_id === CG);
      expect(cls.sources.audience_student).toBe("term");
      expect(cls.effective.audience_student).toBe(false);
    });

    it("closing downloads for the term leaves the card readable on screen", async () => {
      expect((await release("term", { audience_student: null })).status).toBe(200);
      expect((await release("year", { audience_student: null, student_download: false })).status).toBe(200);
      expect(await mineOf()).toMatchObject({ state: "open", can_download: false, download_code: "DOWNLOAD_OFF" });
      expect((await myTerm()).body.data.access).toMatchObject({ can_download: false, download_code: "DOWNLOAD_OFF" });
      expect((await pdfOf(cardOf[misId], studentToken)).status).toBe(403);
    });

    it("needs the publish right, a known scope and a term; and is written to the trail", async () => {
      expect((await auth(request(app).put("/api/report-cycles/release-settings").send({ scope: "term", ...period, settings: { audience_student: false } }), studentToken)).status).toBe(403);
      expect((await auth(request(app).put("/api/report-cycles/release-settings").send({ scope: "month", ...period, settings: { audience_student: false } }))).status).toBe(400);
      expect((await asStudent(request(app).get("/api/report-cards/mine/card"))).status).toBe(400);
      const events = (await auth(request(app).get(`/api/report-cycles/control-events?${q}&limit=200`))).body.data.events;
      expect(events.some((e: any) => e.scope === "term" && e.field === "audience_student" && e.new_value === "off" && e.old_value === "inherited")).toBe(true);
      expect(events.some((e: any) => e.scope === "year" && e.field === "student_download" && e.new_value === "off")).toBe(true);
    });

    it("back to the school default: nothing is left stored for the period", async () => {
      expect((await release("year", { student_download: null })).status).toBe(200);
      expect((await release("class_group", { audience_student: true }, CG)).status).toBe(200);
      const stored = JSON.parse((await AppSetting.findByPk("report_card.period_release"))?.value ?? "{}");
      expect(Object.keys(stored).some((k) => k.includes(RUN))).toBe(false);
      expect(await mineOf()).toMatchObject({ state: "open", can_download: true });
    });
  });

  describe("holds on one student", () => {
    it("only people who publish can set them", async () => {
      const res = await asStudent(request(app).put("/api/report-cards/holds").send({ card_ids: [cardOf[misId]], holds: { view: false } }));
      expect(res.status).toBe(403);
    });

    it("validates the request", async () => {
      expect((await holds([], { view: true })).status).toBe(400);
      expect((await holds([cardOf[misId]], {})).status).toBe(400);
      expect((await holds([cardOf[misId]], { shred: true })).status).toBe(400);
      const missing = await holds([999999991], { view: true });
      expect(missing.status).toBe(409);
      expect(missing.body.data.results[0].code).toBe("NOT_FOUND");
    });

    it("a view hold hides the card from that student only", async () => {
      expect((await holds([cardOf[misId]], { view: true }, "Until the parent meeting")).status).toBe(200);
      const mine = await myCard();
      expect(mine.status).toBe(403);
      expect(mine.body.code).toBe("VIEW_HELD");
      expect(mine.body.message).toBe("Access restricted: School requirements not yet met due to outstanding fees. Kindly clear the balance to access your results.");
      // Staff still see it.
      expect((await staffCard(misId)).status).toBe(200);
      await holds([cardOf[misId]], { view: false });
      expect((await myCard()).status).toBe(200);
      expect((await ReportCard.findByPk(cardOf[misId]))!.hold_reason).toBeNull();
    });

    it("a download hold keeps the card readable but not downloadable", async () => {
      await holds([cardOf[misId]], { download: true });
      const mine = await myCard();
      expect(mine.status).toBe(200);
      expect(mine.body.data.access).toMatchObject({ can_download: false, download_code: "DOWNLOAD_HELD" });
      const pdf = await pdfOf(cardOf[misId], studentToken);
      expect(pdf.status).toBe(403);
      expect(pdf.body.code).toBe("DOWNLOAD_HELD");
      await holds([cardOf[misId]], { download: false });
    });

    it("download can be switched off for the whole class", async () => {
      await release("class_group", { student_download: false }, CG);
      expect((await myCard()).body.data.access.download_code).toBe("DOWNLOAD_OFF");
      expect((await pdfOf(cardOf[misId], studentToken)).body.code).toBe("DOWNLOAD_OFF");
      // Staff exports are not a student download.
      expect((await pdfOf(cardOf[misId])).status).toBe(200);
      await release("class_group", { student_download: null }, CG);
      expect((await pdfOf(cardOf[misId], studentToken)).status).toBe(200);
    });

    it("a student set to no report card is in no class PDF, for the admin too", async () => {
      const url = (extra = "") => `/api/report-cycles/class-pdf?class_group_id=${CG}${extra}&${q}`;
      const before = await auth(request(app).get(url()));
      expect([before.status, before.headers["x-cards-no-card"]]).toEqual([200, "0"]);
      await setStudentsForTerm([misId], TERM, YEAR, false, null);
      forgetStudentsOff();
      try {
        const whole = await auth(request(app).get(url()));
        expect([whole.status, whole.headers["x-cards-no-card"], Number(whole.headers["x-card-count"])]).toEqual([200, "1", Number(before.headers["x-card-count"]) - 1]);
        const alone = await auth(request(app).get(url(`&card_ids=${cardOf[misId]}`)));
        expect([alone.status, alone.body.code]).toEqual([409, "NOTHING_TO_PRINT"]);
      } finally {
        await setStudentsForTerm([misId], TERM, YEAR, true, null);
        forgetStudentsOff();
      }
    });

    it("a print hold stops the student's PDF, never the admin's, alone or in the class PDF", async () => {
      expect((await holds([cardOf[misId]], { print: true }, "Fees outstanding")).status).toBe(200);
      expect((await pdfOf(cardOf[misId], studentToken)).body.code).toBe("PRINT_HELD");
      // The card itself is still readable on screen.
      expect((await myCard()).status).toBe(200);
      // The school's admin keeps full access to any card.
      expect((await pdfOf(cardOf[misId])).status).toBe(200);
      const only = await auth(request(app).get(`/api/report-cycles/class-pdf?class_group_id=${CG}&card_ids=${cardOf[misId]}&${q}`));
      expect(only.status).toBe(200);
      expect(only.headers["x-card-count"]).toBe("1");
      const all = await auth(request(app).get(`/api/report-cycles/class-pdf?class_group_id=${CG}&${q}`));
      expect(all.status).toBe(200);
      expect(all.headers["x-cards-print-held"]).toBe("0");
      const d = await workbench();
      expect(d.counts.print_held).toBe(1);
      expect(d.students.find((s: any) => s.student_id === misId).card.holds).toMatchObject({ print: true, reason: "Fees outstanding" });
      await holds([cardOf[misId]], { print: false });
      expect((await pdfOf(cardOf[misId])).status).toBe(200);
    });

    it("lists the class with every student's holds", async () => {
      await holds([cardOf[STUDENT_B]], { download: true, print: true }, "Lost book");
      const res = await auth(request(app).get(`/api/report-cycles/access?class_group_id=${CG}&${q}`));
      expect(res.status).toBe(200);
      const bosco = res.body.data.students.find((s: any) => s.student_id === STUDENT_B);
      expect(bosco.card).toMatchObject({ status: "published", holds: { view: false, download: true, print: true, reason: "Lost book" } });
      expect(res.body.data.can_hold).toBe(true);
      await holds([cardOf[STUDENT_B]], { download: false, print: false });
    });
  });

  describe("the settings page", () => {
    it("gets the whole picture: school default, the grade, the class, counts and what the caller may change", async () => {
      const res = await auth(request(app).get(`/api/report-cycles/release-settings?${q}`));
      expect(res.status).toBe(200);
      const d = res.body.data;
      expect(d.school).toMatchObject({ complete_marks_only: false, audience_student: true });
      const grade = d.grades.find((g: any) => g.grade_id === GRADE);
      expect(grade).toMatchObject({ own: { complete_marks_only: true }, published: 2 });
      const cls = d.classes.find((c: any) => c.class_group_id === CG);
      expect(cls.own).toMatchObject({ audience_student: true, complete_marks_only: null });
      expect(cls.effective).toMatchObject({ complete_marks_only: false, audience_student: true });
      expect(cls.sources).toMatchObject({ complete_marks_only: "grade", audience_student: "class_group", student_download: "school" });
      expect(cls.counts).toMatchObject({ students: 3, published: 2 });
      expect(d.can.audience_student).toBe(true);
    });

    it("keeps a trail of who changed what, and why", async () => {
      const res = await auth(request(app).get(`/api/report-cycles/control-events?${q}&limit=200`));
      expect(res.status).toBe(200);
      const events = res.body.data.events;
      expect(events.find((e: any) => e.field === "print_hold" && e.new_value === "on" && e.student_id === misId)).toMatchObject({ scope: "card", reason: "Fees outstanding", student_id: misId });
      expect(events.find((e: any) => e.field === "approval_hold" && e.new_value === "on")).toMatchObject({ reason: "Fees query with the bursar" });
      expect(events.find((e: any) => e.scope === "class_group" && e.field === "audience_student" && e.new_value === "off")).toMatchObject({ reason: "Chosen when publishing" });
      expect(events.find((e: any) => e.field === "complete_marks_only" && e.scope === "grade")).toMatchObject({ old_value: "inherited", new_value: "on" });
      expect(events.every((e: any) => e.actor_name)).toBe(true);
    });

    it("a class's trail also has what its grade and the school changed", async () => {
      const res = await auth(request(app).get(`/api/report-cycles/control-events?${q}&class_group_id=${CG}&limit=200`));
      expect(res.status).toBe(200);
      const events = res.body.data.events;
      expect(events.some((e: any) => e.scope === "grade" && e.field === "complete_marks_only")).toBe(true);
      expect(events.some((e: any) => e.scope === "card")).toBe(true);
      expect(events.some((e: any) => e.scope === "term")).toBe(true);
      expect(events.every((e: any) => ["school", "year", "term", "grade"].includes(e.scope) || e.class_group_id === CG)).toBe(true);
    });
  });

  describe("subject weights and the scheme", () => {
    it("a subject's weight is validated and saved on its own", async () => {
      const put = (weight: unknown) => auth(request(app).put(`/api/report-cards/subject-weights/${SUBJ}`).send({ weight }));
      expect((await put(0)).status).toBe(400);
      expect((await put(-2)).status).toBe(400);
      expect((await put(1001)).status).toBe(400);
      expect((await put("heavy")).status).toBe(400);
      const ok = await put(2.5);
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ subject_id: SUBJ, weight: 2.5 });
      const list = await auth(request(app).get(`/api/report-cards/subject-weights?class_group_id=${CG}`));
      expect(list.status).toBe(200);
      expect(list.body.data.subjects).toEqual([expect.objectContaining({ subject_id: SUBJ, weight: 2.5, source: "school" })]);
      const reset = await put(null);
      expect(reset.body.data.weight).toBe(1);
      expect((await auth(request(app).put(`/api/report-cards/subject-weights/${SUBJ}`).send({ weight: 2, extra: 1 }))).status).toBe(400);
    });

    it("a student can't change a weight", async () => {
      expect((await asStudent(request(app).put(`/api/report-cards/subject-weights/${SUBJ}`).send({ weight: 2 }))).status).toBe(403);
    });

    it("the scheme refuses wrong types and a save over someone else's change", async () => {
      const bad = await auth(request(app).put("/api/report-cards/scheme").send({ scheme: { pass_mark: "fifty" } }));
      expect(bad.status).toBe(400);
      const tooMany = await auth(request(app).put("/api/report-cards/scheme").send({ scheme: { subject_groups: Array.from({ length: 11 }, (_, i) => ({ name: `G${i}`, subject_ids: [] })) } }));
      expect(tooMany.status).toBe(400);
      const got = await auth(request(app).get("/api/report-cards/scheme"));
      const etag = got.headers.etag;
      expect(etag).toBeTruthy();
      const first = await auth(request(app).put("/api/report-cards/scheme").set("If-Match", etag).send({ scheme: { pass_mark: 55 } }));
      expect(first.status).toBe(200);
      const stale = await auth(request(app).put("/api/report-cards/scheme").set("If-Match", etag).send({ scheme: { pass_mark: 60 } }));
      expect(stale.status).toBe(412);
      expect(stale.body.code).toBe("SCHEME_CHANGED");
      // The release defaults survive a save that doesn't mention them.
      expect(first.body.data.scheme.release).toMatchObject({ audience_student: true });
      await auth(request(app).put("/api/report-cards/scheme").send({ scheme: { pass_mark: 50 } }));
    });
  });

  describe("deadlines", () => {
    const put = (body: Record<string, unknown>) => auth(request(app).put("/api/report-cycles/settings").send({ ...period, ...body }));
    it("refuses a class that isn't in the school's list", async () => {
      const res = await put({ class_group_ids: [999999991], marks_due_at: "2030-01-10T00:00:00Z" });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("UNKNOWN_CLASS");
      expect(await ReportCycle.count({ where: { class_group_id: 999999991 } })).toBe(0);
    });
    it("refuses dates out of order, also against the dates the class already has", async () => {
      const both = await put({ class_group_ids: [CG], marks_due_at: "2030-01-20T00:00:00Z", review_due_at: "2030-01-10T00:00:00Z" });
      expect(both.status).toBe(400);
      expect(both.body.code).toBe("DATES_OUT_OF_ORDER");
      expect((await put({ class_group_ids: [CG], marks_due_at: "2030-01-10T00:00:00Z", review_due_at: "2030-01-20T00:00:00Z" })).status).toBe(200);
      const later = await put({ class_group_ids: [CG], publish_at: "2030-01-15T00:00:00Z" });
      expect(later.status).toBe(400);
    });
  });

  it("the class PDF needs the export right", async () => {
    // The seeded student has no class-management right at all: refused before anything is read.
    const res = await asStudent(request(app).get(`/api/report-cycles/class-pdf?class_group_id=${CG}&${q}`));
    expect(res.status).toBe(403);
  });
});
