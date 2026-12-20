import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import { buildTestApp, ensureModelsRegistered, findSeededUserByRole, signTokenFor } from "./testApp";
import { sequelize } from "../config/database";
import { Assignment, ManualAssessment, ManualAssessmentScore, Permission, RolePermission, SubjectAssessmentMapping, User } from "../models";
import { AppSetting } from "../models/AiSettings.model";
import { clearSchoolDirectoryCache } from "../services/schoolDirectory";
import { clearSubjectNameCache } from "../services/reportCardDocument";
import { CLEANUP_LOG_KEY } from "../services/emptyAssessments";
import { termAssessments } from "../services/formativeAutoMap";
import { loadStudentMarks } from "../utils/reportCardScores";

/**
 * Empty assessments, end to end (MIS mocked): one subject, two students, a
 * manual assessment with marks, one without, and an assignment nobody was
 * marked on. A super admin lists the empty ones, removes them (they then
 * count nowhere), and puts one back. Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});

const mockedGet = axios.get as jest.Mock;
const RUN = crypto.randomBytes(3).toString("hex");
const TERM = `Term 1 ${RUN}`;
const YEAR = `EA ${RUN}`;
const CG = 870000 + Math.floor(Math.random() * 9999);
const SUBJ = 994400 + Math.floor(Math.random() * 99);
const STUDENT_B = 79100000 + Math.floor(Math.random() * 99999);
const MIS_HEADER = { "x-mis-token": "test-mis-token" };
const period = { term: TERM, academic_year: YEAR };

let app: ReturnType<typeof buildTestApp>;
let adminToken: string;
let teacherToken: string;
let student: User;
let used: number;
let unused: number;
let essay: number;
let logBefore: string | null = null;
/** role_permissions rows this spec added (a dev DB's admin role may predate the *_MANAGE_ANY permissions). */
let granted: number[] = [];

const auth = (r: request.Test, token = adminToken) => r.set("Authorization", `Bearer ${token}`).set(MIS_HEADER);
const list = async () => (await auth(request(app).get("/api/marks-cleanup"))).body.data;
const mine = (items: any[]) => items.filter((i) => i.subject_id === SUBJ);

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  const admin = await findSeededUserByRole("admin");
  const teacher = await findSeededUserByRole("instructor");
  student = await findSeededUserByRole("student");
  if (!student.mis_user_id) throw new Error("The seeded student needs a mis_user_id for this spec");
  const misId = Number(student.mis_user_id);
  adminToken = signTokenFor(admin.id);
  teacherToken = signTokenFor(teacher.id);
  logBefore = (await AppSetting.findByPk(CLEANUP_LOG_KEY))?.value ?? null;
  for (const key of ["ASSIGNMENTS_MANAGE_ANY", "QUIZZES_MANAGE_ANY"]) {
    const [perm] = await Permission.findOrCreate({ where: { key }, defaults: { key, category: "admin", description: key } as any });
    const [link, made] = await RolePermission.findOrCreate({ where: { role_id: (admin as any).role_id, permission_id: perm.id }, defaults: { role_id: (admin as any).role_id, permission_id: perm.id } as any });
    if (made) granted.push(link.id);
  }

  mockedGet.mockImplementation(async (url: string) => {
    const u = String(url);
    const ok = (data: any) => ({ data: { success: true, data } });
    if (u.endsWith("/users/me")) {
      return ok({ currentAcademicYear: { academic_year_id: 81, name: YEAR }, currentAcademicTerms: [{ academic_term_id: 9, name: TERM, is_current: true }] });
    }
    if (u.endsWith("/academics/years")) return ok([{ academic_year_id: 81, id: 81, name: YEAR }]);
    if (u.endsWith("/academics/terms")) return ok([{ academic_term_id: 9, id: 9, name: TERM }]);
    if (u.endsWith("/academics/class-groups")) return ok([{ class_group_id: CG, name: `EA Class ${RUN}`, grade_id: 1, grade_name: "EA Grade", program_name: "SPES" }]);
    if (u.endsWith("/academics/teacher-assignments")) return ok([{ subject_id: SUBJ, class_group_id: CG, user_id: 525252, teacher_name: "Teacher Mutoni", academic_year_id: 81 }]);
    if (u.endsWith(`/academics/class-groups/${CG}/students`)) {
      return ok([
        { user_id: misId, first_name: "Aline", last_name: `Empty ${RUN}`, gender: "F", registration_number: `EA-${RUN}`, status: "active" },
        { user_id: STUDENT_B, first_name: "Bosco", last_name: `Empty ${RUN}`, gender: "M", registration_number: `EB-${RUN}`, status: "active" },
      ]);
    }
    if (u.match(/\/academics\/class-groups\/\d+\/students$/)) return ok([]);
    if (u.endsWith("/academics/subjects")) return ok([{ id: SUBJ, name: `EA Maths ${RUN}`, code: "GENEA301" }]);
    if (u.includes("/academics/subjects/") && u.includes("/terms/")) return ok([misId, STUDENT_B].map((id) => ({ id, status: "active" })));
    if (u.includes("/enrolled-subjects")) return ok([{ subject_id: SUBJ, subject_name: `EA Maths ${RUN}` }]);
    throw Object.assign(new Error(`unmocked ${u}`), { response: { status: 404 } });
  });

  const mk = async (title: string) => (await ManualAssessment.create({ course_id: SUBJ, title, assessment_type: "end_of_term", max_score: 100, ...period, created_by: admin.id } as any)).id!;
  used = await mk(`EA used exam ${RUN}`);
  unused = await mk(`EA unused test ${RUN}`);
  await ManualAssessmentScore.bulkCreate([
    { manual_assessment_id: used, student_id: misId, score: 80 },
    { manual_assessment_id: used, student_id: STUDENT_B, score: 60 },
  ] as any);
  await SubjectAssessmentMapping.bulkCreate([
    { subject_id: SUBJ, ...period, assessment_type: "manual", assessment_id: used, category: "EOT", created_by: admin.id },
    { subject_id: SUBJ, ...period, assessment_type: "manual", assessment_id: unused, category: "MD", created_by: admin.id },
  ] as any);
  essay = (
    await Assignment.create({
      title: `EA essay ${RUN}`,
      description: "empty assessments spec",
      due_date: new Date(Date.now() - 86_400_000),
      max_score: 20,
      submission_type: "text",
      course_id: SUBJ,
      academic_term_id: null,
      created_by: teacher.id,
      status: "published",
    } as any)
  ).id!;
});

beforeEach(() => {
  clearSchoolDirectoryCache();
  clearSubjectNameCache();
});

afterAll(async () => {
  await SubjectAssessmentMapping.destroy({ where: { academic_year: YEAR } });
  await ManualAssessmentScore.destroy({ where: { manual_assessment_id: [used, unused] } });
  await ManualAssessment.destroy({ where: { id: [used, unused] } });
  await Assignment.destroy({ where: { id: essay } });
  if (granted.length) await RolePermission.destroy({ where: { id: granted } });
  if (logBefore == null) await AppSetting.destroy({ where: { key: CLEANUP_LOG_KEY } });
  else await AppSetting.upsert({ key: CLEANUP_LOG_KEY, value: logBefore, updated_at: new Date() } as any);
  await sequelize.close();
});

describe("empty assessments clean-up", () => {
  it("is for super admins only", async () => {
    const res = await auth(request(app).get("/api/marks-cleanup"), teacherToken);
    expect(res.status).toBe(403);
    const write = await auth(request(app).post("/api/marks-cleanup/remove").send({ items: [{ kind: "manual", id: unused }] }), teacherToken);
    expect(write.status).toBe(403);
    expect((await ManualAssessment.findByPk(unused))!.add_to_final_grade).not.toBe(false);
  });

  it("lists the assessments nobody has a mark on, with who made them and what they cost", async () => {
    const data = await list();
    const items = mine(data.items);
    expect(items.map((i: any) => `${i.kind}:${i.id}`).sort()).toEqual([`assignment:${essay}`, `manual:${unused}`].sort());
    const test = items.find((i: any) => i.kind === "manual");
    expect(test).toMatchObject({ title: `EA unused test ${RUN}`, subject_name: `EA Maths ${RUN}`, category: "MD", expected: 2, submissions: 0, locked: false, closed: true });
    expect(test.teachers).toEqual(["Teacher Mutoni"]);
    expect(test.created_by).toBeTruthy();
  });

  it("refuses one that has marks, and removes the empty ones from every count", async () => {
    const res = await auth(
      request(app)
        .post("/api/marks-cleanup/remove")
        .send({ items: [{ kind: "manual", id: used }, { kind: "manual", id: unused }, { kind: "assignment", id: essay }] }),
    );
    expect(res.status).toBe(200);
    expect(res.body.data.done.map((d: any) => `${d.kind}:${d.id}`).sort()).toEqual([`assignment:${essay}`, `manual:${unused}`].sort());
    expect(res.body.data.refused).toEqual([expect.objectContaining({ kind: "manual", id: used })]);

    expect((await ManualAssessment.findByPk(unused))!.add_to_final_grade).toBe(false);
    expect((await Assignment.findByPk(essay))!.status).toBe("removed");
    expect(await SubjectAssessmentMapping.count({ where: { assessment_type: "manual", assessment_id: unused } })).toBe(0);
    // The used one is untouched.
    expect(await SubjectAssessmentMapping.count({ where: { assessment_type: "manual", assessment_id: used } })).toBe(1);

    // The "map unmapped work" button never brings a removed assignment back onto the cards.
    const mappable = await termAssessments(TERM, YEAR, null);
    expect(mappable.some((m) => m.kind === "assignment" && m.id === essay)).toBe(false);
    // Nor does a card that still holds it treat it as a mark to expect.
    const marks = await loadStudentMarks({ localIds: [student.id], manualIds: [Number(student.mis_user_id)] } as any, [{ assessment_type: "assignment", assessment_id: essay }]);
    expect(marks.valid.has(`assignment:${essay}` as any)).toBe(false);

    const after = await list();
    expect(mine(after.items)).toEqual([]);
    expect(mine(after.removed).map((r: any) => `${r.kind}:${r.id}`).sort()).toEqual([`assignment:${essay}`, `manual:${unused}`].sort());
    expect(mine(after.removed)[0].removed_by_name).toBeTruthy();
  });

  it("puts one back as it was: counted again, with its report card category", async () => {
    const res = await auth(request(app).post("/api/marks-cleanup/restore").send({ items: [{ kind: "manual", id: unused }, { kind: "assignment", id: essay }] }));
    expect(res.status).toBe(200);
    expect(res.body.data.done).toHaveLength(2);
    expect((await ManualAssessment.findByPk(unused))!.add_to_final_grade).toBe(true);
    expect((await Assignment.findByPk(essay))!.status).toBe("published");
    const map = await SubjectAssessmentMapping.findOne({ where: { assessment_type: "manual", assessment_id: unused } });
    expect(map?.category).toBe("MD");
    const after = await list();
    expect(mine(after.items)).toHaveLength(2);
    expect(mine(after.removed)).toEqual([]);
  });

  it("validates the request", async () => {
    const res = await auth(request(app).post("/api/marks-cleanup/remove").send({ items: [] }));
    expect(res.status).toBe(400);
  });
});

describe("drafts still on the report card", () => {
  let mapped: number;
  let loose: number;
  const draft = async (title: string) =>
    (
      await Assignment.create({
        title: `${title} ${RUN}`,
        description: "empty assessments spec",
        due_date: new Date(Date.now() - 86_400_000),
        max_score: 20,
        submission_type: "text",
        course_id: SUBJ,
        academic_term_id: null,
        created_by: null,
        status: "draft",
      } as any)
    ).id!;

  beforeAll(async () => {
    mapped = await draft("EA draft on card");
    loose = await draft("EA draft nowhere");
    await SubjectAssessmentMapping.create({ subject_id: SUBJ, ...period, assessment_type: "assignment", assessment_id: mapped, category: "CW", created_by: null } as any);
  });
  afterAll(async () => {
    await Assignment.destroy({ where: { id: [mapped, loose] } });
  });

  it("lists a draft that is mapped to a report card category, not one that counts nowhere", async () => {
    const items = mine((await list()).items);
    const row = items.find((i: any) => i.kind === "assignment" && i.id === mapped);
    expect(row).toMatchObject({ state: "draft", category: "CW", expected: 2, closed: true });
    expect(items.some((i: any) => i.id === loose && i.kind === "assignment")).toBe(false);
  });

  it("removes it from the card, and puts it back as the draft it was", async () => {
    const res = await auth(request(app).post("/api/marks-cleanup/remove").send({ items: [{ kind: "assignment", id: mapped }] }));
    expect(res.body.data.done).toHaveLength(1);
    expect((await Assignment.findByPk(mapped))!.status).toBe("removed");
    expect(await SubjectAssessmentMapping.count({ where: { assessment_type: "assignment", assessment_id: mapped } })).toBe(0);
    expect(mine((await list()).items).some((i: any) => i.id === mapped && i.kind === "assignment")).toBe(false);

    const back = await auth(request(app).post("/api/marks-cleanup/restore").send({ items: [{ kind: "assignment", id: mapped }] }));
    expect(back.body.data.done).toHaveLength(1);
    expect((await Assignment.findByPk(mapped))!.status).toBe("draft");
    expect(await SubjectAssessmentMapping.count({ where: { assessment_type: "assignment", assessment_id: mapped } })).toBe(1);
  });
});
