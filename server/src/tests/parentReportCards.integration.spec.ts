import type { Server } from "http";
import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import { ReportCard, ReportCardScopeSetting, User } from "../models";
import { clearMisBearerCache } from "../middleware/misBearerAuth";
import { integrationLimiter } from "../middleware/rateLimiter.middleware";
import { ParentAccessUnavailable, normalizeParentAccess, setParentAccessFetcher, setStaffCardCheck } from "../services/parentCardAccess";

/**
 * /api/integration/family/report-cards* over HTTP, against the dev DB and the real
 * middleware chain; MIS is mocked. A parent opens a card only when MIS says the program
 * approved it for that child AND Task Mentor's own rules open that term's card to parents.
 * Everything else is refused, and a refusal never carries marks. Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn() } };
});
jest.mock("../utils/fileServer", () => ({
  __esModule: true,
  default: { uploadFile: jest.fn(), downloadToBuffer: jest.fn(async () => { throw new Error("missing"); }), fileExists: jest.fn(async () => false), deleteFile: jest.fn() },
}));
const mockedGet = axios.get as jest.Mock;

const RUN = crypto.randomBytes(3).toString("hex");
const BASE = 81_000_000 + (parseInt(RUN, 16) % 90_000) * 10;
const PARENT = BASE + 1;
const STRANGER = BASE + 2; // a signed-in MIS user the program approved for nobody
const CHILD = BASE + 3;
const SIBLING = BASE + 4; // same family in MIS, no report card access given
const STAFF = BASE + 6; // manages parents' access in MIS, no account here
const ADMIN = BASE + 7; // the same, and an admin of Task Mentor
const OTHER = BASE + 5; // somebody else's child, with published cards
const YEAR = `PY-${RUN}`;
const OLD_YEAR = `PO-${RUN}`;
const [T1, T2, T3] = [`P-T1-${RUN}`, `P-T2-${RUN}`, `P-T3-${RUN}`];
const CG = 880_000 + (parseInt(RUN, 16) % 9_000);

const token = (id: number) => jwt.sign({ userId: id, n: RUN }, "not-the-mis-secret");
const TOK = { parent: token(PARENT), stranger: token(STRANGER), staff: token(STAFF), admin: token(ADMIN) };

type Link = { student_id: number; status: "ACTIVE" | "ENDED"; term_cards: boolean; year_card: boolean; valid_until: string | null };
/** What MIS answers right now; each test sets it. */
let links: Link[] = [];
let parentActive = true;
let misDown = false;
let asked = 0;
const link = (over: Partial<Link> = {}): Link => ({ student_id: CHILD, status: "ACTIVE", term_cards: true, year_card: true, valid_until: null, ...over });

/**
 * One server on 127.0.0.1 for the whole file: supertest's default (a new random port per
 * request) sometimes gets a port a local program already holds, which then answers instead.
 */
let server: Server;
const base = "/api/integration/family/report-cards";
const get = (path: string, query: Record<string, string | number>, tok: string | null = TOK.parent) => {
  const r = request(server).get(`${base}${path}`).query(query);
  return tok ? r.set("Authorization", `Bearer ${tok}`) : r;
};
const overview = (q: Record<string, string | number> = {}, tok?: string | null) => get("", { student_id: CHILD, academic_year: YEAR, ...q }, tok);
const termCard = (term: string, q: Record<string, string | number> = {}) => get("/term", { student_id: CHILD, academic_year: YEAR, term, ...q });
const termPdf = (term: string, q: Record<string, string | number> = {}) => get("/term/pdf", { student_id: CHILD, academic_year: YEAR, term, ...q });
const yearCard = (q: Record<string, string | number> = {}) => get("/year", { student_id: CHILD, academic_year: YEAR, ...q });
const yearPdf = (q: Record<string, string | number> = {}) => get("/year/pdf", { student_id: CHILD, academic_year: YEAR, ...q });

const cardIds: Record<string, number> = {};
async function card(student_id: number, term: string, status: string, academic_year = YEAR) {
  const c = await ReportCard.create({ student_id, term, academic_year, status, class_group_id: CG, class_name: `P Class ${RUN}`, published_at: status === "published" ? new Date() : null, attendance_present: 40, attendance_absent: 2, attendance_late: 1 } as any);
  cardIds[`${student_id}:${academic_year}:${term}`] = c.id!;
  return c;
}
const setCard = (term: string, values: Record<string, unknown>, year = YEAR) => ReportCard.update(values as any, { where: { id: cardIds[`${CHILD}:${year}:${term}`] } });
const classRule = async (term: string, values: Record<string, boolean | null>, academic_year = YEAR) => {
  await ReportCardScopeSetting.destroy({ where: { scope: "class_group", scope_id: CG, term, academic_year } });
  await ReportCardScopeSetting.create({ scope: "class_group", scope_id: CG, term, academic_year, ...values } as any);
};
/** A refusal must never leak a mark, a name or a comment. */
const expectNoCard = (res: request.Response) => {
  const text = JSON.stringify(res.body ?? {});
  expect(res.body?.data?.card).toBeUndefined();
  expect(res.body?.data?.subjects).toBeUndefined();
  expect(text).not.toMatch(/total_score|annual_score|class_teacher|average/);
  expect(String(res.headers["content-type"] ?? "")).not.toMatch(/pdf/);
};

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = "http://mis.test/api";
  await ensureModelsRegistered();
  server = await new Promise<Server>((resolve) => {
    const s = buildTestApp().listen(0, "127.0.0.1", () => resolve(s));
  });
  mockedGet.mockImplementation(async (url: string, cfg: any) => {
    const u = String(url);
    const ok = (data: any) => ({ status: 200, data: { success: true, data } });
    if (u.endsWith("/auth/verify")) {
      const tok = String(cfg?.headers?.Authorization ?? "").replace(/^Bearer /, "");
      const who = tok === TOK.parent ? PARENT : tok === TOK.stranger ? STRANGER : tok === TOK.staff ? STAFF : tok === TOK.admin ? ADMIN : null;
      if (!who) throw Object.assign(new Error("Unauthorized"), { response: { status: 401 } });
      return ok({ userId: who, access_version: 1 });
    }
    if (u.endsWith("/users/me")) return ok({ currentAcademicYear: { academic_year_id: 1, name: YEAR }, currentAcademicTerms: [] });
    return ok([]);
  });
  setParentAccessFetcher(async (parentId) => {
    asked++;
    if (misDown) throw new ParentAccessUnavailable("MIS is down");
    return normalizeParentAccess(parentId, {
      parent_id: parentId,
      active: parentId === PARENT ? parentActive : true,
      links: parentId === PARENT ? links : [],
      years: [
        { id: 2, name: YEAR, current: true, terms: [T1, T2, T3] },
        { id: 1, name: OLD_YEAR, current: false, terms: [T1] },
      ],
    });
  });
  await card(CHILD, T1, "published");
  await card(CHILD, T2, "published");
  await card(CHILD, T3, "approved"); // official, not released
  await card(CHILD, T1, "published", OLD_YEAR);
  await card(SIBLING, T1, "published");
  await card(OTHER, T1, "published");
});

beforeEach(async () => {
  links = [link()];
  parentActive = true;
  misDown = false;
  asked = 0;
  clearMisBearerCache();
  for (const id of [PARENT, STRANGER, STAFF, ADMIN]) integrationLimiter.resetKey(`t1:mis:${id}`);
  await ReportCardScopeSetting.destroy({ where: { scope_id: CG } });
  for (const t of [T1, T2, T3]) await setCard(t, { view_hold: false, download_hold: false, print_hold: false });
  await setCard(T3, { status: "approved", published_at: null });
});

afterAll(async () => {
  await new Promise((resolve) => server?.close(resolve));
  setParentAccessFetcher(null);
  setStaffCardCheck(null);
  await User.destroy({ where: { mis_user_id: ADMIN }, force: true });
  await ReportCardScopeSetting.destroy({ where: { scope_id: CG } });
  await ReportCard.destroy({ where: { id: Object.values(cardIds) } });
  await sequelize.close();
});

describe("who is asking", () => {
  it("refuses a caller with no MIS session, and one MIS does not know", async () => {
    expect((await overview({}, null)).status).toBe(401);
    expect((await overview({}, token(BASE + 9))).status).toBe(401);
    expect(asked).toBe(0);
  });

  it("refuses a signed-in user the program approved for nobody", async () => {
    for (const res of [await overview({}, TOK.stranger), await get("/term", { student_id: CHILD, academic_year: YEAR, term: T1 }, TOK.stranger), await get("/term/pdf", { student_id: CHILD, academic_year: YEAR, term: T1 }, TOK.stranger), await get("/year", { student_id: CHILD, academic_year: YEAR }, TOK.stranger)]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("NO_LINK");
      expectNoCard(res);
    }
  });

  it("answers the same for somebody else's child, a sibling with no access and a learner who does not exist", async () => {
    const answers = [];
    for (const id of [OTHER, SIBLING, BASE + 8]) {
      const res = await termCard(T1, { student_id: id });
      expect(res.status).toBe(403);
      expectNoCard(res);
      answers.push(JSON.stringify(res.body));
    }
    expect(new Set(answers).size).toBe(1);
    expect((await termPdf(T1, { student_id: OTHER })).status).toBe(403);
    expect((await yearCard({ student_id: OTHER })).status).toBe(403);
  });

  it("refuses a bad learner id before asking MIS anything", async () => {
    for (const bad of ["abc", "0", "-4", "1.5", ""]) expect((await overview({ student_id: bad })).status).toBe(400);
    expect(asked).toBe(0);
  });

  it("fails closed when MIS cannot be asked", async () => {
    misDown = true;
    for (const res of [await overview(), await termCard(T1), await termPdf(T1), await yearCard(), await yearPdf()]) {
      expect(res.status).toBe(503);
      expect(res.body.code).toBe("ACCESS_UNAVAILABLE");
      expectNoCard(res);
    }
  });

  it("asks MIS again on every request, so a change applies at once", async () => {
    expect((await termCard(T1)).status).toBe(200);
    links = [link({ status: "ENDED" })];
    const res = await termCard(T1);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("LINK_ENDED");
    expectNoCard(res);
    expect(asked).toBe(2);
  });
});

describe("what the program approved for this parent", () => {
  it("opens published term cards and shows the rest as waiting", async () => {
    const res = await overview();
    expect(res.status).toBe(200);
    const by = Object.fromEntries(res.body.data.terms.map((t: any) => [t.term, t]));
    expect(by[T1]).toMatchObject({ state: "open", can_download: true });
    expect(by[T2]).toMatchObject({ state: "open", can_download: true });
    expect(by[T3]).toMatchObject({ state: "waiting", code: "NOT_PUBLISHED", can_download: false });
    expect(res.body.data.year_card).toMatchObject({ state: "waiting", code: "YEAR_NOT_READY", can_download: false });
    expect(res.body.data.years.map((y: any) => y.name)).toEqual([YEAR, OLD_YEAR]);
    expect(res.headers["cache-control"]).toMatch(/no-store/);
  });

  it("serves the card of an open term, for the right child and term only", async () => {
    const res = await termCard(T1);
    expect(res.status).toBe(200);
    expect(res.body.data.card).toMatchObject({ term: T1, academic_year: YEAR });
    expect(res.body.data.can_download).toBe(true);
    expect(res.headers["cache-control"]).toMatch(/no-store/);
  });

  it("refuses an unpublished card whatever was approved", async () => {
    for (const status of ["draft", "reviewed", "approved"]) {
      await setCard(T3, { status });
      for (const res of [await termCard(T3), await termPdf(T3)]) {
        expect(res.status).toBe(404);
        expect(res.body.code).toBe("NOT_PUBLISHED");
        expectNoCard(res);
      }
    }
  });

  it("with year card only: no term card opens", async () => {
    links = [link({ term_cards: false })];
    for (const res of [await termCard(T1), await termPdf(T1)]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("TERM_NOT_INCLUDED");
      expectNoCard(res);
    }
    const o = (await overview()).body.data;
    expect(o.terms.every((t: any) => t.state !== "open" && !t.can_download)).toBe(true);
  });

  it("with term cards only: the year card stays closed even when every term is published", async () => {
    await setCard(T3, { status: "published", published_at: new Date() });
    links = [link({ year_card: false })];
    for (const res of [await yearCard(), await yearPdf()]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("YEAR_NOT_INCLUDED");
      expectNoCard(res);
    }
    expect((await termCard(T3)).status).toBe(200);
  });

  it("stops on the day after the last day, not before", async () => {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    links = [link({ valid_until: day(0) })];
    expect((await termCard(T1)).status).toBe(200);
    links = [link({ valid_until: day(-1) })];
    for (const res of [await termCard(T1), await termPdf(T1), await yearCard(), await yearPdf()]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("LINK_EXPIRED");
      expectNoCard(res);
    }
    // The list still answers, and says only "closed": not which cards exist or are published.
    const list = (await overview()).body.data;
    for (const t of [...list.terms, list.year_card]) expect(t).toMatchObject({ state: "blocked", code: "LINK_EXPIRED", can_download: false });
    expect(list.terms.every((t: any) => t.published_at == null)).toBe(true);
  });

  it("refuses everything when the parent's account is not active in MIS", async () => {
    parentActive = false;
    for (const res of [await overview(), await termCard(T1), await termPdf(T1), await yearCard(), await yearPdf()]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("NO_LINK");
      expectNoCard(res);
    }
  });

  it("treats anything but a real true as no", async () => {
    links = [{ ...link(), term_cards: "true" as any, year_card: 1 as any }];
    expect((await termCard(T1)).status).toBe(403);
    expect((await yearCard()).status).toBe(403);
  });
});

describe("the program's rules for each term", () => {
  it("closes one term to parents and leaves the other terms open", async () => {
    await classRule(T1, { audience_parent: false });
    for (const res of [await termCard(T1), await termPdf(T1)]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("AUDIENCE_OFF");
      expectNoCard(res);
    }
    expect((await termCard(T2)).status).toBe(200);
    const by = Object.fromEntries((await overview()).body.data.terms.map((t: any) => [t.term, t]));
    expect(by[T1]).toMatchObject({ state: "blocked", code: "AUDIENCE_OFF", can_download: false });
    expect(by[T2]).toMatchObject({ state: "open" });
  });

  it("keeps a past year's rule apart from this year's", async () => {
    await classRule(T1, { audience_parent: false }, OLD_YEAR);
    expect((await termCard(T1)).status).toBe(200);
    const old = await termCard(T1, { academic_year: OLD_YEAR });
    expect(old.status).toBe(403);
    expect(old.body.code).toBe("AUDIENCE_OFF");
    await ReportCardScopeSetting.destroy({ where: { scope_id: CG, academic_year: OLD_YEAR } });
    expect((await termCard(T1, { academic_year: OLD_YEAR })).status).toBe(200);
  });

  it("is not opened by the students' switch", async () => {
    await classRule(T1, { audience_parent: false, audience_student: true });
    expect((await termCard(T1)).status).toBe(403);
  });

  it("a card closed to students is closed to the parent too: on screen, as a PDF, in the year card and in the list", async () => {
    await classRule(T3, { audience_parent: true, audience_student: true });
    await setCard(T3, { status: "published", published_at: new Date() });
    expect((await yearCard()).status).toBe(200);
    await classRule(T1, { audience_parent: true, audience_student: false });
    for (const res of [await termCard(T1), await termPdf(T1), await yearCard(), await yearPdf()]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("AUDIENCE_OFF");
      expectNoCard(res);
    }
    const list = await overview();
    expect(list.status).toBe(200);
    const row = (list.body.data.terms ?? []).find((t: any) => t.term === T1);
    expect(row).toBeDefined();
    expect(JSON.stringify(row)).toMatch(/AUDIENCE_OFF/);
    // The other terms stay open: the rule is per term.
    expect((await termCard(T2)).status).toBe(200);
  });

  it("with downloads off: reads on screen, gets no PDF", async () => {
    await classRule(T1, { student_download: false });
    const res = await termCard(T1);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ can_download: false, download_code: "DOWNLOAD_OFF" });
    const pdf = await termPdf(T1);
    expect(pdf.status).toBe(403);
    expect(pdf.body.code).toBe("DOWNLOAD_OFF");
    expectNoCard(pdf);
  });

  it("obeys each hold on the student", async () => {
    await setCard(T1, { view_hold: true });
    for (const res of [await termCard(T1), await termPdf(T1)]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("VIEW_HELD");
      expect(res.body.message).toBe("Access restricted: School requirements not yet met due to outstanding fees. Kindly clear the balance to access your child's results.");
      expectNoCard(res);
    }
    await setCard(T1, { view_hold: false, download_hold: true });
    expect((await termCard(T1)).body.data).toMatchObject({ can_download: false, download_code: "DOWNLOAD_HELD" });
    expect((await termPdf(T1)).body.code).toBe("DOWNLOAD_HELD");
    await setCard(T1, { download_hold: false, print_hold: true });
    expect((await termCard(T1)).status).toBe(200);
    expect((await termPdf(T1)).body.code).toBe("PRINT_HELD");
  });

  it("refuses a term the year does not have, and a year that does not exist", async () => {
    expect((await termCard(`nope-${RUN}`)).status).toBe(404);
    expect((await termCard("")).status).toBe(404);
    const res = await overview({ academic_year: `none-${RUN}` });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("UNKNOWN_YEAR");
  });
});

describe("the year card", () => {
  it("waits until every term of the year is published", async () => {
    for (const res of [await yearCard(), await yearPdf()]) {
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("YEAR_NOT_READY");
      expectNoCard(res);
    }
    await setCard(T3, { status: "published", published_at: new Date() });
    const res = await yearCard();
    expect(res.status).toBe(200);
    expect(res.body.data.academic_year).toBe(YEAR);
    expect(res.body.data.terms.map((t: any) => t.term)).toEqual([T1, T2, T3]);
    expect((await overview()).body.data.year_card).toMatchObject({ state: "open", can_download: true });
  });

  it("is closed by one term closed to parents, or one hold", async () => {
    await setCard(T3, { status: "published", published_at: new Date() });
    await classRule(T2, { audience_parent: false });
    let res = await yearCard();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("AUDIENCE_OFF");
    expectNoCard(res);
    await ReportCardScopeSetting.destroy({ where: { scope_id: CG } });
    await setCard(T2, { view_hold: true });
    res = await yearCard();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("VIEW_HELD");
    expectNoCard(res);
  });

  it("downloads only when every term may be downloaded", async () => {
    await setCard(T3, { status: "published", published_at: new Date() });
    await classRule(T2, { student_download: false });
    const res = await yearCard();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ can_download: false, download_code: "DOWNLOAD_OFF" });
    const pdf = await yearPdf();
    expect(pdf.status).toBe(403);
    expectNoCard(pdf);
  });
});

describe("the PDF", () => {
  it("is served, private and uncached, for an open card", async () => {
    const res = await termPdf(T1).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect((res.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
  }, 60_000);
});

describe("staff of the Parents page", () => {
  const staff = (path: string, query: Record<string, string | number> = {}, tok: string | null = TOK.staff) => {
    const r = request(server).get(`/api/integration/staff/report-cards${path}`).query({ student_id: CHILD, academic_year: YEAR, ...query });
    return tok ? r.set("Authorization", `Bearer ${tok}`) : r;
  };
  const years = [
    { id: 2, name: YEAR, current: true, terms: [T1, T2, T3] },
    { id: 1, name: OLD_YEAR, current: false, terms: [T1] },
  ];
  let allowed: number[] = [];
  let checks: Array<{ token: string; student: number }> = [];
  beforeAll(async () => {
    await User.create({ first_name: "Card", last_name: "Admin", email: `card-admin-${RUN}@example.test`, password: "Card-Admin-1", role: "admin", mis_user_id: ADMIN } as any);
  });
  beforeEach(() => {
    allowed = [STAFF, ADMIN];
    checks = [];
    setStaffCardCheck(async (tok, student) => {
      checks.push({ token: tok, student });
      if (misDown) throw new ParentAccessUnavailable("MIS is down");
      const who = (jwt.decode(tok) as any)?.userId;
      return allowed.includes(who) && [CHILD, SIBLING].includes(student) ? { student_id: student, years } : null;
    });
  });

  it("opens nothing for a caller MIS refuses, a parent, or a learner who is not on the page", async () => {
    expect((await staff("", {}, null)).status).toBe(401);
    for (const res of [await staff("", {}, TOK.parent), await staff("/term/pdf", { term: T1 }, TOK.parent), await staff("/year/pdf", {}, TOK.stranger), await staff("/term/pdf", { student_id: OTHER, term: T1 })]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("NOT_ALLOWED");
      expectNoCard(res);
    }
    expect((await staff("", { student_id: "abc" })).status).toBe(400);
  });

  it("asks MIS on every request, with the person's own token, and fails closed", async () => {
    expect((await staff("")).status).toBe(200);
    expect(checks).toEqual([{ token: TOK.staff, student: CHILD }]);
    allowed = [];
    expect((await staff("")).status).toBe(403);
    misDown = true;
    const res = await staff("/term/pdf", { term: T1 });
    expect(res.status).toBe(503);
    expectNoCard(res);
  });

  it("refuses an answer from MIS about another learner", async () => {
    setStaffCardCheck(async () => ({ student_id: SIBLING, years }));
    expect((await staff("")).status).toBe(403);
  });

  it("says each term's state, and whether families may open it", async () => {
    await setCard(T1, { view_hold: true });
    const d = (await staff("")).body.data;
    expect(d.academic_year).toBe(YEAR);
    expect(d.terms).toEqual([
      expect.objectContaining({ term: T1, state: "open", status: "published", families: false, families_code: "VIEW_HELD" }),
      expect.objectContaining({ term: T2, state: "open", families: true, families_code: null }),
      expect.objectContaining({ term: T3, state: "waiting", code: "NOT_PUBLISHED", status: "approved", families: false }),
    ]);
    expect(d.year_card).toMatchObject({ state: "waiting", code: "YEAR_NOT_READY" });
    expect((await staff("", { academic_year: OLD_YEAR })).body.data.terms).toHaveLength(1);
    // The current year when none is asked.
    expect((await request(server).get("/api/integration/staff/report-cards").query({ student_id: CHILD }).set("Authorization", `Bearer ${TOK.staff}`)).body.data.academic_year).toBe(YEAR);
  });

  it("gives the published card although the family's is on hold, never an unpublished one", async () => {
    await setCard(T1, { view_hold: true, print_hold: true });
    const pdf = await staff("/term/pdf", { term: T1 });
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toMatch(/application\/pdf/);
    expect(pdf.headers["cache-control"]).toBe("private, no-store");
    for (const status of ["draft", "reviewed", "approved"]) {
      await setCard(T3, { status });
      const res = await staff("/term/pdf", { term: T3 });
      expect(res.status).toBe(404);
      expectNoCard(res);
    }
    expect((await staff("/term/pdf", { term: "nope" })).status).toBe(404);
  }, 60_000);

  it("shows an admin a card that is not published yet, marked provisional while it is a draft", async () => {
    await setCard(T3, { status: "draft" });
    expect((await staff("", {}, TOK.admin)).body.data.terms[2]).toMatchObject({ state: "open", status: "draft", families: false });
    const pdf = await staff("/term/pdf", { term: T3 }, TOK.admin);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-disposition"]).toContain("PROVISIONAL");
    // The year card carries no such mark: it waits for everyone.
    expect((await staff("/year/pdf", {}, TOK.admin)).status).toBe(404);
  }, 60_000);

  it("gives the year card once every term is published", async () => {
    expect((await staff("/year/pdf")).body.code).toBe("YEAR_NOT_READY");
    await setCard(T3, { status: "published", published_at: new Date() });
    const pdf = await staff("/year/pdf");
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toMatch(/application\/pdf/);
  }, 60_000);
});
