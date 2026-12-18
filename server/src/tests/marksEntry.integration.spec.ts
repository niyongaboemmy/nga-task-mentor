import request from "supertest";
import axios from "axios";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { QueryTypes } from "sequelize";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import { ManualAssessment, ManualAssessmentScore, Role, SubjectAssessmentMapping } from "../models";
import * as tenantSettings from "../services/tenantSettings";
import { clearMisBearerCache } from "../middleware/misBearerAuth";
import { integrationLimiter } from "../middleware/rateLimiter.middleware";
import { clearInstructorOverviewCache, clearMarksAttentionCache } from "../controllers/instructorOverview.controller";
import { clearMarksEntryCache } from "../integration/marksEntry";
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
  for (const id of Object.values(MIS)) integrationLimiter.resetKey(`t1:mis:${id}`);
});

afterAll(async () => {
  jest.restoreAllMocks();
  process.env.NGA_MIS_BASE_URL = savedBase;
  await flushShadowWork();
  const ids = (await ManualAssessment.findAll({ where: { academic_year: YEAR }, attributes: ["id"] })).map((a) => a.id!);
  if (ids.length) await ManualAssessmentScore.destroy({ where: { manual_assessment_id: ids } });
  await ManualAssessment.destroy({ where: { academic_year: YEAR } });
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
});
