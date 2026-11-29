import crypto from "crypto";
import type { Request } from "express";
import { Op } from "sequelize";
import {
  ReportCardAsset,
  ReportCardTemplate,
  ReportCardTemplateVersion,
  type AssetKind,
} from "../../models/ReportCardTemplate.models";
import fileServer from "../../utils/fileServer";
import { ctid } from "../../tenancy/keys";
import type { Theme } from "../../vendor/report-card-engine";
import { assetRefs, sha256 } from "./definition";
import { StudioError, notFound } from "./errors";
import { audit } from "./audit";
import { ASSET_KIND_LABEL, STUDIO_MESSAGES } from "./strings";

/**
 * Brand assets: logos, signatures, stamp (plan §6, V16, §14 "Uploads").
 *
 *  - The type is sniffed from the bytes (magic numbers), never trusted from
 *    the extension or the browser's Content-Type: PNG, JPEG, WebP, SVG.
 *  - At most 2 MB and 4096 px on either side. There is no image library on
 *    the server (no sharp), so oversized images are refused, not resized.
 *  - SVG is refused, not rewritten, when it carries <script>, on* handlers,
 *    <foreignObject>, external href / url(), entities or embedded documents.
 *  - Stored through utils/fileServer.ts (tenant-namespaced; "path" before
 *    "file") under a sha256 key, so the same image uploaded twice is one file.
 *  - Served through short-lived HMAC-signed URLs bound to tenant + asset, so
 *    <img> tags work without an Authorization header.
 */

export const MAX_ASSET_BYTES = 2 * 1024 * 1024;
export const MAX_ASSET_PX = 4096;
export const ASSET_KINDS: AssetKind[] = ["logo", "accreditation_logo", "signature", "stamp"];
const SIGNED_URL_TTL_S = 24 * 3600;

export type SniffedType = "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";
const EXT: Record<SniffedType, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" };

export function sniffImage(buf: Buffer): SniffedType | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  const head = buf.subarray(0, 4096).toString("utf8").replace(/^﻿/, "").trimStart();
  // The DOCTYPE may carry an internal subset ([<!ENTITY ...>]): still an SVG, refused later as unsafe.
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE\s+svg[^\[>]*(\[[\s\S]*?\]\s*)?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return "image/svg+xml";
  return null;
}

/** Reasons an SVG is unsafe on a card (empty = safe). */
export function unsafeSvgReasons(svg: string): string[] {
  const out: string[] = [];
  if (/<script\b/i.test(svg)) out.push("script");
  if (/\son[a-z]+\s*=/i.test(svg)) out.push("event handler");
  if (/<foreignObject\b/i.test(svg)) out.push("foreignObject");
  if (/<!ENTITY/i.test(svg)) out.push("entity");
  if (/<(iframe|embed|object|audio|video)\b/i.test(svg)) out.push("embedded content");
  if (/javascript:/i.test(svg)) out.push("javascript URL");
  // Only same-document (#id) and inline image data references are allowed.
  const hrefs = svg.matchAll(/(?:xlink:)?href\s*=\s*["']\s*([^"']*)["']/gi);
  for (const m of hrefs) if (!/^(#|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(m[1].trim())) out.push("external link");
  if (/url\(\s*["']?\s*(?!#|data:image\/)[^)]/i.test(svg)) out.push("external url()");
  if (/@import/i.test(svg)) out.push("@import");
  return [...new Set(out)];
}

/** Pixel size from the file header (null when it can't be read). */
export function imageSize(buf: Buffer, type: SniffedType): { width: number; height: number } | null {
  try {
    if (type === "image/png") return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (type === "image/jpeg") {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
      return null;
    }
    if (type === "image/webp") {
      const chunk = buf.toString("ascii", 12, 16);
      if (chunk === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === "VP8L") {
        const b = buf.readUInt32LE(21);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
      if (chunk === "VP8X") return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
      return null;
    }
    const svg = buf.subarray(0, 8192).toString("utf8");
    const tag = /<svg[^>]*>/i.exec(svg)?.[0] ?? "";
    const num = (name: string) => {
      const m = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([0-9.]+)`, "i").exec(tag);
      return m ? Math.round(Number(m[1])) : null;
    };
    const vb = /viewBox\s*=\s*["']\s*[-0-9.]+[\s,]+[-0-9.]+[\s,]+([0-9.]+)[\s,]+([0-9.]+)/i.exec(tag);
    const width = num("width") ?? (vb ? Math.round(Number(vb[1])) : null);
    const height = num("height") ?? (vb ? Math.round(Number(vb[2])) : null);
    return width && height ? { width, height } : null;
  } catch {
    return null;
  }
}

export interface AssetUploadInput {
  kind: AssetKind;
  role?: string | null;
  buffer: Buffer;
}

/** Validate, store and record an upload. Returns the asset and whether an identical one existed. */
export async function uploadAsset(req: Request, input: AssetUploadInput): Promise<{ asset: ReportCardAsset; deduped: boolean }> {
  const { buffer, kind } = input;
  const role = kind === "signature" ? (input.role ?? "").trim().slice(0, 32) || null : null;
  if (buffer.length > MAX_ASSET_BYTES) throw new StudioError(413, "TOO_LARGE", STUDIO_MESSAGES.tooLarge(MAX_ASSET_BYTES / 1024 / 1024));
  if (buffer.length === 0) throw new StudioError(415, "UNSUPPORTED_TYPE", STUDIO_MESSAGES.unsupportedType);
  const type = sniffImage(buffer);
  if (!type) throw new StudioError(415, "UNSUPPORTED_TYPE", STUDIO_MESSAGES.unsupportedType);
  if (type === "image/svg+xml") {
    const reasons = unsafeSvgReasons(buffer.toString("utf8"));
    if (reasons.length) throw new StudioError(422, "UNSAFE_SVG", STUDIO_MESSAGES.unsafeSvg, { reasons });
  }
  const size = imageSize(buffer, type);
  if (size && (size.width > MAX_ASSET_PX || size.height > MAX_ASSET_PX)) {
    throw new StudioError(413, "TOO_LARGE", STUDIO_MESSAGES.tooWide(MAX_ASSET_PX), size);
  }

  const sha = sha256(buffer);
  const same = await ReportCardAsset.findOne({ where: { sha256: sha, kind, role }, paranoid: true });
  if (same) return { asset: same, deduped: true };

  const anyCopy = await ReportCardAsset.findOne({ where: { sha256: sha }, paranoid: false });
  const fileKey = anyCopy?.file_key ?? `report-card-assets/${sha.slice(0, 2)}/${sha}.${EXT[type]}`;
  if (!anyCopy) {
    try {
      await fileServer.uploadFile(buffer, fileKey);
    } catch (e: any) {
      console.error("[report-card-studio] asset upload failed:", e?.message ?? e);
      throw new StudioError(502, "UPLOAD_FAILED", STUDIO_MESSAGES.uploadFailed);
    }
  }
  const asset = await ReportCardAsset.create({
    kind,
    role,
    file_key: fileKey,
    mime: type,
    width: size?.width ?? null,
    height: size?.height ?? null,
    bytes: buffer.length,
    sha256: sha,
    created_by: (req as any).user?.id ?? 0,
  } as any);
  await audit(req, {
    entity: "asset",
    entityId: asset.id,
    action: "upload",
    summary: `${ASSET_KIND_LABEL[kind] ?? kind}${role ? ` (${role})` : ""} uploaded`,
    details: { mime: type, bytes: buffer.length, width: size?.width ?? null, height: size?.height ?? null, sha256: sha },
  });
  return { asset, deduped: false };
}

// ─── signed URLs ─────────────────────────────────────────────────────────────

// Without a configured key a random per-process one is used: URLs then stop
// working after a restart, but they can never be forged with a known default.
const PROCESS_SECRET = crypto.randomBytes(32).toString("hex");
const secret = () => process.env.REPORT_CARD_ASSET_SECRET || process.env.JWT_SECRET || PROCESS_SECRET;

function signature(tid: number, id: number, exp: number): string {
  return crypto.createHmac("sha256", secret()).update(`${tid}:${id}:${exp}`).digest("base64url");
}

/** A signed, cacheable URL for an asset (expiry rounded to the hour so URLs repeat within an hour). */
export function signedAssetUrl(id: number, now = Date.now()): string {
  const tid = ctid();
  const exp = Math.ceil((now / 1000 + SIGNED_URL_TTL_S) / 3600) * 3600;
  return `/api/report-card-templates/assets/${id}?tid=${tid}&exp=${exp}&sig=${signature(tid, id, exp)}`;
}

export function verifyAssetSignature(id: number, exp: unknown, sig: unknown): boolean {
  const e = Number(exp);
  if (!Number.isInteger(e) || e * 1000 < Date.now() || typeof sig !== "string") return false;
  const expected = Buffer.from(signature(ctid(), id, e));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/** "asset:<id>" -> signed URL for every image a theme references. */
export function assetUrlMap(...themes: Array<Partial<Theme> | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of themes) for (const id of assetRefs(t)) out[`asset:${id}`] = signedAssetUrl(id);
  return out;
}

/** Ids of assets that exist (not deleted). */
export async function existingAssetIds(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await ReportCardAsset.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id"], raw: true });
  return new Set(rows.map((r: any) => Number(r.id)));
}

export async function readAsset(id: number): Promise<{ asset: ReportCardAsset; data: Buffer }> {
  const asset = await ReportCardAsset.findByPk(id, { paranoid: false });
  if (!asset) throw notFound(STUDIO_MESSAGES.assetNotFound);
  const data = await fileServer.downloadToBuffer(asset.file_key);
  return { asset, data };
}

/** Live template versions (and the brand kit) that reference an asset. */
export async function assetUsage(id: number, brandTheme: Partial<Theme> | null): Promise<string[]> {
  const used: string[] = [];
  if (assetRefs(brandTheme).includes(id)) used.push("brand kit");
  const live = await ReportCardTemplate.findAll({
    where: { current_version_id: { [Op.ne]: null } },
    attributes: ["id", "name", "current_version_id"],
  });
  const versionIds = live.map((t) => t.current_version_id!).filter(Boolean);
  if (!versionIds.length) return used;
  const versions = await ReportCardTemplateVersion.findAll({ where: { id: { [Op.in]: versionIds } }, attributes: ["id", "template_id", "version", "definition"] });
  for (const v of versions) {
    if (assetRefs(v.definition?.layout?.theme ?? null).includes(id)) {
      const t = live.find((x) => x.id === v.template_id);
      used.push(`${t?.name ?? "template"} v${v.version}`);
    }
  }
  return used;
}

export async function deleteAsset(req: Request, id: number, brandTheme: Partial<Theme> | null): Promise<void> {
  const asset = await ReportCardAsset.findByPk(id);
  if (!asset) throw notFound(STUDIO_MESSAGES.assetNotFound);
  const used = await assetUsage(id, brandTheme);
  if (used.length) throw new StudioError(409, "ASSET_IN_USE", STUDIO_MESSAGES.assetInUse(used.join(", ")), { used_by: used });
  await asset.destroy();
  await audit(req, { entity: "asset", entityId: id, action: "delete", summary: `${ASSET_KIND_LABEL[asset.kind] ?? asset.kind} deleted` });
}

export async function restoreAsset(req: Request, id: number): Promise<ReportCardAsset> {
  const asset = await ReportCardAsset.findByPk(id, { paranoid: false });
  if (!asset) throw notFound(STUDIO_MESSAGES.assetNotFound);
  if (asset.deleted_at) {
    await asset.restore();
    await audit(req, { entity: "asset", entityId: id, action: "restore", summary: `${ASSET_KIND_LABEL[asset.kind] ?? asset.kind} restored` });
  }
  return asset;
}

export function assetJson(a: ReportCardAsset) {
  return {
    id: a.id,
    ref: `asset:${a.id}`,
    kind: a.kind,
    role: a.role,
    mime: a.mime,
    width: a.width,
    height: a.height,
    bytes: a.bytes,
    sha256: a.sha256,
    url: signedAssetUrl(a.id),
    created_at: a.created_at,
    deleted: !!a.deleted_at,
  };
}
