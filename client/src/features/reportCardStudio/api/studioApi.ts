/**
 * Typed client for /api/report-card-templates (server routes/reportCardTemplates.ts).
 * The server answers in its own flat shapes; every call here converts them
 * into the Studio store's types (api/types.ts), so the store and the shell
 * never see wire shapes. All calls throw StudioApiError; writes that need
 * optimistic concurrency take the etag and send it as If-Match.
 *
 * Data-entry endpoints (plan 11.4) live in features/reportCardDataEntry/api.
 * The manager / versions / bindings / dry-run client with the full wire
 * types is manager/api.ts; the converters below are shared with it.
 */
import axios from "../../../utils/axiosConfig";
import type { AxiosProgressEvent } from "axios";
import type { TemplateDefinition, Theme } from "../../../vendor/report-card-engine";
import type { CardSchool } from "../../../components/ReportCard/blocks";
import { call } from "./errors";
import { toStoreDetail, toStoreSummary, toWireDetail } from "../manager/api";
import type { DryRunBody, DryRunResult } from "../manager/types";
import type {
  AssetResult,
  AssetUploadBody,
  BrandResult,
  CreateTemplateBody,
  PresetResult,
  PublishBody,
  PublishResult,
  ResolveQuery,
  ResolveResult,
  SampleQuery,
  SampleResult,
  SaveDraftBody,
  SaveDraftResult,
  StudioStatus,
  TemplateBinding,
  TemplateDetail,
  TemplateSummary,
  TemplateVersion,
  ValidateResult,
  VerifyResult,
} from "./types";

const BASE = "/report-card-templates";
type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === "object" ? (v as Loose) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const cleanEtag = (v: unknown): string | null => (typeof v === "string" && v ? v.replace(/^W\//, "").replace(/"/g, "") : null);
const ifMatch = (etag: string | null | undefined) => (etag ? { headers: { "If-Match": `"${etag}"` } } : {});

/** A server detail as the store's TemplateDetail. A template without a draft opens its live definition. */
function detailOf(raw: unknown, headerEtag?: unknown): TemplateDetail {
  const wire = toWireDetail(raw, headerEtag);
  const out = toStoreDetail(wire) ?? (wire.live ? toStoreDetail({ ...wire, draft: wire.live.definition }) : null);
  if (!out) throw new Error("The template has no definition.");
  return out;
}

const summaryOf = (raw: unknown): TemplateSummary => toStoreSummary(toWireDetail(raw));

function versionOf(raw: unknown): TemplateVersion {
  const v = obj(raw);
  return {
    id: num(v.id) ?? 0,
    version: num(v.version) ?? 0,
    note: str(v.note),
    engine_version: str(v.engine_version) ?? "",
    definition_sha256: str(v.sha256) ?? "",
    published_by: num(v.published_by) != null ? { id: num(v.published_by)!, name: str(v.published_by_name) ?? "" } : null,
    published_at: str(v.published_at) ?? "",
  };
}

function sampleOf(raw: unknown): SampleResult {
  const r = obj(raw);
  const cg = obj(r.class_group);
  const school = obj(r.school);
  return {
    class_group_id: num(cg.id) ?? num(r.class_group_id) ?? 0,
    term: num(r.term_number) ?? (typeof r.term === "number" ? r.term : null),
    cohort: r.cohort as SampleResult["cohort"],
    classes: Array.isArray(r.classes)
      ? r.classes.map((c) => {
          const o = obj(c);
          return { id: num(o.class_group_id) ?? num(o.id) ?? 0, name: str(o.class_name) ?? str(o.name) ?? "" };
        })
      : [],
    school: (str(school.name) ? (school as unknown as CardSchool) : null) as CardSchool,
  };
}

export const studioApi = {
  /** Flag + rights (GET /flags): whether the Studio is on for this school. */
  status: () =>
    call(async () => {
      const r = obj((await axios.get<unknown>(`${BASE}/flags`)).data);
      return { enabled: r.studio_enabled === true, can_manage: r.can_manage === true, can_view: r.can_view === true } satisfies StudioStatus;
    }),

  list: () => call(async () => ((await axios.get<{ templates: unknown[] }>(BASE)).data.templates || []).map(summaryOf)),
  create: (body: CreateTemplateBody) =>
    call(async () => {
      const res = await axios.post<unknown>(BASE, body);
      return detailOf(res.data, res.headers?.etag);
    }),
  get: (id: number) =>
    call(async () => {
      const res = await axios.get<unknown>(`${BASE}/${id}`);
      return detailOf(res.data, res.headers?.etag);
    }),
  /** Autosave; `name` renames in the same request (V20). */
  saveDraft: (id: number, body: SaveDraftBody, etag: string | null) =>
    call(async () => {
      const res = await axios.patch<Loose>(`${BASE}/${id}/draft`, body, ifMatch(etag));
      return {
        etag: cleanEtag(res.data?.etag) ?? cleanEtag(res.headers?.etag) ?? "",
        draft_updated_at: str(res.data?.saved_at) ?? new Date().toISOString(),
      } satisfies SaveDraftResult;
    }),
  validate: (id: number, definition: TemplateDefinition) =>
    call(async () => (await axios.post<ValidateResult>(`${BASE}/${id}/validate`, { definition })).data),
  dryRun: (id: number, body: DryRunBody) => call(async () => (await axios.post<DryRunResult>(`${BASE}/${id}/dry-run`, body)).data),
  publish: (id: number, body: PublishBody, etag: string | null) =>
    call(async () => {
      const res = await axios.post<Loose>(`${BASE}/${id}/publish`, body, ifMatch(etag));
      const detail = toWireDetail(res.data?.detail, res.headers?.etag);
      const live = detail.live;
      return {
        version: {
          id: num(res.data?.version_id) ?? live?.version_id ?? 0,
          version: num(res.data?.version) ?? live?.version ?? 0,
          note: live?.note ?? null,
          engine_version: live?.engine_version ?? "",
          definition_sha256: "",
          published_by: live?.published_by != null ? { id: live.published_by, name: live.published_by_name ?? "" } : null,
          published_at: live?.published_at ?? new Date().toISOString(),
        },
        template: toStoreSummary(detail),
        etag: detail.etag ?? "",
      } satisfies PublishResult;
    }),
  versions: (id: number) => call(async () => ((await axios.get<{ versions: unknown[] }>(`${BASE}/${id}/versions`)).data.versions || []).map(versionOf)),
  /** Puts a version back into the draft; returns the new detail. */
  restoreVersion: (id: number, version: number, etag?: string | null) =>
    call(async () => {
      const res = await axios.post<Loose>(`${BASE}/${id}/versions/${version}/restore`, {}, ifMatch(etag));
      return detailOf(res.data?.detail ?? res.data, res.data?.etag ?? res.headers?.etag);
    }),
  putBindings: (id: number, bindings: TemplateBinding[]) =>
    call(async () => {
      const body = { bindings: bindings.map((b) => ({ scope: b.scope, scope_id: b.scope === "tenant" ? null : b.scope_id, card_kind: b.card_kind })) };
      return ((await axios.put<{ bindings: TemplateBinding[] }>(`${BASE}/${id}/bindings`, body)).data.bindings || []) as TemplateBinding[];
    }),
  archive: (id: number) => call(async () => summaryOf((await axios.post<unknown>(`${BASE}/${id}/archive`)).data)),
  unarchive: (id: number, bindings?: TemplateBinding[]) =>
    call(async () => summaryOf((await axios.post<unknown>(`${BASE}/${id}/unarchive`, bindings?.length ? { bindings } : {})).data)),
  /** The preview class: a real class of the school (term by number or name). */
  sample: (id: number, q: SampleQuery = {}) =>
    call(async () => sampleOf((await axios.get<unknown>(`${BASE}/${id}/sample`, { params: { class_group_id: q.class_group_id ?? undefined, term: q.term ?? undefined } })).data)),

  getBrand: () =>
    call(async () => {
      const res = await axios.get<BrandResult>(`${BASE}/brand`);
      return { ...res.data, etag: cleanEtag(res.data?.etag) ?? cleanEtag(res.headers?.etag) ?? "" };
    }),
  patchBrand: (theme: Partial<Theme>, etag: string | null) =>
    call(async () => {
      const res = await axios.patch<BrandResult>(`${BASE}/brand`, { theme }, ifMatch(etag));
      return { ...res.data, etag: cleanEtag(res.data?.etag) ?? cleanEtag(res.headers?.etag) ?? "" };
    }),

  /** Multipart: kind and role go BEFORE the file (the file server reads fields in order). */
  uploadAsset: (body: AssetUploadBody, onProgress?: (pct: number) => void) =>
    call(async () => {
      const form = new FormData();
      form.append("kind", body.kind);
      if (body.role) form.append("role", body.role);
      form.append("file", body.file);
      const res = await axios.post<Loose>(`${BASE}/assets`, form, {
        onUploadProgress: (e: AxiosProgressEvent) => {
          if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
        },
      });
      return (res.data?.asset ?? res.data) as AssetResult;
    }),
  /** The image bytes (signed-in fetch; the server also serves signed URLs). */
  assetBlob: (id: number) => call(async () => (await axios.get<Blob>(`${BASE}/assets/${id}`, { responseType: "blob" })).data),
  deleteAsset: (id: number) => call(async () => (await axios.delete<{ id: number; deleted: boolean }>(`${BASE}/assets/${id}`)).data),

  resolve: (q: ResolveQuery) =>
    call(async () => {
      const r = obj((await axios.get<unknown>(`${BASE}/resolve`, { params: q })).data);
      return (r.template ? (r.template as ResolveResult) : null) satisfies ResolveResult | null;
    }),
  presets: () => call(async () => (await axios.get<{ presets: PresetResult[] }>(`${BASE}/presets`)).data.presets || []),
  /** Public verification (no sign-in): GET /api/report-card-verify/:code?v&tid. */
  verify: (code: string, params: { v?: string | number | null; tid?: string | number | null } = {}) =>
    call(async () => (await axios.get<VerifyResult>(`/report-card-verify/${encodeURIComponent(code)}`, { params: { v: params.v ?? undefined, tid: params.tid ?? undefined } })).data),
};

export type StudioApi = typeof studioApi;
