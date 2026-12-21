import type { Block, CohortData, ResultSet, StudentResult, TemplateDefinition, Theme } from "../../vendor/report-card-engine";
import type { FontSet } from "./fonts";
import type { PdfImage } from "./assets";
import type { LearnerExtras, RenderMode, SchoolDetails, VerificationInfo } from "./types";

/**
 * Shared drawing context and primitives for the block renderers.
 *
 * Sizes in the blocks are written in CSS pixels, exactly as the screen card's
 * stylesheet (card width 794 px = A4 width), and converted with px(): 1 CSS
 * px = 0.75 pt. That keeps the PDF a scale copy of the screen card.
 */

export const PX = 0.75;
export const px = (n: number) => n * PX;
/** Line height of the card (CSS line-height: 1.3). */
export const LH = 1.3;

export type Align = "left" | "center" | "right";

/**
 * Passed as pdfkit's text `height`: with a height set, pdfkit stops at the
 * box instead of adding a page when text reaches the document's bottom
 * margin. The card paginates itself (render.ts), never pdfkit.
 */
export const NO_PAGE_BREAK = 1e6;

export interface CardImages {
  logo: PdfImage | null;
  accreditation: PdfImage | null;
  stamp: PdfImage | null;
  signatures: Record<string, PdfImage>;
}

export interface Ctx {
  pdf: PDFKit.PDFDocument;
  def: TemplateDefinition;
  R: ResultSet;
  s: StudentResult;
  data: CohortData;
  school: SchoolDetails;
  theme: Theme;
  fonts: FontSet;
  images: CardImages;
  extras: LearnerExtras;
  verification: VerificationInfo | null;
  mode: RenderMode;
  /** Left edge and width of the content box, in points. */
  x: number;
  width: number;
}

/**
 * A laid-out block: its height, how to draw it at a y, and optionally how to
 * split it across a page break (the results table).
 */
export interface Laid {
  h: number;
  draw(y: number): void;
  split?(avail: number): [Laid, Laid] | null;
}

export type BlockRenderer = (b: Block, ctx: Ctx) => Laid | null;

export const EMPTY: Laid = { h: 0, draw: () => undefined };

// ─── text ───────────────────────────────────────────────────────────────────

export interface TextStyle {
  font: string;
  /** Size in points. */
  size: number;
  color?: string;
  align?: Align;
  /** Line height multiple. */
  lh?: number;
  /** Letter spacing in points. */
  spacing?: number;
  /** false = one line (no wrapping). */
  wrap?: boolean;
}

function setFont(pdf: PDFKit.PDFDocument, st: TextStyle) {
  pdf.font(st.font).fontSize(st.size);
}

/** pdfkit's extra gap between lines so lines are lh x size apart. */
function lineGap(pdf: PDFKit.PDFDocument, st: TextStyle): number {
  return Math.max(0, st.size * (st.lh ?? LH) - pdf.currentLineHeight(true));
}

/**
 * How far below the top of its line box a line of text starts, so the letters sit in the
 * middle of the box. pdfkit puts the top of the letters at the given y and leaves the room
 * for descenders and the font's own gap underneath, which made text ride high in every cell
 * and box. The capitals (plus a little of the descender) are centred instead; descenders
 * stay inside the box whenever the box is tall enough.
 */
export function lineOffset(pdf: PDFKit.PDFDocument, size: number, linePx: number): number {
  const f = (pdf as any)._font as { ascender?: number; descender?: number; capHeight?: number } | undefined;
  const asc = ((f?.ascender ?? 718) / 1000) * size;
  const desc = (Math.abs(f?.descender ?? -207) / 1000) * size;
  const cap = ((f?.capHeight || (f?.ascender ?? 718) * 0.97) / 1000) * size;
  const centred = (linePx - (cap + desc * 0.3)) / 2 - (asc - cap);
  return Math.max(0, Math.min(centred, linePx - (asc + desc)));
}

/** The text pdfkit's standard fonts can print (WinAnsi); others become "?" instead of garbage. */
export function printable(text: string | null | undefined, standardFont = true): string {
  const s = String(text ?? "").replace(/[\r\t]/g, " ");
  if (!standardFont) return s;
  return s.replace(/[^\n\x20-\x7E -ÿ–—‘’“”•…€™ŒœŠšŸŽžƒˆ˜†‡‰‹›]/g, "?");
}

const isStandard = (font: string) => !font.startsWith("rc-");

export function textWidth(ctx: Ctx, text: string, st: TextStyle): number {
  setFont(ctx.pdf, st);
  return ctx.pdf.widthOfString(printable(text, isStandard(st.font)), { characterSpacing: st.spacing ?? 0 });
}

/** Height of `text` in a box `width` wide. */
export function textHeight(ctx: Ctx, text: string, width: number, st: TextStyle): number {
  const t = printable(text, isStandard(st.font));
  if (!t) return 0;
  const lh = st.size * (st.lh ?? LH);
  if (st.wrap === false) return lh;
  setFont(ctx.pdf, st);
  const gap = lineGap(ctx.pdf, st);
  const h = ctx.pdf.heightOfString(t, { width: Math.max(1, width), lineGap: gap, characterSpacing: st.spacing ?? 0 });
  // heightOfString counts lines x (lineHeight + gap); normalise to lh per line.
  const lines = Math.max(1, Math.round(h / (ctx.pdf.currentLineHeight(true) + gap)));
  return lines * lh;
}

/** Shortens one line with "…" to fit `width`. */
export function ellipsize(ctx: Ctx, text: string, width: number, st: TextStyle): string {
  let t = printable(text, isStandard(st.font));
  if (textWidth(ctx, t, st) <= width + 0.01) return t;
  while (t.length > 1 && textWidth(ctx, `${t}…`, st) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Draws text in a box at (x, y); lines sit centred in their lh line box like CSS. */
export function drawText(ctx: Ctx, text: string, x: number, y: number, width: number, st: TextStyle): void {
  const pdf = ctx.pdf;
  let t = printable(text, isStandard(st.font));
  if (!t) return;
  setFont(pdf, st);
  const lh = st.size * (st.lh ?? LH);
  const offset = lineOffset(pdf, st.size, lh);
  if (st.wrap === false) t = ellipsize(ctx, t, width, st);
  setFont(pdf, st);
  pdf.fillColor(st.color ?? ctx.theme.ink).text(t, x, y + offset, {
    width: Math.max(1, width),
    align: st.align ?? "left",
    lineGap: lineGap(pdf, st),
    lineBreak: st.wrap !== false,
    characterSpacing: st.spacing ?? 0,
    height: NO_PAGE_BREAK,
  });
}

/** One run of a mixed-weight line (e.g. a bold label then a value). */
export interface Run {
  text: string;
  font: string;
}

interface Piece {
  text: string;
  font: string;
  w: number;
}

/**
 * Wraps runs into lines ourselves: pdfkit's "continued" text misplaces
 * centred and right-aligned mixed-font lines. Words longer than a line are
 * broken by character.
 */
function wrapRuns(ctx: Ctx, runs: Run[], width: number, size: number): Piece[][] {
  const lines: Piece[][] = [[]];
  let used = 0;
  const w = (text: string, font: string) => textWidth(ctx, text, { font, size });
  const push = (p: Piece) => {
    lines[lines.length - 1].push(p);
    used += p.w;
  };
  const newLine = () => {
    lines.push([]);
    used = 0;
  };
  for (const r of runs) {
    const words = printable(r.text, isStandard(r.font)).match(/\S+\s*|\s+/g) || [];
    for (const word of words) {
      const ww = w(word, r.font);
      const bare = w(word.trimEnd(), r.font);
      if (used + bare <= width + 0.01 || used === 0) {
        if (used === 0 && bare > width) {
          // One word wider than the line: break it by character.
          let chunk = "";
          for (const ch of word) {
            if (chunk && w(chunk + ch, r.font) > width) {
              push({ text: chunk, font: r.font, w: w(chunk, r.font) });
              newLine();
              chunk = "";
            }
            chunk += ch;
          }
          if (chunk) push({ text: chunk, font: r.font, w: w(chunk, r.font) });
          continue;
        }
        push({ text: word, font: r.font, w: ww });
      } else {
        newLine();
        const t = word.replace(/^\s+/, "");
        if (t) push({ text: t, font: r.font, w: w(t, r.font) });
      }
    }
  }
  return lines.filter((l, i) => l.length || i === 0);
}

/** Draws runs as one wrapped paragraph. */
export function drawRuns(ctx: Ctx, runs: Run[], x: number, y: number, width: number, size: number, color: string, align: Align = "left", lh = LH): void {
  const pdf = ctx.pdf;
  const lines = wrapRuns(ctx, runs.filter((r) => r.text), Math.max(1, width), size);
  let ly = y;
  for (const line of lines) {
    const last = line[line.length - 1];
    const trail = last ? last.w - textWidth(ctx, last.text.trimEnd(), { font: last.font, size }) : 0;
    const lw = line.reduce((a, p) => a + p.w, 0) - trail;
    let lx = align === "center" ? x + (width - lw) / 2 : align === "right" ? x + width - lw : x;
    for (const p of line) {
      pdf.font(p.font).fontSize(size);
      const offset = lineOffset(pdf, size, size * lh);
      pdf.fillColor(color).text(p.text, lx, ly + offset, { lineBreak: false, height: NO_PAGE_BREAK });
      lx += p.w;
    }
    ly += size * lh;
  }
}

/** Height of runs wrapped in `width`. */
export function runsHeight(ctx: Ctx, runs: Run[], width: number, size: number, lh = LH): number {
  const parts = runs.filter((r) => r.text);
  if (!parts.length) return 0;
  return wrapRuns(ctx, parts, Math.max(1, width), size).length * size * lh;
}

export function runsWidth(ctx: Ctx, runs: Run[], size: number): number {
  return runs.reduce((a, r) => a + textWidth(ctx, r.text, { font: r.font, size }), 0);
}

export function applyCase(text: string, mode: Theme["title_case"]): string {
  if (mode === "uppercase") return text.toUpperCase();
  if (mode === "capitalize") return text.replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase());
  return text;
}

// ─── lines and boxes ────────────────────────────────────────────────────────

export type LineStyle = "solid" | "double" | "dashed" | "dotted";

/** Sets the dash pattern of a CSS border style of width w (points). */
export function setDash(pdf: PDFKit.PDFDocument, style: LineStyle, w: number): void {
  if (style === "dashed") pdf.dash(Math.max(2, w * 3), { space: Math.max(1.5, w * 2) });
  else if (style === "dotted") pdf.dash(Math.max(0.5, w), { space: Math.max(0.75, w) });
  else pdf.undash();
}

/** A horizontal rule (CSS border-top w style colour) from x to x + width at y (its top edge). */
export function hRule(pdf: PDFKit.PDFDocument, x: number, y: number, width: number, w: number, style: LineStyle, color: string): void {
  if (w <= 0) return;
  pdf.save();
  if (style === "double" && w >= px(3)) {
    const t = w / 3;
    pdf.lineWidth(t).undash();
    pdf.moveTo(x, y + t / 2).lineTo(x + width, y + t / 2).stroke(color);
    pdf.moveTo(x, y + w - t / 2).lineTo(x + width, y + w - t / 2).stroke(color);
  } else {
    pdf.lineWidth(w);
    setDash(pdf, style === "double" ? "solid" : style, w);
    pdf.moveTo(x, y + w / 2).lineTo(x + width, y + w / 2).stroke(color);
  }
  pdf.restore();
}

/** A box outline (CSS border w style, border-radius r) drawn inside the rect. */
export function strokeBox(pdf: PDFKit.PDFDocument, x: number, y: number, w: number, h: number, lw: number, style: LineStyle, color: string, radius = 0): void {
  if (lw <= 0) return;
  pdf.save();
  pdf.lineWidth(lw);
  setDash(pdf, style === "double" ? "solid" : style, lw);
  const i = lw / 2;
  if (radius > 0) pdf.roundedRect(x + i, y + i, w - lw, h - lw, Math.max(0, radius - i)).stroke(color);
  else pdf.rect(x + i, y + i, w - lw, h - lw).stroke(color);
  pdf.restore();
}

/** The card's box settings (decision, panels, qualification, comment boxes). */
export function boxLine(ctx: Ctx, k = 1): { lw: number; style: LineStyle; radius: number } {
  return { lw: px(ctx.theme.box_w * k), style: ctx.theme.box_style, radius: px(ctx.theme.box_radius) };
}

/** Body text helpers. */
export const body = (ctx: Ctx, sizePx: number, extra: Partial<TextStyle> = {}): TextStyle => ({ font: ctx.fonts.body.regular, size: px(sizePx), ...extra });
export const bold = (ctx: Ctx, sizePx: number, extra: Partial<TextStyle> = {}): TextStyle => ({ font: ctx.fonts.body.bold, size: px(sizePx), ...extra });

/** The italic grey note editors see (preview only, e.g. "decision is off"). */
export function note(ctx: Ctx, text: string): Laid | null {
  if (ctx.mode !== "preview") return null;
  const st: TextStyle = { font: ctx.fonts.body.italic, size: px(10), color: "#6B7280" };
  const h = textHeight(ctx, text, ctx.width, st);
  return { h, draw: (y) => drawText(ctx, text, ctx.x, y, ctx.width, st) };
}

/** Stacks laid parts vertically with a gap. */
export function stack(parts: Array<Laid | null>, gap = 0): Laid {
  const list = parts.filter((p): p is Laid => !!p && p.h > 0);
  const h = list.reduce((a, p) => a + p.h, 0) + gap * Math.max(0, list.length - 1);
  return {
    h,
    draw: (y) => {
      let cy = y;
      for (const p of list) {
        p.draw(cy);
        cy += p.h + gap;
      }
    },
  };
}

/** Effective rule colour of a line with an optional override. */
export const ruleColor = (ctx: Ctx, own?: string) => (own ? own : ctx.theme.rule);

/** A rule element (prototype ruleEl): 4 px margin, then the line. */
export function ruleLaid(ctx: Ctx, wPx: number, style: LineStyle, color: string): Laid {
  const w = px(wPx);
  return { h: px(4) + w, draw: (y) => hRule(ctx.pdf, ctx.x, y + px(4), ctx.width, w, style, ruleColor(ctx, color)) };
}

/** The cohort's first name of a learner (preferred-name fallback, plan 20.4). */
export function preferredName(ctx: Ctx): string {
  const st = ctx.s.st;
  return (st.preferred_name && st.preferred_name.trim()) || String(st.name || "").trim().split(/\s+/)[0] || "";
}

/** Period key of a single-period card: the term, or "annual". */
export const cardPeriod = (ctx: Ctx): number | "annual" => (ctx.R.annual ? "annual" : ctx.R.periods[0]);
