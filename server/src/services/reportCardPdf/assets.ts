import fs from "fs";
import { studioAssetBytes } from "./assetProvider";
import { fixJpegColorSpace } from "./jpeg";

export { fixJpegColorSpace, jpegComponents } from "./jpeg";
import type { GetAssetBytes } from "./types";

/**
 * Brand images (logo, accreditation logo, signatures, stamp) for the PDF.
 *
 * References are what resolveTheme keeps: "asset:<id>" (production), a data
 * URL (local previews) or "file:<absolute path>" (built-in logos). Bytes are
 * loaded once per loader, so a class pack fetches each logo and signature a
 * single time; pdfkit then embeds each image once per document (imageFor).
 *
 * pdfkit draws PNG and JPEG only. Other formats (SVG, WebP) are skipped with
 * a warning; the asset service should hand the PDF a PNG rendition.
 */

const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPEG = [0xff, 0xd8, 0xff];
const starts = (b: Buffer, sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);
export const isDrawableImage = (b: Buffer) => starts(b, PNG) || starts(b, JPEG);

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** The Studio asset store by default; replaceable (e.g. in tests). */
let defaultProvider: GetAssetBytes | undefined = studioAssetBytes;

/**
 * Replaces the default asset loader used when a render passes no
 * getAssetBytes (single cards, class packs, the legacy document dispatch).
 */
export function registerAssetBytesProvider(fn: GetAssetBytes | undefined): void {
  defaultProvider = fn;
}

export class ImageLoader {
  private cache = new Map<string, Promise<Buffer | null>>();
  private warned = new Set<string>();

  private readonly getAssetBytes?: GetAssetBytes;

  constructor(getAssetBytes?: GetAssetBytes) {
    this.getAssetBytes = getAssetBytes ?? defaultProvider;
  }

  load(ref: string | null | undefined): Promise<Buffer | null> {
    if (!ref) return Promise.resolve(null);
    let p = this.cache.get(ref);
    if (!p) {
      p = this.fetch(ref).then(
        (b) => this.accept(ref, b),
        (e) => {
          this.warn(ref, `could not be loaded (${e instanceof Error ? e.message : String(e)})`);
          return null;
        },
      );
      this.cache.set(ref, p);
    }
    return p;
  }

  private async fetch(ref: string): Promise<Buffer | null> {
    if (ref.startsWith("asset:")) {
      const id = Number(ref.slice(6));
      if (!Number.isInteger(id) || id <= 0) return null;
      if (!this.getAssetBytes) {
        this.warn(ref, "has no asset loader; the image is left out");
        return null;
      }
      const got = await this.getAssetBytes(id);
      return got ? got.bytes : null;
    }
    if (ref.startsWith("data:image/")) {
      const comma = ref.indexOf(",");
      if (comma < 0 || !ref.slice(0, comma).endsWith(";base64")) return null;
      return Buffer.from(ref.slice(comma + 1), "base64");
    }
    if (ref.startsWith("file:")) return fs.promises.readFile(ref.slice(5));
    return null;
  }

  private accept(ref: string, b: Buffer | null): Buffer | null {
    if (!b || !b.length) return null;
    if (b.length > MAX_IMAGE_BYTES) {
      this.warn(ref, "is larger than 8 MB; the image is left out");
      return null;
    }
    if (!isDrawableImage(b)) {
      this.warn(ref, "is not PNG or JPEG; the image is left out of the PDF");
      return null;
    }
    return b;
  }

  private warn(ref: string, what: string) {
    const key = `${ref.slice(0, 40)}|${what}`;
    if (this.warned.has(key)) return;
    this.warned.add(key);
    console.warn(`[report-card-pdf] image ${ref.startsWith("data:") ? "(inline)" : ref.slice(0, 80)} ${what}`);
  }
}

/** An image opened in one pdfkit document (pdfkit's PDFImage). */
export interface PdfImage {
  width: number;
  height: number;
}

interface Opener {
  openImage(src: Buffer): PdfImage;
}

const opened = new WeakMap<PDFKit.PDFDocument, Map<Buffer, PdfImage | null>>();

/**
 * The document-level image object for `bytes`. Passing the same object to
 * pdf.image() embeds the picture once however many cards use it (pdfkit only
 * de-duplicates string paths on its own).
 */
export function imageFor(pdf: PDFKit.PDFDocument, bytes: Buffer | null | undefined): PdfImage | null {
  if (!bytes) return null;
  let m = opened.get(pdf);
  if (!m) {
    m = new Map();
    opened.set(pdf, m);
  }
  if (m.has(bytes)) return m.get(bytes) ?? null;
  let img: PdfImage | null = null;
  try {
    img = (pdf as unknown as Opener).openImage(bytes);
    fixJpegColorSpace(img, bytes);
  } catch (e) {
    console.warn("[report-card-pdf] an image could not be decoded; it is left out", e);
  }
  m.set(bytes, img);
  return img;
}

/** Draws an opened image (pdfkit accepts the object; its typings only list Buffer | string). */
export function drawImage(pdf: PDFKit.PDFDocument, img: PdfImage, x: number, y: number, w: number, h: number): void {
  pdf.image(img as unknown as Buffer, x, y, { width: w, height: h });
}

/** Size of an image fitted into a box (keeps the aspect ratio). */
export function fitImage(img: PdfImage, maxW: number, maxH: number): { w: number; h: number } {
  const k = Math.min(maxW / img.width, maxH / img.height);
  return { w: img.width * k, h: img.height * k };
}
