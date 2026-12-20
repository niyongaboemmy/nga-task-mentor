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
  ReportCardControlEvent,
  SubjectAssessmentMapping,
  User,
} from "../models";
import { AppSetting } from "../models/AiSettings.model";
import { clearSchoolDirectoryCache } from "../services/schoolDirectory";
import { clearSubjectNameCache } from "../services/reportCardDocument";
import { clearReportAnalyticsCache } from "../controllers/reportAnalytics.controller";
import { REPORT_CARD_SCHEME_KEY, clearTenantSettingsCache } from "../services/tenantSettings";
import { setStudioEnabled } from "../services/reportCardTemplates/flags";
import { SUBJECT_TERMS_KEY, forgetSubjectTerms } from "../services/reportCardSubjectTerms";
import { STUDENTS_OFF_KEY, forgetStudentsOff, setStudentsForTerm, studentsOffFor } from "../services/reportCardStudentsOff";
import { decideCardAccess } from "../services/reportCardRelease";
import { DEFAULT_RELEASE_SETTINGS } from "../services/tenantSettings";

/**
 * A student who gets no report card for one term, end to end (MIS mocked):
 * two subjects, two students. Switched off, the second student is in no class
 * list, missing-marks count, class figure or school report of that term, and
 * no card can be reviewed or opened for them; their marks stay and they count
 * again when switched back on. Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mockedGet = axios.get as jest.Mock;
const RUN = crypto.randomBytes(3).toString("hex");
const TERM = `Term 1 ${RUN}`;
const TERM_2 = `Term 2 ${RUN}`;
const YEAR = `SO ${RUN}`;
const CG = 870000 + Math.floor(Math.random() * 9999);
const SUBJ_A = 994300 + Math.floor(Math.random() * 99);
const SUBJ_B = SUBJ_A + 200;
const STUDENT_B = 78300000 + Math.floor(Math.random() * 99999);
const MIS_HEADER = { "x-mis-token": "test-mis-token" };

let app: ReturnType<typeof buildTestApp>;
let adminToken: string;
let studentToken: string;
let student: User;
let misId: number;
let assessmentIds: number[] = [];
let schemeBefore: string | null = null;
let offBefore: string | null = null;
let studentsOffBefore: string | null = null;
let studioBefore: string | null = null;
const STUDIO_FLAG_KEY = "studio.enabled";

const auth = (r: request.Test, token = adminToken) => r.set("Authorization", `Bearer ${token}`).set(MIS_HEADER);
const period = { term: TERM, academic_year: YEAR };
const q = `term=${encodeURIComponent(TERM)}&academic_year=${encodeURIComponent(YEAR)}`;
const workbench = async () => (await auth(request(app).get(`/api/report-cycles/workbench?class_group_id=${CG}&${q}`))).body.data;
const put = (body: Record<string, unknown>, token = adminToken) => auth(request(app).put("/api/report-cards/students-off").send({ class_group_id: CG, ...body }), token);
const access = async () => (await auth(request(app).get(`/api/report-cycles/access?class_group_id=${CG}&${q}`))).body.data;
const cardOf = async (studentId: number) => (await ReportCard.findOne({ where: { student_id: studentId, ...period } }))!;
const docOf = async (studentId: number) => (await auth(request(app).get(`/api/report-cards/student/${studentId}?${q}`))).body.data.document;

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  const admin = await findSeededUserByRole("admin");
  student = await findSeededUserByRole("student");
  if (!student.mis_user_id) throw new Error("The seeded student needs a mis_user_id for this spec");
  misId = Number(student.mis_user_id);
  adminToken = signTokenFor(admin.id);
  studentToken = signTokenFor(student.id);
  schemeBefore = (await AppSetting.findByPk(REPORT_CARD_SCHEME_KEY))?.value ?? null;
  offBefore = (await AppSetting.findByPk(SUBJECT_TERMS_KEY))?.value ?? null;
  studentsOffBefore = (await AppSetting.findByPk(STUDENTS_OFF_KEY))?.value ?? null;
  await AppSetting.destroy({ where: { key: REPORT_CARD_SCHEME_KEY } });
  clearTenantSettingsCache();
  studioBefore = (await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value ?? null;
  await setStudioEnabled(false, null);

  mockedGet.mockImplementation(async (url: string) => {
    const u = String(url);
    const ok = (data: any) => ({ data: { success: true, data } });
    if (u.endsWith("/users/me")) {
      return ok({
        currentAcademicYear: { academic_year_id: 79, name: YEAR },
        currentAcademicTerms: [{ academic_term_id: 7, name: TERM, is_current: true }],
      });
    }
    if (u.endsWith("/academics/years")) return ok([{ academic_year_id: 79, id: 79, name: YEAR }]);
    if (u.endsWith("/academics/terms")) return ok([{ academic_term_id: 7, id: 7, name: TERM }]);
    if (u.endsWith("/academics/class-groups")) return ok([{ class_group_id: CG, name: `ST Class ${RUN}`, grade_id: 1, grade_name: "ST Grade", program_name: "SPES" }]);
    if (u.endsWith("/academics/teacher-assignments")) {
      return ok([
        { subject_id: SUBJ_A, class_group_id: CG, user_id: 515151, teacher_name: "Teacher Uwase", academic_year_id: 79 },
        { subject_id: SUBJ_B, class_group_id: CG, user_id: 515152, teacher_name: "Teacher Habimana", academic_year_id: 79 },
      ]);
    }
    if (u.endsWith(`/academics/class-groups/${CG}/students`)) {
      return ok([
        { user_id: misId, first_name: "Aline", last_name: `Terms ${RUN}`, gender: "F", registration_number: `SA-${RUN}`, status: "active" },
        { user_id: STUDENT_B, first_name: "Bosco", last_name: `Terms ${RUN}`, gender: "M", registration_number: `SB-${RUN}`, status: "active" },
      ]);
    }
    if (u.match(/\/academics\/class-groups\/\d+\/students$/)) return ok([]);
    if (u.endsWith("/academics/subjects")) {
      return ok([
        { id: SUBJ_A, name: `ST Maths ${RUN}`, code: "GENMA301" },
        { id: SUBJ_B, name: `ST Physics ${RUN}`, code: "GENPH301" },
      ]);
    }
    if (u.includes("/academics/subjects/") && u.includes("/terms/")) return ok([misId, STUDENT_B].map((id) => ({ id, status: "active" })));
    if (u.includes("/enrolled-subjects")) return ok([{ subject_id: SUBJ_A, subject_name: `ST Maths ${RUN}` }, { subject_id: SUBJ_B, subject_name: `ST Physics ${RUN}` }]);
    throw Object.assign(new Error(`unmocked ${u}`), { response: { status: 404 } });
  });

  // Maths: both have the exam. Physics: only Aline has it, so Bosco misses one mark.
  const mk = async (course_id: number, title: string) =>
    (await ManualAssessment.create({ course_id, title, assessment_type: "end_of_term", max_score: 100, ...period, created_by: admin.id } as any)).id!;
  const maths = await mk(SUBJ_A, `ST maths exam ${RUN}`);
  const physics = await mk(SUBJ_B, `ST physics exam ${RUN}`);
  assessmentIds = [maths, physics];
  await ManualAssessmentScore.bulkCreate([
    { manual_assessment_id: maths, student_id: misId, score: 80 },
    { manual_assessment_id: maths, student_id: STUDENT_B, score: 60 },
    { manual_assessment_id: physics, student_id: misId, score: 40 },
  ] as any);
  await SubjectAssessmentMapping.bulkCreate([
    { subject_id: SUBJ_A, ...period, assessment_type: "manual", assessment_id: maths, category: "EOT", created_by: admin.id },
    { subject_id: SUBJ_B, ...period, assessment_type: "manual", assessment_id: physics, category: "EOT", created_by: admin.id },
  ] as any);
});

beforeEach(() => {
  clearSchoolDirectoryCache();
  clearSubjectNameCache();
  clearReportAnalyticsCache();
});

afterAll(async () => {
  const cards = await ReportCard.findAll({ where: { academic_year: YEAR } });
  const ids = cards.map((c) => c.id!);
  if (ids.length) {
    await ReportCardTransition.destroy({ where: { report_card_id: ids } });
    await ReportCardSnapshot.destroy({ where: { report_card_id: ids } });
    await ReportCardAttribute.destroy({ where: { report_card_id: ids } });
    await ReportCardAssessment.destroy({ where: { report_card_id: ids } });
  }
  await ReportCard.destroy({ where: { academic_year: YEAR } });
  const cycles = await ReportCycle.findAll({ where: { academic_year: YEAR } });
  if (cycles.length) await ReportCycleSubjectSignoff.destroy({ where: { cycle_id: cycles.map((c) => c.id) } });
  await ReportCycle.destroy({ where: { academic_year: YEAR } });
  await ReportCardControlEvent.destroy({ where: { academic_year: YEAR } });
  await SubjectAssessmentMapping.destroy({ where: { academic_year: YEAR } });
  await ManualAssessmentScore.destroy({ where: { manual_assessment_id: assessmentIds } });
  await ManualAssessment.destroy({ where: { id: assessmentIds } });
  const restore = async (key: string, value: string | null) => {
    if (value == null) await AppSetting.destroy({ where: { key } });
    else await AppSetting.upsert({ key, value, updated_at: new Date() } as any);
  };
  await restore(REPORT_CARD_SCHEME_KEY, schemeBefore);
  await restore(SUBJECT_TERMS_KEY, offBefore);
  await restore(STUDENTS_OFF_KEY, studentsOffBefore);
  forgetStudentsOff();
  await restore(STUDIO_FLAG_KEY, studioBefore);
  forgetSubjectTerms();
  await sequelize.close();
});

describe("students who get no report card for a term", () => {
  it("starts with both students on the class: Bosco misses a Physics mark", async () => {
    const d = await workbench();
    expect(d.students).toHaveLength(2);
    expect(d.students.find((s: any) => s.student_id === STUDENT_B).missing_marks).toBe(1);
    const a = await access();
    expect(a.no_card).toBe(0);
    expect(a.students.every((s: any) => s.on_card === true)).toBe(true);
    expect((await docOf(misId)).summary).toMatchObject({ position: 1, position_of: 2 });
  });

  it("validates the request and keeps students out", async () => {
    expect((await put({ ...period, student_ids: [STUDENT_B], on_card: false }, studentToken)).status).toBe(403);
    expect((await put({ ...period, student_ids: [], on_card: false })).status).toBe(400);
    expect((await put({ ...period, student_ids: [STUDENT_B], on_card: "no" })).status).toBe(400);
    expect((await put({ ...period, student_ids: [STUDENT_B], on_card: false, extra: 1 })).status).toBe(400);
    expect((await put({ term: TERM, student_ids: [STUDENT_B], on_card: false })).status).toBe(400);
    const elsewhere = await put({ ...period, class_group_id: 999999991, student_ids: [STUDENT_B], on_card: false });
    expect(elsewhere.status).toBe(404);
    const stranger = await put({ ...period, student_ids: [999999992], on_card: false });
    expect(stranger.status).toBe(409);
    expect(stranger.body.code).toBe("NOT_IN_CLASS");
    expect((await studentsOffFor(TERM, YEAR)).size).toBe(0);
  });

  it("switched off, Bosco is in no class list or missing-marks count of the term", async () => {
    const res = await put({ ...period, student_ids: [STUDENT_B], on_card: false, reason: "Left the school" });
    expect(res.status).toBe(200);
    expect(res.body.data.changed).toEqual([STUDENT_B]);
    expect(res.body.data.students).toEqual([{ student_id: STUDENT_B, on_card: false }]);
    expect(res.body.message).toContain("left off");

    const d = await workbench();
    expect(d.students.map((s: any) => s.student_id)).toEqual([misId]);
    expect(d.students.reduce((n: number, s: any) => n + s.missing_marks, 0)).toBe(0);

    const cycles = await auth(request(app).get(`/api/report-cycles?${q}`));
    expect(cycles.body.data.classes.find((c: any) => c.class_group_id === CG).students).toBe(1);
  });

  it("the settings list still shows Bosco, marked as getting no card", async () => {
    const a = await access();
    expect(a.students).toHaveLength(2);
    expect(a.no_card).toBe(1);
    expect(a.students.find((s: any) => s.student_id === STUDENT_B).on_card).toBe(false);
    expect(a.students.find((s: any) => s.student_id === misId).on_card).toBe(true);
    const overview = await auth(request(app).get(`/api/report-cycles/release-settings?${q}`));
    expect(overview.body.data.classes.find((c: any) => c.class_group_id === CG).counts.no_card).toBe(1);
  });

  it("the Grades list counts recorded marks without his", async () => {
    const res = await auth(request(app).get(`/api/manual-assessments?course_ids=${SUBJ_A}&term=${encodeURIComponent(TERM)}&academic_year=${encodeURIComponent(YEAR)}&with_counts=true`));
    expect(res.status).toBe(200);
    // Maths has a mark for both students: only Aline's counts while Bosco is off.
    expect(res.body.data.find((a: any) => a.id === assessmentIds[0]).recorded_count).toBe(1);
    const students = await auth(request(app).get(`/api/courses/${SUBJ_A}/students`));
    expect(students.status).toBe(200);
    expect(students.body.data.map((x: any) => Number(x.user.id))).toEqual([misId]);
  });

  it("the class figures are of one student, and Bosco's marks are still saved", async () => {
    const doc = await docOf(misId);
    expect(doc.summary).toMatchObject({ position: 1, position_of: 1, class_average: 60 });
    expect(await ManualAssessmentScore.count({ where: { manual_assessment_id: assessmentIds[0], student_id: STUDENT_B } })).toBe(1);
  });

  it("refuses to review his card, and no PDF is made of it", async () => {
    const card = await cardOf(STUDENT_B);
    const res = await auth(request(app).post("/api/report-cards/transition").send({ card_ids: [card.id], action: "review" }));
    expect(res.body.data.results[0]).toMatchObject({ ok: false, code: "NO_CARD" });
    expect((await cardOf(STUDENT_B)).status).toBe("draft");
    const on = { ...DEFAULT_RELEASE_SETTINGS, audience_student: true, audience_parent: true, audience_teacher: true, student_download: true };
    const facts = { status: "published", no_card: true };
    expect(decideCardAccess("view", "manager", facts, on).allowed).toBe(true);
    for (const audience of ["manager", "teacher", "student", "parent"] as const) {
      expect(decideCardAccess("download", audience, facts, on)).toMatchObject({ allowed: false, code: "NO_CARD" });
      expect(decideCardAccess("print", audience, facts, on)).toMatchObject({ allowed: false, code: "NO_CARD" });
    }
    expect(decideCardAccess("view", "student", facts, on)).toMatchObject({ allowed: false, code: "NO_CARD" });
    expect(decideCardAccess("view", "parent", facts, on)).toMatchObject({ allowed: false, code: "NO_CARD" });
    expect(decideCardAccess("view", "student", { status: "published", no_card: false }, on).allowed).toBe(true);
  });

  it("leaves him out of the school report", async () => {
    const res = await auth(request(app).get(`/api/reports/school?${q}&include_drafts=1&fresh=1`));
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body.data);
    expect(text).toContain("Aline");
    expect(text).not.toContain("Bosco");
  });

  it("is off for that term only, and written to the history with the reason", async () => {
    expect((await studentsOffFor(TERM_2, YEAR)).has(STUDENT_B)).toBe(false);
    const res = await auth(request(app).get(`/api/report-cycles/control-events?${q}`));
    expect(res.status).toBe(200);
    expect(res.body.data.events[0]).toMatchObject({ scope: "card", student_id: STUDENT_B, field: "on_card", old_value: "on", new_value: "off", reason: "Left the school" });
    const again = await put({ ...period, student_ids: [STUDENT_B], on_card: false });
    expect(again.body.data.changed).toEqual([]);
    expect(await ReportCardControlEvent.count({ where: { academic_year: YEAR, field: "on_card" } })).toBe(1);
  });

  it("refuses a student whose card is published, and hides a card from a student who gets none", async () => {
    const card = await cardOf(misId);
    await card.update({ status: "published", published_at: new Date() });
    const res = await put({ ...period, student_ids: [misId], on_card: false });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PUBLISHED");
    expect((await studentsOffFor(TERM, YEAR)).has(misId)).toBe(false);

    const own = () => request(app).get(`/api/report-cards/student/${misId}?${q}`).set("Authorization", `Bearer ${studentToken}`).set(MIS_HEADER);
    const before = await own();
    await setStudentsForTerm([misId], TERM, YEAR, false, null);
    const after = await own();
    expect(before.status).toBe(200);
    expect(after.status).toBe(403);
    expect(after.body.code).toBe("NO_CARD");
    await setStudentsForTerm([misId], TERM, YEAR, true, null);
    await card.update({ status: "draft", published_at: null });
  });

  it("switched back on, Bosco counts as before", async () => {
    const res = await put({ ...period, student_ids: [STUDENT_B], on_card: true });
    expect(res.status).toBe(200);
    expect(res.body.data.changed).toEqual([STUDENT_B]);
    const d = await workbench();
    expect(d.students).toHaveLength(2);
    expect(d.students.find((s: any) => s.student_id === STUDENT_B).missing_marks).toBe(1);
    expect((await access()).no_card).toBe(0);
    const counts = await auth(request(app).get(`/api/manual-assessments?course_ids=${SUBJ_A}&term=${encodeURIComponent(TERM)}&academic_year=${encodeURIComponent(YEAR)}&with_counts=true`));
    expect(counts.body.data.find((x: any) => x.id === assessmentIds[0]).recorded_count).toBe(2);
  });
});
