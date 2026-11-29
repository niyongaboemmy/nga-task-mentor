import fs from "fs";
import path from "path";
import type { FontKey, Theme } from "../../vendor/report-card-engine";

/**
 * Theme fonts mapped to pdfkit fonts. A vetted font is embedded when its TTF
 * files are present in server/assets/fonts/<key>/ (Regular.ttf, Bold.ttf,
 * Italic.ttf); otherwise it falls back to the standard PDF font of the same
 * family (Times for serif, Helvetica for sans), which every viewer has.
 */

export interface FontFace {
  regular: string;
  bold: string;
  italic: string;
}

export interface FontSet {
  body: FontFace;
  head: FontFace;
  mono: string;
}

const SERIF: FontFace = { regular: "Times-Roman", bold: "Times-Bold", italic: "Times-Italic" };
const SANS: FontFace = { regular: "Helvetica", bold: "Helvetica-Bold", italic: "Helvetica-Oblique" };

const FAMILY: Record<FontKey, "serif" | "sans"> = {
  times: "serif",
  georgia: "serif",
  source_serif: "serif",
  inter: "sans",
  nunito: "sans",
  grotesk: "sans",
};

const FONT_DIR = path.resolve(__dirname, "../../../assets/fonts");
const FILES: Record<keyof FontFace, string> = { regular: "Regular.ttf", bold: "Bold.ttf", italic: "Italic.ttf" };

/** Which embeddable files exist, checked once per process. */
const available = new Map<FontKey, Partial<Record<keyof FontFace, string>>>();
function filesFor(key: FontKey): Partial<Record<keyof FontFace, string>> {
  let got = available.get(key);
  if (!got) {
    got = {};
    for (const w of Object.keys(FILES) as Array<keyof FontFace>) {
      const p = path.join(FONT_DIR, key, FILES[w]);
      try {
        if (fs.existsSync(p)) got[w] = p;
      } catch {
        /* unreadable font dir: standard fonts are used */
      }
    }
    available.set(key, got);
  }
  return got;
}

/** Fonts registered per document (pdfkit registrations are per document). */
const registered = new WeakMap<PDFKit.PDFDocument, Set<string>>();

function faceFor(pdf: PDFKit.PDFDocument, key: FontKey): FontFace {
  const fallback = FAMILY[key] === "serif" ? SERIF : SANS;
  const files = filesFor(key);
  const done = registered.get(pdf) ?? new Set<string>();
  registered.set(pdf, done);
  const face: FontFace = { ...fallback };
  for (const w of Object.keys(FILES) as Array<keyof FontFace>) {
    const file = files[w];
    if (!file) continue;
    const name = `rc-${key}-${w}`;
    if (!done.has(name)) {
      try {
        pdf.registerFont(name, file);
        done.add(name);
      } catch (e) {
        console.warn(`[report-card-pdf] font ${file} could not be loaded; using ${fallback[w]}`, e);
        continue;
      }
    }
    face[w] = name;
  }
  return face;
}

export function fontSet(pdf: PDFKit.PDFDocument, theme: Pick<Theme, "body_font" | "heading_font">): FontSet {
  const body = faceFor(pdf, (theme.body_font || "inter") as FontKey);
  const head = theme.heading_font ? faceFor(pdf, theme.heading_font as FontKey) : body;
  return { body, head, mono: "Courier" };
}
