import http from "http";
import request from "supertest";
import axios from "axios";
import { Op } from "sequelize";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import {
  ReportCardAsset,
  ReportCardBrand,
  ReportCardNotification,
  ReportCardTemplate,
  ReportCardTemplateAudit,
  ReportCardTemplateBinding,
  ReportCardTemplateVersion,
} from "../models/ReportCardTemplate.models";
import { AppSetting } from "../models/AiSettings.model";
import { clearStudioFlagCache, setStudioEnabled, STUDIO_FLAG_KEY } from "../services/reportCardTemplates/flags";
import { clearResolutionCaches } from "../services/reportCardTemplates/resolve";
import { invalidateBrand } from "../services/reportCardTemplates/brand";
import { signedAssetUrl } from "../services/reportCardTemplates/assets";
import { presetDefinition } from "../vendor/report-card-engine";
import { MIS_HEADER, RUN, cleanupUsers, jpeg, misGet, mkUser, png, webp, type MisWorld, type StudioUser } from "./reportCardStudioFixtures";

/**
 * Report Card Studio template API (docs/report-card-studio/api.md,
 * "Templates") against the isolated test DB, MIS and the file server
 * mocked: flags, permissions, create / duplicate, drafts with etags,
 * validate, publish, versions, restore, bindings, archive, resolve,
 * presets, brand kit, assets, audit and notifications.
 * Run with --runInBand (the Studio flag and bindings are per tenant).
 */

jest.setTimeout(60_000);

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn() } };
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
import fileServer from "../utils/fileServer";

const BASE = "/api/report-card-templates";
const CG = 940_000 + Math.floor(Math.random() * 9_000);
const G1 = 61_000 + Math.floor(Math.random() * 900);
const P1 = 62_000 + Math.floor(Math.random() * 900);
const world: MisWorld = {
  yearName: `RCS Year ${RUN}`,
  termName: `Term 1`,
  groups: [
    { class_group_id: CG, name: `Hillside S1 A ${RUN}`, grade_id: G1, grade_name: "S1", program_id: P1, program_name: "Ordinary" },
    { class_group_id: CG + 1, name: `Hillside S1 B ${RUN}`, grade_id: G1, grade_name: "S1", program_id: P1, program_name: "Ordinary" },
    { class_group_id: CG + 2, name: `Hillside S4 A ${RUN}`, grade_id: G1 + 1, grade_name: "S4", program_id: P1 + 1, program_name: "TVET" },
  ],
  students: {},
  assignments: [],
  subjects: [],
};

let app: ReturnType<typeof buildTestApp>;
let srv: http.Server;
let manager: StudioUser;
let manager2: StudioUser;
let approver: StudioUser;
let reviewer: StudioUser;
let staff: StudioUser;
let nobody: StudioUser;
let flagBefore: string | null = null;
let brandBefore: ReportCardBrand | null = null;

const as = (u: StudioUser | null, r: request.Test) => (u ? r.set("Authorization", `Bearer ${u.token}`) : r).set(MIS_HEADER);
const get = (path: string, u: StudioUser | null = manager) => as(u, request(srv).get(`${BASE}${path}`));
const post = (path: string, body: unknown = {}, u: StudioUser | null = manager) => as(u, request(srv).post(`${BASE}${path}`)).send(body as any);
const patch = (path: string, body: unknown, u: StudioUser | null = manager) => as(u, request(srv).patch(`${BASE}${path}`)).send(body as any);
const put = (path: string, body: unknown, u: StudioUser | null = manager) => as(u, request(srv).put(`${BASE}${path}`)).send(body as any);
const del = (path: string, u: StudioUser | null = manager) => as(u, request(srv).delete(`${BASE}${path}`));

const name = (s: string) => `${s} ${RUN}`;
const createdTemplateIds: number[] = [];
const movedAway: Array<{ scope: string; scope_id: number | null; card_kind: string; from_template_id: number }> = [];

async function create(n: string, from = "preset:normal", u: StudioUser = manager) {
  const res = await post("/", { from, name: name(n) }, u);
  if (res.status === 201) createdTemplateIds.push(res.body.id);
  return res;
}
async function bind(id: number, bindings: Array<{ scope: string; scope_id: number | null; card_kind?: string }>) {
  const res = await put(`/${id}/bindings`, { bindings });
  for (const m of res.body?.moved ?? []) if (!createdTemplateIds.includes(m.from_template_id)) movedAway.push(m);
  return res;
}
/** Create, bind and publish: a template that resolves. */
async function live(n: string, bindings: Array<{ scope: string; scope_id: number | null; card_kind?: string }>, from = "preset:normal") {
  const c = await create(n, from);
  expect(c.status).toBe(201);
  expect((await bind(c.body.id, bindings)).status).toBe(200);
  const p = await post(`/${c.body.id}/publish`, { note: "first" });
  expect(p.status).toBe(200);
  return c.body.id as number;
}

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  // Listen on 127.0.0.1 ourselves: supertest's own listen(0) binds every interface and then
  // dials 127.0.0.1, which reached other local servers on a shared port (foreign 401/404s).
  srv = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  (axios.get as jest.Mock).mockImplementation(misGet(world));
  flagBefore = (await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value ?? null;
  brandBefore = await ReportCardBrand.findByPk(1);

  manager = await mkUser("Teta", "Ineza", ["REPORT_CARD_TEMPLATES_MANAGE"]);
  manager2 = await mkUser("Amani", "Keza", ["REPORT_CARD_TEMPLATES_MANAGE"]);
  approver = await mkUser("Gisa", "Mugabo", ["REPORT_CARDS_APPROVE"]);
  reviewer = await mkUser("Kalisa", "Uwera", ["REPORT_CARDS_REVIEW"]);
  staff = await mkUser("Mutesi", "Ganza", ["REPORT_CARDS_COMMENT"]);
  nobody = await mkUser("Nshuti", "Rukundo", []);
  await setStudioEnabled(true, manager.user.id);
  clearResolutionCaches();
  invalidateBrand();
});

beforeEach(async () => {
  (axios.get as jest.Mock).mockImplementation(misGet(world));
  // The flag is per tenant DB; keep it on even if another process shares the test DB.
  if ((await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value !== "true") await setStudioEnabled(true, null);
});

afterAll(async () => {
  // Scopes the specs took from templates that existed before go back to them.
  for (const m of movedAway) {
    await ReportCardTemplateBinding.destroy({ where: { scope: m.scope, scope_id: m.scope_id ?? 0, card_kind: m.card_kind } });
    await ReportCardTemplateBinding.create({ template_id: m.from_template_id, scope: m.scope, scope_id: m.scope_id ?? 0, card_kind: m.card_kind } as any);
  }
  const ids = createdTemplateIds;
  if (ids.length) {
    await ReportCardTemplateBinding.destroy({ where: { template_id: { [Op.in]: ids } } });
    await ReportCardTemplateVersion.destroy({ where: { template_id: { [Op.in]: ids } } });
    await ReportCardTemplateAudit.destroy({ where: { template_id: { [Op.in]: ids } } });
    await ReportCardTemplate.destroy({ where: { id: { [Op.in]: ids } }, force: true });
  }
  const userIds = [manager, manager2, approver, reviewer, staff, nobody].filter(Boolean).map((u) => u.user.id);
  await ReportCardNotification.destroy({ where: { user_id: { [Op.in]: userIds } } });
  await ReportCardTemplateAudit.destroy({ where: { actor_id: { [Op.in]: userIds } } });
  await ReportCardAsset.destroy({ where: { created_by: { [Op.in]: userIds } }, force: true });
  await ReportCardBrand.destroy({ where: { id: 1 } });
  if (brandBefore) await ReportCardBrand.create(brandBefore.get({ plain: true }) as any);
  if (flagBefore == null) await AppSetting.destroy({ where: { key: STUDIO_FLAG_KEY } });
  else await AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: flagBefore, updated_at: new Date() } as any);
  clearStudioFlagCache();
  await cleanupUsers();
  await new Promise((r) => srv?.close(r));
  await sequelize.close();
});

// ─── flags + gating ──────────────────────────────────────────────────────────

describe("flags and the feature switch", () => {
  it("GET /flags answers any signed-in user with what they may do", async () => {
    const m = await get("/flags");
    expect(m.status).toBe(200);
    expect(m.body).toMatchObject({ studio_enabled: true, can_view: true, can_manage: true });
    expect(["off", "shadow", "on"]).toContain(m.body.engine_v2);
    const a = await get("/flags", approver);
    expect(a.body).toMatchObject({ can_view: true, can_manage: false });
    const n = await get("/flags", nobody);
    expect(n.status).toBe(200);
    expect(n.body).toMatchObject({ can_view: false, can_manage: false });
  });

  it("unauthenticated requests are 401", async () => {
    for (const r of [get("/flags", null), get("/", null), post("/", { from: "preset:normal", name: "x" }, null), get("/brand", null)]) {
      expect((await r).status).toBe(401);
    }
  });

  it("PUT /flags needs MANAGE, is audited, and off answers 404 FEATURE_DISABLED except flags/onboarding/verify", async () => {
    expect((await put("/flags", { studio_enabled: false }, approver)).status).toBe(403);
    expect((await put("/flags", { studio_enabled: "yes" })).status).toBe(400);
    const off = await put("/flags", { studio_enabled: false });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ studio_enabled: false, previous: true });
    try {
      for (const r of [get("/"), get("/presets"), get("/brand"), get("/assets"), post("/", { from: "preset:normal", name: name("Off") }), get("/notifications"), get("/1")]) {
        const res = await r;
        expect(res.status).toBe(404);
        expect(res.body.code).toBe("FEATURE_DISABLED");
      }
      expect((await get("/flags")).body.studio_enabled).toBe(false);
      expect((await get("/onboarding")).status).toBe(200);
      // The public verification endpoint is never gated: an unknown code is 404 NOT_FOUND, not FEATURE_DISABLED.
      const v = await request(srv).get("/api/report-card-verify/ABCD-EFGH-JKMN-PQRS");
      expect(v.body.code).not.toBe("FEATURE_DISABLED");
      // Data-entry routes are gated too.
      const d = await as(manager, request(srv).get("/api/report-cycles/1/requirements"));
      expect(d.status).toBe(404);
      expect(d.body.code).toBe("FEATURE_DISABLED");
    } finally {
      const on = await put("/flags", { studio_enabled: true });
      expect(on.body).toEqual({ studio_enabled: true, previous: false });
    }
    const rows = await ReportCardTemplateAudit.findAll({ where: { entity: "flag", actor_id: manager.user.id } });
    expect(rows.map((r) => (r.details as any).after)).toEqual(expect.arrayContaining([false, true]));
  });
});

describe("flag reads under database errors", () => {
  it("a failed read keeps the last known answer and is not cached (it used to turn the Studio off for 30 s)", async () => {
    const { studioEnabled } = await import("../services/reportCardTemplates/flags");
    clearStudioFlagCache();
    expect(await studioEnabled()).toBe(true);
    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(now + 31_000);
    const spy = jest.spyOn(AppSetting, "findByPk").mockRejectedValueOnce(new Error("Connection lost"));
    try {
      expect(await studioEnabled()).toBe(true);
      expect(spy).toHaveBeenCalledTimes(1);
      // Nothing cached from the failure: the next read asks the database again.
      expect(await studioEnabled()).toBe(true);
      expect(spy).toHaveBeenCalledTimes(2);
      // With nothing known at all, a failure answers off without caching it.
      clearStudioFlagCache();
      spy.mockRejectedValueOnce(new Error("Connection lost"));
      expect(await studioEnabled()).toBe(false);
      expect(await studioEnabled()).toBe(true);
    } finally {
      spy.mockRestore();
      clock.mockRestore();
      clearStudioFlagCache();
    }
  });
});

describe("onboarding", () => {
  const state = { version: 1, welcomed: true, tour: { status: "active", stop: 2, furthest: 3 }, updated_at: new Date().toISOString() };

  it("is null at first, round-trips, refuses bad shapes and > 1 KB, and is personal", async () => {
    expect((await get("/onboarding", staff)).body).toEqual({ onboarding: null });
    const saved = await put("/onboarding", state, staff);
    expect(saved.status).toBe(200);
    expect(saved.body.onboarding).toMatchObject({ version: 1, welcomed: true, tour: { status: "active", stop: 2, furthest: 3 } });
    expect((await get("/onboarding", staff)).body.onboarding).toMatchObject({ welcomed: true });
    expect((await get("/onboarding", nobody)).body.onboarding).toBeNull();
    const bad = await put("/onboarding", { ...state, tour: { status: "flying", stop: 1, furthest: 1 } }, staff);
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("VALIDATION");
    const big = await put("/onboarding", { ...state, pad: "x".repeat(1100) }, staff);
    expect(big.status).toBe(413);
    expect(big.body.code).toBe("TOO_LARGE");
  });
});

// ─── permissions matrix ──────────────────────────────────────────────────────

describe("permissions", () => {
  let id: number;
  beforeAll(async () => {
    id = (await create("Perm card")).body.id;
  });

  it("writes need REPORT_CARD_TEMPLATES_MANAGE (403 FORBIDDEN for approvers, staff and others)", async () => {
    for (const u of [approver, staff, nobody, reviewer]) {
      const calls = [
        post("/", { from: "preset:normal", name: name(`Nope ${u.user.id}`) }, u),
        patch(`/${id}`, { name: name("Renamed") }, u),
        patch(`/${id}/draft`, { definition: presetDefinition("normal") }, u),
        post(`/${id}/publish`, {}, u),
        put(`/${id}/bindings`, { bindings: [] }, u),
        post(`/${id}/archive`, {}, u),
        post(`/${id}/unarchive`, {}, u),
        post(`/${id}/versions/1/restore`, {}, u),
        patch("/brand", { theme: {} }, u),
        del("/assets/1", u),
        post("/assets/1/restore", {}, u),
        put("/flags", { studio_enabled: true }, u),
        get("/metrics", u),
      ];
      for (const c of calls) {
        const res = await c;
        expect(res.status).toBe(403);
        expect(res.body.code).toBe("FORBIDDEN");
      }
    }
  });

  it("REPORT_CARDS_APPROVE may read and dry run, never write", async () => {
    expect((await get("/", approver)).status).toBe(200);
    expect((await get(`/${id}`, approver)).status).toBe(200);
    expect((await get("/presets", approver)).status).toBe(200);
    expect((await get(`/${id}/versions`, approver)).status).toBe(200);
    expect((await post(`/${id}/validate`, {}, approver)).status).toBe(200);
    expect((await get("/audit", approver)).status).toBe(200);
    expect((await get("/assets", approver)).status).toBe(200);
    // No class with cards in this run's year: the dry run itself is allowed.
    const dry = await post(`/${id}/dry-run`, { year: world.yearName }, approver);
    expect(dry.status).toBe(404);
    expect(dry.body.code).toBe("NO_CLASS_DATA");
  });

  it("dry runs are rate limited to 30 an hour per person (429 RATE_LIMITED)", async () => {
    const busy = await mkUser("Uwase", "Mahoro", ["REPORT_CARDS_APPROVE"]);
    for (let i = 0; i < 30; i++) expect((await post(`/${id}/dry-run`, { year: world.yearName }, busy)).status).toBe(404);
    const res = await post(`/${id}/dry-run`, { year: world.yearName }, busy);
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("RATE_LIMITED");
  });

  it("staff (any report card permission) read the brand kit and resolve, nothing else", async () => {
    expect((await get("/brand", staff)).status).toBe(200);
    expect((await get(`/resolve?class_group_id=${CG}`, staff)).status).toBe(200);
    expect((await get(`/class-templates?class_group_ids=${CG}`, staff)).status).toBe(200);
    for (const r of [get("/", staff), get(`/${id}`, staff), get("/presets", staff), post(`/${id}/validate`, {}, staff), post(`/${id}/dry-run`, {}, staff)]) {
      const res = await r;
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("FORBIDDEN");
    }
  });

  it("people with no report card permission get 403 on staff reads", async () => {
    for (const r of [get("/brand", nobody), get(`/resolve?class_group_id=${CG}`, nobody), get("/", nobody)]) {
      expect((await r).status).toBe(403);
    }
  });
});

// ─── collection, create, duplicate, get ─────────────────────────────────────

describe("templates: create, list, get, rename", () => {
  it("GET /presets lists normal, tvet and cambridge with definitions and thumbnails", async () => {
    const res = await get("/presets");
    expect(res.status).toBe(200);
    const keys = res.body.presets.map((p: any) => p.key);
    expect(keys).toEqual(expect.arrayContaining(["normal", "tvet", "cambridge"]));
    for (const p of res.body.presets) {
      expect(p.from).toBe(`preset:${p.key}`);
      expect(p.definition.layout.blocks.length).toBeGreaterThan(0);
      expect(p.thumbnail.blocks).toEqual(expect.arrayContaining(["header", "results_table", "verification"]));
    }
  });

  it("creates from a preset (201 + ETag + audit) and refuses bad input", async () => {
    const res = await create("Hillside card");
    expect(res.status).toBe(201);
    expect(res.headers.etag).toBe(`"${res.body.etag}"`);
    expect(res.body).toMatchObject({ name: name("Hillside card"), preset_of: "normal", status: "draft", live: null, bindings: [], draft_dirty: true });
    expect(res.body.draft.name).toBe(name("Hillside card"));
    expect(res.body.draft.dataset).toBeUndefined();
    const auditRow = await ReportCardTemplateAudit.findOne({ where: { template_id: res.body.id, action: "create" } });
    expect(auditRow?.actor_id).toBe(manager.user.id);

    const taken = await post("/", { from: "preset:tvet", name: name("hillside CARD") });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe("NAME_TAKEN");
    expect((await post("/", { from: "preset:nope", name: name("X1") })).body.code).toBe("VALIDATION");
    expect((await post("/", { from: "preset:normal", name: "ab" })).body).toMatchObject({ code: "VALIDATION" });
    const missing = await post("/", { from: "template:99999999", name: name("X2") });
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("NOT_FOUND");
  });

  it("duplicates a template (its draft, renamed, same preset)", async () => {
    const src = await create("Source card", "preset:tvet");
    const dup = await create("Copy card", `template:${src.body.id}`);
    expect(dup.status).toBe(201);
    expect(dup.body.preset_of).toBe("tvet");
    expect(dup.body.draft.name).toBe(name("Copy card"));
    expect(dup.body.draft.structure).toEqual(src.body.draft.structure);
    expect(dup.body.id).not.toBe(src.body.id);
  });

  it("GET / lists templates (archived only with ?archived=1); GET /:id has draft, live and ETag", async () => {
    const res = await create("Listed card");
    const list = await get("/");
    expect(list.status).toBe(200);
    const row = list.body.templates.find((t: any) => t.id === res.body.id);
    expect(row).toMatchObject({ name: name("Listed card"), status: "draft", live: null, draft_dirty: true, draft_updated_by: manager.user.id, draft_updated_by_name: "Teta Ineza" });
    expect(row.thumbnail.blocks.length).toBeGreaterThan(0);
    const one = await get(`/${res.body.id}`);
    expect(one.status).toBe(200);
    expect(one.headers.etag).toBe(`"${one.body.etag}"`);
    expect(one.body.brand).toHaveProperty("theme");
    expect((await get("/99999999")).status).toBe(404);
  });

  it("PATCH /:id renames (NAME_TAKEN on a clash)", async () => {
    const a = await create("Rename A");
    await create("Rename B");
    const ok = await patch(`/${a.body.id}`, { name: name("Rename A2") });
    expect(ok.status).toBe(200);
    expect(ok.body.name).toBe(name("Rename A2"));
    const clash = await patch(`/${a.body.id}`, { name: name("Rename B") });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe("NAME_TAKEN");
  });
});

// ─── drafts ──────────────────────────────────────────────────────────────────

describe("PATCH /:id/draft", () => {
  let id: number;
  let etag: string;
  beforeAll(async () => {
    const c = await create("Draft card");
    id = c.body.id;
    etag = c.body.etag;
  });

  it("saves with If-Match (quotes and W/ accepted) and returns a new etag", async () => {
    const def = (await get(`/${id}`)).body.draft;
    def.layout.labels.title = "End of term report";
    const res = await patch(`/${id}/draft`, { definition: def }).set("If-Match", `W/"${etag}"`);
    expect(res.status).toBe(200);
    expect(res.body.etag).not.toBe(etag);
    expect(res.headers.etag).toBe(`"${res.body.etag}"`);
    expect(res.body).toHaveProperty("saved_at");
    expect(res.body.blockers).toBe(false);
    etag = res.body.etag;
    expect((await get(`/${id}`)).body.draft.layout.labels.title).toBe("End of term report");
  });

  it("accepts a JSON Patch", async () => {
    const res = await patch(`/${id}/draft`, { patch: [{ op: "replace", path: "/layout/labels/title", value: "Annual report" }] }).set("If-Match", etag);
    expect(res.status).toBe(200);
    etag = res.body.etag;
    expect((await get(`/${id}`)).body.draft.layout.labels.title).toBe("Annual report");
  });

  it("missing If-Match is 428 PRECONDITION_REQUIRED", async () => {
    const res = await patch(`/${id}/draft`, { patch: [{ op: "replace", path: "/layout/labels/title", value: "X" }] });
    expect(res.status).toBe(428);
    expect(res.body.code).toBe("PRECONDITION_REQUIRED");
  });

  it("a stale etag is 409 CONFLICT with the server copy and who saved it", async () => {
    const res = await patch(`/${id}/draft`, { patch: [{ op: "replace", path: "/layout/labels/title", value: "Mine" }] }, manager2).set("If-Match", "stale-etag");
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CONFLICT");
    expect(res.body.details.server).toMatchObject({ etag, updated_by: manager.user.id, updated_by_name: "Teta Ineza" });
    expect(res.body.details.server.definition.layout.labels.title).toBe("Annual report");
  });

  it("an invalid definition shape is 400 INVALID_DEFINITION with paths; nothing saved", async () => {
    const def = (await get(`/${id}`)).body.draft;
    def.structure.components[0].weight = "forty";
    def.layout.page.size = "A3";
    const res = await patch(`/${id}/draft`, { definition: def }).set("If-Match", etag);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_DEFINITION");
    const paths = res.body.details.map((d: any) => d.path);
    expect(paths).toEqual(expect.arrayContaining(["structure.components.0.weight", "layout.page.size"]));
    expect((await get(`/${id}`)).body.etag).toBe(etag);
  });

  it("blockers do not stop a draft save; they come back as issues", async () => {
    const def = (await get(`/${id}`)).body.draft;
    def.layout.blocks = def.layout.blocks.filter((b: any) => b.type !== "verification");
    const res = await patch(`/${id}/draft`, { definition: def }).set("If-Match", etag);
    expect(res.status).toBe(200);
    expect(res.body.blockers).toBe(true);
    expect(res.body.issues.map((i: any) => i.code)).toContain("V8_VERIFICATION");
    etag = res.body.etag;
  });

  it("sending both or neither of definition/patch is VALIDATION; a taken name saves nothing", async () => {
    expect((await patch(`/${id}/draft`, {}).set("If-Match", etag)).body.code).toBe("VALIDATION");
    const other = await create("Draft other");
    const clash = await patch(`/${id}/draft`, { name: other.body.name, patch: [{ op: "replace", path: "/layout/labels/title", value: "Q" }] }).set("If-Match", etag);
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe("NAME_TAKEN");
    expect((await get(`/${id}`)).body.etag).toBe(etag);
  });

  it("autosaves coalesce into one audit row per editor per 15 minutes", async () => {
    const rows = await ReportCardTemplateAudit.findAll({ where: { template_id: id, action: "draft_save", actor_id: manager.user.id } });
    expect(rows).toHaveLength(1);
    expect((rows[0].details as any).areas).toEqual(expect.arrayContaining(["layout.labels"]));
  });

  it("POST /:id/validate checks the draft or a given definition", async () => {
    const res = await post(`/${id}/validate`);
    expect(res.status).toBe(200);
    expect(res.body.blockers).toBe(true);
    expect(res.body).toHaveProperty("engine_version");
    expect(Array.isArray(res.body.suggestions)).toBe(true);
    const clean = await post(`/${id}/validate`, { definition: presetDefinition("normal") });
    expect(clean.body.blockers).toBe(false);
    const bad = await post(`/${id}/validate`, { definition: { structure: 1 } });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_DEFINITION");
  });
});

// ─── publish, versions, restore ─────────────────────────────────────────────

describe("publish, versions and restore", () => {
  let id: number;
  beforeAll(async () => {
    id = (await create("Publish card")).body.id;
  });

  it("publishing without a binding is 422 NO_BINDING", async () => {
    const res = await post(`/${id}/publish`);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("NO_BINDING");
  });

  it("blockers are 422 BLOCKERS with every issue", async () => {
    await bind(id, [{ scope: "class_group", scope_id: CG + 7, card_kind: "termly" }]);
    const detail = (await get(`/${id}`)).body;
    const def = detail.draft;
    def.layout.blocks = def.layout.blocks.filter((b: any) => b.type !== "verification" && b.type !== "title");
    const saved = await patch(`/${id}/draft`, { definition: def }).set("If-Match", detail.etag);
    const res = await post(`/${id}/publish`);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("BLOCKERS");
    const codes = res.body.details.map((i: any) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["V8_VERIFICATION", "V9_REQUIRED_BLOCK"]));
    expect(await ReportCardTemplateVersion.count({ where: { template_id: id } })).toBe(0);
    const fixed = await patch(`/${id}/draft`, { definition: presetDefinition("normal") }).set("If-Match", saved.body.etag);
    expect(fixed.status).toBe(200);
  });

  it("a note over 240 characters is refused", async () => {
    const res = await post(`/${id}/publish`, { note: "n".repeat(241) });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION");
  });

  it("publish creates v1, moves the live pointer, audits and notifies reviewers/approvers/managers", async () => {
    const res = await post(`/${id}/publish`, { note: "First term layout" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ version: 1, unchanged: false });
    expect(res.body.detail.live).toMatchObject({ version: 1, note: "First term layout", published_by: manager.user.id });
    expect(res.body.detail.status).toBe("active");
    expect(res.body.detail.draft_dirty).toBe(false);
    const t = await ReportCardTemplate.findByPk(id);
    expect(t?.current_version_id).toBe(res.body.version_id);
    expect(await ReportCardTemplateAudit.count({ where: { template_id: id, action: "publish", version: 1 } })).toBe(1);
    for (const u of [manager2, approver, reviewer]) {
      const n = await ReportCardNotification.findAll({ where: { user_id: u.user.id, kind: "template_published" } });
      expect(n.length).toBeGreaterThanOrEqual(1);
      expect(n.some((x) => x.group_key.includes(`template:${id}`))).toBe(true);
    }
    // Not the publisher, not plain staff.
    // (scoped to this template: other runs sharing the test DB may notify these users too)
    const thisTemplate = { [Op.like]: `template_published:template:${id}:%` };
    expect(await ReportCardNotification.count({ where: { user_id: manager.user.id, group_key: thisTemplate } })).toBe(0);
    expect(await ReportCardNotification.count({ where: { user_id: staff.user.id, group_key: thisTemplate } })).toBe(0);
  });

  it("publishing an identical draft is unchanged (no new version)", async () => {
    const res = await post(`/${id}/publish`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ version: 1, unchanged: true });
    expect(await ReportCardTemplateVersion.count({ where: { template_id: id } })).toBe(1);
  });

  it("a changed draft publishes v2; a second publish the same day folds into one notification per person", async () => {
    const d = (await get(`/${id}`)).body;
    const save = await patch(`/${id}/draft`, { patch: [{ op: "add", path: "/layout/labels/title", value: "Second layout" }] }).set("If-Match", d.etag);
    expect(save.status).toBe(200);
    const stale = await post(`/${id}/publish`).set("If-Match", "nope");
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("CONFLICT");
    const res = await post(`/${id}/publish`, { note: "v2" }).set("If-Match", save.body.etag);
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(2);
    expect(res.body.areas).toEqual(expect.arrayContaining(["layout.labels"]));
    const rows = await ReportCardNotification.findAll({ where: { user_id: approver.user.id, kind: "template_published" } });
    const mine = rows.filter((r) => r.group_key.includes(`template:${id}:`));
    expect(mine).toHaveLength(1);
    expect((mine[0].data as any).count).toBe(2);
  });

  it("GET /:id/versions and /:id/versions/:v", async () => {
    const list = await get(`/${id}/versions`);
    expect(list.status).toBe(200);
    expect(list.body.versions.map((v: any) => v.version)).toEqual([2, 1]);
    expect(list.body.versions[0]).toMatchObject({ live: true, note: "v2", published_by_name: "Teta Ineza" });
    expect(list.body.versions[1].live).toBe(false);
    const v1 = await get(`/${id}/versions/1`);
    expect(v1.body).toMatchObject({ version: 1, live: false });
    expect(v1.body.definition.layout.labels.title).not.toBe("Second layout");
    expect((await get(`/${id}/versions/9`)).status).toBe(404);
  });

  it("restore copies a version into the draft, never touching live; previous allows Undo", async () => {
    const before = (await get(`/${id}`)).body;
    const res = await post(`/${id}/versions/1/restore`).set("If-Match", before.etag);
    expect(res.status).toBe(200);
    expect(res.body.previous.etag).toBe(before.etag);
    expect(res.body.previous.definition.layout.labels.title).toBe("Second layout");
    expect(res.body.detail.live.version).toBe(2);
    expect(res.body.detail.draft_dirty).toBe(true);
    expect(res.body.detail.draft.layout.labels.title).toBe(res.body.detail.draft.layout.labels.title);
    const v1 = (await get(`/${id}/versions/1`)).body.definition;
    expect(res.body.detail.draft).toEqual(v1);
    expect((await ReportCardTemplate.findByPk(id))?.current_version_id).toBe(before.live.version_id);
    expect(await ReportCardTemplateAudit.count({ where: { template_id: id, action: "restore" } })).toBe(1);
    expect(await ReportCardNotification.count({ where: { user_id: manager2.user.id, group_key: { [Op.like]: `template_restored:template:${id}:%` } } })).toBe(1);
    // Undo = PATCH draft with previous.definition.
    const undo = await patch(`/${id}/draft`, { definition: res.body.previous.definition }).set("If-Match", res.body.etag);
    expect(undo.status).toBe(200);
    const stale = await post(`/${id}/versions/1/restore`).set("If-Match", "old");
    expect(stale.status).toBe(409);
  });
});

// ─── bindings ────────────────────────────────────────────────────────────────

describe("bindings", () => {
  it("replaces bindings, dedupes, validates scopes and card kinds", async () => {
    const id = (await create("Bind card")).body.id;
    const res = await bind(id, [
      { scope: "class_group", scope_id: CG + 11, card_kind: "termly" },
      { scope: "class_group", scope_id: CG + 11, card_kind: "termly" },
      { scope: "grade", scope_id: G1 + 50 },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.bindings).toHaveLength(2);
    expect(res.body.bindings.find((b: any) => b.scope === "grade").card_kind).toBe("any");
    expect(res.body.previous).toEqual([]);
    const unknown = await put(`/${id}/bindings`, { bindings: [{ scope: "district", scope_id: 1 }] });
    expect(unknown.status).toBe(422);
    expect(unknown.body.code).toBe("SCOPE_UNKNOWN");
    const noId = await put(`/${id}/bindings`, [{ scope: "grade" }]);
    expect(noId.body.code).toBe("SCOPE_UNKNOWN");
    const badKind = await put(`/${id}/bindings`, [{ scope: "grade", scope_id: 3, card_kind: "monthly" }]);
    expect(badKind.status).toBe(400);
    expect(badKind.body.code).toBe("VALIDATION");
    const audits = await ReportCardTemplateAudit.findAll({ where: { template_id: id, entity: "binding" } });
    expect(audits).toHaveLength(1);
  });

  it("a scope bound to another template moves (one template per scope + kind) and both change together", async () => {
    const a = (await create("Bind A")).body.id;
    const b = (await create("Bind B")).body.id;
    await bind(a, [{ scope: "program", scope_id: P1 + 77, card_kind: "termly" }, { scope: "class_group", scope_id: CG + 21, card_kind: "any" }]);
    const res = await bind(b, [{ scope: "program", scope_id: P1 + 77, card_kind: "termly" }]);
    expect(res.status).toBe(200);
    expect(res.body.moved).toEqual([{ scope: "program", scope_id: P1 + 77, card_kind: "termly", from_template_id: a, from_name: name("Bind A") }]);
    const aRows = await ReportCardTemplateBinding.findAll({ where: { template_id: a } });
    expect(aRows.map((r) => r.scope)).toEqual(["class_group"]);
    expect(await ReportCardTemplateBinding.count({ where: { scope: "program", scope_id: P1 + 77, card_kind: "termly" } })).toBe(1);
    // Same scope, other kind: no move.
    const c = (await create("Bind C")).body.id;
    const other = await bind(c, [{ scope: "program", scope_id: P1 + 77, card_kind: "annual" }]);
    expect(other.body.moved).toEqual([]);
    // Reviewers and commenters hear about it.
    expect(await ReportCardNotification.count({ where: { user_id: reviewer.user.id, kind: "binding_moved" } })).toBeGreaterThanOrEqual(1);
    expect(await ReportCardNotification.count({ where: { user_id: staff.user.id, kind: "binding_moved" } })).toBeGreaterThanOrEqual(1);
  });

  it("a list with one bad binding moves nothing: the other template keeps its scope", async () => {
    const a = (await create("Bind TX A")).body.id;
    const b = (await create("Bind TX B")).body.id;
    await bind(a, [{ scope: "class_group", scope_id: CG + 31, card_kind: "termly" }]);
    // An id past the INT column (was a 500 INTERNAL from the database).
    const res = await put(`/${b}/bindings`, [{ scope: "class_group", scope_id: CG + 31, card_kind: "termly" }, { scope: "grade", scope_id: 99999999999, card_kind: "termly" }]);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("SCOPE_UNKNOWN");
    expect(res.body.details[0].path).toBe("bindings[1].scope_id");
    expect(await ReportCardTemplateBinding.count({ where: { template_id: a, scope: "class_group", scope_id: CG + 31 } })).toBe(1);
    expect(await ReportCardTemplateBinding.count({ where: { template_id: b } })).toBe(0);
  });

  it("archived templates cannot be bound (409 ARCHIVED)", async () => {
    const id = (await create("Bind archived")).body.id;
    expect((await post(`/${id}/archive`)).status).toBe(200);
    const res = await bind(id, [{ scope: "class_group", scope_id: CG + 41, card_kind: "any" }]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("ARCHIVED");
  });
});

// ─── archive ────────────────────────────────────────────────────────────────

describe("archive and unarchive", () => {
  it("archive removes bindings (returned for Undo), hides from the list, refuses drafts/publish; unarchive restores", async () => {
    const id = await live("Archive card", [{ scope: "class_group", scope_id: CG + 51, card_kind: "termly" }]);
    const res = await post(`/${id}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("archived");
    expect(res.body.removed_bindings).toEqual([expect.objectContaining({ scope: "class_group", scope_id: CG + 51, card_kind: "termly" })]);
    expect(await ReportCardTemplateBinding.count({ where: { template_id: id } })).toBe(0);
    expect((await get("/")).body.templates.some((t: any) => t.id === id)).toBe(false);
    expect((await get("/?archived=1")).body.templates.some((t: any) => t.id === id)).toBe(true);
    const d = (await get(`/${id}`)).body;
    const draft = await patch(`/${id}/draft`, { definition: d.draft }).set("If-Match", d.etag);
    expect(draft.status).toBe(409);
    expect(draft.body.code).toBe("ARCHIVED");
    expect((await post(`/${id}/publish`)).body.code).toBe("ARCHIVED");
    expect(await ReportCardNotification.count({ where: { user_id: manager2.user.id, kind: "template_archived" } })).toBeGreaterThanOrEqual(1);

    const back = await post(`/${id}/unarchive`, { bindings: res.body.removed_bindings });
    expect(back.status).toBe(200);
    expect(back.body.status).toBe("active");
    expect(back.body.bindings).toEqual([expect.objectContaining({ scope: "class_group", scope_id: CG + 51, card_kind: "termly" })]);
    const actions = (await ReportCardTemplateAudit.findAll({ where: { template_id: id } })).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["create", "replace", "publish", "archive", "unarchive"]));
  });

  it("a template used by an open cycle cannot be archived (409 IN_USE_BY_OPEN_CYCLE)", async () => {
    const { ReportCard } = await import("../models/ReportCard.model");
    const id = await live("Archive busy", [{ scope: "class_group", scope_id: CG + 61, card_kind: "termly" }]);
    const card = await ReportCard.create({ student_id: 7_999_001, term: "Term 1", academic_year: world.yearName, status: "draft", class_group_id: CG + 61, class_name: "Busy class" } as any);
    try {
      const res = await post(`/${id}/archive`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("IN_USE_BY_OPEN_CYCLE");
      expect(res.body.details.cycles[0]).toMatchObject({ class_group_id: CG + 61, term: "Term 1" });
    } finally {
      await card.destroy();
    }
  });
});

// ─── resolve ────────────────────────────────────────────────────────────────

describe("resolve", () => {
  let tenantT: number;
  let programT: number;
  let gradeT: number;
  let classAnnualT: number;
  beforeAll(async () => {
    clearResolutionCaches();
    tenantT = await live("Resolve school", [{ scope: "tenant", scope_id: null, card_kind: "any" }]);
    programT = await live("Resolve programme", [{ scope: "program", scope_id: P1, card_kind: "termly" }]);
    gradeT = await live("Resolve grade", [{ scope: "grade", scope_id: G1, card_kind: "any" }]);
    classAnnualT = await live("Resolve class annual", [{ scope: "class_group", scope_id: CG, card_kind: "annual" }]);
  });
  afterAll(async () => {
    // Free the school-wide scope again.
    await ReportCardTemplateBinding.destroy({ where: { template_id: tenantT } });
    clearResolutionCaches();
  });

  const resolve = async (q: string) => {
    const res = await get(`/resolve?${q}`, staff);
    expect(res.status).toBe(200);
    return res.body;
  };

  it("class group > grade > programme > school; the card's own kind wins over any", async () => {
    const termly = await resolve(`class_group_id=${CG}`);
    expect(termly.placement).toEqual({ class_group_id: CG, grade_id: G1, program_id: P1 });
    expect(termly.template.template_id).toBe(gradeT);
    expect(termly.template.binding).toMatchObject({ scope: "grade", card_kind: "any" });
    expect(termly.legacy).toBe(false);
    expect(termly.card_kind).toBe("termly");
    const annual = await resolve(`class_group_id=${CG}&card_kind=annual`);
    expect(annual.template.template_id).toBe(classAnnualT);
    expect((await resolve(`class_group_id=${CG + 1}`)).template.template_id).toBe(gradeT);
    // CG+2: own grade/programme have nothing -> the school.
    expect((await resolve(`class_group_id=${CG + 2}`)).template.template_id).toBe(tenantT);
  });

  it("programme applies when the grade has nothing", async () => {
    await ReportCardTemplateBinding.destroy({ where: { template_id: gradeT } });
    clearResolutionCaches();
    expect((await resolve(`class_group_id=${CG + 1}`)).template.template_id).toBe(programT);
    // annual card of CG+1: programme binding is termly only -> the school's "any".
    expect((await resolve(`class_group_id=${CG + 1}&card_kind=annual`)).template.template_id).toBe(tenantT);
  });

  it("archived and unpublished templates are ignored", async () => {
    const draftOnly = (await create("Resolve unpublished")).body.id;
    await bind(draftOnly, [{ scope: "class_group", scope_id: CG + 1, card_kind: "termly" }]);
    clearResolutionCaches();
    expect((await resolve(`class_group_id=${CG + 1}`)).template.template_id).toBe(programT);
    await post(`/${programT}/archive`);
    expect((await resolve(`class_group_id=${CG + 1}`)).template.template_id).toBe(tenantT);
  });

  it("resolves by student_id through the learner's card; unknown learner 404; bad id 400", async () => {
    const { ReportCard } = await import("../models/ReportCard.model");
    const card = await ReportCard.create({ student_id: 7_999_002, term: "Term 1", academic_year: world.yearName, status: "published", class_group_id: CG, class_name: "x" } as any);
    try {
      const body = await resolve(`student_id=7999002&term=Term%201&year=${encodeURIComponent(world.yearName)}&card_kind=annual`);
      expect(body.template.template_id).toBe(classAnnualT);
    } finally {
      await card.destroy();
    }
    expect((await get("/resolve?student_id=7999003", staff)).status).toBe(404);
    expect((await get("/resolve?class_group_id=-4", staff)).status).toBe(400);
  });

  it("GET /class-templates and /coverage report what each class uses", async () => {
    const ct = await get(`/class-templates?class_group_ids=${CG},${CG + 2}`, staff);
    expect(ct.status).toBe(200);
    const first = ct.body.classes.find((c: any) => c.class_group_id === CG);
    expect(first.annual).toMatchObject({ template_id: classAnnualT, card_kind: "annual", legacy: false });
    const cov = await get("/coverage", approver);
    expect(cov.status).toBe(200);
    const row = cov.body.class_groups.find((c: any) => c.class_group_id === CG + 2);
    expect(row.template_id).toBe(tenantT);
  });
});

// ─── brand ──────────────────────────────────────────────────────────────────

describe("brand kit", () => {
  it("GET has an etag once saved; PATCH needs If-Match, refuses stale etags and invalid themes, merges", async () => {
    await ReportCardBrand.destroy({ where: { id: 1 } });
    invalidateBrand();
    const first = await get("/brand", staff);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ theme: {}, etag: null });
    const created = await patch("/brand", { theme: { accent: "#1D4ED8", ink: "#111827" } });
    expect(created.status).toBe(200);
    expect(created.body.changed).toEqual(expect.arrayContaining(["accent", "ink"]));
    expect(created.headers.etag).toBe(`"${created.body.etag}"`);
    const noMatch = await patch("/brand", { theme: { accent: "#1E40AF" } });
    expect(noMatch.status).toBe(428);
    expect(noMatch.body.code).toBe("PRECONDITION_REQUIRED");
    const stale = await patch("/brand", { theme: { accent: "#1E40AF" } }, manager2).set("If-Match", "stale");
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("CONFLICT");
    expect(stale.body.details.server).toMatchObject({ etag: created.body.etag, theme: { accent: "#1D4ED8" } });
    const invalid = await patch("/brand", { theme: { accent: "blue-ish" } }).set("If-Match", created.body.etag);
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe("INVALID_THEME");
    const merged = await patch("/brand", { theme: { accent: "#1E40AF" }, merge: true }).set("If-Match", created.body.etag);
    expect(merged.status).toBe(200);
    expect(merged.body.theme).toMatchObject({ accent: "#1E40AF", ink: "#111827" });
    expect(merged.body.previous).toMatchObject({ accent: "#1D4ED8" });
    const got = await get("/brand", staff);
    expect(got.headers.etag).toBe(`"${merged.body.etag}"`);
    expect(await ReportCardTemplateAudit.count({ where: { entity: "brand", actor_id: manager.user.id } })).toBeGreaterThanOrEqual(2);
  });
});

// ─── the card logo (settings page) ──────────────────────────────────────────

describe("card logo (/report-cards/card-logo)", () => {
  const URL = "/api/report-cards/card-logo";
  const read = (u: StudioUser = manager) => as(u, request(srv).get(URL));
  const save = (fields: Record<string, string>, file?: Buffer, u: StudioUser = manager) => {
    let r = as(u, request(srv).put(URL));
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return file ? r.attach("file", file, "logo.png") : r;
  };

  it("saves the image and its size in the brand kit, guarded by the etag", async () => {
    await ReportCardBrand.destroy({ where: { id: 1 } });
    invalidateBrand();
    const first = await read();
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ source: "builtin", url: null, logo_height: 64, logo_max_width: 200, etag: null, can_edit: true });

    const saved = await save({ logo_height: "96", logo_max_width: "300" }, png(4242, 40, 20));
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({ source: "card", logo_height: 96, logo_max_width: 300 });
    expect(saved.body.data.url).toMatch(/^\/api\/report-card-templates\/assets\/\d+\?/);
    expect((await request(srv).get(saved.body.data.url)).status).toBe(200);
    // The Studio reads the very same logo.
    expect((await get("/brand")).body.theme).toMatchObject({ logo: expect.stringMatching(/^asset:\d+$/), logo_height: 96, logo_max_width: 300 });

    expect((await save({ logo_height: "80" })).status).toBe(428);
    expect((await save({ logo_height: "80", etag: "stale" })).status).toBe(409);
    // The size alone keeps the image.
    const sized = await save({ logo_height: "128", logo_max_width: "400", etag: saved.body.data.etag });
    expect(sized.status).toBe(200);
    expect(sized.body.data).toMatchObject({ source: "card", logo_height: 128, logo_max_width: 400 });
  });

  it("refuses sizes out of range, files that are not images and empty saves", async () => {
    expect((await save({ logo_height: "9999" })).status).toBe(400);
    expect((await save({})).status).toBe(400);
    const { etag } = (await read()).body.data;
    expect((await save({ etag }, Buffer.from("not an image"))).status).toBeGreaterThanOrEqual(400);
    expect((await read()).body.data).toMatchObject({ source: "card", etag });
  });

  it("is read by approvers, changed only by template managers", async () => {
    const seen = await read(approver);
    expect(seen.status).toBe(200);
    expect(seen.body.data.can_edit).toBe(false);
    expect((await save({ logo_height: "80" }, undefined, approver)).status).toBe(403);
    expect((await read(nobody)).status).toBe(403);
  });
});

// ─── assets ─────────────────────────────────────────────────────────────────

describe("assets", () => {
  const upload = (buf: Buffer, kind = "logo", filename = "logo.png", u: StudioUser = manager, role?: string) => {
    let r = as(u, request(srv).post(`${BASE}/assets`)).field("kind", kind);
    if (role) r = r.field("role", role);
    return r.attach("file", buf, filename);
  };

  it("accepts PNG, JPEG and WebP sniffed from the bytes (201 + signed URL + audit)", async () => {
    const p = await upload(png(101, 4, 3));
    expect(p.status).toBe(201);
    expect(p.body.deduped).toBe(false);
    expect(p.body.asset).toMatchObject({ kind: "logo", mime: "image/png", width: 4, height: 3, deleted: false });
    expect(p.body.asset.url).toMatch(/^\/api\/report-card-templates\/assets\/\d+\?tid=\d+&exp=\d+&sig=/);
    const j = await upload(jpeg(20, 10), "stamp", "stamp.png");
    expect(j.status).toBe(201);
    expect(j.body.asset).toMatchObject({ mime: "image/jpeg", width: 20, height: 10 });
    const w = await upload(webp(30, 12), "signature", "sig.webp", manager, "head_teacher");
    expect(w.status).toBe(201);
    expect(w.body.asset).toMatchObject({ mime: "image/webp", width: 30, height: 12, role: "head_teacher" });
    expect(await ReportCardTemplateAudit.count({ where: { entity: "asset", action: "upload", entity_id: p.body.asset.id } })).toBe(1);
  });

  it("refuses bytes that are not an image whatever the extension (415 UNSUPPORTED_TYPE)", async () => {
    const res = await upload(Buffer.from("%PDF-1.7 not an image at all"), "logo", "evil.png");
    expect(res.status).toBe(415);
    expect(res.body.code).toBe("UNSUPPORTED_TYPE");
    const gif = await upload(Buffer.from("GIF89a\x01\x00\x01\x00"), "logo", "a.png");
    expect(gif.body.code).toBe("UNSUPPORTED_TYPE");
  });

  it("refuses files over 2 MB and images over 4096 px (413 TOO_LARGE)", async () => {
    const big = Buffer.concat([png(5), Buffer.alloc(2 * 1024 * 1024 + 10, 1)]);
    const res = await upload(big);
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("TOO_LARGE");
    const wide = await upload(jpeg(5000, 10));
    expect(wide.status).toBe(413);
    expect(wide.body.code).toBe("TOO_LARGE");
  });

  it.each([
    ["script", `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`, "script"],
    ["on* handler", `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="1" height="1"/></svg>`, "event handler"],
    ["foreignObject", `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>`, "foreignObject"],
    ["external href", `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.test/x.png"/></svg>`, "external link"],
    ["entity", `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"></svg>`, "entity"],
    ["external url()", `<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.test/a)"/></svg>`, "external url()"],
  ])("refuses an SVG with %s (422 UNSAFE_SVG)", async (_label, svg, reason) => {
    const res = await upload(Buffer.from(svg), "logo", "logo.svg");
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("UNSAFE_SVG");
    expect(res.body.details.reasons).toContain(reason);
  });

  it("accepts a clean SVG", async () => {
    const res = await upload(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20"><rect width="40" height="20" fill="#1D4ED8"/></svg>`), "accreditation_logo", "acc.svg");
    expect(res.status).toBe(201);
    expect(res.body.asset).toMatchObject({ mime: "image/svg+xml", width: 40, height: 20 });
  });

  it("dedupes the same image by sha256 (200 deduped: true, one stored file)", async () => {
    const buf = png(202, 2, 2);
    const a = await upload(buf);
    const uploads = (fileServer.uploadFile as jest.Mock).mock.calls.length;
    const b = await upload(buf);
    expect(b.status).toBe(200);
    expect(b.body).toMatchObject({ deduped: true, asset: { id: a.body.asset.id } });
    // Same bytes as another kind: a new record, the same stored file.
    const c = await upload(buf, "stamp");
    expect(c.status).toBe(201);
    expect((fileServer.uploadFile as jest.Mock).mock.calls.length).toBe(uploads);
  });

  it("serves bytes by signed URL without a session (nosniff), refuses edited / expired / other-tenant signatures", async () => {
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle r="4" cx="4" cy="4"/></svg>`);
    const up = await upload(svg, "logo", "c.svg");
    const url: string = up.body.asset.url;
    const ok = await request(srv).get(url);
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toContain("image/svg+xml");
    expect(ok.headers["x-content-type-options"]).toBe("nosniff");
    expect(ok.headers["content-security-policy"]).toContain("sandbox");
    expect(Buffer.from(ok.body).toString("utf8")).toContain("<circle");
    const edited = url.replace(/sig=([^&]+)/, (_m, s) => `sig=${s.slice(0, -2)}xx`);
    expect((await request(srv).get(edited)).status).toBe(403);
    const expired = url.replace(/exp=\d+/, "exp=1000");
    expect((await request(srv).get(expired)).status).toBe(403);
    // A tid of another school must not verify against this school's asset.
    const otherTenant = url.replace(/tid=\d+/, "tid=2");
    // (an unknown school is refused by the tenant gate; a real second school is covered in the tenancy spec)
    expect([401, 403, 404, 503]).toContain((await request(srv).get(otherTenant)).status);
    // Signed in (no signature): staff yes, others no.
    const id = up.body.asset.id;
    expect((await as(staff, request(srv).get(`${BASE}/assets/${id}`))).status).toBe(200);
    expect((await as(nobody, request(srv).get(`${BASE}/assets/${id}`))).status).toBe(403);
    expect((await request(srv).get(`${BASE}/assets/${id}`)).status).toBe(401);
    expect(signedAssetUrl(id)).toContain(`/assets/${id}?`);
  });

  it("GET /assets lists by kind", async () => {
    const res = await get("/assets?kind=stamp", approver);
    expect(res.status).toBe(200);
    expect(res.body.assets.length).toBeGreaterThan(0);
    expect(res.body.assets.every((a: any) => a.kind === "stamp")).toBe(true);
  });

  it("delete is refused while the brand kit or a live version uses it (409 ASSET_IN_USE); restore undoes a delete", async () => {
    // Uploads are limited to 20 an hour per person: this test uploads as the second manager.
    const logo = await upload(png(303, 3, 3), "logo", "logo.png", manager2);
    const logoRef = logo.body.asset.ref;
    const stamp = await upload(png(304, 3, 3), "stamp", "stamp.png", manager2);
    // In the brand kit.
    invalidateBrand();
    const brand = await get("/brand");
    const saved = await patch("/brand", { theme: { logo: logoRef }, merge: true }).set("If-Match", brand.body.etag ?? "");
    expect(saved.status).toBe(200);
    expect(saved.body.assets[logoRef]).toMatch(/sig=/);
    const inBrand = await del(`/assets/${logo.body.asset.id}`);
    expect(inBrand.status).toBe(409);
    expect(inBrand.body.code).toBe("ASSET_IN_USE");
    expect(inBrand.body.details.used_by).toContain("brand kit");
    // Brand image changes notify the other managers.
    expect(await ReportCardNotification.count({ where: { user_id: manager2.user.id, kind: "asset_changed" } })).toBeGreaterThanOrEqual(1);

    // In a live version.
    const c = await create("Asset card");
    const def = c.body.draft;
    def.layout.theme = { ...(def.layout.theme ?? {}), stamp: stamp.body.asset.ref };
    const d = await patch(`/${c.body.id}/draft`, { definition: def }).set("If-Match", c.body.etag);
    expect(d.status).toBe(200);
    await bind(c.body.id, [{ scope: "class_group", scope_id: CG + 81, card_kind: "termly" }]);
    expect((await post(`/${c.body.id}/publish`)).status).toBe(200);
    const inVersion = await del(`/assets/${stamp.body.asset.id}`);
    expect(inVersion.status).toBe(409);
    expect(inVersion.body.details.used_by).toEqual([`${name("Asset card")} v1`]);

    // Unused: deleted, restorable.
    const free = await upload(png(305, 3, 3), "stamp", "stamp.png", manager2);
    const gone = await del(`/assets/${free.body.asset.id}`);
    expect(gone.status).toBe(200);
    expect(gone.body).toEqual({ id: free.body.asset.id, deleted: true });
    expect((await del(`/assets/${free.body.asset.id}`)).status).toBe(404);
    const back = await post(`/assets/${free.body.asset.id}/restore`);
    expect(back.status).toBe(200);
    expect(back.body.asset.deleted).toBe(false);
    const actions = (await ReportCardTemplateAudit.findAll({ where: { entity: "asset", entity_id: free.body.asset.id } })).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["upload", "delete", "restore"]));
  });

  it("uploads are rate limited to 20 an hour per person (429 RATE_LIMITED)", async () => {
    const busy = await mkUser("Ishimwe", "Byiza", ["REPORT_CARD_TEMPLATES_MANAGE"]);
    for (let i = 0; i < 20; i++) expect((await upload(Buffer.from(`not an image ${i}`), "logo", "x.png", busy)).status).toBe(415);
    const res = await upload(png(306), "logo", "x.png", busy);
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("RATE_LIMITED");
    // Someone else is not affected.
    expect((await upload(png(307), "logo", "x.png", manager2)).status).toBe(201);
  });

  it("a draft referencing a missing asset is blocked at publish (V16)", async () => {
    const c = await create("Missing asset card");
    const def = c.body.draft;
    def.layout.theme = { ...(def.layout.theme ?? {}), logo: "asset:99999999" };
    const d = await patch(`/${c.body.id}/draft`, { definition: def }).set("If-Match", c.body.etag);
    expect(d.status).toBe(200);
    await bind(c.body.id, [{ scope: "class_group", scope_id: CG + 82, card_kind: "termly" }]);
    const p = await post(`/${c.body.id}/publish`);
    expect(p.status).toBe(422);
    expect(p.body.code).toBe("BLOCKERS");
    expect(p.body.details.some((i: any) => /^V16/.test(i.code))).toBe(true);
  });

  it("data-URL images are never stored as a theme image (V16)", async () => {
    invalidateBrand();
    const brand = await get("/brand");
    const res = await patch("/brand", { theme: { logo: "data:image/png;base64,iVBORw0KGgo=" }, merge: true }).set("If-Match", brand.body.etag ?? "");
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("INVALID_THEME");
  });
});

// ─── audit + notifications endpoints ────────────────────────────────────────

describe("audit and notifications endpoints", () => {
  it("GET /audit filters by template and entity, newest first, limit capped", async () => {
    const id = createdTemplateIds[0];
    const res = await get(`/audit?template_id=${id}`, approver);
    expect(res.status).toBe(200);
    expect(res.body.entries.length).toBeGreaterThan(0);
    expect(res.body.entries.every((e: any) => e.template_id === id)).toBe(true);
    const ids = res.body.entries.map((e: any) => e.id);
    expect([...ids].sort((a: number, b: number) => b - a)).toEqual(ids);
    const brand = await get("/audit?entity=brand&limit=1", approver);
    expect(brand.body.entries).toHaveLength(1);
    expect(brand.body.entries[0].entity).toBe("brand");
  });

  it("GET /notifications lists the caller's unread notices; POST /notifications/read marks them", async () => {
    const list = await get("/notifications", approver);
    expect(list.status).toBe(200);
    expect(list.body.notifications.length).toBeGreaterThan(0);
    expect(list.body.notifications.every((n: any) => n.read_at === null)).toBe(true);
    const first = list.body.notifications[0].id;
    // Someone else's ids are not touched.
    expect((await post("/notifications/read", { ids: [first] }, manager2)).body.updated).toBe(0);
    expect((await post("/notifications/read", { ids: [first] }, approver)).body.updated).toBe(1);
    const after = await get("/notifications", approver);
    expect({ status: after.status, body: after.body }).toMatchObject({ status: 200 });
    expect(after.body.notifications.some((n: any) => n.id === first)).toBe(false);
    expect((await get("/notifications?all=1", approver)).body.notifications.some((n: any) => n.id === first)).toBe(true);
    const all = await post("/notifications/read", { ids: "all" }, approver);
    expect(all.body.updated).toBe(list.body.notifications.length - 1);
    expect((await post("/notifications/read", { ids: "some" }, approver)).status).toBe(400);
  });

  it("GET /metrics (MANAGE) counts publishes and dry runs per tenant", async () => {
    const res = await get("/metrics");
    expect(res.status).toBe(200);
    expect(res.body.counters.publish).toBeGreaterThan(0);
    expect((await post("/events", { events: [{ name: "tour.start" }] }, staff)).status).toBe(204);
    expect((await get("/metrics")).body.counters["client.tour.start"]).toBeGreaterThanOrEqual(1);
  });
});
