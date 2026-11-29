/**
 * Asset endpoints the brand kit needs (base /api/report-card-templates):
 * upload with progress, list, delete and restore. The server answers
 * `{ asset, deduped }` for uploads and `{ asset }` for restore; older
 * shapes (a flat asset) are accepted too, so the UI never depends on which.
 */
import type { AxiosProgressEvent } from "axios";
import axios from "../../../../utils/axiosConfig";
import { call } from "../../api/errors";
import type { AssetKind } from "../../api/types";

const BASE = "/report-card-templates/assets";

export interface BrandAsset {
  id: number;
  ref: string;
  kind: AssetKind;
  role: string | null;
  mime: string;
  width: number | null;
  height: number | null;
  bytes: number;
  created_at?: string;
  deleted?: boolean;
}

export interface UploadOutcome {
  asset: BrandAsset;
  deduped: boolean;
}

function normalize(raw: unknown): BrandAsset {
  const o = (raw && typeof raw === "object" && "asset" in raw ? (raw as { asset: unknown }).asset : raw) as Partial<BrandAsset> & { id: number };
  return {
    id: Number(o.id),
    ref: typeof o.ref === "string" && o.ref ? o.ref : `asset:${o.id}`,
    kind: (o.kind || "logo") as AssetKind,
    role: o.role ?? null,
    mime: o.mime || "",
    width: o.width ?? null,
    height: o.height ?? null,
    bytes: Number(o.bytes || 0),
    created_at: o.created_at,
    deleted: !!o.deleted,
  };
}

export interface UploadInput {
  kind: AssetKind;
  role?: string | null;
  blob: Blob;
  name: string;
}

export const assetApi = {
  /** Multipart: kind and role BEFORE the file (the file server reads fields in order). */
  upload: (input: UploadInput, onProgress?: (pct: number) => void, signal?: AbortSignal) =>
    call(async (): Promise<UploadOutcome> => {
      const form = new FormData();
      form.append("kind", input.kind);
      if (input.role) form.append("role", input.role);
      form.append("file", input.blob, input.name);
      const res = await axios.post(BASE, form, {
        signal,
        onUploadProgress: (e: AxiosProgressEvent) => {
          if (onProgress && e.total) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
        },
      });
      const data = res.data as { deduped?: boolean };
      return { asset: normalize(res.data), deduped: !!data?.deduped };
    }),
  list: (kind?: AssetKind) =>
    call(async () => {
      const res = await axios.get<{ assets: unknown[] }>(BASE, { params: kind ? { kind } : {} });
      return (res.data.assets || []).map(normalize).filter((a) => !a.deleted);
    }),
  remove: (id: number) => call(async () => (await axios.delete<{ id: number; deleted: boolean }>(`${BASE}/${id}`)).data),
  restore: (id: number) => call(async () => normalize((await axios.post(`${BASE}/${id}/restore`)).data)),
};
