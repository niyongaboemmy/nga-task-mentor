/**
 * A stateful, in-memory twin of /api/report-card-templates (and the data
 * entry endpoints) for the Report Card Studio e2e specs. Every call is
 * answered through page.route, so the specs run against the Vite dev server
 * alone. Definitions come from the engine presets (invented school
 * "Hillside Academy", invented learners); no real people appear here.
 */
import type { Page, Route, Request } from "@playwright/test";
import { BLANK_KEY, blankDefinition, buildFromSpec, presetDefinition, type CardSpec, type PresetKey } from "../../../src/vendor/report-card-engine";
import type { TemplateDefinition } from "../../../src/vendor/report-card-engine";
import { CORS_HEADERS } from "../../helpers/auth";

// ─── users ───────────────────────────────────────────────────────────────────

const BASE_PERMS = ["DASHBOARD_VIEW_INSTRUCTOR", "ACADEMICS_VIEW", "COURSES_VIEW", "REPORT_CARDS_VIEW_ALL"];

export const STUDIO_USERS = {
  manager: {
    id: "501",
    first_name: "Ishimwe",
    last_name: "Manager",
    email: "studio.manager@hillside.example",
    role: "admin",
    roles: [{ role_id: 1, name: "admin" }],
    permissions: [],
    roleId: 1,
    roleName: "admin",
    localPermissions: [...BASE_PERMS, "REPORT_CARDS_APPROVE", "REPORT_CARD_TEMPLATES_MANAGE", "REPORT_CARDS_EDIT", "REPORT_CARDS_REVIEW"],
  },
  viewer: {
    id: "502",
    first_name: "Mugisha",
    last_name: "Viewer",
    email: "studio.viewer@hillside.example",
    role: "instructor",
    roles: [{ role_id: 4, name: "instructor" }],
    permissions: [],
    roleId: 2,
    roleName: "instructor",
    localPermissions: [...BASE_PERMS, "REPORT_CARDS_APPROVE"],
  },
} as const;

export type StudioRole = keyof typeof STUDIO_USERS;

// ─── templates ───────────────────────────────────────────────────────────────

export interface MockTemplate {
  id: number;
  name: string;
  preset_of: PresetKey | "blank";
  status: "draft" | "active" | "archived";
  draft: TemplateDefinition;
  live: { version_id: number; version: number; definition: TemplateDefinition; published_at: string } | null;
  etag: string;
  bindings: Array<{ id: number; template_id: number; scope: "tenant" | "program" | "grade" | "class_group"; scope_id: number | null; card_kind: "termly" | "annual" | "any" }>;
  draft_dirty: boolean;
  updated_by_name?: string;
  updated_at?: string;
  /** The uploaded example of the school's current card. */
  reference?: { asset_id: number; url: string; mime: string; name: string } | null;
}

const NOW = "2026-11-20T08:00:00.000Z";

export function makeTemplate(id: number, preset: PresetKey | "blank", name: string, opts: Partial<MockTemplate> = {}): MockTemplate {
  const def = preset === BLANK_KEY ? blankDefinition() : presetDefinition(preset);
  return {
    id,
    name,
    preset_of: preset,
    status: "draft",
    draft: def,
    live: null,
    etag: `e${id}-1`,
    bindings: [],
    draft_dirty: true,
    ...opts,
  };
}

export function defaultTemplates(): MockTemplate[] {
  const normal = makeTemplate(11, "normal", "Hillside termly card");
  const tvet = makeTemplate(12, "tvet", "Hillside TVET card");
  const cambridge = makeTemplate(13, "cambridge", "Hillside Cambridge card");
  // A published one with a binding, so the manager shows both kinds.
  tvet.status = "active";
  tvet.live = { version_id: 120, version: 1, definition: presetDefinition("tvet"), published_at: NOW };
  tvet.draft_dirty = false;
  tvet.bindings = [{ id: 1, template_id: 12, scope: "tenant", scope_id: null, card_kind: "any" }];
  return [normal, tvet, cambridge];
}

function detail(t: MockTemplate) {
  return {
    id: t.id,
    name: t.name,
    preset_of: t.preset_of,
    status: t.status,
    draft: t.draft,
    etag: t.etag,
    draft_updated_at: t.updated_at ?? NOW,
    draft_updated_by: 501,
    draft_updated_by_name: t.updated_by_name ?? "Ishimwe Manager",
    draft_dirty: t.draft_dirty,
    live: t.live
      ? { ...t.live, note: null, engine_version: "2.0.0", published_by: 501, published_by_name: "Ishimwe Manager" }
      : null,
    bindings: t.bindings,
    brand: { theme: {}, etag: "b1" },
    assets: {},
    reference: t.reference ?? null,
    created_at: NOW,
    updated_at: NOW,
  };
}

function summary(t: MockTemplate) {
  return {
    id: t.id,
    name: t.name,
    preset_of: t.preset_of,
    status: t.status,
    live: t.live ? { version_id: t.live.version_id, version: t.live.version, published_at: t.live.published_at } : null,
    draft_dirty: t.draft_dirty,
    draft_updated_at: NOW,
    draft_updated_by: 501,
    draft_updated_by_name: "Ishimwe Manager",
    bindings: t.bindings,
    updated_at: NOW,
    thumbnail: null,
  };
}

// ─── shared starting library ─────────────────────────────────────────────────

export interface MockLibraryItem {
  id: number;
  name: string;
  description: string | null;
  tags: string[];
  preset_of: string | null;
  orientation: "portrait" | "landscape";
  definition: TemplateDefinition;
  source_school: string | null;
  version: number;
  updated_at: string;
}

function libraryItem(id: number, preset: PresetKey | "blank", name: string, extra: Partial<MockLibraryItem> = {}): MockLibraryItem {
  const definition = preset === BLANK_KEY ? blankDefinition() : presetDefinition(preset);
  definition.name = name;
  return {
    id,
    name,
    description: null,
    tags: [],
    preset_of: preset,
    orientation: definition.layout.page.orientation === "landscape" ? "landscape" : "portrait",
    definition,
    source_school: "Lakeview College",
    version: 1,
    updated_at: NOW,
    ...extra,
  };
}

/** Invented library cards (schools and names are made up). */
export function defaultLibrary(): MockLibraryItem[] {
  return [
    libraryItem(1, "tvet", "Level 4 module card", { description: "RTB modules with FA / IA / CA and competent / not yet competent.", tags: ["TVET", "RQF 4"], source_school: "Lakeview College", version: 3 }),
    libraryItem(2, "normal", "Primary termly card", { description: "Class work, homework, mid-term and end of term.", tags: ["Primary"], source_school: "Riverside Primary" }),
    libraryItem(3, "cambridge", "IGCSE progress card", { description: "A*-U grades with effort.", tags: ["Cambridge", "IGCSE"], source_school: "Hillcrest International", version: 2 }),
  ];
}

/** A one-page suggestion the mocked AI returns. */
const MOCK_SUGGESTION = {
  preset: "tvet",
  orientation: "portrait",
  changes: [
    { label: "Use a dark blue accent", patch: { layout: { theme: { accent: "#1e3a8a" } } } },
    { label: "Use the compact page style", patch: { layout: { page: { style: "compact" } } } },
  ],
  notes: "The example looks like a TVET module card.",
};

/** What the mocked AI "reads" from an example (a Cambridge annual card; invented values). */
export const MOCK_BUILD_SPEC: CardSpec = {
  kind: "cambridge",
  orientation: "landscape",
  header: { variant: "crest_contacts_accreditation", has_accreditation_logo: true, title_annual: "ANNUAL REPORT CARD" },
  identity: [{ field: "name", label: "Student Name" }, { field: "class", label: "Class" }, { field: "year", label: "Academic Year" }],
  table: { per_term: ["total", "grade", "class_avg"], year: ["total", "grade"], after: ["comment", "teacher"], summary_rows: ["total", "pct", "position"] },
  grading: {
    type: "letters",
    bands: ["A*", "A", "B", "C", "D", "E", "F", "G"].map((letter, i) => ({ letter, min: 90 - i * 10 })).concat([{ letter: "U", min: 0 }]),
  },
  comments: { per_subject: true, class_teacher: true, head_teacher: true },
  decision: { mode: "manual", options: ["Promoted", "Advised to repeat", "Dismissed"] },
  signatures: ["Class Teacher", "Head Teacher", "Parent/Guardian"],
  key: true,
  colors: { accent: "#1e3a8a" },
};

/** SSE body of a build: progress stages, then "result" (or "error"). */
export function buildEventStream(payload: unknown, opts: { fail?: boolean } = {}): string {
  const ev = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const p = (stage: string, message: string, provider?: string) => ev("progress", { stage, message, elapsed_ms: 0, ...(provider ? { provider, model: `${provider}-vision` } : {}) });
  if (opts.fail) {
    const tried = [
      { provider: "gemini", model: "gemini-vision", outcome: "timeout", ms: 25000 },
      { provider: "openrouter", model: "openrouter-vision", outcome: "invalid_json", ms: 9000 },
    ];
    return (
      p("reading", "Reading your card") +
      p("provider", "Trying Google Gemini", "gemini") +
      p("provider", "Trying OpenRouter (free)", "openrouter") +
      ev("progress", { stage: "error", message: "No AI provider could read the example." }) +
      ev("error", { stage: "error", status: 422, code: "AI_UNAVAILABLE", message: "No AI provider could read the example.", details: { tried } })
    );
  }
  return (
    ": ping\n\n" +
    p("reading", "Reading your card") +
    p("provider", "Trying Google Gemini", "gemini") +
    p("provider", "Trying OpenRouter (free)", "openrouter") +
    p("building", "Building the table", "openrouter") +
    p("saving", "Saving", "openrouter") +
    p("done", "Done", "openrouter") +
    ev("result", payload)
  );
}

// ─── the mock ────────────────────────────────────────────────────────────────

export interface StudioMockOptions {
  role?: StudioRole;
  templates?: MockTemplate[];
  /** Delay (ms) added to every Studio GET, so skeletons can be seen. */
  delay?: number;
  enabled?: boolean;
  /** Publish answers with these blockers until cleared. */
  publishBlockers?: unknown[] | null;
  /** The next draft save answers 409 CONFLICT. */
  conflictNext?: boolean;
  onboarding?: unknown;
  /** Shared library cards (GET /library); defaults to defaultLibrary(). */
  library?: MockLibraryItem[];
  /** The caller may publish to and edit the library. Default: true for the manager. */
  canManageLibrary?: boolean;
  /** AI suggestions are available (flags.ai_suggest_available). Default true for the manager. */
  aiSuggest?: boolean;
  /** Building from the example is available (flags.ai_build_available). Default true for the manager. */
  aiBuild?: boolean;
  /** Wait (ms) before the build answers, so the stepper can be seen. */
  buildDelay?: number;
  /** Every provider fails the build (422 AI_UNAVAILABLE in the stream). */
  buildFails?: boolean;
  /** Hand the build to a real streaming server instead (POST payload = the result to stream), for screenshots. */
  buildStreamUrl?: string;
}

export interface StudioMock {
  templates: Map<number, MockTemplate>;
  calls: Array<{ method: string; path: string; body: unknown }>;
  opts: StudioMockOptions;
  /** Count of draft saves received. */
  saves: () => number;
  brand: { theme: Record<string, unknown>; etag: string };
  assets: Array<Record<string, unknown>>;
  /** page.route still answers while the context is offline, so the mock refuses calls itself. */
  networkDown: boolean;
  library: MockLibraryItem[];
}

const DONE_ONBOARDING = { version: 1, welcomed: true, tour: { status: "done", stop: 0, furthest: 8 }, updated_at: NOW };

/** A 1x1 transparent PNG, for asset GETs. */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function json(route: Route, status: number, body: unknown, headers: Record<string, string> = {}) {
  return route.fulfill({ status, contentType: "application/json", headers: { ...CORS_HEADERS, "Access-Control-Expose-Headers": "ETag, X-Card-Count", ...headers }, body: JSON.stringify(body) });
}

function bodyOf(req: Request): unknown {
  try {
    return req.postDataJSON();
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Signs `role` in and answers every /api call. Returns the mutable state so
 * a spec can assert on calls or change answers half way.
 */
export async function mockStudio(page: Page, options: StudioMockOptions = {}): Promise<StudioMock> {
  const opts: StudioMockOptions = { role: "manager", enabled: true, delay: 0, ...options };
  const user = STUDIO_USERS[opts.role!];
  const list = opts.templates ?? defaultTemplates();
  const state: StudioMock = {
    templates: new Map(list.map((t) => [t.id, t])),
    calls: [],
    opts,
    saves: () => state.calls.filter((c) => c.method === "PATCH" && /\/draft$/.test(c.path)).length,
    brand: { theme: {}, etag: "b1" },
    assets: [],
    networkDown: false,
    library: [...(opts.library ?? defaultLibrary())],
  };
  const canManageLibrary = opts.canManageLibrary ?? opts.role === "manager";
  const aiSuggest = opts.aiSuggest ?? opts.role === "manager";
  const aiBuild = opts.aiBuild ?? opts.role === "manager";
  let nextId = 100;
  let assetId = 900;
  /** Bytes of uploaded reference examples, served back from /assets/:id. */
  const uploads = new Map<number, { mime: string; body: Buffer }>();

  await page.addInitScript(
    ({ u, onboarding }) => {
      try {
        localStorage.setItem("tm_auth_token", "fake-e2e-jwt");
        localStorage.setItem("user", JSON.stringify(u));
        sessionStorage.setItem("nga.installDismissedThisSession", "1");
        sessionStorage.setItem("nga.installPillHidden", "1");
        // The welcome is answered already unless a spec asks otherwise.
        if (onboarding) {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.includes("rcstudio.onboarding")) localStorage.removeItem(k);
          }
        }
      } catch {
        /* storage blocked */
      }
    },
    { u: user, onboarding: opts.onboarding ?? null },
  );

  await page.route(/localhost:500\d\/api\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const path = url.pathname.replace(/^\/api/, "");
    if (state.networkDown) return route.abort("internetdisconnected");
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS_HEADERS });
    const body = method === "GET" ? null : bodyOf(req);
    state.calls.push({ method, path, body });

    // Auth
    if (path === "/auth/me")
      return json(route, 200, { success: true, data: { user, roles: user.roles, permissions: user.permissions, currentAcademicYear: { id: 1, name: "2025-2026" }, currentAcademicTerms: [{ id: 2, name: "Term 2", is_current: 1 }] } });

    const rc = path.match(/^\/report-card-templates(\/.*)?$/);
    if (!rc) return json(route, 200, { success: true, data: [] });
    const sub = rc[1] || "/";
    if (method === "GET" && opts.delay) await sleep(opts.delay);

    if (sub === "/flags")
      return json(route, 200, {
        studio_enabled: opts.enabled !== false,
        engine_v2: "shadow",
        can_view: true,
        can_manage: opts.role === "manager",
        can_manage_library: canManageLibrary,
        ai_suggest_available: aiSuggest,
        ai_build_available: aiBuild,
      });
    if (sub === "/onboarding") {
      if (method === "PUT") return json(route, 200, { onboarding: body });
      return json(route, 200, { onboarding: opts.onboarding ?? DONE_ONBOARDING });
    }
    if (opts.enabled === false) return json(route, 404, { code: "FEATURE_DISABLED", message: "The Studio is off." });
    if (sub === "/events") return route.fulfill({ status: 204, headers: CORS_HEADERS });
    if (sub === "/notifications") return json(route, 200, { notifications: [] });
    if (sub === "/coverage") return json(route, 200, { class_groups: [], uncovered: 0 });
    if (sub === "/presets")
      return json(route, 200, {
        presets: (["normal", "tvet", "cambridge"] as PresetKey[]).map((k) => ({ key: k, from: `preset:${k}`, name: k, definition: presetDefinition(k), thumbnail: null })),
      });
    if (sub.startsWith("/class-templates")) return json(route, 200, { classes: [] });
    if (sub === "/brand") {
      if (method === "PATCH") {
        const b = (body || {}) as { theme?: Record<string, unknown> };
        state.brand = { theme: b.theme || {}, etag: `b${Date.now()}` };
        return json(route, 200, { ...state.brand, updated_by: 501, updated_at: NOW, changed: [], previous: {}, assets: {} }, { ETag: `"${state.brand.etag}"` });
      }
      return json(route, 200, { ...state.brand, updated_by: 501, updated_at: NOW, assets: {} }, { ETag: `"${state.brand.etag}"` });
    }
    if (sub === "/assets") {
      if (method === "POST") {
        const id = ++assetId;
        const asset = { id, ref: `asset:${id}`, kind: "logo", role: null, mime: "image/png", width: 64, height: 64, bytes: 200, sha256: `sha${id}`, url: `http://localhost:5001/api/report-card-templates/assets/${id}?sig=x`, created_at: NOW, deleted: false };
        state.assets.push(asset);
        return json(route, 201, { asset, deduped: false });
      }
      return json(route, 200, { assets: state.assets });
    }
    if (sub === "/library") {
      if (method === "POST") {
        if (!canManageLibrary) return json(route, 403, { code: "FORBIDDEN", message: "Only library managers can publish." });
        const b = (body || {}) as { template_id?: number; name?: string; description?: string; tags?: string[] };
        const src = state.templates.get(Number(b.template_id));
        if (!src?.live) return json(route, 422, { code: "NOT_PUBLISHED", message: "Publish the card first." });
        const item = libraryItem(Math.max(0, ...state.library.map((i) => i.id)) + 1, src.preset_of, b.name || src.name, { description: b.description ?? null, tags: b.tags ?? [], source_school: "Hillside Academy" });
        state.library.unshift(item);
        return json(route, 201, { item, updated: false, removed_assets: [] });
      }
      return json(route, 200, { items: state.library, can_manage: canManageLibrary });
    }
    const libMatch = sub.match(/^\/library\/(\d+)$/);
    if (libMatch) {
      const item = state.library.find((i) => i.id === Number(libMatch[1]));
      if (!item) return json(route, 404, { code: "NOT_FOUND", message: "That library card does not exist." });
      if (!canManageLibrary) return json(route, 403, { code: "FORBIDDEN", message: "Only library managers can change the library." });
      if (method === "DELETE") {
        state.library = state.library.filter((i) => i !== item);
        return json(route, 200, { id: item.id, deleted: true });
      }
      Object.assign(item, body || {});
      return json(route, 200, { item });
    }
    const assetMatch = sub.match(/^\/assets\/(\d+)/);
    if (assetMatch) {
      const up = uploads.get(Number(assetMatch[1]));
      return route.fulfill({ status: 200, contentType: up?.mime ?? "image/png", headers: CORS_HEADERS, body: up?.body ?? PNG_1X1 });
    }

    if (sub === "/" || sub === "") {
      if (method === "POST") {
        const b = (body || {}) as { from?: string; name?: string };
        const from = String(b.from || "preset:normal");
        const key = (
          from === BLANK_KEY
            ? BLANK_KEY
            : from.startsWith("preset:")
              ? from.slice(7)
              : from.startsWith("library:")
                ? state.library.find((i) => i.id === Number(from.slice(8)))?.preset_of || "normal"
                : state.templates.get(Number(from.slice(9)))?.preset_of || "normal"
        ) as PresetKey | "blank";
        const t = makeTemplate(++nextId, key, b.name || "New card");
        state.templates.set(t.id, t);
        return json(route, 201, detail(t), { ETag: `"${t.etag}"` });
      }
      const all = [...state.templates.values()].filter((t) => url.searchParams.get("archived") === "1" || t.status !== "archived");
      return json(route, 200, { templates: all.map(summary) });
    }

    const m = sub.match(/^\/(\d+)(\/.*)?$/);
    if (!m) return json(route, 404, { code: "NOT_FOUND", message: "Not found" });
    const t = state.templates.get(Number(m[1]));
    if (!t) return json(route, 404, { code: "NOT_FOUND", message: "That card does not exist." });
    const rest = m[2] || "";

    if (rest === "" && method === "GET") return json(route, 200, detail(t), { ETag: `"${t.etag}"` });
    if (rest === "/draft" && method === "PATCH") {
      if (opts.role !== "manager") return json(route, 403, { code: "FORBIDDEN", message: "You cannot change templates." });
      if (opts.conflictNext) {
        opts.conflictNext = false;
        t.etag = `${t.etag}x`;
        t.updated_by_name = "Teta Ineza";
        t.updated_at = new Date(Date.now() - 2 * 60_000).toISOString();
        return json(route, 409, {
          code: "CONFLICT",
          message: "Someone else saved this card first.",
          details: { server: { definition: t.draft, etag: t.etag, updated_by: 77, updated_by_name: "Teta Ineza", updated_at: t.updated_at } },
        });
      }
      const b = (body || {}) as { definition?: TemplateDefinition; name?: string };
      if (b.definition) t.draft = b.definition;
      if (b.name) t.name = b.name;
      t.draft_dirty = true;
      t.etag = `e${t.id}-${state.saves() + 1}`;
      return json(route, 200, { etag: t.etag, saved_at: new Date().toISOString(), issues: [], blockers: false }, { ETag: `"${t.etag}"` });
    }
    if (rest === "/reference") {
      if (opts.role !== "manager") return json(route, 403, { code: "FORBIDDEN", message: "You cannot change templates." });
      if (method === "DELETE") {
        if (!t.reference) return json(route, 404, { code: "NOT_FOUND", message: "This card has no example." });
        const asset_id = t.reference.asset_id;
        t.reference = null;
        return json(route, 200, { asset_id, deleted: true });
      }
      const buf = req.postDataBuffer() ?? Buffer.alloc(0);
      const raw = buf.toString("latin1");
      const part = /name="file"; filename="([^"]+)"\r\nContent-Type: ([^\r]+)\r\n\r\n/.exec(raw);
      const name = part?.[1] ?? "example.png";
      const mime = part?.[2] ?? "image/png";
      const id = ++assetId;
      if (part) {
        const start = part.index + part[0].length;
        const end = raw.lastIndexOf("\r\n--");
        uploads.set(id, { mime, body: buf.subarray(start, end > start ? end : buf.length) });
      }
      t.reference = { asset_id: id, url: `http://localhost:5001/api/report-card-templates/assets/${id}?sig=x`, mime, name };
      return json(route, 201, { reference: t.reference });
    }
    if (rest === "/reference/suggest") {
      if (!t.reference) return json(route, 404, { code: "NOT_FOUND", message: "Upload an example first." });
      return json(route, 200, { suggestion: MOCK_SUGGESTION });
    }
    if (rest === "/reference/build" && method === "POST") {
      if (opts.role !== "manager") return json(route, 403, { code: "FORBIDDEN", message: "You cannot change templates." });
      if (!aiBuild) return json(route, 422, { code: "AI_UNAVAILABLE", message: "AI is off for this school.", details: { tried: [] } });
      if (!t.reference) return json(route, 404, { code: "NOT_FOUND", message: "Upload an example first." });
      const stream = (req.headers()["accept"] || "").includes("text/event-stream");
      if (opts.buildDelay) await sleep(opts.buildDelay);
      let payload: Record<string, unknown> | null = null;
      if (!opts.buildFails) {
        const out = buildFromSpec(MOCK_BUILD_SPEC);
        const definition = { ...out.definition, name: t.name } as TemplateDefinition;
        t.draft = definition;
        t.draft_dirty = true;
        t.etag = `e${t.id}-ai${state.calls.filter((c) => /\/reference\/build$/.test(c.path)).length}`;
        payload = { definition, built: out.built, check: out.check, provider: "openrouter", model: "openrouter-vision", ms: 8400, draft_etag: t.etag };
      }
      if (stream && opts.buildStreamUrl) return route.continue({ url: opts.buildStreamUrl, postData: JSON.stringify(payload ?? { fail: true }) });
      if (!stream) {
        if (!payload) return json(route, 422, { code: "AI_UNAVAILABLE", message: "No AI provider could read the example.", details: { tried: [{ provider: "gemini", outcome: "timeout" }] } });
        return json(route, 200, payload);
      }
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream; charset=utf-8",
        headers: { ...CORS_HEADERS, "Cache-Control": "no-cache" },
        body: buildEventStream(payload, { fail: !payload }),
      });
    }
    if (rest === "/sample") return json(route, 404, { code: "NO_CLASS_DATA", message: "No class has cards yet." });
    if (rest === "/validate") return json(route, 200, { issues: opts.publishBlockers ?? [], blockers: !!opts.publishBlockers?.length, suggestions: [], engine_version: "2.0.0" });
    if (rest === "/publish-impact") return json(route, 200, { added: [], removed: [], entries: 0, classes: [], truncated: false });
    if (rest === "/versions") return json(route, 200, { versions: t.live ? [{ id: t.live.version_id, version: t.live.version, note: null, engine_version: "2.0.0", sha256: "x", published_by: 501, published_by_name: "Ishimwe Manager", published_at: t.live.published_at, live: true }] : [] });
    if (rest === "/bindings" && method === "PUT") {
      const b = (body || {}) as { bindings?: MockTemplate["bindings"] };
      const previous = t.bindings;
      t.bindings = (b.bindings || []).map((x, i) => ({ ...x, id: 50 + i, template_id: t.id }));
      return json(route, 200, { bindings: t.bindings, moved: [], previous });
    }
    if (rest === "/dry-run")
      return json(route, 200, {
        class_group: null, year: "2025-2026", term: "Term 2", view: "termly", base: null, issues: [], blockers: false, compute_errors: { draft: null, live: null },
        totals: { learners: 0, changed: 0, positions_changed: 0, grades_changed: 0, missing_marks: 0, class_overall: { draft: null, live: null, delta: null } },
        learners: [], averages: [], moved_averages: [], overflow_hints: [],
      });
    if (rest === "/publish" && method === "POST") {
      if (opts.publishBlockers?.length) return json(route, 422, { code: "BLOCKERS", message: "Fix the blockers first.", details: opts.publishBlockers });
      if (!t.bindings.length) return json(route, 422, { code: "NO_BINDING", message: "Choose which classes use this card first." });
      const version = (t.live?.version ?? 0) + 1;
      t.live = { version_id: 200 + version, version, definition: t.draft, published_at: new Date().toISOString() };
      t.status = "active";
      t.draft_dirty = false;
      t.etag = `${t.etag}p`;
      return json(route, 200, { version_id: t.live.version_id, version, unchanged: false, areas: ["marks"], detail: detail(t) }, { ETag: `"${t.etag}"` });
    }
    if (rest === "/archive") {
      t.status = "archived";
      return json(route, 200, { ...detail(t), removed_bindings: [] });
    }
    if (rest === "/unarchive") {
      t.status = t.live ? "active" : "draft";
      return json(route, 200, detail(t));
    }
    if (rest === "/pdf") return route.fulfill({ status: 200, contentType: "application/pdf", headers: { ...CORS_HEADERS, "X-Card-Count": "1" }, body: Buffer.from("%PDF-1.4\n%%EOF") });
    return json(route, 404, { code: "NOT_FOUND", message: `No mock for ${method} ${path}` });
  });

  return state;
}

/** Paths of the calls the page made that matched nothing specific (for debugging). */
export function unmocked(state: StudioMock): string[] {
  return state.calls.map((c) => `${c.method} ${c.path}`);
}
