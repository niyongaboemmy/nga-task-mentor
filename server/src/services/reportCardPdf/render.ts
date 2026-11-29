import PDFDocument from "pdfkit";
import type { Writable } from "stream";
import { previewVerifyInfo, resolveTheme, type Block, type StudentResult, type TemplateDefinition, type Theme } from "../../vendor/report-card-engine";
import { ImageLoader, imageFor } from "./assets";
import { BLOCK_RENDERERS, drawWatermark } from "./blocks";
import { fontSet } from "./fonts";
import { px, type CardImages, type Ctx, type Laid } from "./context";
import { PDF_STRINGS as S } from "./strings";
import type { RenderMode, StudioCardInput, StudioPdfOptions, VerificationInfo } from "./types";

/**
 * The Studio card renderer: lays out a template's visible blocks for one
 * learner and draws them with pdfkit. A card that is slightly too tall for
 * its page is shrunk (at most 15%) to stay one page, like the legacy
 * renderer; a longer card breaks between blocks and inside the results
 * table (header repeated).
 */

export class StudioPdfError extends Error {
  readonly code: string;
  readonly details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = "StudioPdfError";
    this.code = code;
    this.details = details;
  }
}

const PAGE_SIZES: Record<string, [number, number]> = { A4: [595.28, 841.89], Letter: [612, 792] };
const HEAD_ROLES = ["principal", "head_teacher", "headmaster"];
/** A card up to this much taller than its page is scaled down instead of breaking. */
const MAX_SHRINK = 0.85;

/** Page size of a template, in points, orientation applied. */
export function pageSizeOf(def: Pick<TemplateDefinition, "layout">): [number, number] {
  const [w, h] = PAGE_SIZES[def.layout.page.size] || PAGE_SIZES.A4;
  return def.layout.page.orientation === "landscape" ? [h, w] : [w, h];
}

/** pdfkit addPage() options for a template's page. */
export function studioPageOptions(def: Pick<TemplateDefinition, "layout">): PDFKit.PDFDocumentOptions {
  return { size: pageSizeOf(def), margin: 30 };
}

/** A card with its theme resolved and its images loaded, ready to draw synchronously. */
export interface PreparedCard {
  input: StudioCardInput;
  def: TemplateDefinition;
  student: StudentResult;
  theme: Theme;
  bytes: { logo: Buffer | null; accreditation: Buffer | null; stamp: Buffer | null; signatures: Record<string, Buffer> };
  verification: VerificationInfo | null;
  mode: RenderMode;
  watermark: string | null;
}

const visibleBlocks = (def: TemplateDefinition): Block[] => (def.layout.blocks || []).filter((b) => !b.hidden);

/** Signature roles the visible blocks print. */
function signatureRoles(def: TemplateDefinition): string[] {
  const roles = new Set<string>();
  for (const b of visibleBlocks(def)) if (b.type === "signatures" || b.type === "grading_scale") (b.signatures || []).forEach((r) => roles.add(r));
  return Array.from(roles);
}

export async function prepareStudioCard(input: StudioCardInput, opts: StudioPdfOptions = {}, loader?: ImageLoader): Promise<PreparedCard> {
  const R = input.result;
  const def = R && R.def;
  if (!def || !def.layout || !Array.isArray(def.layout.blocks) || !Array.isArray(R.students)) {
    throw new StudioPdfError("INVALID_RESULT", "The card's template result is missing or not valid.");
  }
  const student = R.students.find((z) => String(z.st.id) === String(input.studentId));
  if (!student) throw new StudioPdfError("STUDENT_NOT_IN_RESULT", "This learner is not in the card's result set.", { studentId: input.studentId });
  const mode: RenderMode = opts.mode ?? "issued";
  const theme = resolveTheme(def, { brand: input.brand ?? null });
  const images = loader ?? new ImageLoader(opts.getAssetBytes);

  const blocks = visibleBlocks(def);
  const wantsAccreditation = blocks.some((b) => b.type === "header" && b.accreditation && b.variant !== "government" && b.variant !== "centered");
  const roles = signatureRoles(def);
  const logoRef = theme.logo ?? (input.school.logo_file ? `file:${input.school.logo_file}` : null);
  const [logo, accreditation, stamp, ...sigs] = await Promise.all([
    images.load(logoRef),
    wantsAccreditation ? images.load(theme.accreditation_logo) : Promise.resolve(null),
    roles.some((r) => HEAD_ROLES.includes(r)) ? images.load(theme.stamp) : Promise.resolve(null),
    ...roles.map((r) => images.load(theme.signatures[r])),
  ]);
  const signatures: Record<string, Buffer> = {};
  roles.forEach((r, i) => {
    if (sigs[i]) signatures[r] = sigs[i] as Buffer;
  });

  let verification = input.verification ?? null;
  if (!verification && mode === "preview") {
    verification = previewVerifyInfo({
      schoolCode: input.school.code,
      year: R.data.year,
      annual: R.annual,
      term: R.periods[0],
      studentId: student.st.id,
      base: opts.previewVerifyBase,
    });
  }

  let watermark: string | null;
  if (opts.watermark !== undefined) watermark = opts.watermark;
  else if (mode === "preview") watermark = theme.watermark || null;
  else watermark = input.issued ? null : S.provisional;

  return { input, def, student, theme, bytes: { logo, accreditation, stamp, signatures }, verification, mode, watermark };
}

function layoutBlocks(ctx: Ctx): Laid[] {
  const out: Laid[] = [];
  for (const b of visibleBlocks(ctx.def)) {
    const fn = BLOCK_RENDERERS[b.type];
    if (!fn) {
      console.warn(`[report-card-pdf] unknown block type "${String(b.type)}" skipped`);
      continue;
    }
    const laid = fn(b, ctx);
    if (laid && laid.h > 0) out.push(laid);
  }
  return out;
}

export interface DrawCardOptions {
  /** Points kept free at the bottom of every page (letterhead footer). */
  reserve?: number;
}

/**
 * Draws a prepared card from the top of the current page (the caller adds the
 * page with studioPageOptions). Returns the number of pages it used.
 */
export function drawPreparedCard(pdf: PDFKit.PDFDocument, card: PreparedCard, opts: DrawCardOptions = {}): number {
  const { def, theme } = card;
  const fonts = fontSet(pdf, theme);
  const sigImages: CardImages["signatures"] = {};
  for (const [role, b] of Object.entries(card.bytes.signatures)) {
    const img = imageFor(pdf, b);
    if (img) sigImages[role] = img;
  }
  const images: CardImages = {
    logo: imageFor(pdf, card.bytes.logo),
    accreditation: imageFor(pdf, card.bytes.accreditation),
    stamp: imageFor(pdf, card.bytes.stamp),
    signatures: sigImages,
  };
  const W = pdf.page.width;
  const H = pdf.page.height;
  const padY = px(Math.round(theme.margin * 0.9));
  const padX = px(theme.margin);
  const top = padY;
  const bottom = H - Math.max(padY, opts.reserve ?? 0);
  const avail = bottom - top;
  const gap = px(theme.block_gap);
  const base: Ctx = {
    pdf,
    def,
    R: card.input.result,
    s: card.student,
    data: card.input.result.data,
    school: card.input.school,
    theme,
    fonts,
    images,
    extras: card.input.extras ?? {},
    verification: card.verification,
    mode: card.mode,
    x: padX,
    width: W - padX * 2,
  };
  const watermark = () =>
    drawWatermark(pdf, card.watermark, {
      font: fonts.head.bold,
      color: theme.accent,
      // A real card's PROVISIONAL must stay visible even if the brand turned the sample watermark off.
      opacity: Math.max(theme.watermark_opacity, card.mode === "issued" ? 5 : 0) / 100,
      standardFont: !fonts.head.bold.startsWith("rc-"),
    });
  const heightOf = (list: Laid[]) => list.reduce((a, l) => a + l.h, 0) + gap * Math.max(0, list.length - 1);

  watermark();
  let laid = layoutBlocks(base);
  const total = heightOf(laid);
  if (total <= avail) {
    let y = top;
    for (const l of laid) {
      l.draw(y);
      y += l.h + gap;
    }
    return 1;
  }
  if (total * MAX_SHRINK <= avail) {
    // Lay out again on a wider box and scale the whole card down: same width, one page.
    const k = avail / total;
    const wide: Ctx = { ...base, x: 0, width: base.width / k };
    laid = layoutBlocks(wide);
    const k2 = Math.min(k, avail / heightOf(laid));
    pdf.save();
    pdf.translate(padX + (base.width - wide.width * k2) / 2, top).scale(k2);
    let y = 0;
    for (const l of laid) {
      l.draw(y);
      y += l.h + gap;
    }
    pdf.restore();
    return 1;
  }

  let pages = 1;
  const newPage = () => {
    pdf.addPage(studioPageOptions(def));
    pages++;
    watermark();
  };
  let y = top;
  for (const l of laid) {
    if (y > top) y += gap;
    let part: Laid = l;
    for (;;) {
      if (y + part.h <= bottom) {
        part.draw(y);
        y += part.h;
        break;
      }
      const split = part.split ? part.split(bottom - y) : null;
      if (split) {
        split[0].draw(y);
        newPage();
        y = top;
        part = split[1];
        continue;
      }
      if (y > top) {
        newPage();
        y = top;
        continue;
      }
      // Taller than a whole page and not splittable: drawn as it is.
      part.draw(y);
      y += part.h;
      break;
    }
  }
  return pages;
}

/** Resolves when `out` drains or closes (a reader that left never drains); rejects on its error. */
function drainOrClose(out: Writable): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      off();
      resolve();
    };
    const fail = (e: unknown) => {
      off();
      reject(e);
    };
    const off = () => {
      out.off("drain", done);
      out.off("close", done);
      out.off("error", fail);
    };
    out.on("drain", done);
    out.on("close", done);
    out.on("error", fail);
  });
}

/** Collects a pdfkit document into a Buffer. */
function collect(pdf: PDFKit.PDFDocument, draw: () => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    pdf.on("data", (c: Buffer) => chunks.push(c));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
    try {
      draw();
      pdf.end();
    } catch (e) {
      reject(e);
    }
  });
}

function periodLabel(card: PreparedCard): string {
  const R = card.input.result;
  return `${R.annual ? S.annual : S.term(R.periods[0])} ${R.data.year || ""}`.trim();
}

/** One learner's card as a PDF. */
export async function renderStudioCardPdf(input: StudioCardInput, opts: StudioPdfOptions = {}): Promise<Buffer> {
  const card = await prepareStudioCard(input, opts);
  const pdf = new PDFDocument({
    autoFirstPage: false,
    margin: 30,
    info: { Title: S.docTitle(card.student.st.name || "", periodLabel(card)), Author: input.school.name, Subject: S.docSubject },
  });
  return collect(pdf, () => {
    pdf.addPage(studioPageOptions(card.def));
    drawPreparedCard(pdf, card, { reserve: opts.bottomReserve });
  });
}

export interface ClassPackOptions extends StudioPdfOptions {
  /** Shown in the PDF properties. */
  title?: string;
  /** Number of cards, for progress reports. */
  total?: number;
  /** Called after each card is drawn (the route's "Preparing 32 cards… 12/32"). */
  onProgress?: (done: number, total: number | undefined) => void;
}

/**
 * A class pack streamed to `out` (an HTTP response or a file): one card per
 * page group, each learner prepared only when it is drawn and pages flushed
 * as they are finished, so memory stays flat with class size. Images are
 * loaded once per pack and embedded once per PDF.
 *
 * Rejects if a card fails; the caller should then destroy `out` (the PDF is
 * incomplete) and report the error.
 */
export async function streamStudioClassPack(
  cards: Iterable<StudioCardInput> | AsyncIterable<StudioCardInput>,
  out: Writable,
  opts: ClassPackOptions = {},
): Promise<{ cards: number; pages: number }> {
  const loader = new ImageLoader(opts.getAssetBytes);
  const pdf = new PDFDocument({ autoFirstPage: false, margin: 30, info: { Title: opts.title || S.packTitle("", ""), Subject: S.docSubject } });
  const finished = new Promise<void>((resolve, reject) => {
    out.once("finish", () => resolve());
    out.once("close", () => resolve());
    out.once("error", reject);
    pdf.once("error", reject);
  });
  // Awaited below on success; on a failed card nobody awaits it, and the caller
  // destroying `out` must not become an unhandled rejection.
  finished.catch(() => undefined);
  const closed = () => out.destroyed || (out as Writable & { closed?: boolean }).closed === true;
  pdf.pipe(out);
  let n = 0;
  let pages = 0;
  try {
    for await (const input of cards) {
      if (closed()) throw new StudioPdfError("OUTPUT_CLOSED", "The PDF reader went away before the pack was finished.");
      const card = await prepareStudioCard(input, opts, loader);
      pdf.addPage(studioPageOptions(card.def));
      pages += drawPreparedCard(pdf, card, { reserve: opts.bottomReserve });
      n++;
      opts.onProgress?.(n, opts.total);
      // Yield to the event loop: pdf.pipe() only starts flowing (and writes the
      // finished pages to `out`) on a later tick. Without this, cards whose
      // images are already cached are drawn in one run of microtasks and the
      // whole pack sits in pdfkit's buffer until the end (not streamed, memory
      // growing with the class size).
      await new Promise<void>((resolve) => setImmediate(resolve));
      // Let a slow client catch up before drawing more pages (or stop if it left).
      if ((out as Writable & { writableNeedDrain?: boolean }).writableNeedDrain && !closed()) await drainOrClose(out);
    }
  } catch (e) {
    pdf.unpipe(out);
    throw e;
  }
  if (n === 0) pdf.addPage({ size: PAGE_SIZES.A4, margin: 30 });
  pdf.end();
  await finished;
  return { cards: n, pages: Math.max(pages, 1) };
}
