/**
 * Client-side checks and resizing before an image is uploaded:
 *  - PNG, JPEG, WebP or SVG only (the server checks the bytes again);
 *  - raster images larger than 1600 px on a side are scaled down in a canvas
 *    (PNG keeps transparency for signatures and stamps);
 *  - SVGs are checked for the content the server refuses, then rasterised;
 *    WebP becomes PNG, so every stored image also prints in the PDF;
 *  - the result must fit the server's 2 MB limit.
 */
export const MAX_UPLOAD_PX = 1600;
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg";

export type PrepareErrorCode = "type" | "read" | "tooLarge" | "svgTooLarge" | "svgUnsafe";

export class PrepareError extends Error {
  readonly code: PrepareErrorCode;
  constructor(code: PrepareErrorCode) {
    super(code);
    this.name = "PrepareError";
    this.code = code;
  }
}

export interface PreparedImage {
  blob: Blob;
  name: string;
  mime: string;
  width: number | null;
  height: number | null;
  resized: boolean;
}

const EXT_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };
const MIME_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" };

export function mimeOf(file: File): string | null {
  if (file.type && MIME_EXT[file.type]) return file.type;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name || "")?.[1]?.toLowerCase();
  return ext ? EXT_MIME[ext] ?? null : null;
}

/** The same patterns the server refuses (UNSAFE_SVG); the server stays the authority. */
export function svgLooksUnsafe(text: string): boolean {
  return /<script[\s>]/i.test(text) || /\son[a-z]+\s*=/i.test(text) || /<foreignObject/i.test(text) || /<!ENTITY/i.test(text) || /(?:xlink:)?href\s*=\s*["'](?!#|data:image\/)/i.test(text) || /url\(\s*["']?(?!#|data:image\/)/i.test(text);
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new PrepareError("read"));
    };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), mime, quality));
}

const renamed = (name: string, mime: string) => `${(name || "image").replace(/\.[a-z0-9]+$/i, "")}.${MIME_EXT[mime] || "png"}`;

/** SVGs without an intrinsic size are drawn at this width (print-sharp for a 4 cm logo). */
const SVG_RASTER_PX = 1200;

function paint(img: HTMLImageElement, w: number, h: number, k: number, opaque: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new PrepareError("read");
  if (opaque) {
    // JPEG has no transparency: paper white, as the card prints.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Every upload leaves as PNG or JPEG: the PDF renderer (pdfkit) draws only
 * those, and the server has no image library to convert SVG or WebP. SVGs
 * are checked, then rasterised; WebP is re-encoded as PNG.
 */
export async function prepareImage(file: File, maxPx = MAX_UPLOAD_PX): Promise<PreparedImage> {
  const mime = mimeOf(file);
  if (!mime) throw new PrepareError("type");

  let source: Blob = file;
  if (mime === "image/svg+xml") {
    if (file.size > MAX_UPLOAD_BYTES) throw new PrepareError("svgTooLarge");
    let text = "";
    try {
      text = await file.text();
    } catch {
      throw new PrepareError("read");
    }
    if (!/<svg[\s>]/i.test(text)) throw new PrepareError("read");
    if (svgLooksUnsafe(text)) throw new PrepareError("svgUnsafe");
    source = new Blob([text], { type: "image/svg+xml" });
  }

  const img = await loadImage(source);
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  if (mime === "image/svg+xml" && (!w || !h)) {
    w = SVG_RASTER_PX;
    h = SVG_RASTER_PX;
  }
  if (!w || !h) throw new PrepareError("read");
  const vector = mime === "image/svg+xml";
  const k = vector ? Math.min(SVG_RASTER_PX, maxPx) / Math.max(w, h) : Math.min(1, maxPx / Math.max(w, h));
  const drawable = mime === "image/png" || mime === "image/jpeg";
  if (drawable && k === 1 && file.size <= MAX_UPLOAD_BYTES) return { blob: file, name: file.name, mime, width: w, height: h, resized: false };

  // PNG keeps transparency (signatures, stamps); smaller PNGs next, JPEG last.
  const keepJpeg = mime === "image/jpeg";
  const attempts: Array<[string, number | undefined, number]> = keepJpeg
    ? [["image/jpeg", 0.9, 1], ["image/jpeg", 0.8, 0.8], ["image/jpeg", 0.75, 0.6]]
    : [["image/png", undefined, 1], ["image/png", undefined, 0.75], ["image/png", undefined, 0.5], ["image/jpeg", 0.85, 0.75]];
  for (const [type, q, scale] of attempts) {
    const canvas = paint(img, w, h, k * scale, type === "image/jpeg");
    const blob = await toBlob(canvas, type, q);
    if (blob && blob.size <= MAX_UPLOAD_BYTES && (blob.type === "image/png" || blob.type === "image/jpeg")) {
      return { blob, name: renamed(file.name, blob.type), mime: blob.type, width: canvas.width, height: canvas.height, resized: true };
    }
  }
  throw new PrepareError("tooLarge");
}
