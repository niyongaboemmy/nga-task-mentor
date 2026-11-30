import { execFile } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import type { Request } from "express";
import { ReportCardAsset, ReportCardTemplate } from "../../models/ReportCardTemplate.models";
import fileServer from "../../utils/fileServer";
import { signedAssetUrl, sniffImage } from "./assets";
import { audit } from "./audit";
import { sha256 } from "./definition";
import { StudioError, notFound } from "./errors";
import { REFERENCE_MESSAGES, STUDIO_MESSAGES } from "./strings";

/**
 * A template's reference example: a photo, scan or PDF of the card the
 * school wants to match ("Choose a starting card" → "Match my card").
 *
 *  - One per template: a new upload replaces (soft-deletes) the previous one.
 *  - Stored like the brand assets (report_card_assets, file server, signed
 *    URLs) as kind "reference", role "template:<id>", with the file name.
 *  - The type is sniffed from the bytes: PNG, JPEG, WebP or PDF; <= 10 MB.
 *  - Never printed on a card and never listed with the brand images.
 */

export const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;
export type ReferenceMime = "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
const EXT: Record<ReferenceMime, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" };

export const referenceRole = (templateId: number) => `template:${templateId}`;

export function sniffReference(buf: Buffer): ReferenceMime | null {
  if (buf.length >= 5 && buf.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  const img = sniffImage(buf);
  return img && img !== "image/svg+xml" ? img : null;
}

export interface ReferenceJson {
  asset_id: number;
  url: string;
  mime: string;
  name: string;
}

const referenceJson = (a: ReportCardAsset): ReferenceJson => ({
  asset_id: a.id,
  url: signedAssetUrl(a.id),
  mime: a.mime,
  name: a.name || `reference.${EXT[a.mime as ReferenceMime] ?? "bin"}`,
});

async function templateOrThrow(id: number): Promise<ReportCardTemplate> {
  const t = Number.isInteger(id) && id > 0 ? await ReportCardTemplate.findByPk(id) : null;
  if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
  return t;
}

async function currentAsset(templateId: number): Promise<ReportCardAsset | null> {
  return ReportCardAsset.findOne({ where: { kind: "reference", role: referenceRole(templateId) }, order: [["id", "DESC"]] });
}

/** The template's reference example, or null. */
export async function referenceFor(templateId: number): Promise<ReferenceJson | null> {
  const a = await currentAsset(templateId);
  return a ? referenceJson(a) : null;
}

/** A display-safe file name (no path, no control characters). */
function cleanFileName(raw: string | null | undefined, mime: ReferenceMime): string {
  // eslint-disable-next-line no-control-regex
  const base = path.basename(String(raw ?? "")).replace(/[\u0000-\u001f\u007f"\\]/g, "").trim().slice(0, 160);
  return base || `reference.${EXT[mime]}`;
}

export async function uploadReference(req: Request, templateId: number, input: { buffer: Buffer; name?: string | null }): Promise<ReferenceJson> {
  const t = await templateOrThrow(templateId);
  const { buffer } = input;
  if (buffer.length > MAX_REFERENCE_BYTES) throw new StudioError(413, "TOO_LARGE", REFERENCE_MESSAGES.tooLarge(MAX_REFERENCE_BYTES / 1024 / 1024));
  const mime = buffer.length ? sniffReference(buffer) : null;
  if (!mime) throw new StudioError(415, "UNSUPPORTED_TYPE", REFERENCE_MESSAGES.unsupportedType);
  const sha = sha256(buffer);
  const anyCopy = await ReportCardAsset.findOne({ where: { sha256: sha }, paranoid: false });
  const fileKey = anyCopy?.file_key ?? `report-card-references/${sha.slice(0, 2)}/${sha}.${EXT[mime]}`;
  if (!anyCopy) {
    try {
      await fileServer.uploadFile(buffer, fileKey);
    } catch (e: any) {
      console.error("[report-card-studio] reference upload failed:", e?.message ?? e);
      throw new StudioError(502, "UPLOAD_FAILED", STUDIO_MESSAGES.uploadFailed);
    }
  }
  const name = cleanFileName(input.name, mime);
  const previous = await ReportCardAsset.findAll({ where: { kind: "reference", role: referenceRole(t.id) } });
  for (const p of previous) await p.destroy();
  const asset = await ReportCardAsset.create({
    kind: "reference",
    role: referenceRole(t.id),
    name,
    file_key: fileKey,
    mime,
    width: null,
    height: null,
    bytes: buffer.length,
    sha256: sha,
    created_by: (req as any).user?.id ?? 0,
  } as any);
  await audit(req, {
    entity: "asset",
    entityId: asset.id,
    templateId: t.id,
    action: previous.length ? "reference_replace" : "reference_upload",
    summary: `Reference example ${previous.length ? "replaced" : "added"} on "${t.name}" (${name})`,
    details: { mime, bytes: buffer.length, sha256: sha, replaced: previous.map((p) => p.id) },
  });
  return referenceJson(asset);
}

export async function deleteReference(req: Request, templateId: number): Promise<{ asset_id: number }> {
  const t = await templateOrThrow(templateId);
  const rows = await ReportCardAsset.findAll({ where: { kind: "reference", role: referenceRole(t.id) } });
  if (!rows.length) throw notFound(REFERENCE_MESSAGES.notFound);
  for (const r of rows) await r.destroy();
  const last = rows.reduce((a, b) => (b.id > a.id ? b : a));
  await audit(req, { entity: "asset", entityId: last.id, templateId: t.id, action: "reference_delete", summary: `Reference example removed from "${t.name}"` });
  return { asset_id: last.id };
}

/** The bytes of the template's reference example. 404 when there is none. */
export async function referenceBytes(templateId: number): Promise<{ asset: ReportCardAsset; data: Buffer }> {
  await templateOrThrow(templateId);
  const asset = await currentAsset(templateId);
  if (!asset) throw new StudioError(404, "NOT_FOUND", REFERENCE_MESSAGES.none);
  return { asset, data: await fileServer.downloadToBuffer(asset.file_key) };
}

/**
 * The first page of a PDF as a PNG, through poppler's pdftoppm when it is
 * installed (PDFTOPPM_PATH overrides the binary). null when no converter is
 * available or the conversion fails.
 */
export async function pdfFirstPagePng(pdf: Buffer): Promise<Buffer | null> {
  const bin = process.env.PDFTOPPM_PATH || "pdftoppm";
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "rc-ref-"));
  try {
    const input = path.join(dir, `${crypto.randomBytes(6).toString("hex")}.pdf`);
    const outPrefix = path.join(dir, "page");
    await fs.writeFile(input, pdf);
    const ok = await new Promise<boolean>((resolve) => {
      execFile(bin, ["-f", "1", "-l", "1", "-png", "-r", "110", "-singlefile", input, outPrefix], { timeout: 20_000 }, (err) => resolve(!err));
    });
    if (!ok) return null;
    return await fs.readFile(`${outPrefix}.png`).catch(() => null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
