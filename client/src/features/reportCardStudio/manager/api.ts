/**
 * Client for the manager / versions / bindings / coverage / publish
 * endpoints, typed against the server's own responses
 * (routes/reportCardTemplates.ts). Responses are normalised here so the UI
 * also copes with the older client wire shape (TemplateDetail with a
 * nested `template`). Every call throws StudioApiError.
 */
import axios, { API_BASE_URL } from "../../../utils/axiosConfig";
import type { AxiosProgressEvent } from "axios";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { StudioApiError, call } from "../api/errors";
import { readEventStream } from "../api/eventStream";
import type { TemplateDetail as StoreDetail, TemplateLive, TemplateSummary } from "../api/types";
import type {
  AiBuildEvent,
  AiBuildResult,
  AiBuildStage,
  BindingsResult,
  CoverageResult,
  CycleClass,
  DryRunBody,
  DryRunResult,
  LibraryBody,
  LibraryItem,
  LibraryList,
  ManagerTemplate,
  PublishResult,
  ReferenceSuggestion,
  RestoreResult,
  StudioFlags,
  SuggestionChange,
  TemplateBinding,
  TemplateReference,
  ThumbSummary,
  ValidateResult,
  VersionDetail,
  VersionRow,
  WireDetail,
  WirePreset,
} from "./types";

const BASE = "/report-card-templates";

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === "object" ? (v as Loose) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : v instanceof Date ? v.toISOString() : null);
const isDefinition = (v: unknown): v is TemplateDefinition => !!v && typeof v === "object" && !!(v as Loose).layout && !!(v as Loose).structure;
const cleanEtag = (v: unknown): string | null => (typeof v === "string" && v ? v.replace(/^W\//, "").replace(/"/g, "") : null);
const ifMatch = (etag: string | null | undefined) => (etag ? { headers: { "If-Match": etag } } : {});

function bindingsOf(v: unknown): TemplateBinding[] {
  if (!Array.isArray(v)) return [];
  return v.map((b) => {
    const o = obj(b);
    const scope = (o.scope as TemplateBinding["scope"]) || "tenant";
    return {
      scope,
      scope_id: scope === "tenant" ? null : num(o.scope_id),
      card_kind: (o.card_kind as TemplateBinding["card_kind"]) || "any",
      label: str(o.label),
    };
  });
}

/** A template's reference example (GET /:id, POST /:id/reference), or null. */
export function referenceOf(raw: unknown): TemplateReference | null {
  const r = obj(raw);
  const assetId = num(r.asset_id) ?? num(r.id);
  const url = str(r.url);
  if (assetId == null || !url) return null;
  return { asset_id: assetId, url, mime: str(r.mime) ?? str(r.mime_type) ?? "image/png", name: str(r.name) ?? str(r.original_name) ?? "" };
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** One shared library card; null when the row carries no usable definition. */
export function libraryItemOf(raw: unknown): LibraryItem | null {
  const r = obj(raw);
  const id = num(r.id);
  if (id == null || !isDefinition(r.definition)) return null;
  return {
    id,
    name: str(r.name) ?? "",
    description: str(r.description),
    tags: strings(r.tags),
    preset_of: str(r.preset_of),
    orientation: r.orientation === "landscape" ? "landscape" : r.definition.layout.page.orientation === "landscape" ? "landscape" : "portrait",
    definition: r.definition,
    source_school: str(r.source_school),
    version: num(r.version) ?? 1,
    updated_at: str(r.updated_at) ?? "",
  };
}

const PRESETS_OF_SUGGESTION = new Set(["normal", "tvet", "cambridge", "blank"]);

/** The AI suggestion, keeping only changes that are a label and an object patch. */
export function suggestionOf(raw: unknown): ReferenceSuggestion {
  const r = obj(obj(raw).suggestion ?? raw);
  const changes: SuggestionChange[] = Array.isArray(r.changes)
    ? r.changes.flatMap((c) => {
        const o = obj(c);
        const label = str(o.label);
        return label && o.patch && typeof o.patch === "object" && !Array.isArray(o.patch) ? [{ label, patch: o.patch as Record<string, unknown> }] : [];
      })
    : [];
  const preset = typeof r.preset === "string" && PRESETS_OF_SUGGESTION.has(r.preset) ? (r.preset as ReferenceSuggestion["preset"]) : "blank";
  return { preset, orientation: r.orientation === "landscape" ? "landscape" : "portrait", changes, ...(str(r.notes) ? { notes: str(r.notes)! } : {}) };
}

const BUILD_STAGES = new Set<AiBuildStage>(["reading", "provider", "building", "saving", "done", "error"]);

/** One progress event of the build stream, or null when it isn't one. */
export function buildEventOf(raw: unknown): AiBuildEvent | null {
  const r = obj(raw);
  const stage = r.stage as AiBuildStage;
  if (!BUILD_STAGES.has(stage)) return null;
  const provider = str(r.provider);
  const message = str(r.message);
  return { stage, ...(provider ? { provider } : {}), ...(message ? { message } : {}) };
}

/** The build answer; throws when it carries no usable definition. */
export function buildResultOf(raw: unknown, headerEtag?: unknown): AiBuildResult {
  const r = obj(raw);
  if (!isDefinition(r.definition)) throw new StudioApiError("AI_INVALID", "The AI answer had no card in it.", 502);
  return {
    definition: r.definition,
    built: strings(r.built),
    check: strings(r.check),
    provider: str(r.provider) ?? "",
    model: str(r.model) ?? "",
    ms: num(r.ms) ?? 0,
    draft_etag: cleanEtag(r.draft_etag) ?? cleanEtag(r.etag) ?? cleanEtag(headerEtag) ?? "",
  };
}

/** Same headers as the app's axios instance (session token + MIS token). */
function streamHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
  try {
    const token = localStorage.getItem("tm_auth_token");
    if (token) h.Authorization = `Bearer ${token}`;
    const mis = localStorage.getItem("misToken");
    if (mis) h["x-mis-token"] = mis;
  } catch {
    /* storage blocked: the cookie session still applies */
  }
  return h;
}

const aborted = () => new StudioApiError("ABORTED", "Stopped.");
const isAbort = (e: unknown, signal?: AbortSignal) => !!signal?.aborted || (e instanceof Error && e.name === "AbortError");
const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
/** A { code, message, details } refusal, from a body or an error event. */
function errorOf(raw: unknown, status: number, fallback: string): StudioApiError {
  const r = obj(raw);
  return new StudioApiError(str(r.code) ?? (status === 403 ? "FORBIDDEN" : "UNKNOWN"), str(r.message) ?? fallback, status, r.details);
}

export interface BuildOptions {
  onEvent?: (e: AiBuildEvent) => void;
  signal?: AbortSignal;
}

const canStream = () => typeof fetch === "function" && typeof TextDecoder === "function" && typeof ReadableStream === "function";

/** The plain JSON call (older servers, or no streaming in this browser). */
async function buildPlain(id: number, { onEvent, signal }: BuildOptions): Promise<AiBuildResult> {
  onEvent?.({ stage: "reading" });
  let res: { data: unknown; headers?: unknown };
  try {
    res = await call(() => axios.post<unknown>(`${BASE}/${id}/reference/build`, {}, { timeout: 120_000, signal }));
  } catch (e) {
    if (signal?.aborted) throw aborted();
    throw e;
  }
  const out = buildResultOf(res.data, obj(res.headers).etag);
  onEvent?.({ stage: "done" });
  return out;
}

/** POST /:id/reference/build with progress events; falls back to the plain call when streaming can't start. */
async function buildStreamed(id: number, opts: BuildOptions): Promise<AiBuildResult> {
  const { onEvent, signal } = opts;
  if (signal?.aborted) throw aborted();
  if (!canStream()) return buildPlain(id, opts);
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${BASE}/${id}/reference/build`, { method: "POST", headers: streamHeaders(), credentials: "include", body: "{}", signal });
  } catch (e) {
    if (isAbort(e, signal)) throw aborted();
    // The stream couldn't even start (proxy, browser quirk): one plain call instead.
    return buildPlain(id, opts);
  }
  if (!res.ok) throw errorOf(parseJson(await res.text().catch(() => "")), res.status, res.statusText || "The build failed.");
  const type = res.headers.get("Content-Type") || "";
  if (!type.includes("text/event-stream") || !res.body) {
    // A server that ignores the Accept header answers with the plain JSON.
    return buildResultOf(parseJson(await res.text()), res.headers.get("ETag"));
  }
  let failure: StudioApiError | null = null;
  try {
    for await (const m of readEventStream(res.body)) {
      const data = parseJson(m.data);
      const r = obj(data);
      if (m.event === "result") {
        if (!isDefinition(r.definition) && (r.code || r.error)) throw errorOf(data, num(r.status) ?? 422, "The build failed.");
        const out = buildResultOf(data);
        onEvent?.({ stage: "done" });
        return out;
      }
      if (m.event === "error") {
        failure = errorOf(data, num(r.status) ?? 422, "The build failed.");
        continue;
      }
      const ev = buildEventOf(data);
      if (!ev) continue;
      if (ev.stage === "error") failure = errorOf({ code: r.code ?? "AI_UNAVAILABLE", message: ev.message, details: r.details }, num(r.status) ?? 422, "The build failed.");
      onEvent?.(ev);
    }
  } catch (e) {
    if (isAbort(e, signal)) throw aborted();
    throw e instanceof StudioApiError ? e : new StudioApiError("NETWORK", e instanceof Error ? e.message : "The connection dropped.");
  }
  throw failure ?? new StudioApiError("NETWORK", "The connection closed before the card was ready.");
}

/** One list row or detail, in either wire shape, as the manager shows it. */
export function toManagerTemplate(raw: unknown): ManagerTemplate {
  const r = obj(raw);
  // Older shape: { template: {...}, draft, live }
  const t = r.template && typeof r.template === "object" && !("layout" in obj(r.template)) ? { ...obj(r.template), draft: r.draft, live: r.live } : r;
  const live = obj(t.live);
  const liveVersion = num(live.version) ?? num(t.current_version);
  const by = t.draft_updated_by;
  const thumbRaw = t.thumbnail;
  const draftDef = isDefinition(t.draft) ? t.draft : null;
  const liveDef = isDefinition(live.definition) ? live.definition : null;
  return {
    id: num(t.id) ?? 0,
    name: str(t.name) ?? "",
    preset_of: str(t.preset_of),
    status: (t.status as ManagerTemplate["status"]) || "draft",
    liveVersion,
    liveVersionId: num(live.version_id) ?? num(t.current_version_id),
    publishedAt: str(live.published_at),
    dirty: typeof t.draft_dirty === "boolean" ? t.draft_dirty : !!t.has_unpublished_edits,
    bindings: bindingsOf(t.bindings),
    updatedAt: str(t.updated_at),
    draftUpdatedAt: str(t.draft_updated_at),
    draftUpdatedByName: str(t.draft_updated_by_name) ?? (by && typeof by === "object" ? str(obj(by).name) : null),
    thumbnailDef: isDefinition(thumbRaw) ? thumbRaw : (draftDef ?? liveDef),
    thumbnail: thumbRaw && !isDefinition(thumbRaw) && typeof thumbRaw === "object" ? (thumbRaw as ThumbSummary) : null,
  };
}

/** A detail in the server's flat shape, whichever shape arrived. */
export function toWireDetail(raw: unknown, headerEtag?: unknown): WireDetail {
  const r = obj(raw);
  const nested = r.template && typeof r.template === "object" ? obj(r.template) : null;
  const t = nested ? { ...nested, draft: r.draft, live: r.live, etag: r.etag } : r;
  const live = t.live ? obj(t.live) : null;
  return {
    id: num(t.id) ?? 0,
    name: str(t.name) ?? "",
    preset_of: str(t.preset_of),
    status: (t.status as WireDetail["status"]) || "draft",
    draft: isDefinition(t.draft) ? t.draft : null,
    etag: cleanEtag(t.etag) ?? cleanEtag(headerEtag),
    draft_updated_at: str(t.draft_updated_at),
    draft_updated_by: num(t.draft_updated_by) ?? (t.draft_updated_by && typeof t.draft_updated_by === "object" ? num(obj(t.draft_updated_by).id) : null),
    draft_updated_by_name: str(t.draft_updated_by_name) ?? (t.draft_updated_by && typeof t.draft_updated_by === "object" ? str(obj(t.draft_updated_by).name) : null),
    draft_dirty: typeof t.draft_dirty === "boolean" ? t.draft_dirty : !!t.has_unpublished_edits,
    live:
      live && isDefinition(live.definition)
        ? {
            version_id: num(live.version_id) ?? 0,
            version: num(live.version) ?? 0,
            definition: live.definition,
            note: str(live.note),
            engine_version: str(live.engine_version) ?? "",
            published_at: str(live.published_at) ?? "",
            published_by: num(live.published_by),
            published_by_name: str(live.published_by_name),
          }
        : null,
    bindings: bindingsOf(t.bindings),
    brand: { theme: (obj(obj(t.brand).theme) as WireDetail["brand"]["theme"]) ?? {}, etag: str(obj(t.brand).etag) },
    assets: (obj(t.assets) as Record<string, string>) ?? {},
    reference: referenceOf(t.reference),
    created_at: str(t.created_at),
    updated_at: str(t.updated_at),
    removed_bindings: r.removed_bindings ? bindingsOf(r.removed_bindings) : undefined,
  };
}

/** The Studio store's TemplateSummary for a detail (used after publish / restore). */
export function toStoreSummary(d: WireDetail, previous?: TemplateSummary | null): TemplateSummary {
  return {
    id: d.id,
    name: d.name,
    preset_of: d.preset_of,
    status: d.status,
    current_version_id: d.live?.version_id ?? null,
    current_version: d.live?.version ?? null,
    has_unpublished_edits: d.draft_dirty,
    bindings: d.bindings,
    versions_count: Math.max(previous?.versions_count ?? 0, d.live?.version ?? 0),
    updated_at: d.updated_at ?? new Date().toISOString(),
    draft_updated_at: d.draft_updated_at,
    draft_updated_by: d.draft_updated_by != null ? { id: d.draft_updated_by, name: d.draft_updated_by_name ?? "" } : null,
    thumbnail: d.draft ?? d.live?.definition ?? null,
  };
}

export const toStoreLive = (d: WireDetail): TemplateLive | null =>
  d.live ? { version_id: d.live.version_id, version: d.live.version, definition: d.live.definition, published_at: d.live.published_at } : null;

/** The Studio store's TemplateDetail (for templateLoaded after a restore). */
export const toStoreDetail = (d: WireDetail, previous?: TemplateSummary | null): StoreDetail | null =>
  d.draft ? { template: toStoreSummary(d, previous), draft: d.draft, live: toStoreLive(d), etag: d.etag ?? "" } : null;

function versionRow(raw: unknown): VersionRow {
  const v = obj(raw);
  const by = v.published_by;
  return {
    id: num(v.id) ?? 0,
    version: num(v.version) ?? 0,
    note: str(v.note),
    engine_version: str(v.engine_version) ?? "",
    sha256: str(v.sha256) ?? str(v.definition_sha256),
    published_by_name: str(v.published_by_name) ?? (by && typeof by === "object" ? str(obj(by).name) : null),
    published_at: str(v.published_at) ?? "",
    live: !!v.live,
  };
}

export const managerApi = {
  flags: () => call(async () => (await axios.get<StudioFlags>(`${BASE}/flags`)).data),

  list: (opts: { archived?: boolean } = {}) =>
    call(async () => {
      const res = await axios.get<{ templates: unknown[] }>(BASE, { params: opts.archived ? { archived: 1 } : undefined });
      return (res.data.templates || []).map(toManagerTemplate);
    }),

  get: (id: number) =>
    call(async () => {
      const res = await axios.get<unknown>(`${BASE}/${id}`);
      return toWireDetail(res.data, res.headers?.etag);
    }),

  create: (body: { from: string; name: string }) =>
    call(async () => {
      const res = await axios.post<unknown>(BASE, body);
      return toWireDetail(res.data, res.headers?.etag);
    }),

  presets: () => call(async () => ((await axios.get<{ presets: WirePreset[] }>(`${BASE}/presets`)).data.presets || []).filter((p) => isDefinition(p.definition))),

  versions: (id: number) => call(async () => ((await axios.get<{ versions: unknown[] }>(`${BASE}/${id}/versions`)).data.versions || []).map(versionRow)),

  version: (id: number, v: number) => call(async () => (await axios.get<VersionDetail>(`${BASE}/${id}/versions/${v}`)).data),

  restore: (id: number, v: number, etag: string | null) =>
    call(async () => {
      const res = await axios.post<unknown>(`${BASE}/${id}/versions/${v}/restore`, {}, ifMatch(etag));
      const r = obj(res.data);
      // Older shape: the detail itself.
      if (!r.detail) {
        const detail = toWireDetail(r, res.headers?.etag);
        return { etag: detail.etag ?? "", previous: { definition: null, etag: null }, detail } satisfies RestoreResult;
      }
      const detail = toWireDetail(r.detail);
      const prev = obj(r.previous);
      return {
        etag: cleanEtag(r.etag) ?? detail.etag ?? "",
        previous: { definition: isDefinition(prev.definition) ? prev.definition : null, etag: cleanEtag(prev.etag) },
        detail,
      } satisfies RestoreResult;
    }),

  /** Put a whole definition back into the draft (Undo of a restore). */
  saveDraft: (id: number, definition: TemplateDefinition, etag: string | null) =>
    call(async () => {
      const res = await axios.patch<{ etag?: string }>(`${BASE}/${id}/draft`, { definition }, ifMatch(etag));
      return { etag: cleanEtag(res.data?.etag) ?? cleanEtag(res.headers?.etag) ?? "" };
    }),

  putBindings: (id: number, bindings: TemplateBinding[]) =>
    call(async () => {
      const body = { bindings: bindings.map((b) => ({ scope: b.scope, scope_id: b.scope === "tenant" ? null : b.scope_id, card_kind: b.card_kind })) };
      const r = obj((await axios.put<unknown>(`${BASE}/${id}/bindings`, body)).data);
      return {
        bindings: bindingsOf(r.bindings),
        moved: Array.isArray(r.moved) ? (r.moved as BindingsResult["moved"]) : [],
        previous: bindingsOf(r.previous),
      } satisfies BindingsResult;
    }),

  archive: (id: number) =>
    call(async () => {
      const r = obj((await axios.post<unknown>(`${BASE}/${id}/archive`)).data);
      return toWireDetail(r.template && !r.id ? { ...obj(r.template), removed_bindings: r.removed_bindings } : r);
    }),

  unarchive: (id: number, bindings?: TemplateBinding[]) =>
    call(async () => {
      const body = bindings?.length ? { bindings: bindings.map((b) => ({ scope: b.scope, scope_id: b.scope_id, card_kind: b.card_kind })) } : {};
      const r = obj((await axios.post<unknown>(`${BASE}/${id}/unarchive`, body)).data);
      return toWireDetail(r.template && !r.id ? r.template : r);
    }),

  /** School brand kit with signed URLs for its images (thumbnails). */
  brand: () =>
    call(async () => {
      const r = obj((await axios.get<unknown>(`${BASE}/brand`)).data);
      return { theme: obj(r.theme) as WireDetail["brand"]["theme"], assets: obj(r.assets) as Record<string, string> };
    }),

  coverage: () => call(async () => (await axios.get<CoverageResult>(`${BASE}/coverage`)).data),

  /** Classes of a term with their report cycle (names, programme, open cycle). */
  cycles: (term: string, academicYear: string) =>
    call(async () => {
      const res = await axios.get<{ data?: { classes?: CycleClass[] } }>("/report-cycles", { params: { term, academic_year: academicYear } });
      return res.data?.data?.classes ?? [];
    }),

  validate: (id: number, definition?: TemplateDefinition) =>
    call(async () => (await axios.post<ValidateResult>(`${BASE}/${id}/validate`, definition ? { definition } : {})).data),

  dryRun: (id: number, body: DryRunBody) => call(async () => (await axios.post<DryRunResult>(`${BASE}/${id}/dry-run`, body)).data),

  publish: (id: number, note: string | null, etag: string | null) =>
    call(async () => {
      const res = await axios.post<unknown>(`${BASE}/${id}/publish`, note ? { note } : {}, ifMatch(etag));
      const r = obj(res.data);
      const detail = toWireDetail(r.detail ?? r.template ?? r, res.headers?.etag);
      const v = r.version && typeof r.version === "object" ? obj(r.version) : null;
      return {
        version_id: num(r.version_id) ?? num(v?.id) ?? detail.live?.version_id ?? 0,
        version: (v ? num(v.version) : num(r.version)) ?? detail.live?.version ?? 0,
        unchanged: !!r.unchanged,
        areas: Array.isArray(r.areas) ? (r.areas as string[]) : [],
        detail,
      } satisfies PublishResult;
    }),
};

/** Shared library, reference example and AI suggestion endpoints (separate so tests can mock them alone). */
export const startApi = {
  /** Cards every school can start from (GET /library). */
  library: () =>
    call(async () => {
      const r = obj((await axios.get<unknown>(`${BASE}/library`)).data);
      const items = Array.isArray(r.items) ? r.items.map(libraryItemOf).filter((x): x is LibraryItem => !!x) : [];
      return { items, can_manage: r.can_manage === true } satisfies LibraryList;
    }),

  /** Copy a template's live version into the library (logos and signatures are dropped). */
  publishToLibrary: (body: LibraryBody & { template_id: number }) =>
    call(async () => {
      const r = obj((await axios.post<unknown>(`${BASE}/library`, body)).data);
      const item = libraryItemOf(r.item ?? r);
      if (!item) throw new Error("The library answered without the card.");
      return item;
    }),

  updateLibrary: (id: number, body: LibraryBody) =>
    call(async () => {
      const r = obj((await axios.patch<unknown>(`${BASE}/library/${id}`, body)).data);
      return libraryItemOf(r.item ?? r);
    }),

  removeLibrary: (id: number) => call(async () => void (await axios.delete(`${BASE}/library/${id}`))),

  /** Multipart: optional fields BEFORE the file (the file server reads fields in order). */
  uploadReference: (id: number, file: File, onProgress?: (pct: number) => void) =>
    call(async () => {
      const form = new FormData();
      form.append("name", file.name);
      form.append("file", file);
      const res = await axios.post<unknown>(`${BASE}/${id}/reference`, form, {
        onUploadProgress: (e: AxiosProgressEvent) => {
          if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
        },
      });
      const r = obj(res.data);
      return referenceOf(r.reference ?? r);
    }),

  removeReference: (id: number) => call(async () => void (await axios.delete(`${BASE}/${id}/reference`))),

  /** The template's reference (from its detail). */
  reference: (id: number) => call(async () => referenceOf(obj((await axios.get<unknown>(`${BASE}/${id}`)).data).reference)),

  suggest: (id: number) => call(async () => suggestionOf((await axios.post<unknown>(`${BASE}/${id}/reference/suggest`, {}, { timeout: 120_000 })).data)),

  /** Build the whole card from the example with AI; the server saves it as the draft. Progress through onEvent. */
  build: (id: number, opts: BuildOptions = {}) => buildStreamed(id, opts),
};

export type ManagerApi = typeof managerApi;
export type StartApi = typeof startApi;
