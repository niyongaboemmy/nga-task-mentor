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
import { SUBJECT_TERMS_KEY, forgetSubjectTerms, periodKey, subjectsOffFor } from "../services/reportCardSubjectTerms";

/**
 * A subject switched off on the report card for one term, end to end (MIS
 * mocked): two subjects, two students. Switched off, the second subject is in
 * no total, average, missing-marks count, sign-off or school report of that
 * term; its marks and mappings stay and count again when it is switched on.
 * Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mockedGet = axios.get as jest.Mock;
const RUN = crypto.randomBytes(3).toString("hex");
const TERM = `Term 1 ${RUN}`;
const TERM_2 = `Term 2 ${RUN}`;
const YEAR = `ST ${RUN}`;
const CG = 860000 + Math.floor(Math.random() * 9999);
const SUBJ_A = 993300 + Math.floor(Math.random() * 99);
const SUBJ_B = SUBJ_A + 200;
const STUDENT_B = 78100000 + Math.floor(Math.random() * 99999);
const MIS_HEADER = { "x-mis-token": "test-mis-token" };

let app: ReturnType<typeof buildTestApp>;
let adminToken: string;
let studentToken: string;
let student: User;
let misId: number;
let assessmentIds: number[] = [];
let schemeBefore: string | null = null;
let offBefore: string | null = null;
let studioBefore: string | null = null;
const STUDIO_FLAG_KEY = "studio.enabled";

const auth = (r: request.Test, token = adminToken) => r.set("Authorization", `Bearer ${token}`).set(MIS_HEADER);
const period = { term: TERM, academic_year: YEAR };
const q = `term=${encodeURIComponent(TERM)}&academic_year=${encodeURIComponent(YEAR)}`;
const workbench = async () => (await auth(request(app).get(`/api/report-cycles/workbench?class_group_id=${CG}&${q}`))).body.data;
const list = () => auth(request(app).get(`/api/report-cards/subject-terms?academic_year=${encodeURIComponent(YEAR)}&terms=${encodeURIComponent(`${TERM},${TERM_2}`)}`));
const put = (body: Record<string, unknown>, token = adminToken) => auth(request(app).put("/api/report-cards/subject-terms").send(body), token);
const subjectIdsOf = (d: any) => (d.subjects as Array<{ subject_id: number }>).map((s) => s.subject_id).sort();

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
  await restore(STUDIO_FLAG_KEY, studioBefore);
  forgetSubjectTerms();
  await sequelize.close();
});

describe("subjects switched off for a term", () => {
  it("reads a term the same however it is written", () => {
    expect(periodKey("Term 1", "2026 - 2027")).toBe(periodKey("term I", "2026-2027"));
    expect(periodKey("First term", "2026-2027")).toBe(periodKey("Term 1", "2026-2027"));
    expect(periodKey("Term 1", "2026-2027")).not.toBe(periodKey("Term 2", "2026-2027"));
    expect(periodKey("Term 1", "2026-2027")).not.toBe(periodKey("Term 1", "2027-2028"));
  });

  it("starts with both subjects on the class: Bosco misses a Physics mark", async () => {
    const d = await workbench();
    expect(d.students).toHaveLength(2);
    expect(subjectIdsOf(d)).toEqual([SUBJ_A, SUBJ_B]);
    const bosco = d.students.find((s: any) => s.student_id === STUDENT_B);
    expect(bosco.missing_marks).toBe(1);
    const aline = d.students.find((s: any) => s.student_id === misId);
    expect(aline.average).toBe(60); // (80 + 40) / 2
  });

  it("lists every subject as on, with what is mapped to it per term", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.data.terms).toEqual([
      { term: TERM, off: 0, frozen_cards: 0 },
      { term: TERM_2, off: 0, frozen_cards: 0 },
    ]);
    const physics = res.body.data.subjects.find((s: any) => s.subject_id === SUBJ_B);
    expect(physics).toMatchObject({ off_terms: [], mapped: { [TERM]: 1 }, classes: 1, weight: 1, weight_source: "default" });
  });

  it("validates the request and keeps students out", async () => {
    expect((await put({ ...period, subject_ids: [SUBJ_B], enabled: false }, studentToken)).status).toBe(403);
    expect((await put({ ...period, subject_ids: [], enabled: false })).status).toBe(400);
    expect((await put({ ...period, subject_ids: [SUBJ_B], enabled: "no" })).status).toBe(400);
    expect((await put({ ...period, subject_ids: [SUBJ_B], enabled: false, extra: 1 })).status).toBe(400);
    expect((await put({ term: TERM, subject_ids: [SUBJ_B], enabled: false })).status).toBe(400);
    const unknown = await put({ ...period, subject_ids: [999999991], enabled: false });
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe("UNKNOWN_SUBJECT");
    expect((await subjectsOffFor(TERM, YEAR)).size).toBe(0);
  });

  it("switched off, Physics is in no total, average or missing-marks count of the term", async () => {
    const res = await put({ ...period, subject_ids: [SUBJ_B], enabled: false });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ changed: [SUBJ_B], off: [SUBJ_B], frozen_cards: 0 });
    expect(res.body.message).toContain("switched off");

    const d = await workbench();
    expect(subjectIdsOf(d)).toEqual([SUBJ_A]);
    const bosco = d.students.find((s: any) => s.student_id === STUDENT_B);
    expect(bosco.missing_marks).toBe(0);
    expect(bosco.average).toBe(60);
    const aline = d.students.find((s: any) => s.student_id === misId);
    expect(aline.average).toBe(80);
    expect(Object.keys(aline.subjects).map(Number)).toEqual([SUBJ_A]);
  });

  it("the card itself no longer lists Physics, and its marks are still saved", async () => {
    const res = await auth(request(app).get(`/api/report-cards/student/${misId}?${q}`));
    expect(res.status).toBe(200);
    const ids = res.body.data.document.groups.flatMap((g: any) => g.subjects.map((s: any) => s.subject_id));
    expect(ids).toEqual([SUBJ_A]);
    expect(res.body.data.document.summary.average).toBe(80);
    expect(await SubjectAssessmentMapping.count({ where: { subject_id: SUBJ_B, ...period } })).toBe(1);
    expect(await ManualAssessmentScore.count({ where: { manual_assessment_id: assessmentIds[1] } })).toBe(1);
  });

  it("is off for that term only", async () => {
    const res = await list();
    const physics = res.body.data.subjects.find((s: any) => s.subject_id === SUBJ_B);
    expect(physics.off_terms).toEqual([TERM]);
    expect(res.body.data.terms).toEqual([
      { term: TERM, off: 1, frozen_cards: 0 },
      { term: TERM_2, off: 0, frozen_cards: 0 },
    ]);
    expect((await subjectsOffFor(TERM_2, YEAR)).has(SUBJ_B)).toBe(false);
  });

  it("refuses a marks sign-off of a subject that is off", async () => {
    const res = await auth(request(app).post("/api/report-cycles/signoff").send({ class_group_id: CG, subject_id: SUBJ_B, ...period, action: "submit" }));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SUBJECT_OFF");
  });

  it("lists the class with the subjects still waiting, without the one that is off", async () => {
    const res = await auth(request(app).get(`/api/report-cycles?${q}`));
    expect(res.status).toBe(200);
    expect(res.body.data.subjects_off).toBe(1);
    const row = res.body.data.classes.find((c: any) => c.class_group_id === CG);
    expect(row.subjects_total).toBe(1);
    expect(row.waiting_subjects.map((w: any) => w.subject_id)).toEqual([SUBJ_A]);
    expect(row.waiting_subjects[0].name).toBe(`ST Maths ${RUN}`);
    expect(Array.isArray(row.waiting_subjects[0].teachers)).toBe(true);
  });

  it("counts the class teacher comments written so far", async () => {
    const before = (await auth(request(app).get(`/api/report-cycles?${q}`))).body.data.classes.find((c: any) => c.class_group_id === CG);
    expect(before.comments_written).toBe(0);
    // A comment of spaces only is not a comment.
    await ReportCard.update({ class_teacher_comment: "   " }, { where: { student_id: STUDENT_B, ...period } });
    const blank = (await auth(request(app).get(`/api/report-cycles?${q}`))).body.data.classes.find((c: any) => c.class_group_id === CG);
    expect(blank.comments_written).toBe(0);
    await ReportCard.update({ class_teacher_comment: "Works steadily." }, { where: { student_id: STUDENT_B, ...period } });
    const after = (await auth(request(app).get(`/api/report-cycles?${q}`))).body.data.classes.find((c: any) => c.class_group_id === CG);
    expect(after.comments_written).toBe(1);
    await ReportCard.update({ class_teacher_comment: null }, { where: { student_id: STUDENT_B, ...period } });
  });

  it("leaves it out of the school report", async () => {
    const res = await auth(request(app).get(`/api/reports/school?${q}&include_drafts=1&fresh=1`));
    expect(res.status).toBe(200);
    const names = JSON.stringify(res.body.data);
    expect(names).toContain(`ST Maths ${RUN}`);
    expect(names).not.toContain(`ST Physics ${RUN}`);
  });

  it("writes the change to the history, naming the subject", async () => {
    const res = await auth(request(app).get(`/api/report-cycles/control-events?${q}`));
    expect(res.status).toBe(200);
    expect(res.body.data.events[0]).toMatchObject({ scope: "school", scope_id: SUBJ_B, field: "subject_on_card", old_value: "on", new_value: "off" });
    expect(res.body.data.events[0].reason).toBe(`ST Physics ${RUN}`);
  });

  it("switching the same subject off again changes nothing", async () => {
    const res = await put({ ...period, subject_ids: [SUBJ_B], enabled: false });
    expect(res.status).toBe(200);
    expect(res.body.data.changed).toEqual([]);
    expect(await ReportCardControlEvent.count({ where: { academic_year: YEAR, field: "subject_on_card" } })).toBe(1);
  });

  it("switched on again, the marks count as before", async () => {
    const res = await put({ ...period, subject_ids: [SUBJ_B], enabled: true });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ changed: [SUBJ_B], off: [] });
    const d = await workbench();
    expect(subjectIdsOf(d)).toEqual([SUBJ_A, SUBJ_B]);
    expect(d.students.find((s: any) => s.student_id === STUDENT_B).missing_marks).toBe(1);
    expect(d.students.find((s: any) => s.student_id === misId).average).toBe(60);
  });
});
