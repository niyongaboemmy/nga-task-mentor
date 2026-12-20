import * as misUtils from "../utils/misUtils";
import { AppSetting } from "../models/AiSettings.model";
import { STUDENTS_OFF_KEY, forgetStudentsOff, setStudentsForTerm } from "../services/reportCardStudentsOff";
import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import {
  buildTestApp,
  ensureModelsRegistered,
  findSeededUserByRole,
  signTokenFor,
} from "./testApp";
import { sequelize } from "../config/database";
import { Assignment, Permission, Role, RolePermission, Submission, User } from "../models";
import { clearRankingCohortCaches } from "../utils/rankingCohorts";
import { clearSchoolDirectoryCache } from "../services/schoolDirectory";

/**
 * GET /api/rankings against the real dev DB and middleware chain, with MIS
 * mocked. Proves the access rules: a student only ever gets their own
 * position, never another student's name or score; a subject outside the
 * caller's scope is a 403; staff get a named leaderboard. A student is ranked
 * within their own class group (S4 A), not against another class (S4 B) that
 * shares the subject. Staff can filter by class group and grade. Fixtures use subject
 * ids no real subject has and are removed afterwards. Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn() } };
});
const mockedGet = axios.get as jest.Mock;

const RUN = crypto.randomBytes(3).toString("hex");
const SUBJ_A = 990201; // the student's and the teacher's
const SUBJ_B = 990202; // nobody's here — must never be reachable
const MIS_HEADER = { "x-mis-token": "test-mis-token" };

let app: ReturnType<typeof buildTestApp>;
let student: User;
let classmate: User;
let otherClass: User;
let studentToken: string;
let instructorToken: string;
let adminToken: string;
/** Set to make the student's class-group lookup fail. */
let placementDown = false;
let assignmentId: number | null = null;
const submissionIds: number[] = [];

// Two class groups of grade "Senior 4" (id 4) share SUBJ_A.
const S4A = 990501;
const S4B = 990502;
const GROUPS = [
  { class_group_id: S4A, name: "S4 A", class_group_name: "S4 A", grade_id: 4, grade_name: "Senior 4", academic_year_id: 7 },
  { class_group_id: S4B, name: "S4 B", class_group_name: "S4 B", grade_id: 4, grade_name: "Senior 4", academic_year_id: 7 },
];
const ok = (data: unknown) => ({ data: { success: true, data } });

function mockMis() {
  mockedGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
    const u = String(url);
    if (u.includes("/enrolled-subjects")) {
      return ok([{ subject_id: SUBJ_A, subject_name: `Rank Subject ${RUN}`, subject_code: "RNK" }]);
    }
    if (u.includes("/academics/my-assigned-subjects")) {
      return ok([{ subject_id: SUBJ_A, subject_name: `Rank Subject ${RUN}`, subject_code: "RNK", grades: GROUPS }]);
    }
    if (u.endsWith("/academics/subjects")) {
      return ok([{ subject_id: SUBJ_A, name: `Rank Subject ${RUN}`, code: "RNK" }]);
    }
    if (u.endsWith(`/academics/students/${student.mis_user_id}/class-group`)) {
      if (placementDown) throw Object.assign(new Error("MIS down"), { response: { status: 502 } });
      return ok({ ...GROUPS[0] });
    }
    if (u.endsWith("/academics/class-groups")) return ok(GROUPS);
    if (u.endsWith("/academics/teacher-assignments")) {
      return ok(GROUPS.map((g) => ({ ...g, subject_id: SUBJ_A, user_id: 1, academic_year_id: 7 })));
    }
    if (u.includes(`/academics/class-groups/${S4A}/students`)) {
      // Without the year the MIS would also list past cohorts of the label.
      if (config?.params?.academic_year_id !== undefined && Number(config.params.academic_year_id) !== 7) return ok([]);
      return ok([
        { user_id: student.mis_user_id, first_name: "Jane", last_name: "Student" },
        { user_id: classmate.mis_user_id, first_name: "Classmate", last_name: RUN },
      ]);
    }
    if (u.includes(`/academics/class-groups/${S4B}/students`)) {
      return ok([{ user_id: otherClass.mis_user_id, first_name: "Other", last_name: RUN }]);
    }
    if (u.includes(`/academics/subjects/${SUBJ_A}/terms/`)) {
      // As the real admin endpoint: a class name, but no class group id.
      return ok([
        { user_id: student.mis_user_id, first_name: "Jane", last_name: "Student", class_group_name: "S4 A" },
        { user_id: classmate.mis_user_id, first_name: "Classmate", last_name: RUN, class_group_name: "S4 A" },
        { user_id: otherClass.mis_user_id, first_name: "Other", last_name: RUN, class_group_name: "S4 B" },
      ]);
    }
    return ok([]);
  });
}

const get = (query = "", token = studentToken) =>
  request(app).get(`/api/rankings${query}`).set("Authorization", `Bearer ${token}`).set(MIS_HEADER);

beforeAll(async () => {
  await ensureModelsRegistered();
  app = buildTestApp();
  student = await findSeededUserByRole("student");
  if (!student.mis_user_id) throw new Error("The seeded student needs a mis_user_id for this spec");
  const instructor = await findSeededUserByRole("instructor");
  const admin = await findSeededUserByRole("admin");
  studentToken = signTokenFor(student.id);
  instructorToken = signTokenFor(instructor.id);
  adminToken = signTokenFor(admin.id);

  // A second "student" is any other local account with a MIS id; the ranking
  // only cares about marks, not the role.
  classmate =
    (await User.findOne({ where: { mis_user_id: 990299 } })) ??
    (await User.create({
      email: `rank.classmate.${RUN}@local.test`,
      password: "MIS_AUTH",
      first_name: "Classmate",
      last_name: RUN,
      role: "student",
      role_id: student.role_id,
      mis_user_id: 990299,
    } as any));
  // Another class taking the same subject, with a better mark than anyone in S4 A.
  otherClass =
    (await User.findOne({ where: { mis_user_id: 990298 } })) ??
    (await User.create({
      email: `rank.other.${RUN}@local.test`,
      password: "MIS_AUTH",
      first_name: "Other",
      last_name: RUN,
      role: "student",
      role_id: student.role_id,
      mis_user_id: 990298,
    } as any));

  const assignment = await Assignment.create({
    title: `Rank essay ${RUN}`,
    description: "ranking spec",
    due_date: new Date(Date.now() - 86400000),
    max_score: 10,
    submission_type: "text",
    course_id: SUBJ_A,
    created_by: instructor.id,
    status: "published",
  } as any);
  assignmentId = assignment.id!;

  for (const [who, grade] of [[student, "6/10"], [classmate, "9/10"], [otherClass, "10/10"]] as const) {
    const sub = await Submission.create({
      assignment_id: assignment.id,
      student_id: who.id,
      status: "graded",
      grade,
      is_late: false,
      text_submission: "x",
    } as any);
    submissionIds.push(sub.id!);
  }
});

beforeEach(() => {
  mockedGet.mockReset();
  mockMis();
  placementDown = false;
  clearRankingCohortCaches();
  clearSchoolDirectoryCache();
});

// Roles with the ranking switched off (cloned from student / instructor minus
// one key), and one user on each; removed in afterAll.
const tempRoleIds: number[] = [];
const tempUserIds: number[] = [];

async function userWithRoleMinus(base: "student" | "instructor", minus: string, misId: number) {
  const baseRole = await Role.findOne({ where: { name: base }, include: [Permission] });
  const role = await Role.create({ name: `Rank ${base} no-${minus} ${RUN}`, is_system: false } as any);
  tempRoleIds.push(role.id);
  const keep = (baseRole?.permissions ?? []).filter((p) => p.key !== minus);
  await RolePermission.bulkCreate(keep.map((p) => ({ role_id: role.id, permission_id: p.id })) as any);
  const user = await User.create({
    email: `rank.${base}.${RUN}@local.test`,
    password: "MIS_AUTH",
    first_name: "Switched",
    last_name: "Off",
    role: base,
    role_id: role.id,
    mis_user_id: misId,
  } as any);
  tempUserIds.push(user.id);
  return signTokenFor(user.id);
}

afterAll(async () => {
  if (tempUserIds.length) await User.destroy({ where: { id: tempUserIds } });
  if (tempRoleIds.length) {
    await RolePermission.destroy({ where: { role_id: tempRoleIds } });
    await Role.destroy({ where: { id: tempRoleIds } });
  }
  if (submissionIds.length) await Submission.destroy({ where: { id: submissionIds } });
  if (assignmentId) await Assignment.destroy({ where: { id: assignmentId } });
  if (classmate?.email?.includes(RUN)) await classmate.destroy();
  if (otherClass?.email?.includes(RUN)) await otherClass.destroy();
  await sequelize.close();
});

describe("GET /api/rankings — student", () => {
  it("returns only the student's own position, within their class group", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.view).toBe("student");
    // S4 B's 100% shares the subject but not the class: 2nd of 2, not 3rd of 3.
    expect(data.overall).toMatchObject({ rank: 2, ranked_count: 2, score: 60 });
    expect(data.cohort).toEqual({ type: "class_group", class_group_id: S4A, class_group_name: "S4 A", grade_name: "Senior 4" });
    // The class roster was read for the placement's own year.
    const rosterCall = mockedGet.mock.calls.find(([url]) => String(url).includes(`/class-groups/${S4A}/students`));
    expect(rosterCall?.[1]?.params).toEqual({ academic_year_id: 7 });
    // Two ranked students is under the disclosure minimum.
    expect(data.overall.class_average).toBeNull();
    expect(data.overall.points_to_next).toBeNull();
    expect(data).not.toHaveProperty("rows");
    const json = JSON.stringify(res.body);
    expect(json).not.toContain("Classmate");
    expect(json).not.toContain(String(classmate.mis_user_id));
    expect(json).not.toContain(String(otherClass.mis_user_id));
    expect(json).not.toContain('"score":90');
    expect(data.available_subjects.map((s: any) => s.course_id)).toEqual([String(SUBJ_A)]);
  });

  it("ranks within a subject the student takes", async () => {
    const res = await get(`?subjectId=${SUBJ_A}&kind=assignment`);
    expect(res.status).toBe(200);
    expect(res.body.data.subjects).toHaveLength(1);
    expect(res.body.data.subjects[0]).toMatchObject({ course_id: String(SUBJ_A), rank: 2, score: 60 });
  });

  it("falls back to everyone in the subjects when the class can't be read, and says so", async () => {
    placementDown = true;
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data.cohort).toEqual({ type: "subjects" });
    expect(res.body.data.overall).toMatchObject({ rank: 3, ranked_count: 3 });
    expect(JSON.stringify(res.body)).not.toContain("Other");
  });

  it("refuses a subject the student is not enrolled in", async () => {
    const res = await get(`?subjectId=${SUBJ_B}`);
    expect(res.status).toBe(403);
  });

  it("ignores class-group and grade filters rather than widening the view", async () => {
    const res = await get(`?classGroupId=${S4B}&gradeId=4`);
    expect(res.status).toBe(200);
    expect(res.body.data.view).toBe("student");
    expect(res.body.data.cohort.class_group_id).toBe(S4A);
    expect(res.body.data.overall).toMatchObject({ rank: 2, ranked_count: 2 });
    expect(JSON.stringify(res.body)).not.toContain("Classmate");
  });

  it("returns a compact overall summary for the top bar", async () => {
    // A subject filter is ignored: the chip always shows the overall standing.
    const res = await get(`?summary=1&subjectId=${SUBJ_B}&kind=quiz`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      view: "student_summary",
      rank: 2,
      ranked_count: 2,
      class_group_name: "S4 A",
      score: 60,
      class_average: null,
      gap: null,
      subject_count: 1,
    });
    expect(res.body.data).not.toHaveProperty("subjects");
    expect(JSON.stringify(res.body)).not.toContain("Classmate");
  });

  it("rejects malformed filters", async () => {
    expect((await get("?kind=everything")).status).toBe(400);
    expect((await get("?subjectId=abc")).status).toBe(400);
    expect((await get("?summary=maybe")).status).toBe(400);
  });

  it("requires authentication", async () => {
    const res = await request(app).get("/api/rankings");
    expect(res.status).toBe(401);
  });
});

describe("GET /api/rankings — teacher", () => {
  it("returns a named leaderboard for the teacher's subjects", async () => {
    const res = await get(`?subjectId=${SUBJ_A}`, instructorToken);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.view).toBe("staff");
    expect(data.rows.map((r: any) => [r.rank, r.name, r.score, r.class_group_name, r.class_rank, r.grade_rank])).toEqual([
      [1, `Other ${RUN}`, 100, "S4 B", 1, 1],
      [2, `Classmate ${RUN}`, 90, "S4 A", 1, 2],
      [3, "Jane Student", 60, "S4 A", 2, 3],
    ]);
    expect(data.class_groups.map((g: any) => [g.id, g.name, g.grade_name])).toEqual([
      [S4A, "S4 A", "Senior 4"],
      [S4B, "S4 B", "Senior 4"],
    ]);
    expect(data.grades).toEqual([{ id: 4, name: "Senior 4" }]);
    expect(data.groups.class_groups.map((g: any) => [g.name, g.ranked_count, g.average])).toEqual([
      ["S4 A", 2, 75],
      ["S4 B", 1, 100],
    ]);
  });

  it("filters to a class group and ranks within it", async () => {
    const res = await get(`?subjectId=${SUBJ_A}&classGroupId=${S4A}`, instructorToken);
    expect(res.status).toBe(200);
    expect(res.body.data.rows.map((r: any) => [r.rank, r.name])).toEqual([
      [1, `Classmate ${RUN}`],
      [2, "Jane Student"],
    ]);
    expect(res.body.data.scope).toMatchObject({ class_group_id: S4A, grade_id: null });
  });

  it("filters to a grade", async () => {
    const res = await get(`?gradeId=4`, instructorToken);
    expect(res.status).toBe(200);
    expect(res.body.data.rows).toHaveLength(3);
    expect((await get(`?gradeId=5`, instructorToken)).body.data.rows).toEqual([]);
    expect((await get(`?gradeId=x`, instructorToken)).status).toBe(400);
  });

  it("gets no summary: the top-bar chip is for students only", async () => {
    const res = await get("?summary=1", instructorToken);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ view: "none" });
    // Nothing was computed: no roster or catalogue call was made for it.
    expect(mockedGet.mock.calls.some(([url]) => String(url).includes("/students"))).toBe(false);
  });

  it("refuses a subject the teacher doesn't teach", async () => {
    const res = await get(`?subjectId=${SUBJ_B}`, instructorToken);
    expect(res.status).toBe(403);
  });
});

describe("GET /api/rankings — admin", () => {
  it("gets class groups and grades even though the subject roster has no class ids", async () => {
    const res = await get(`?subjectId=${SUBJ_A}`, adminToken);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.view).toBe("staff");
    expect(data.class_groups.map((g: any) => g.id)).toEqual([S4A, S4B]);
    expect(data.grades).toEqual([{ id: 4, name: "Senior 4" }]);
    const byClass = await get(`?subjectId=${SUBJ_A}&classGroupId=${S4B}`, adminToken);
    expect(byClass.body.data.rows.map((r: any) => r.name)).toEqual([`Other ${RUN}`]);
  });
});

describe("GET /api/rankings — inactive students (ACTIVE_USERS_CONTRACTS.md)", () => {
  // S4 B's 100% belongs to a student whose MIS account is now inactive.
  beforeEach(async () => {
    await otherClass.update({ mis_status: "INACTIVE" } as any);
  });
  afterEach(async () => {
    await otherClass.update({ mis_status: null } as any);
  });

  it("leaves them out of the staff leaderboard before ranking", async () => {
    const res = await get(`?subjectId=${SUBJ_A}`, instructorToken);
    expect(res.status).toBe(200);
    expect(res.body.data.rows.map((r: any) => [r.rank, r.name, r.grade_rank])).toEqual([
      [1, `Classmate ${RUN}`, 1],
      [2, "Jane Student", 2],
    ]);
  });

  it("does not count them in a student's subject-cohort fallback", async () => {
    placementDown = true;
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data.cohort).toEqual({ type: "subjects" });
    expect(res.body.data.overall).toMatchObject({ rank: 2, ranked_count: 2 });
  });
});

describe("GET /api/rankings — students who get no report card this term", () => {
  // S4 B's 100% belongs to a student switched off in Report card settings.
  const TERM = `Rank term ${RUN}`;
  const YEAR = `RK ${RUN}`;
  let spy: jest.SpyInstance;
  let before: string | null = null;
  beforeAll(async () => {
    before = (await AppSetting.findByPk(STUDENTS_OFF_KEY))?.value ?? null;
    spy = jest.spyOn(misUtils, "resolveSelectedAcademicPeriodNames").mockResolvedValue({ term: TERM, academicYear: YEAR });
    await setStudentsForTerm([Number(otherClass.mis_user_id)], TERM, YEAR, false, null);
  });
  afterAll(async () => {
    spy.mockRestore();
    if (before == null) await AppSetting.destroy({ where: { key: STUDENTS_OFF_KEY } });
    else await AppSetting.upsert({ key: STUDENTS_OFF_KEY, value: before, updated_at: new Date() } as any);
    forgetStudentsOff();
  });

  it("leaves them out of the staff leaderboard before ranking", async () => {
    const res = await get(`?subjectId=${SUBJ_A}`, instructorToken);
    expect(res.status).toBe(200);
    expect(res.body.data.rows.map((r: any) => [r.rank, r.name, r.grade_rank])).toEqual([
      [1, `Classmate ${RUN}`, 1],
      [2, "Jane Student", 2],
    ]);
  });

  it("does not count them in a student's own standing", async () => {
    placementDown = true;
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data.overall).toMatchObject({ rank: 2, ranked_count: 2 });
  });

  it("gives them no standing on their profile", async () => {
    const res = await request(app).get(`/api/users/${otherClass.mis_user_id}/standing`).set("Authorization", `Bearer ${instructorToken}`).set(MIS_HEADER);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ subjects: [], members: [], no_report_card: true });
  });
});

describe("GET /api/rankings — switched off in Roles & Permissions", () => {
  let studentOff: string;
  let teacherOff: string;

  beforeAll(async () => {
    studentOff = await userWithRoleMinus("student", "RANKINGS_VIEW_OWN", 990297);
    teacherOff = await userWithRoleMinus("instructor", "RANKINGS_VIEW_ALL", 990296);
  });

  it("refuses a student's own position without RANKINGS_VIEW_OWN", async () => {
    expect((await get("", studentOff)).status).toBe(403);
    expect((await get(`?subjectId=${SUBJ_A}`, studentOff)).status).toBe(403);
  });

  it("refuses the top-bar summary too (the client doesn't ask without the key)", async () => {
    const res = await get("?summary=1", studentOff);
    expect(res.status).toBe(403);
    expect(res.body.data).toBeUndefined();
  });

  it("refuses the leaderboard without RANKINGS_VIEW_ALL", async () => {
    const res = await get(`?subjectId=${SUBJ_A}`, teacherOff);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain("Classmate");
  });

  it("hides a student's class standing on the profile without RANKINGS_VIEW_ALL", async () => {
    const res = await request(app)
      .get(`/api/users/${student.mis_user_id}/standing`)
      .set("Authorization", `Bearer ${teacherOff}`)
      .set(MIS_HEADER);
    expect(res.status).toBe(403);
  });
});
