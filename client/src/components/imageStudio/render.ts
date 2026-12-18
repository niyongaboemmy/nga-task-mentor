/** Turns an EditState into pixels: loading, the live view and the saved file. */
import { adjustIsNeutral, applyAdjust, contentRect, hasTransparency, removeBackground, type Pixels } from "./pixels";
import { naturalSize, orientedSize, outputSize, toSource, type EditState, type Rect, type Size } from "./model";

export type OutputFormat = "png" | "jpeg" | "webp";
export const MIME: Record<OutputFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
const EXT: Record<OutputFormat, string> = { png: "png", jpeg: "jpg", webp: "webp" };

/** Longest side kept while editing; larger photos are reduced when opened. */
const WORK_PX = 3200;
/** Longest side of the copy the live view is drawn from, so sliders stay smooth. */
const PREVIEW_PX = 1100;
/** SVGs are drawn at this size: sharp in print, and they have no pixels of their own. */
const VECTOR_PX = 1600;

export interface LoadedImage {
  size: Size;
  full: HTMLCanvasElement;
  preview: HTMLCanvasElement;
  transparent: boolean;
  /** The format it came in, when known. */
  mime: string | null;
}

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return [c, ctx];
}

const readPixels = (c: HTMLCanvasElement) => c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);

function loadElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Needed to read the pixels of an image from another origin (the MIS logo).
    if (/^https?:/i.test(url)) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The image could not be opened."));
    img.src = url;
  });
}

export async function loadImage(source: Blob | string): Promise<LoadedImage> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  try {
    const img = await loadElement(url);
    const mime = typeof source === "string" ? null : source.type || null;
    const vector = mime === "image/svg+xml" || /\.svg(\?|$)/i.test(url) || !img.naturalWidth;
    const w = img.naturalWidth || VECTOR_PX;
    const h = img.naturalHeight || VECTOR_PX;
    const k = vector ? VECTOR_PX / Math.max(w, h) : Math.min(1, WORK_PX / Math.max(w, h));
    const [full, ctx] = canvasOf(w * k, h * k);
    ctx.drawImage(img, 0, 0, full.width, full.height);
    const p = Math.min(1, PREVIEW_PX / Math.max(full.width, full.height));
    let preview = full;
    if (p < 1) {
      const [small, sctx] = canvasOf(full.width * p, full.height * p);
      sctx.drawImage(full, 0, 0, small.width, small.height);
      preview = small;
    }
    // Throws here (not on save) when the other origin does not let us read the image.
    const transparent = hasTransparency(readPixels(preview));
    return { size: { w: full.width, h: full.height }, full, preview, transparent, mime };
  } finally {
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

/** Colour settings and background removal applied to a copy of `base` (or `base` itself when there are none). */
export function processBase(base: HTMLCanvasElement, s: Pick<EditState, "adjust" | "cutout">): HTMLCanvasElement {
  if (!s.cutout.on && adjustIsNeutral(s.adjust)) return base;
  const px: Pixels & ImageData = readPixels(base);
  if (s.cutout.on) removeBackground(px, s.cutout);
  applyAdjust(px, s.adjust);
  const [out, ctx] = canvasOf(base.width, base.height);
  ctx.putImageData(px, 0, 0);
  return out;
}
export const processKey = (s: Pick<EditState, "adjust" | "cutout">) => JSON.stringify([s.adjust, s.cutout.on ? s.cutout : null]);

export const TEXT_FONT = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";

/** Draw the turned picture, the drawings and the texts; the context is already in oriented-box pixels. */
function drawOriented(ctx: CanvasRenderingContext2D, pic: HTMLCanvasElement, src: Size, s: EditState): void {
  const o = orientedSize(src, s);
  const unit = Math.max(src.w, src.h);
  ctx.save();
  ctx.translate(o.w / 2, o.h / 2);
  ctx.rotate((s.quarter * Math.PI) / 2 + (s.straighten * Math.PI) / 180);
  ctx.scale(s.flipH ? -1 : 1, s.flipV ? -1 : 1);
  ctx.drawImage(pic, -src.w / 2, -src.h / 2, src.w, src.h);
  ctx.restore();
  for (const k of s.strokes) {
    if (!k.points.length) continue;
    ctx.save();
    ctx.globalCompositeOperation = k.mode === "erase" ? "destination-out" : "source-over";
    ctx.strokeStyle = k.mode === "erase" ? "#000" : k.color;
    ctx.lineWidth = k.size * unit;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    k.points.forEach((p, i) => (i ? ctx.lineTo(p.x * o.w, p.y * o.h) : ctx.moveTo(p.x * o.w, p.y * o.h)));
    if (k.points.length === 1) ctx.lineTo(k.points[0].x * o.w + 0.01, k.points[0].y * o.h);
    ctx.stroke();
    ctx.restore();
  }
  for (const t of s.texts) {
    const px = t.size * unit;
    ctx.save();
    ctx.font = `${t.bold ? 700 : 500} ${px}px ${TEXT_FONT}`;
    ctx.fillStyle = t.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = t.text.split("\n");
    lines.forEach((l, i) => ctx.fillText(l, t.x * o.w, t.y * o.h + (i - (lines.length - 1) / 2) * px * 1.2));
    ctx.restore();
  }
}

/** The whole turned picture, uncropped and unframed (what the crop tool works on). */
export function renderOriented(pic: HTMLCanvasElement, src: Size, s: EditState, maxPx: number): HTMLCanvasElement {
  const o = orientedSize(src, s);
  const k = Math.min(1, maxPx / Math.max(o.w, o.h));
  const [c, ctx] = canvasOf(o.w * k, o.h * k);
  ctx.scale(c.width / o.w, c.height / o.h);
  drawOriented(ctx, pic, src, s);
  return c;
}

function framePath(ctx: CanvasRenderingContext2D, w: number, h: number, r: number, inset = 0) {
  const x = inset;
  const rr = Math.max(0, Math.min(r - inset, (Math.min(w, h) - inset * 2) / 2));
  const W = w - inset;
  const H = h - inset;
  ctx.beginPath();
  ctx.moveTo(x + rr, x);
  ctx.arcTo(W, x, W, H, rr);
  ctx.arcTo(W, H, x, H, rr);
  ctx.arcTo(x, H, x, x, rr);
  ctx.arcTo(x, x, W, x, rr);
  ctx.closePath();
}

/** The finished picture at `out` pixels. */
export function renderResult(pic: HTMLCanvasElement, src: Size, s: EditState, out: Size): HTMLCanvasElement {
  const n = naturalSize(src, s);
  const o = orientedSize(src, s);
  const kx = out.w / n.w;
  const ky = out.h / n.h;
  // The layer is separate so the eraser never cuts the background colour.
  const [layer, lctx] = canvasOf(n.cw * kx, n.ch * ky);
  lctx.scale(layer.width / n.cw, layer.height / n.ch);
  lctx.translate(-s.crop.x * o.w, -s.crop.y * o.h);
  drawOriented(lctx, pic, src, s);

  const [c, ctx] = canvasOf(out.w, out.h);
  ctx.scale(kx, ky);
  const radius = (s.frame.radius / 100) * (Math.min(n.w, n.h) / 2);
  if (radius > 0) {
    framePath(ctx, n.w, n.h, radius);
    ctx.clip();
  }
  if (s.frame.background) {
    ctx.fillStyle = s.frame.background;
    ctx.fillRect(0, 0, n.w, n.h);
  }
  ctx.globalAlpha = s.opacity / 100;
  ctx.drawImage(layer, n.pad, n.pad, n.cw, n.ch);
  ctx.globalAlpha = 1;
  if (s.frame.border > 0) {
    const bw = (s.frame.border / 100) * Math.min(n.w, n.h);
    framePath(ctx, n.w, n.h, radius, bw / 2);
    ctx.lineWidth = bw;
    ctx.strokeStyle = s.frame.borderColor;
    ctx.stroke();
  }
  return c;
}

/** The crop that cuts the empty margins away (null when there are none). */
export function trimCrop(pic: HTMLCanvasElement, src: Size, s: EditState): Rect | null {
  return contentRect(readPixels(renderOriented(pic, src, s, 900)));
}

/** Colour of the live picture under an oriented-box point (for the colour picker). */
export function colorAt(img: LoadedImage, s: EditState, x: number, y: number): string | null {
  const p = toSource(img.size, s, { x, y });
  const k = img.preview.width / img.size.w;
  const px = Math.floor((p.x + img.size.w / 2) * k);
  const py = Math.floor((p.y + img.size.h / 2) * k);
  if (px < 0 || py < 0 || px >= img.preview.width || py >= img.preview.height) return null;
  const d = img.preview.getContext("2d", { willReadFrequently: true })!.getImageData(px, py, 1, 1).data;
  if (!d[3]) return null;
  return `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export interface EncodeOptions {
  format: OutputFormat | "auto";
  allowed: OutputFormat[];
  /** 0.3..1, for JPEG and WebP. */
  quality: number;
  maxPx: number;
  maxBytes: number;
}
export interface Encoded {
  blob: Blob;
  name: string;
  mime: string;
  width: number;
  height: number;
}

const toBlob = (c: HTMLCanvasElement, mime: string, q?: number) => new Promise<Blob | null>((r) => c.toBlob(r, mime, q));

function onWhite(c: HTMLCanvasElement): HTMLCanvasElement {
  const [out, ctx] = canvasOf(c.width, c.height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(c, 0, 0);
  return out;
}

/** The finished file: made smaller in steps until it fits `maxBytes`. */
export async function encode(img: LoadedImage, s: EditState, baseName: string, o: EncodeOptions): Promise<Encoded> {
  const pic = processBase(img.full, s);
  const full = outputSize(img.size, s, o.maxPx);
  const stem = (baseName || "image").replace(/\.[a-z0-9]+$/i, "") || "image";
  for (const k of [1, 0.8, 0.64, 0.5, 0.4, 0.3]) {
    const size = { w: Math.max(1, Math.round(full.w * k)), h: Math.max(1, Math.round(full.h * k)) };
    const c = renderResult(pic, img.size, s, size);
    const clear = hasTransparency(readPixels(c));
    const photo = img.mime === "image/jpeg";
    const format: OutputFormat = o.format !== "auto" ? o.format : clear || !photo || !o.allowed.includes("jpeg") ? "png" : "jpeg";
    const blob = await toBlob(format === "jpeg" && clear ? onWhite(c) : c, MIME[format], format === "png" ? undefined : o.quality);
    if (!blob) throw new Error("The image could not be saved.");
    if (blob.size <= o.maxBytes) {
      // A browser that cannot write the format answers with a PNG.
      const real = (Object.keys(MIME) as OutputFormat[]).find((f) => MIME[f] === blob.type) ?? "png";
      return { blob, name: `${stem}.${EXT[real]}`, mime: blob.type, width: c.width, height: c.height };
    }
  }
  throw new Error("The image is still too large. Make it smaller in Resize, or save it as JPG.");
}
