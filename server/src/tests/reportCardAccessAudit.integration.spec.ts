import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import { buildTestApp, ensureModelsRegistered, signTokenFor } from "./testApp";
import { sequelize } from "../config/database";
import { ReportCard, ReportCardScopeSetting, Role, User } from "../models";
import { AppSetting } from "../models/AiSettings.model";
import { authorizeUpload } from "../routes/uploads";
import { cardStudentIds, ownCardStudentIds } from "../utils/reportCardAccess";
import { studentReportCardReminders } from "../services/reportCardAlerts";
import { STUDENTS_OFF_KEY, forgetStudentsOff, setStudentsForTerm } from "../services/reportCardStudentsOff";

/**
 * Who may open a report card, attacked from every door (access audit, Dec 2026):
 * a student against another student's card, a student whose local account
 * number is another learner's school number, a teacher against the school's
 * switches and the manager-only actions, and the stored PDF file, which must
 * follow the same rules as a fresh download. Parents are in
 * parentReportCards.integration.spec.ts. All names are invented. MIS is mocked.
 * Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn(), put: jest.fn() } };
});
jest.mock("../utils/fileServer", () => ({
  __esModule: true,
  default: { uploadFile: jest.fn(), downloadToBuffer: jest.fn(async () => { throw new Error("missing"); }), fileExists: jest.fn(async () => false), deleteFile: jest.fn(), streamTo: jest.fn(async () => false) },
}));
const mockedGet = axios.get as jest.Mock;

const RUN = crypto.randomBytes(3).toString("hex");
const BASE = 83_000_000 + (parseInt(RUN, 16) % 90_000) * 10;
const MIS_A = BASE + 1;
const MIS_B = BASE + 2;
const MIS_TEACHER = BASE + 3;
const YEAR = `AY-${RUN}`;
const [T1, T2, T3] = [`A-T1-${RUN}`, `A-T2-${RUN}`, `A-T3-${RUN}`];
const CG = 860_000 + (parseInt(RUN, 16) % 9_000);
const MIS_HEADER = { "x-mis-token": "test-mis-token" };
const q = (term: string) => `term=${encodeURIComponent(term)}&academic_year=${encodeURIComponent(YEAR)}`;

let app: ReturnType<typeof buildTestApp>;
let a: User; // student A
let b: User; // student B
let teacher: User;
let shadow: User; // the account of the learner whose MIS id is A's local account number
let tokA: string;
let tokTeacher: string;
let offBefore: string | null = null;
const users: number[] = [];
const cards: Record<string, ReportCard> = {};

const as = (r: request.Test, token: string) => r.set("Authorization", `Bearer ${token}`).set(MIS_HEADER);
const getAs = (token: string, url: string) => as(request(app).get(url), token);
const postAs = (token: string, url: string, body: Record<string, unknown>) => as(request(app).post(url).send(body), token);
const putAs = (token: string, url: string, body: Record<string, unknown>) => as(request(app).put(url).send(body), token);

async function user(role: "student" | "instructor", mis: number, first: string) {
  const r = await Role.findOne({ where: { name: role } });
  const u = await User.create({ email: `${first.toLowerCase()}.${RUN}@local.test`, password: "MIS_AUTH", first_name: first, last_name: `Audit ${RUN}`, role, role_id: r!.id, mis_user_id: mis } as any);
  users.push(u.id);
  return u;
}
async function card(key: string, student_id: number, term: string, status: string, extra: Record<string, unknown> = {}) {
  const c = await ReportCard.create({ student_id, term, academic_year: YEAR, status, class_group_id: CG, class_name: `Audit Class ${RUN}`, published_at: status === "published" ? new Date() : null, ...extra } as any);
  cards[key] = c;
  return c;
}
const classRule = async (term: string, values: Record<string, boolean | null>) => {
  await ReportCardScopeSetting.destroy({ where: { scope: "class_group", scope_id: CG, term, academic_year: YEAR } });
  await ReportCardScopeSetting.create({ scope: "class_group", scope_id: CG, term, academic_year: YEAR, ...values } as any);
};
/** A refusal carries no card: no marks, no comment, no PDF. */
const expectNothing = (res: request.Response) => {
  expect(JSON.stringify(res.body ?? {})).not.toMatch(/total_score|annual_grades|class_teacher_comment|"document"|"subjects"/);
  expect(String(res.headers["content-type"] ?? "")).not.toMatch(/pdf/);
};
/** The stored file check, as routes/uploads.ts runs it for a signed-in user. */
const mayOpenFile = (u: User, perms: string[], path: string) => authorizeUpload({ user: { id: u.id, mis_user_id: u.mis_user_id, permissions: new Set(perms) } } as any, path);
const STUDENT_PERMS = ["REPORT_CARDS_VIEW_OWN", "REPORT_CARDS_EXPORT_PDF"];
const TEACHER_PERMS = ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT", "REPORT_CARDS_EXPORT_PDF"];
const MANAGER_PERMS = [...TEACHER_PERMS, "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"];
const seedPath = (key: string) => `report-cards/audit-${RUN}-${key}.pdf`;
/** The card's stored PDF as it is now (reading a frozen card may store a fresh copy under a new name). */
const pdfPath = async (key: string) => String((await cards[key].reload()).pdf_path);

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  offBefore = (await AppSetting.findByPk(STUDENTS_OFF_KEY))?.value ?? null;
  mockedGet.mockImplementation(async (url: string) => {
    const ok = (data: any) => ({ status: 200, data: { success: true, data } });
    if (String(url).endsWith("/users/me")) return ok({ currentAcademicYear: { academic_year_id: 1, name: YEAR }, currentAcademicTerms: [{ academic_term_id: 1, name: T1, is_current: true }] });
    return ok([]);
  });

  a = await user("student", MIS_A, "Keza");
  b = await user("student", MIS_B, "Ganza");
  teacher = await user("instructor", MIS_TEACHER, "Mahoro");
  // Another learner whose school (MIS) number happens to equal A's local account number.
  shadow = await user("student", a.id, "Teta");
  tokA = signTokenFor(a.id);
  tokTeacher = signTokenFor(teacher.id);

  await card("a1", MIS_A, T1, "published", { pdf_path: seedPath("a1") });
  await card("a2", MIS_A, T2, "approved", { pdf_path: seedPath("a2") });
  await card("b1", MIS_B, T1, "published", { pdf_path: seedPath("b1") });
  await card("b2", MIS_B, T2, "draft");
  // Keyed on the number that is both A's local id and the other learner's MIS id: it is the other learner's.
  await card("s3", a.id, T3, "published", { pdf_path: seedPath("s3"), class_teacher_comment: `Private to Teta ${RUN}` });
});

beforeEach(async () => {
  await ReportCardScopeSetting.destroy({ where: { scope_id: CG } });
  for (const c of Object.values(cards)) await c.update({ view_hold: false, download_hold: false, print_hold: false } as any);
});

afterAll(async () => {
  await ReportCardScopeSetting.destroy({ where: { scope_id: CG } });
  await ReportCard.destroy({ where: { academic_year: YEAR } });
  await User.destroy({ where: { id: users } });
  if (offBefore == null) await AppSetting.destroy({ where: { key: STUDENTS_OFF_KEY } });
  else await AppSetting.upsert({ key: STUDENTS_OFF_KEY, value: offBefore, updated_at: new Date() } as any);
  forgetStudentsOff();
  await sequelize.close();
});

describe("a student and their own cards", () => {
  it("opens the published card: by id, in My report cards, and as a stored file", async () => {
    expect((await getAs(tokA, `/api/report-cards/student/${MIS_A}?${q(T1)}`)).status).toBe(200);
    expect((await getAs(tokA, `/api/report-cards/mine/card?${q(T1)}`)).status).toBe(200);
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a1"))).toBe(true);
  });

  it("gets nothing of an approved card that is not published yet", async () => {
    for (const res of [await getAs(tokA, `/api/report-cards/student/${MIS_A}?${q(T2)}`), await getAs(tokA, `/api/report-cards/mine/card?${q(T2)}`)]) {
      expect(res.status).toBe(404);
      expectNothing(res);
    }
    const pdf = await postAs(tokA, "/api/report-cards/generate-pdf", { report_card_id: cards.a2.id });
    expect(pdf.status).toBe(403);
    expectNothing(pdf);
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a2"))).toBe(false);
    const mine = (await getAs(tokA, "/api/report-cards/mine")).body.data.cards.find((c: any) => c.term === T2);
    expect(mine).toMatchObject({ state: "waiting", report_card_id: null, can_download: false });
  });

  it("is refused without a session", async () => {
    for (const url of [`/api/report-cards/student/${MIS_A}?${q(T1)}`, "/api/report-cards/mine", `/api/report-cards/mine/card?${q(T1)}`]) {
      expect((await request(app).get(url)).status).toBe(401);
    }
    expect((await request(app).post("/api/report-cards/generate-pdf").send({ report_card_id: cards.a1.id })).status).toBe(401);
  });
});

describe("a student against another student's card", () => {
  it("is refused on every reading door, and learns nothing", async () => {
    const tries = [
      await getAs(tokA, `/api/report-cards/student/${MIS_B}?${q(T1)}`),
      await getAs(tokA, `/api/report-cards/student/${b.id}?${q(T1)}`),
      await getAs(tokA, `/api/report-cards/annual/${MIS_B}?academic_year=${encodeURIComponent(YEAR)}`),
      await getAs(tokA, `/api/report-cards/preview/${MIS_B}?${q(T1)}`),
      await getAs(tokA, `/api/report-cards/preview/${MIS_A}?${q(T1)}`), // the staff preview is not for students, even their own
      await postAs(tokA, "/api/report-cards/generate-pdf", { report_card_id: cards.b1.id }),
      await postAs(tokA, "/api/report-cards/annual/generate-pdf", { student_id: MIS_B, academic_year: YEAR }),
      await getAs(tokA, `/api/report-cards/${cards.b1.id}/history`),
      await getAs(tokA, `/api/report-cards/${cards.a1.id}/history`),
    ];
    for (const res of tries) {
      expect(res.status).toBe(403);
      expectNothing(res);
    }
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("b1"))).toBe(false);
  });

  it("is refused on every staff list and every control", async () => {
    const lists = [
      `/api/report-cycles/workbench?class_group_id=${CG}&${q(T1)}`,
      `/api/report-cycles/class-pdf?class_group_id=${CG}&${q(T1)}`,
      `/api/report-cycles/access?class_group_id=${CG}&${q(T1)}`,
      `/api/report-cycles/release-settings?${q(T1)}`,
      `/api/report-cycles/control-events?${q(T1)}`,
      `/api/report-cards/overview?${q(T1)}`,
      `/api/report-cards/admin/students?${q(T1)}`,
      `/api/report-cards/admin/summary?${q(T1)}`,
      `/api/report-cards/subject-overview?subject_id=1&${q(T1)}`,
      `/api/report-cards/scheme`,
    ];
    for (const url of lists) {
      const res = await getAs(tokA, url);
      expect([url, res.status]).toEqual([url, 403]);
      expectNothing(res);
    }
    // A student cannot release their own approved card, lift a hold or open the class to students.
    expect((await postAs(tokA, "/api/report-cards/transition", { card_ids: [cards.a2.id], action: "publish" })).status).toBe(403);
    expect((await putAs(tokA, "/api/report-cards/holds", { card_ids: [cards.a1.id], holds: { view: false } })).status).toBe(403);
    expect((await putAs(tokA, "/api/report-cycles/release-settings", { scope: "class_group", scope_id: CG, term: T2, academic_year: YEAR, settings: { audience_student: true } })).status).toBe(403);
    expect((await putAs(tokA, "/api/report-cards/students-off", { class_group_id: CG, term: T1, academic_year: YEAR, student_ids: [MIS_B], on_card: false })).status).toBe(403);
    expect((await cards.a2.reload()).status).toBe("approved");
  });
});

describe("a local account number that is another learner's school number", () => {
  it("names the other learner, never the account that shares the number", async () => {
    expect(await ownCardStudentIds(a)).toEqual([MIS_A]);
    expect(await cardStudentIds(MIS_A)).toEqual([MIS_A]);
    // The other learner's own ids are untouched.
    expect(await ownCardStudentIds(shadow)).toContain(a.id);
    // An account with no such clash keeps its local id (old cards were keyed on it).
    expect((await ownCardStudentIds(b)).sort()).toEqual([MIS_B, b.id].sort());
  });

  it("does not open the other learner's card to the account: by id, as PDF, as a file", async () => {
    const byId = await getAs(tokA, `/api/report-cards/student/${a.id}?${q(T3)}`);
    expect(byId.status).toBe(403);
    expectNothing(byId);
    const pdf = await postAs(tokA, "/api/report-cards/generate-pdf", { report_card_id: cards.s3.id });
    expect(pdf.status).toBe(403);
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("s3"))).toBe(false);
    const year = await getAs(tokA, `/api/report-cards/annual/${a.id}?academic_year=${encodeURIComponent(YEAR)}`);
    expect(year.status).toBe(403);
  });

  it("does not show it in My report cards, as this term's card, or as a reminder", async () => {
    const mine = await getAs(tokA, "/api/report-cards/mine");
    expect(mine.status).toBe(200);
    expect(mine.body.data.cards.map((c: any) => c.term)).not.toContain(T3);
    const one = await getAs(tokA, `/api/report-cards/mine/card?${q(T3)}`);
    expect(one.status).toBe(404);
    expect(JSON.stringify(one.body)).not.toContain(`Private to Teta ${RUN}`);
    const reminders = await studentReportCardReminders(a.id, MIS_A);
    expect(reminders.map((r) => r.id)).not.toContain(`report-card-${cards.s3.id}-v${cards.s3.version}`);
  });

  it("still opens it to the learner it belongs to", async () => {
    const res = await getAs(signTokenFor(shadow.id), `/api/report-cards/mine/card?${q(T3)}`);
    expect(res.status).toBe(200);
    expect(await mayOpenFile(shadow, STUDENT_PERMS, await pdfPath("s3"))).toBe(true);
  });
});

describe("a teacher", () => {
  it("reads and exports cards, but cannot publish, hold, or change who sees them", async () => {
    expect((await getAs(tokTeacher, `/api/report-cards/student/${MIS_B}?${q(T2)}`)).status).toBe(200); // a draft, to work on
    expect((await getAs(tokTeacher, `/api/report-cards/student/${MIS_A}?${q(T1)}`)).status).toBe(200);
    for (const action of ["review", "approve", "publish", "reopen"]) {
      expect([action, (await postAs(tokTeacher, "/api/report-cards/transition", { card_ids: [cards.a2.id], action })).status]).toEqual([action, 403]);
    }
    expect((await putAs(tokTeacher, "/api/report-cards/holds", { card_ids: [cards.a1.id], holds: { view: true } })).status).toBe(403);
    expect((await putAs(tokTeacher, "/api/report-cycles/release-settings", { scope: "class_group", scope_id: CG, term: T1, academic_year: YEAR, settings: { audience_teacher: true } })).status).toBe(403);
    expect((await putAs(tokTeacher, "/api/report-cards/students-off", { class_group_id: CG, term: T1, academic_year: YEAR, student_ids: [MIS_B], on_card: false })).status).toBe(403);
    expect((await putAs(tokTeacher, "/api/report-cards/scheme", { release: { audience_student: true } })).status).toBe(403);
    expect((await getAs(tokTeacher, `/api/report-cycles/control-events?${q(T1)}`)).status).toBe(403);
    expect((await cards.a2.reload()).status).toBe("approved");
    expect((await cards.a1.reload()).view_hold).toBeFalsy();
  });

  it("loses the published card when the school closes it to teachers: on screen, as PDF and as the stored file", async () => {
    await classRule(T1, { audience_teacher: false });
    const res = await getAs(tokTeacher, `/api/report-cards/student/${MIS_A}?${q(T1)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("AUDIENCE_OFF");
    expectNothing(res);
    expect((await postAs(tokTeacher, "/api/report-cards/generate-pdf", { report_card_id: cards.a1.id })).status).toBe(403);
    expect(await mayOpenFile(teacher, TEACHER_PERMS, await pdfPath("a1"))).toBe(false);
    // The staff who review, approve and publish keep it.
    expect(await mayOpenFile(teacher, MANAGER_PERMS, await pdfPath("a1"))).toBe(true);
    // Drafts stay open to the teacher: that is their work.
    expect((await getAs(tokTeacher, `/api/report-cards/student/${MIS_B}?${q(T2)}`)).status).toBe(200);
  });

  it("gets no PDF, fresh or stored, while printing is on hold", async () => {
    await cards.a1.update({ print_hold: true } as any);
    expect((await postAs(tokTeacher, "/api/report-cards/generate-pdf", { report_card_id: cards.a1.id })).status).toBe(403);
    expect(await mayOpenFile(teacher, TEACHER_PERMS, await pdfPath("a1"))).toBe(false);
    expect(await mayOpenFile(teacher, MANAGER_PERMS, await pdfPath("a1"))).toBe(false);
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a1"))).toBe(false);
  });

  it("gets no PDF, fresh or stored, of a student who gets no card this term", async () => {
    await setStudentsForTerm([MIS_B], T1, YEAR, false, null);
    forgetStudentsOff();
    try {
      expect((await postAs(tokTeacher, "/api/report-cards/generate-pdf", { report_card_id: cards.b1.id })).status).toBe(403);
      expect(await mayOpenFile(teacher, TEACHER_PERMS, await pdfPath("b1"))).toBe(false);
      expect(await mayOpenFile(teacher, MANAGER_PERMS, await pdfPath("b1"))).toBe(false);
      expect(await mayOpenFile(b, STUDENT_PERMS, await pdfPath("b1"))).toBe(false);
    } finally {
      await setStudentsForTerm([MIS_B], T1, YEAR, true, null);
      forgetStudentsOff();
    }
  });

  it("does not open a stored report card file that belongs to no card", async () => {
    const orphan = `report-cards/audit-${RUN}-orphan.pdf`;
    expect(await mayOpenFile(teacher, TEACHER_PERMS, orphan)).toBe(false);
    expect(await mayOpenFile(a, STUDENT_PERMS, orphan)).toBe(false);
    expect(await mayOpenFile(teacher, MANAGER_PERMS, orphan)).toBe(true);
  });
});

describe("an admin or super admin", () => {
  let admin: User;
  let tokAdmin: string;
  const ADMIN_PERMS = [...MANAGER_PERMS, "ASSIGNMENTS_MANAGE_ANY", "USERS_EDIT"];
  beforeAll(async () => {
    const r = await Role.findOne({ where: { name: "admin" } });
    admin = await User.create({ email: `admin.${RUN}@local.test`, password: "MIS_AUTH", first_name: "Ineza", last_name: `Audit ${RUN}`, role: "admin", role_id: r!.id, mis_user_id: MIS_TEACHER + 7 } as any);
    users.push(admin.id);
    tokAdmin = signTokenFor(admin.id);
  });
  const pdf = (key: string) => postAs(tokAdmin, "/api/report-cards/generate-pdf", { report_card_id: cards[key].id });
  const isPdf = (res: request.Response) => res.status === 200 && /pdf/.test(String(res.headers["content-type"] ?? ""));

  it("reads and downloads any card whatever its status", async () => {
    expect((await getAs(tokAdmin, `/api/report-cards/student/${MIS_A}?${q(T1)}`)).status).toBe(200); // published
    expect((await getAs(tokAdmin, `/api/report-cards/student/${MIS_A}?${q(T2)}`)).status).toBe(200); // approved
    expect((await getAs(tokAdmin, `/api/report-cards/student/${MIS_B}?${q(T2)}`)).status).toBe(200); // draft
    for (const key of ["a1", "a2", "b2"]) expect([key, isPdf(await pdf(key))]).toEqual([key, true]);
  });

  it("keeps full access when every switch is off and every hold is on", async () => {
    await classRule(T1, { audience_student: false, audience_parent: false, audience_teacher: false, student_download: false });
    await cards.a1.update({ view_hold: true, download_hold: true, print_hold: true } as any);
    const res = await getAs(tokAdmin, `/api/report-cards/student/${MIS_A}?${q(T1)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.access).toMatchObject({ audience: "admin", can_download: true });
    expect(isPdf(await pdf("a1"))).toBe(true);
    expect(await mayOpenFile(admin, ADMIN_PERMS, await pdfPath("a1"))).toBe(true);
    // The same card stays closed to everyone else.
    expect((await postAs(tokTeacher, "/api/report-cards/generate-pdf", { report_card_id: cards.a1.id })).status).toBe(403);
    expect(await mayOpenFile(teacher, MANAGER_PERMS, await pdfPath("a1"))).toBe(false);
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a1"))).toBe(false);
  });

  it("still gets the card of a student who gets no card this term", async () => {
    await setStudentsForTerm([MIS_B], T1, YEAR, false, null);
    forgetStudentsOff();
    try {
      expect((await getAs(tokAdmin, `/api/report-cards/student/${MIS_B}?${q(T1)}`)).status).toBe(200);
      expect(isPdf(await pdf("b1"))).toBe(true);
      expect(await mayOpenFile(admin, ADMIN_PERMS, await pdfPath("b1"))).toBe(true);
      // Not the student, nor a teacher.
      expect(await mayOpenFile(b, STUDENT_PERMS, await pdfPath("b1"))).toBe(false);
      expect((await postAs(tokTeacher, "/api/report-cards/generate-pdf", { report_card_id: cards.b1.id })).status).toBe(403);
    } finally {
      await setStudentsForTerm([MIS_B], T1, YEAR, true, null);
      forgetStudentsOff();
    }
  });
});

describe("the student's own switches and holds on the stored file", () => {
  it("follows the students' switch, the download switch and each hold", async () => {
    await classRule(T1, { audience_student: false });
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a1"))).toBe(false);
    await classRule(T1, { student_download: false });
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a1"))).toBe(false);
    await ReportCardScopeSetting.destroy({ where: { scope_id: CG } });
    for (const hold of ["view_hold", "download_hold"]) {
      await cards.a1.update({ [hold]: true } as any);
      expect([hold, await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a1"))]).toEqual([hold, false]);
      await cards.a1.update({ [hold]: false } as any);
    }
    expect(await mayOpenFile(a, STUDENT_PERMS, await pdfPath("a1"))).toBe(true);
  });
});
