import http from "http";
import os from "os";
import path from "path";
import { promises as fs } from "fs";
import request from "supertest";
import axios from "axios";
import { Op } from "sequelize";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import { ReportCardAsset, ReportCardTemplate, ReportCardTemplateAudit } from "../models/ReportCardTemplate.models";
import { AppSetting } from "../models/AiSettings.model";
import { clearStudioFlagCache, setStudioEnabled, STUDIO_FLAG_KEY } from "../services/reportCardTemplates/flags";
import { resetAiPolicyCache, setAiPolicyForTests } from "../services/aiPolicy";
import { geminiProvider } from "../services/aiProviders/geminiProvider";
import { openaiProvider } from "../services/aiProviders/openaiProvider";
import { openrouterProvider } from "../services/aiProviders/openrouterProvider";
import { glmProvider } from "../services/aiProviders/glmProvider";
import { groqProvider } from "../services/aiProviders/groqProvider";
import { deepseekProvider } from "../services/aiProviders/deepseekProvider";
import { visionProviders } from "../services/aiProviders/vision";
import { toCardSpec } from "../services/reportCardTemplates/referenceBuild";
import { AI_POLICY_DEFAULT, type AiPolicy } from "../vendor/nga-access";
import { validate } from "../vendor/report-card-engine";
import { MIS_HEADER, RUN, cleanupUsers, misGet, mkUser, png, type MisWorld, type StudioUser } from "./reportCardStudioFixtures";

/**
 * Report Card Studio "Build it from my example" (docs/report-card-studio/
 * api.md, "Build from example"): POST /:id/reference/build, plain JSON and
 * the text/event-stream progress, provider fallback, the repair request,
 * AI_UNAVAILABLE with tried[], the policy gate, the PDF path, the draft
 * (etag) and the audit. Isolated test DB; MIS, the file server and every AI
 * provider mocked (no network). Run with --runInBand.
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
    uploadFile: jest.fn(async (buf: Buffer, p: string) => void stored.set(p, buf)),
    downloadToBuffer: jest.fn(async (p: string) => {
      const b = stored.get(p);
      if (!b) throw new Error("missing");
      return b;
    }),
    fileExists: jest.fn(async (p: string) => stored.has(p)),
    deleteFile: jest.fn(async (p: string) => void stored.delete(p)),
  },
}));

const BASE = "/api/report-card-templates";
const world: MisWorld = { yearName: `RCS Build ${RUN}`, termName: "Term 1", groups: [], students: {}, assignments: [], subjects: [] };
const ON: AiPolicy = { ...AI_POLICY_DEFAULT, v: 41, enabled: true };
const OFF: AiPolicy = { ...AI_POLICY_DEFAULT, v: 42, enabled: false };
const AI_ENV = ["GEMINI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "GLM_API_KEY", "GROQ_API_KEY", "DEEPSEEK_API_KEY", "PDFTOPPM_PATH", "AI_PROVIDER_ORDER"] as const;
const envBefore: Record<string, string | undefined> = {};

let app: ReturnType<typeof buildTestApp>;
let srv: http.Server;
let manager: StudioUser;
let approver: StudioUser;
let flagBefore: string | null = null;
let tmp: string;
const templateIds: number[] = [];
const users: StudioUser[] = [];
/** A fresh manager per test: the build route allows 10 builds an hour per person. */
const newManager = async () => {
  const u = await mkUser("Amani", `Keza${users.length + 1}`, ["REPORT_CARD_TEMPLATES_MANAGE", "AI_USE"]);
  users.push(u);
  return u;
};

const as = (u: StudioUser, r: request.Test) => r.set("Authorization", `Bearer ${u.token}`).set(MIS_HEADER);
const get = (p: string, u: StudioUser = manager) => as(u, request(srv).get(`${BASE}${p}`));
const post = (p: string, body: unknown = {}, u: StudioUser = manager) => as(u, request(srv).post(`${BASE}${p}`)).send(body as any);
const build = (id: number, body: unknown = {}, u: StudioUser = manager) => post(`/${id}/reference/build`, body, u);

/** A Cambridge-annual answer in the strict wire shape ("" / 0 / [] = not printed). */
const WIRE = {
  kind: "cambridge",
  orientation: "landscape",
  header: { variant: "crest_contacts_accreditation", has_accreditation_logo: true, title_termly: "STUDENT TERM REPORT", title_annual: "STUDENT ANNUAL REPORT" },
  identity: [
    { field: "name", label: "" },
    { field: "class", label: "GRADE" },
  ],
  qualification: false,
  table: { per_term: ["total", "grade", "class_avg"], year: ["total", "grade", "class_avg"], before: [], after: ["comment", "teacher"], summary_rows: ["overall"], groups: [{ label: "Core subjects", counts_in_average: true }] },
  components: [],
  grading: { type: "letters", bands: [{ letter: "A*", min: 90 }, { letter: "A", min: 80 }, { letter: "B", min: 70 }, { letter: "U", min: 0 }], pass_mark: 0, thresholds: [] },
  comments: { per_subject: true, per_term: false, class_teacher: false, head_teacher: false },
  decision: { mode: "manual", options: ["Promoted", "Advised to repeat"] },
  signatures: ["class_teacher", "principal"],
  key: true,
  deliberation: false,
  conduct_max: 0,
  accent: "#1e3a8a",
  labels: [
    { token: "total", text: "TOT" },
    { token: "grade", text: "G.R" },
  ],
  notes: "",
};

async function create(n: string, from = "preset:normal") {
  const res = await post("/", { from, name: `${n} ${RUN}` });
  expect(res.status).toBe(201);
  templateIds.push(res.body.id);
  return { id: res.body.id as number, draft_etag: res.body.etag as string };
}

async function withReference(n: string, file: Buffer = png(5, 6, 4), filename = "card.png") {
  const t = await create(n);
  const up = await as(manager, request(srv).post(`${BASE}/${t.id}/reference`)).attach("file", file, filename);
  expect(up.status).toBe(201);
  return t;
}

/** Collect a text/event-stream body as [{ event, data }]. */
function sse(r: request.Test) {
  return r
    .set("Accept", "text/event-stream")
    .buffer(true)
    .parse((res, cb) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => (text += c));
      res.on("end", () => cb(null, text));
    })
    .then((res) => {
      const events = String(res.body)
        .split("\n\n")
        .map((chunk) => {
          const ev = /^event: (.+)$/m.exec(chunk)?.[1];
          const data = /^data: (.+)$/m.exec(chunk)?.[1];
          return ev && data ? { event: ev, data: JSON.parse(data) } : null;
        })
        .filter((x): x is { event: string; data: any } => !!x);
      return { res, events };
    });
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
  manager = await newManager();
  approver = await mkUser("Gisa", "Mugabo", ["REPORT_CARDS_APPROVE"]);
  users.push(approver);
  await setStudioEnabled(true, manager.user.id);
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "rc-build-spec-"));
});

beforeEach(async () => {
  (axios.get as jest.Mock).mockImplementation(misGet(world));
  setAiPolicyForTests(ON);
  for (const k of AI_ENV) delete process.env[k];
  process.env.AI_PROVIDER_ORDER = "gemini,openrouter,glm,groq,deepseek";
  manager = await newManager();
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
    await ReportCardTemplateAudit.destroy({ where: { template_id: { [Op.in]: templateIds } } });
    await ReportCardAsset.destroy({ where: { kind: "reference", role: { [Op.in]: templateIds.map((id) => `template:${id}`) } }, force: true });
    await ReportCardTemplate.destroy({ where: { id: { [Op.in]: templateIds } }, force: true });
  }
  const userIds = users.map((u) => u.user.id);
  await ReportCardTemplateAudit.destroy({ where: { actor_id: { [Op.in]: userIds } } });
  await ReportCardAsset.destroy({ where: { created_by: { [Op.in]: userIds } }, force: true });
  if (flagBefore == null) await AppSetting.destroy({ where: { key: STUDIO_FLAG_KEY } });
  else await AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: flagBefore, updated_at: new Date() } as any);
  clearStudioFlagCache();
  await cleanupUsers();
  await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  srv?.closeAllConnections?.();
  await new Promise((r) => srv?.close(r));
  await sequelize.close();
});

// ─── providers ───────────────────────────────────────────────────────────────

describe("vision providers", () => {
  it("every provider that reads images takes part, in the platform order; DeepSeek never does", () => {
    for (const k of ["GEMINI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "GLM_API_KEY", "GROQ_API_KEY", "DEEPSEEK_API_KEY"]) process.env[k] = "spec-key";
    expect(visionProviders().map((p) => p.name)).toEqual(["gemini", "openrouter", "glm", "groq", "openai"]);
    expect(visionProviders(["groq", "gemini"]).map((p) => p.name)).toEqual(["groq", "gemini", "openai", "openrouter", "glm"]);
    expect(typeof (deepseekProvider as any).generateVisionJSON).toBe("undefined");
    expect(openrouterProvider.visionModel?.()).toMatch(/:free$/);
    expect(glmProvider.visionModel?.()).toBe("glm-4v-flash");
    expect(groqProvider.visionModel?.()).toMatch(/llama-4/);
  });

  it("the strict wire answer becomes a CardSpec (\"\" / 0 / [] = not printed)", () => {
    const spec = toCardSpec(WIRE)!;
    expect(spec.components).toBeUndefined();
    expect(spec.grading).toEqual({ type: "letters", bands: WIRE.grading.bands });
    expect(spec.conduct).toBeUndefined();
    expect(spec.colors).toEqual({ accent: "#1e3a8a" });
    expect(spec.labels).toEqual({ total: "TOT", grade: "G.R" });
    expect(spec.identity).toEqual([{ field: "name" }, { field: "class", label: "GRADE" }]);
    expect(toCardSpec({ hello: 1 })).toBeNull();
    expect(toCardSpec("nope")).toBeNull();
    expect(toCardSpec({ table: { per_term: [], groups: [] } })).toEqual({});
  });
});

// ─── the route ───────────────────────────────────────────────────────────────

describe("POST /:id/reference/build", () => {
  it("builds the whole card, saves it as the draft (new etag) and audits it", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const t = await withReference("Build ok");
    const spy = jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockResolvedValue(WIRE);
    expect((await get("/flags")).body).toMatchObject({ ai_build_available: true, ai_suggest_available: true });
    const res = await build(t.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ provider: "gemini", model: expect.any(String), ms: expect.any(Number), draft_etag: expect.any(String) });
    expect(res.body.tried).toBeUndefined();
    expect(res.body.draft_etag).not.toBe(t.draft_etag);
    expect(res.body.built).toEqual(expect.arrayContaining(["Landscape page", "Columns per term: TOT, G.R, C.A", "Grading scale A* to U (4 bands)"]));
    expect(Array.isArray(res.body.check)).toBe(true);
    const def = res.body.definition;
    expect(def.key).toBe("cambridge");
    expect(def.name).toBe(`Build ok ${RUN}`);
    expect(def.dataset).toBeUndefined();
    expect(validate(def).filter((i) => i.severity === "blocker")).toEqual([]);
    // The image went as base64 PNG with the schema; nothing else was asked.
    const call = spy.mock.calls[0][0] as any;
    expect(call.image.mime).toBe("image/png");
    expect(call.schema.properties.table).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(1);
    // The draft holds the built card and the new etag.
    const d = await get(`/${t.id}`);
    expect(d.body.etag).toBe(res.body.draft_etag);
    expect(d.body.draft.layout.page.orientation).toBe("landscape");
    const row = await ReportCardTemplateAudit.findOne({ where: { template_id: t.id, action: "reference_build" } });
    expect(row?.summary).toMatch(/built from the example by AI \(Google Gemini\)/);
    expect(row?.details).toMatchObject({ provider: "gemini", previous_etag: t.draft_etag, tried: [{ provider: "gemini", outcome: "ok" }] });
    // An If-Match that is no longer current is a conflict (the draft is not touched).
    const stale = await build(t.id).set("If-Match", t.draft_etag);
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("CONFLICT");
  });

  it("falls back to the next provider after one fails", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    process.env.OPENROUTER_API_KEY = "spec-key";
    const t = await withReference("Build fallback");
    const gem = jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockRejectedValue(new Error("upstream exploded"));
    const or = jest.spyOn(openrouterProvider, "generateVisionJSON" as any).mockResolvedValue(WIRE);
    const res = await build(t.id);
    expect(res.status).toBe(200);
    expect(res.body.provider).toBe("openrouter");
    expect(res.body.model).toMatch(/:free$/);
    expect(gem).toHaveBeenCalledTimes(1);
    expect(or).toHaveBeenCalledTimes(1);
    const row = await ReportCardTemplateAudit.findOne({ where: { template_id: t.id, action: "reference_build" } });
    expect((row?.details as any).tried.map((x: any) => [x.provider, x.outcome])).toEqual([
      ["gemini", "error"],
      ["openrouter", "ok"],
    ]);
  });

  it("asks once more after an answer that is not valid JSON (repair), then uses it", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const t = await withReference("Build repair");
    const spy = jest
      .spyOn(geminiProvider, "generateVisionJSON" as any)
      .mockRejectedValueOnce(new SyntaxError("Unexpected token"))
      .mockResolvedValueOnce(WIRE);
    const res = await build(t.id);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
    expect((spy.mock.calls[1][0] as any).prompt).toMatch(/could not be used/);
    // A reply of the wrong shape counts as invalid too; after one repair the next provider is tried.
    process.env.GLM_API_KEY = "spec-key";
    jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockResolvedValue({ hello: "world" });
    const glm = jest.spyOn(glmProvider, "generateVisionJSON" as any).mockResolvedValue(WIRE);
    const again = await build(t.id);
    expect(again.status).toBe(200);
    expect(again.body.provider).toBe("glm");
    expect(glm).toHaveBeenCalledTimes(1);
  });

  it("every provider failing is 422 AI_UNAVAILABLE with details.tried[]; the draft is unchanged", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    process.env.GROQ_API_KEY = "spec-key";
    const t = await withReference("Build all fail");
    jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockRejectedValue(new Error("upstream exploded"));
    jest.spyOn(groqProvider, "generateVisionJSON" as any).mockRejectedValue(new SyntaxError("bad json"));
    const res = await build(t.id);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("AI_UNAVAILABLE");
    expect(res.body.details.tried.map((x: any) => [x.provider, x.outcome])).toEqual([
      ["gemini", "error"],
      ["groq", "invalid_json"],
    ]);
    expect(res.body.details.tried[1].repaired).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/spec-key/);
    expect((await get(`/${t.id}`)).body.etag).toBe(t.draft_etag);
    expect(await ReportCardTemplateAudit.count({ where: { template_id: t.id, action: "reference_build" } })).toBe(0);
    expect(await ReportCardTemplateAudit.count({ where: { template_id: t.id, action: "reference_build_failed" } })).toBe(1);
  });

  it("no provider that reads images: 422 AI_UNAVAILABLE (tried []), flags false", async () => {
    process.env.DEEPSEEK_API_KEY = "spec-key";
    const t = await withReference("Build none");
    const res = await build(t.id);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: "AI_UNAVAILABLE", details: { tried: [] } });
    expect((await get("/flags")).body.ai_build_available).toBe(false);
  });

  it("AI off by the school policy: 422 AI_UNAVAILABLE, no provider called; MANAGE needed", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const t = await withReference("Build policy");
    const spy = jest.spyOn(geminiProvider, "generateVisionJSON" as any);
    setAiPolicyForTests(OFF);
    const res = await build(t.id);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: "AI_UNAVAILABLE", details: { reason: "GLOBAL_OFF" } });
    expect(spy).not.toHaveBeenCalled();
    expect((await get("/flags")).body.ai_build_available).toBe(false);
    setAiPolicyForTests(ON);
    expect((await build(t.id, {}, approver)).status).toBe(403);
    expect((await get("/flags", approver)).body.ai_build_available).toBe(false);
    expect((await build(t.id, { provider: "skynet" })).status).toBe(400);
  });

  it("a PDF goes through pdftoppm (first page as PNG); without it 422 AI_NEEDS_IMAGE; no reference 404", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const pagePng = png(9, 3, 3);
    const pageFile = path.join(tmp, "page.png");
    await fs.writeFile(pageFile, pagePng);
    // A stand-in for poppler: writes the fixed PNG to "<last argument>.png".
    const fake = path.join(tmp, "pdftoppm");
    await fs.writeFile(fake, `#!/bin/sh\nfor last; do :; done\ncp "${pageFile}" "$last.png"\n`, { mode: 0o755 });
    const t = await withReference("Build pdf", Buffer.from("%PDF-1.4\n%%EOF\n"), "card.pdf");
    process.env.PDFTOPPM_PATH = fake;
    const spy = jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockResolvedValue(WIRE);
    const res = await build(t.id);
    expect(res.status).toBe(200);
    const call = spy.mock.calls[0][0] as any;
    expect(call.image.mime).toBe("image/png");
    expect(Buffer.from(call.image.data, "base64").equals(pagePng)).toBe(true);
    process.env.PDFTOPPM_PATH = "/nonexistent/pdftoppm";
    const noConv = await build(t.id);
    expect(noConv.status).toBe(422);
    expect(noConv.body.code).toBe("AI_NEEDS_IMAGE");
    const bare = await create("Build no ref");
    expect((await build(bare.id)).status).toBe(404);
  });

  it("Accept: text/event-stream streams the stages, then the result", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    process.env.OPENROUTER_API_KEY = "spec-key";
    const t = await withReference("Build stream");
    jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockRejectedValue(new Error("upstream exploded"));
    jest.spyOn(openrouterProvider, "generateVisionJSON" as any).mockResolvedValue(WIRE);
    const { res, events } = await sse(as(manager, request(srv).post(`${BASE}/${t.id}/reference/build`)).send({}));
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    const stages = events.filter((e) => e.event === "progress").map((e) => [e.data.stage, e.data.provider ?? null]);
    expect(stages).toEqual([
      ["reading", null],
      ["provider", "gemini"],
      ["provider", "openrouter"],
      ["building", "openrouter"],
      ["saving", "openrouter"],
      ["done", "openrouter"],
    ]);
    expect(events.find((e) => e.data.stage === "provider")?.data.message).toBe("Trying Google Gemini");
    const result = events.find((e) => e.event === "result")!.data;
    expect(result).toMatchObject({ provider: "openrouter", draft_etag: expect.any(String) });
    expect(result.definition.layout.page.orientation).toBe("landscape");
    expect((await get(`/${t.id}`)).body.etag).toBe(result.draft_etag);
  });

  it("a streamed failure ends with an error event carrying { code, message, details }", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const t = await withReference("Build stream fail");
    jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockRejectedValue(new Error("upstream exploded"));
    const { res, events } = await sse(as(manager, request(srv).post(`${BASE}/${t.id}/reference/build`)).send({}));
    expect(res.status).toBe(200);
    const err = events.find((e) => e.event === "error")!.data;
    expect(err).toMatchObject({ stage: "error", status: 422, code: "AI_UNAVAILABLE", details: { tried: [{ provider: "gemini", outcome: "error" }] } });
    expect(events.some((e) => e.event === "result")).toBe(false);
    expect(events.filter((e) => e.event === "progress").map((e) => e.data.stage)).toEqual(["reading", "provider", "error"]);
  });

  it("keeps the card's own images and colours (the example's main colour wins)", async () => {
    process.env.GEMINI_API_KEY = "spec-key";
    const t = await withReference("Build theme");
    const draft = (await get(`/${t.id}`)).body;
    const def = JSON.parse(JSON.stringify(draft.draft));
    def.layout.theme = { accent: "#123456", watermark: "Hillside", title_size: 20 };
    const saved = await as(manager, request(srv).patch(`${BASE}/${t.id}/draft`)).set("If-Match", draft.etag).send({ definition: def });
    expect(saved.status).toBe(200);
    jest.spyOn(geminiProvider, "generateVisionJSON" as any).mockResolvedValue(WIRE);
    const res = await build(t.id).set("If-Match", saved.body.etag);
    expect(res.status).toBe(200);
    expect(res.body.definition.layout.theme).toMatchObject({ accent: "#1E3A8A", watermark: "Hillside", title_size: 20 });
    expect(res.body.built).toContain("Kept this card's own images and colours");
  });
});
