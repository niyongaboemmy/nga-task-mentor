import http from "http";
import request from "supertest";
import axios from "axios";
import { Op } from "sequelize";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import {
  ReportCardAsset,
  ReportCardLibraryItem,
  ReportCardTemplate,
  ReportCardTemplateAudit,
  ReportCardTemplateVersion,
} from "../models/ReportCardTemplate.models";
import { AppSetting } from "../models/AiSettings.model";
import { clearStudioFlagCache, setStudioEnabled, STUDIO_FLAG_KEY } from "../services/reportCardTemplates/flags";
import { canManageLibrary, clearLibraryCache, listLibrary, publishToLibrary, stripAssets } from "../services/reportCardTemplates/library";
import { definitionSha } from "../services/reportCardTemplates/definition";
import { resetAiPolicyCache, setAiPolicyForTests } from "../services/aiPolicy";
import { geminiProvider } from "../services/aiProviders/geminiProvider";
import { openaiProvider } from "../services/aiProviders/openaiProvider";
import { AI_POLICY_DEFAULT, type AiPolicy } from "../vendor/nga-access";
import { primaryTenantCtx, runWithTenant, type TenantCtx } from "../vendor/nga-tenancy";
import { BLANK_KEY, PRESET_KEYS, blankDefinition, presetDefinition, validate } from "../vendor/report-card-engine";
import { MIS_HEADER, RUN, cleanupUsers, jpeg, misGet, mkUser, png, webp, type MisWorld, type StudioUser } from "./reportCardStudioFixtures";

/**
 * Report Card Studio starting library, blank cards and reference examples
 * (docs/report-card-studio/api.md, "Starting cards") against the isolated
 * test DB; MIS, the file server and the AI providers mocked (no network).
 * Run with --runInBand (the Studio flag is per tenant).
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

const BASE = "/api/report-card-templates";
const world: MisWorld = { yearName: `RCS Lib ${RUN}`, termName: "Term 1", groups: [], students: {}, assignments: [], subjects: [] };
const ON: AiPolicy = { ...AI_POLICY_DEFAULT, v: 31, enabled: true };
const OFF: AiPolicy = { ...AI_POLICY_DEFAULT, v: 32, enabled: false };
// Every key that turns on a provider reading images (from .env too): no test may reach a real AI.
const AI_ENV = ["GEMINI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "GLM_API_KEY", "GROQ_API_KEY", "DEEPSEEK_API_KEY", "PDFTOPPM_PATH"] as const;
const envBefore: Record<string, string | undefined> = {};

let app: ReturnType<typeof buildTestApp>;
let srv: http.Server;
let librarian: StudioUser;
let manager: StudioUser;
let approver: StudioUser;
let flagBefore: string | null = null;
const templateIds: number[] = [];
const assetIds: number[] = [];

const as = (u: StudioUser, r: request.Test) => r.set("Authorization", `Bearer ${u.token}`).set(MIS_HEADER);
const get = (path: string, u: StudioUser = librarian) => as(u, request(srv).get(`${BASE}${path}`));
const post = (path: string, body: unknown = {}, u: StudioUser = librarian) => as(u, request(srv).post(`${BASE}${path}`)).send(body as any);
const patch = (path: string, body: unknown, u: StudioUser = librarian) => as(u, request(srv).patch(`${BASE}${path}`)).send(body as any);
const del = (path: string, u: StudioUser = librarian) => as(u, request(srv).delete(`${BASE}${path}`));
const name = (s: string) => `${s} ${RUN}`;

async function create(n: string, from = "preset:normal", u: StudioUser = librarian) {
  const res = await post("/", { from, name: name(n) }, u);
  if (res.status === 201) templateIds.push(res.body.id);
  return res;
}

/** A template with a live version whose theme references two tenant-local images. */
async function liveWithImages(n: string): Promise<{ id: number; logo: number; sig: number }> {
  const c = await create(n, "preset:tvet");
  expect(c.status).toBe(201);
  const mk = async (kind: string, role: string | null) =>
    (await ReportCardAsset.create({ kind, role, file_key: `spec/${RUN}/${kind}`, mime: "image/png", bytes: 1, sha256: `${RUN}${kind}`.padEnd(64, "0"), created_by: librarian.user.id } as any)).id;
  const logo = await mk("logo", null);
  const sig = await mk("signature", "headmaster");
  assetIds.push(logo, sig);
  const def = JSON.parse(JSON.stringify(c.body.draft));
  def.layout.theme = { accent: "#1d4ed8", logo: `asset:${logo}`, signatures: { headmaster: `asset:${sig}` }, watermark: "Hillside" };
  const v = await ReportCardTemplateVersion.create({
    template_id: c.body.id,
    version: 1,
    definition: def,
    definition_sha256: definitionSha(def),
    engine_version: "spec",
    note: null,
    published_by: librarian.user.id,
    published_at: new Date(),
  } as any);
  await ReportCardTemplate.update({ current_version_id: v.id, status: "active" }, { where: { id: c.body.id } });
  return { id: c.body.id, logo, sig };
}

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  for (const k of AI_ENV) envBefore[k] = process.env[k];
  await ensureModelsRegistered();
  app = buildTestApp();
  srv = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  flagBefore = (await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value ?? null;
  librarian = await mkUser("Teta", "Ineza", ["REPORT_CARD_TEMPLATES_MANAGE", "REPORT_CARD_LIBRARY_MANAGE", "AI_USE"]);
  manager = await mkUser("Amani", "Keza", ["REPORT_CARD_TEMPLATES_MANAGE", "AI_USE"]);
  approver = await mkUser("Gisa", "Mugabo", ["REPORT_CARDS_APPROVE"]);
  await setStudioEnabled(true, librarian.user.id);
});

beforeEach(async () => {
  (axios.get as jest.Mock).mockImplementation(misGet(world));
  setAiPolicyForTests(ON);
  for (const k of AI_ENV) delete process.env[k];
  clearLibraryCache();
  if ((await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value !== "true") await setStudioEnabled(true, null);
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  for (const k of AI_ENV) {
    if (envBefore[k] === undefined) delete process.env[k];
    else process.env[k] = envBefore[k];
  }
  resetAiPolicyCache();
  if (templateIds.length) {
    await ReportCardLibraryItem.destroy({ where: { source_template_id: { [Op.in]: templateIds } }, force: true });
    await ReportCardTemplateVersion.destroy({ where: { template_id: { [Op.in]: templateIds } } });
    await ReportCardTemplateAudit.destroy({ where: { template_id: { [Op.in]: templateIds } } });
    await ReportCardAsset.destroy({ where: { kind: "reference", role: { [Op.in]: templateIds.map((id) => `template:${id}`) } }, force: true });
    await ReportCardTemplate.destroy({ where: { id: { [Op.in]: templateIds } }, force: true });
  }
  const userIds = [librarian, manager, approver].filter(Boolean).map((u) => u.user.id);
  await ReportCardLibraryItem.destroy({ where: { created_by: { [Op.in]: userIds } }, force: true });
  await ReportCardTemplateAudit.destroy({ where: { actor_id: { [Op.in]: userIds } } });
  await ReportCardAsset.destroy({ where: { [Op.or]: [{ id: { [Op.in]: assetIds.length ? assetIds : [0] } }, { created_by: { [Op.in]: userIds } }] }, force: true });
  if (flagBefore == null) await AppSetting.destroy({ where: { key: STUDIO_FLAG_KEY } });
  else await AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: flagBefore, updated_at: new Date() } as any);
  clearStudioFlagCache();
  await cleanupUsers();
  await new Promise((r) => srv?.close(r));
  await sequelize.close();
});

// ─── engine ──────────────────────────────────────────────────────────────────

describe("blank card (engine)", () => {
  it("blankDefinition is a minimal valid card and PRESET_KEYS stay the three presets", () => {
    const def = blankDefinition();
    expect(validate(def).filter((i) => i.severity === "blocker")).toEqual([]);
    expect(BLANK_KEY).toBe("blank");
    expect(PRESET_KEYS).toEqual(["normal", "tvet", "cambridge"]);
    expect(def.layout.blocks.map((b) => b.type)).toEqual(["header", "title", "identity", "results_table", "verification", "footer_contacts"]);
    expect(def.layout.blocks[0]).toMatchObject({ variant: "crest_contacts_accreditation", accreditation: false });
    expect(def.structure.components).toEqual([{ code: "TOT", label: "Total", weight: 100, reads: ["CW", "HW", "MD", "EOT", "FA", "CA", "IA"] }]);
    expect(def.structure.subject_groups).toEqual([{ key: "core", label: "Subjects", counts_in_average: true }]);
    expect(def.calculation).toMatchObject({ term_total: { op: "weighted_mean" }, annual: { op: "mean_of_terms" }, grade: { type: "band", band_set: "general", pass_mark: 50 }, overall: { weighting: "equal" }, rank: { enabled: false }, decision: { mode: "none" } });
    expect(def.layout.table.period).toEqual(["total", "grade"]);
    expect(def.layout.table.annual).toEqual(["total", "grade"]);
    // Fresh copies: changing one never changes the next.
    def.layout.blocks.pop();
    expect(blankDefinition().layout.blocks).toHaveLength(6);
  });
});

// ─── create from blank / library ─────────────────────────────────────────────

describe("POST / from blank", () => {
  it("creates a blank template (preset_of blank) with no blockers", async () => {
    const res = await create("Blank start", "blank");
    expect(res.status).toBe(201);
    expect(res.body.preset_of).toBe("blank");
    expect(res.body.draft.name).toBe(name("Blank start"));
    expect(res.body.draft.structure.components.map((c: any) => c.code)).toEqual(["TOT"]);
    expect(res.body.reference).toBeNull();
    const v = await post(`/${res.body.id}/validate`, {});
    expect(v.status).toBe(200);
    expect(v.body.blockers).toBe(false);
  });

  it("refuses unknown sources (400 VALIDATION)", async () => {
    for (const from of ["blank:1", "library:", "library:abc!", "nothing"]) {
      const res = await post("/", { from, name: name("Bad source") });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION");
    }
  });
});

// ─── library ─────────────────────────────────────────────────────────────────

describe("starting library", () => {
  let source: { id: number; logo: number; sig: number };
  let itemId: number;

  beforeAll(async () => {
    source = await liveWithImages("Library source");
  });

  it("stripAssets removes every asset reference and keeps the rest", () => {
    const def = presetDefinition("normal");
    def.layout.theme = { logo: "asset:12", accreditation_logo: "asset:13", stamp: " asset:14 ", signatures: { head_teacher: "asset:15", parent: "Parent" }, watermark: "asset-free text" } as any;
    (def as any).dataset = "primary";
    const { definition, removed } = stripAssets(def);
    expect(removed).toBe(4);
    expect(definition.layout.theme).toEqual({ logo: null, accreditation_logo: null, stamp: null, signatures: { parent: "Parent" }, watermark: "asset-free text" });
    expect((definition as any).dataset).toBeUndefined();
    expect(JSON.stringify(definition)).not.toMatch(/asset:\d/);
  });

  it("GET /library answers approvers and managers with can_manage only for library managers", async () => {
    const a = await get("/library", approver);
    expect(a.status).toBe(200);
    expect(Array.isArray(a.body.items)).toBe(true);
    expect(a.body.can_manage).toBe(false);
    expect((await get("/library", manager)).body.can_manage).toBe(false);
    expect((await get("/library", librarian)).body.can_manage).toBe(true);
    const f = await get("/flags", librarian);
    expect(f.body.can_manage_library).toBe(true);
    expect((await get("/flags", manager)).body.can_manage_library).toBe(false);
  });

  it("publishing needs REPORT_CARD_LIBRARY_MANAGE (403 FORBIDDEN)", async () => {
    for (const u of [manager, approver]) {
      const res = await post("/library", { template_id: source.id }, u);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("FORBIDDEN");
    }
  });

  it("validates the body (400 VALIDATION)", async () => {
    for (const body of [{}, { template_id: source.id, name: "ab" }, { template_id: source.id, tags: ["a", "b", "c", "d", "e", "f", "g"] }, { template_id: source.id, tags: ["x".repeat(25)] }, { template_id: source.id, description: "d".repeat(301) }]) {
      const res = await post("/library", body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION");
    }
  });

  it("a template with no live version is 422 NOT_PUBLISHED; a missing one 404", async () => {
    const draftOnly = await create("Draft only");
    const res = await post("/library", { template_id: draftOnly.body.id });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("NOT_PUBLISHED");
    expect((await post("/library", { template_id: 999_999_999 })).status).toBe(404);
  });

  it("copies the live version without asset references (201 + audit)", async () => {
    const res = await post("/library", { template_id: source.id, name: name("TVET shared"), description: "Modules with FA, IA and CA", tags: ["TVET", " RTB ", "TVET"] });
    expect(res.status).toBe(201);
    const item = res.body.item;
    itemId = item.id;
    expect(item).toMatchObject({ name: name("TVET shared"), description: "Modules with FA, IA and CA", tags: ["TVET", "RTB"], preset_of: "tvet", orientation: "portrait", version: 1 });
    expect(typeof item.updated_at).toBe("string");
    expect(res.body.removed_assets).toBe(2);
    expect(item.definition.layout.theme.logo).toBeNull();
    expect(item.definition.layout.theme.signatures).toEqual({});
    expect(item.definition.layout.theme.accent).toBe("#1d4ed8");
    expect(JSON.stringify(item.definition)).not.toMatch(/asset:\d/);
    expect(validate(item.definition).filter((i) => i.severity === "blocker")).toEqual([]);
    const row = await ReportCardLibraryItem.findByPk(itemId);
    expect(row).toMatchObject({ source_template_id: source.id, source_tenant_id: 1, created_by: librarian.user.id });
    expect(await ReportCardTemplateAudit.count({ where: { entity: "library", entity_id: itemId, action: "library_publish" } })).toBe(1);
    const list = await get("/library", approver);
    expect(list.body.items.find((i: any) => i.id === itemId)).toBeTruthy();
  });

  it("publishing the same template again updates its item (version 2, same id, name kept)", async () => {
    const res = await post("/library", { template_id: source.id });
    expect(res.status).toBe(201);
    expect(res.body.updated).toBe(true);
    expect(res.body.item).toMatchObject({ id: itemId, version: 2, name: name("TVET shared"), tags: ["TVET", "RTB"] });
    expect(await ReportCardTemplateAudit.count({ where: { entity: "library", entity_id: itemId, action: "library_update" } })).toBe(1);
  });

  it("PATCH edits name, description and tags (library managers only)", async () => {
    expect((await patch(`/library/${itemId}`, { name: name("Renamed") }, manager)).status).toBe(403);
    expect((await patch(`/library/${itemId}`, {})).status).toBe(400);
    const res = await patch(`/library/${itemId}`, { name: name("TVET modules"), description: null, tags: ["Level 4"] });
    expect(res.status).toBe(200);
    expect(res.body.item).toMatchObject({ id: itemId, name: name("TVET modules"), description: null, tags: ["Level 4"] });
    expect(res.body.item.definition.name).toBe(name("TVET modules"));
    expect((await patch(`/library/999999999`, { name: name("Nope") })).status).toBe(404);
    expect(await ReportCardTemplateAudit.count({ where: { entity: "library", entity_id: itemId, action: "library_edit" } })).toBe(1);
  });

  it("POST / { from: library:<id> } copies the library card (no asset references)", async () => {
    const res = await create("From library", `library:${itemId}`, manager);
    expect(res.status).toBe(201);
    expect(res.body.preset_of).toBe("tvet");
    expect(res.body.draft.name).toBe(name("From library"));
    expect(res.body.draft.layout.theme.logo).toBeNull();
    expect(res.body.draft.structure.components.map((c: any) => c.code)).toEqual(["FA", "IA", "CA"]);
    expect((await post("/", { from: "library:999999999", name: name("Missing lib") })).status).toBe(404);
  });

  it("other schools read the same library but can never manage it", async () => {
    const T2: TenantCtx = { ...primaryTenantCtx(), tid: 2, slug: "hillside-two", name: "Hillside Two", isPrimary: false };
    const req: any = { user: { id: librarian.user.id, permissions: new Set(["REPORT_CARD_TEMPLATES_MANAGE", "REPORT_CARD_LIBRARY_MANAGE"]) } };
    await runWithTenant(T2, async () => {
      expect(canManageLibrary(req)).toBe(false);
      clearLibraryCache();
      expect((await listLibrary()).some((i) => i.id === itemId)).toBe(true);
      await expect(publishToLibrary(req, { template_id: source.id })).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    });
    await runWithTenant(primaryTenantCtx(), async () => expect(canManageLibrary(req)).toBe(true));
  });

  it("DELETE soft-deletes (library managers only): gone from the list and from create", async () => {
    expect((await del(`/library/${itemId}`, manager)).status).toBe(403);
    const res = await del(`/library/${itemId}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: itemId, deleted: true });
    const row = await ReportCardLibraryItem.findByPk(itemId, { paranoid: false });
    expect(row?.deleted_at).toBeTruthy();
    expect((await get("/library")).body.items.some((i: any) => i.id === itemId)).toBe(false);
    expect((await post("/", { from: `library:${itemId}`, name: name("After delete") })).status).toBe(404);
    expect((await del(`/library/${itemId}`)).status).toBe(404);
    expect(await ReportCardTemplateAudit.count({ where: { entity: "library", entity_id: itemId, action: "library_delete" } })).toBe(1);
  });
});

// ─── reference example ──────────────────────────────────────────────────────

describe("reference example", () => {
  let tid: number;
  const pdf = () => Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
  const upload = (buf: Buffer, filename: string, u: StudioUser = manager, id = tid) => as(u, request(srv).post(`${BASE}/${id}/reference`)).field("note", "x").attach("file", buf, filename);

  beforeAll(async () => {
    tid = (await create("Reference holder", "preset:normal", manager)).body.id;
  });

  it("accepts PNG, JPEG, WebP and PDF sniffed from the bytes; GET /:id shows the current one", async () => {
    for (const [buf, file, mime] of [
      [png(7, 3, 2), "card.png", "image/png"],
      [jpeg(40, 30), "card photo.jpg", "image/jpeg"],
      [webp(10, 10), "card.webp", "image/webp"],
      [pdf(), "../../card.pdf", "application/pdf"],
    ] as Array<[Buffer, string, string]>) {
      const res = await upload(buf, file);
      expect(res.status).toBe(201);
      expect(res.body.reference).toMatchObject({ mime, name: file.replace("../../", "") });
      expect(res.body.reference.url).toMatch(/^\/api\/report-card-templates\/assets\/\d+\?tid=\d+&exp=\d+&sig=/);
      const d = await get(`/${tid}`, manager);
      expect(d.body.reference).toEqual(res.body.reference);
    }
  });

  it("each upload replaces the previous one (one live reference, earlier ones soft-deleted, audited)", async () => {
    const live = await ReportCardAsset.findAll({ where: { kind: "reference", role: `template:${tid}` } });
    expect(live).toHaveLength(1);
    expect(live[0].mime).toBe("application/pdf");
    const all = await ReportCardAsset.findAll({ where: { kind: "reference", role: `template:${tid}` }, paranoid: false });
    expect(all.length).toBe(4);
    expect(await ReportCardTemplateAudit.count({ where: { template_id: tid, action: "reference_replace" } })).toBe(3);
    // The signed URL serves the bytes.
    const url = (await get(`/${tid}`, manager)).body.reference.url;
    const img = await request(srv).get(url);
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toBe("application/pdf");
  });

  it("is not listed with the brand images", async () => {
    const res = await get("/assets", manager);
    expect(res.status).toBe(200);
    expect(res.body.assets.some((a: any) => a.kind === "reference")).toBe(false);
  });

  it("refuses other types by their bytes, whatever the name (415 UNSUPPORTED_TYPE)", async () => {
    for (const [buf, file] of [
      [Buffer.from("just text, not a card"), "card.png"],
      [Buffer.from("GIF89a\x01\x00\x01\x00"), "card.jpg"],
      [Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`), "card.png"],
      [Buffer.from("x%PDF-1.4"), "card.pdf"],
    ] as Array<[Buffer, string]>) {
      const res = await upload(buf, file);
      expect(res.status).toBe(415);
      expect(res.body.code).toBe("UNSUPPORTED_TYPE");
    }
  });

  it("refuses files over 10 MB (413 TOO_LARGE) and a missing file (400)", async () => {
    const big = Buffer.concat([png(1), Buffer.alloc(10 * 1024 * 1024 + 10, 1)]);
    const res = await upload(big, "big.png");
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("TOO_LARGE");
    const none = await as(manager, request(srv).post(`${BASE}/${tid}/reference`)).field("note", "x");
    expect(none.status).toBe(400);
    expect(none.body.code).toBe("VALIDATION");
  });

  it("needs MANAGE (403) and an existing template (404)", async () => {
    expect((await upload(png(2), "a.png", approver)).status).toBe(403);
    expect((await upload(png(2), "a.png", manager, 999_999_999)).status).toBe(404);
    expect((await del(`/${tid}/reference`, approver)).status).toBe(403);
  });

  it("DELETE removes it (then 404); GET /:id answers reference null", async () => {
    const res = await del(`/${tid}/reference`, manager);
    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(true);
    expect((await get(`/${tid}`, manager)).body.reference).toBeNull();
    expect((await del(`/${tid}/reference`, manager)).status).toBe(404);
    expect(await ReportCardTemplateAudit.count({ where: { template_id: tid, action: "reference_delete" } })).toBe(1);
  });
});

// ─── AI suggestion ──────────────────────────────────────────────────────────

describe("POST /:id/reference/suggest", () => {
  let tid: number;
  const suggest = (u: StudioUser = manager) => post(`/${tid}/reference/suggest`, {}, u);

  beforeAll(async () => {
    tid = (await create("Suggest holder", "preset:normal", manager)).body.id;
  });

  it("without a provider that reads images: 422 AI_UNAVAILABLE, and flags say so", async () => {
    await as(manager, request(srv).post(`${BASE}/${tid}/reference`)).attach("file", png(3, 4, 4), "card.png");
    const res = await suggest();
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("AI_UNAVAILABLE");
    expect(res.body.message).toMatch(/reads pictures/);
    expect((await get("/flags", manager)).body.ai_suggest_available).toBe(false);
  });

  it("AI off by the school policy: 422 AI_UNAVAILABLE (no provider called)", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const spy = jest.spyOn(geminiProvider, "generateVisionJSON" as any);
    setAiPolicyForTests(OFF);
    const res = await suggest();
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("AI_UNAVAILABLE");
    expect(res.body.details).toMatchObject({ reason: "GLOBAL_OFF" });
    expect(spy).not.toHaveBeenCalled();
    expect((await get("/flags", manager)).body.ai_suggest_available).toBe(false);
  });

  it("needs MANAGE (403)", async () => {
    expect((await suggest(approver)).status).toBe(403);
  });

  it("returns the preset, orientation and only the changes that apply cleanly", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const openai = jest.spyOn(openaiProvider, "generateVisionJSON" as any);
    const spy = jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockResolvedValue({
      preset: "normal",
      orientation: "landscape",
      notes: "The school motto is printed under the crest.",
      changes: [
        { label: "Rename the total column to TOT", patch_json: JSON.stringify({ layout: { labels: { total: "TOT" } } }) },
        { label: "Not JSON", patch_json: "{layout:" },
        { label: "Add the logo", patch_json: JSON.stringify({ layout: { theme: { logo: "asset:5" } } }) },
        { label: "Remove every block", patch_json: JSON.stringify({ layout: { blocks: [] } }) },
        { label: "Prototype pollution", patch_json: '{"__proto__":{"x":1}}' },
        // The card prints a position, so ranking off is a blocker (V7_RANK_OFF): dropped.
        { label: "Rank learners off", patch_json: JSON.stringify({ calculation: { rank: { enabled: false } } }) },
        { label: "Call the subject column SUBJECTS", patch_json: JSON.stringify({ layout: { labels: { subjects: "SUBJECTS" } } }) },
      ],
    });
    expect((await get("/flags", manager)).body.ai_suggest_available).toBe(true);
    const res = await suggest();
    expect(res.status).toBe(200);
    const s = res.body.suggestion;
    expect(s.preset).toBe("normal");
    expect(s.orientation).toBe("landscape");
    expect(s.notes).toMatch(/motto/);
    expect(s.changes.map((c: any) => c.label)).toEqual(["Turn the page to landscape", "Rename the total column to TOT", "Call the subject column SUBJECTS"]);
    expect(s.changes[1].patch).toEqual({ layout: { labels: { total: "TOT" } } });
    // The image went to the provider as base64 PNG; the text-only and OpenAI paths were not used.
    const call = spy.mock.calls[0][0] as any;
    expect(call.image.mime).toBe("image/png");
    expect(Buffer.from(call.image.data, "base64").subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(openai).not.toHaveBeenCalled();
    // Every change applied in order to the draft leaves no blocker.
    const draft = (await get(`/${tid}`, manager)).body.draft;
    let def = draft;
    const { applyMergePatch } = await import("../services/reportCardTemplates/definition");
    for (const c of s.changes) def = applyMergePatch(def, c.patch);
    expect(validate(def).filter((i) => i.severity === "blocker")).toEqual([]);
    expect(await ReportCardTemplateAudit.count({ where: { template_id: tid, action: "reference_suggest" } })).toBe(1);
  });

  it("an unknown preset falls back to the template's own; a provider failure is reported, not a 500", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockResolvedValueOnce({ preset: "fancy", orientation: "sideways", notes: "", changes: [] });
    const ok = await suggest();
    expect(ok.status).toBe(200);
    expect(ok.body.suggestion).toEqual({ preset: "normal", orientation: "portrait", changes: [] });
    jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockRejectedValueOnce(new Error("upstream exploded"));
    const bad = await suggest();
    expect(bad.status).toBe(502);
    expect(bad.body.code).toBe("AI_UNAVAILABLE");
  });

  it("a PDF with no converter is 422 AI_NEEDS_IMAGE; no reference is 404", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    process.env.PDFTOPPM_PATH = "/nonexistent/pdftoppm";
    const spy = jest.spyOn(geminiProvider, "generateVisionJSON" as any);
    await as(manager, request(srv).post(`${BASE}/${tid}/reference`)).attach("file", Buffer.from("%PDF-1.4\n%%EOF\n"), "card.pdf");
    const res = await suggest();
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("AI_NEEDS_IMAGE");
    expect(spy).not.toHaveBeenCalled();
    await del(`/${tid}/reference`, manager);
    const none = await suggest();
    expect(none.status).toBe(404);
  });
});
