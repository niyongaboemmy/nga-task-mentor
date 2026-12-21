/**
 * Report Card Studio PDF: theme colours, watermarks, brand images (PNG,
 * JPEG, data URL, SVG / WebP fallback, broken files), page splitting, the
 * table width under stress, the document bridge (real cards) and the legacy
 * renderer for snapshots made before the Studio (no template_version_id).
 *
 * No database. Run: cd server && TZ=UTC npx jest reportCardStudioPdfAssets
 */
import { execFileSync } from "child_process";
import { BANDS, bandFallback, mix, previewVerifyInfo, resolveTheme, type Theme } from "../vendor/report-card-engine";
import { registerAssetBytesProvider, renderStudioCardPdf, type GetAssetBytes, type StudioCardInput } from "../services/reportCardPdf";
import { jpegComponents } from "../services/reportCardPdf/assets";
import { renderReportCardPdf, verificationUrl } from "../services/reportCardDocumentPdf";
import type { ReportCardDocument } from "../services/reportCardDocument";
import { tvetDocument } from "../services/__tests__/fixtures/tvetDocument";
import {
  SCHOOL,
  SVG_LOGO,
  WEBP_LOGO,
  bigCohort,
  cleanTmp,
  computeCase,
  countColour,
  decodeQr,
  findItem,
  norm,
  rowItems,
  imageObjects,
  legacyDoc,
  pdfLayout,
  presetCohort,
  pdfPagesText,
  pixelAt,
  hexRgb,
  near,
  rasterPage,
  solidPng,
  studioDoc,
  verificationFor,
  watermarksOf,
  type Case,
  type PageLayout,
} from "./reportCardStudioPdf.helpers";

jest.setTimeout(60_000);

beforeAll(() => registerAssetBytesProvider(undefined));
afterAll(() => cleanTmp());

const LOGO_BLUE = "#0033CC";
const input = (c: Case, id: number | string, over: Partial<StudioCardInput> = {}): StudioCardInput => ({
  result: c.R,
  studentId: id,
  school: SCHOOL,
  verification: verificationFor(id),
  issued: true,
  ...over,
});
const assets = (map: Record<number, Buffer>, calls: number[] = []): GetAssetBytes => async (id) => {
  calls.push(id);
  return map[id] ? { bytes: map[id], mime: null } : null;
};

/** The colour inside a table cell, just right of a header / band label. */
function cellColour(pdf: Buffer, page: PageLayout, label: string): [number, number, number] {
  const item = findItem(page, label);
  if (!item) throw new Error(`"${label}" not printed`);
  return pixelAt(rasterPage(pdf, 1, 150), item.x + item.w + 4, item.y - item.h * 0.35);
}

// ─── theme ──────────────────────────────────────────────────────────────────

describe("score columns", () => {
  it("a termly card draws its score columns at one width: their headings sit at even steps", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    const page = pdfLayout(await renderStudioCardPdf(input(c, c.data.students[0].id)))[0];
    const centre = (i: { x: number; w: number }) => i.x + i.w / 2;
    // The sub-line under each heading ("/W") is centred in its column: one per score column, on one line.
    const first = page.items.filter((i) => !i.rot && norm(i.str) === "FA").sort((a, b) => a.y - b.y)[0];
    expect(first).toBeDefined();
    const heads = rowItems(page, first, 1.5).filter((i) => /^[A-Z]{2}$/.test(norm(i.str)));
    expect(heads.length).toBeGreaterThanOrEqual(3);
    const steps = heads.slice(1).map((h, k) => centre(h) - centre(heads[k]));
    for (const st of steps) expect(Math.abs(st - steps[0])).toBeLessThan(0.75);
  });
});

describe("text sits in the middle of its line", () => {
  it("centres the capitals in the line box and keeps descenders inside it", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const PDFDocument = require("pdfkit");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { lineOffset } = require("../services/reportCardPdf/context");
    const pdf = new PDFDocument();
    for (const font of ["Helvetica", "Helvetica-Bold", "Times-Roman"]) {
      pdf.font(font).fontSize(10);
      const f = pdf._font;
      const line = 13;
      const off = lineOffset(pdf, 10, line);
      const capTop = off + ((f.ascender - f.capHeight) / 1000) * 10;
      const baseline = off + (f.ascender / 1000) * 10;
      // Room above the capitals and below the baseline differ by less than a point (it was over 3).
      expect(Math.abs(capTop - (line - baseline))).toBeLessThan(1);
      expect(baseline + (Math.abs(f.descender) / 1000) * 10).toBeLessThanOrEqual(line + 0.01);
    }
    // A line box too tight for the font never pushes text above its box.
    pdf.font("Helvetica").fontSize(10);
    expect(lineOffset(pdf, 10, 9)).toBe(0);
    pdf.end();
  });
});

describe("the % column and the weight column", () => {
  it("a termly TVET card has % after TO, and W, FA, IA, CA, TO and % at one width", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    const pdf = await renderStudioCardPdf(input(c, c.data.students[0].id));
    if (process.env.RC_PDF_OUT) require("fs").writeFileSync(require("path").join(process.env.RC_PDF_OUT, "tvet-pct.pdf"), pdf);
    const page = pdfLayout(pdf)[0];
    const centre = (i: { x: number; w: number }) => i.x + i.w / 2;
    const head = (name: string) => page.items.filter((i) => !i.rot && norm(i.str) === name).sort((x, y) => x.y - y.y)[0];
    const cols = ["W", "FA", "IA", "CA", "TO", "%"].map(head);
    for (const h of cols) expect(h).toBeDefined();
    const steps = cols.slice(1).map((h, k) => centre(h) - centre(cols[k]));
    for (const st of steps) expect(Math.abs(st - steps[0])).toBeLessThan(0.75);
    expect(steps[0]).toBeGreaterThan(10);
  });
});

describe("summary rows", () => {
  const centre = (i: { x: number; w: number }) => i.x + i.w / 2;
  const heading = (page: ReturnType<typeof pdfLayout>[number], name: string) =>
    page.items.filter((i) => !i.rot && norm(i.str) === name).sort((x, y) => x.y - y.y)[0];
  const valuesOf = (page: ReturnType<typeof pdfLayout>[number], label: string) => {
    const lab = page.items.find((i) => !i.rot && norm(i.str) === label)!;
    expect(lab).toBeDefined();
    return rowItems(page, lab, 1.5)
      .filter((i) => i !== lab && norm(i.str) !== "")
      .sort((x, y) => x.x - y.x);
  };

  it("TOTALS: the maximum under W, then a total under each of FA, IA, CA and TO", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    const st = c.R.students.find((x) => x.st.id === c.data.students[0].id)!;
    const sm = st.summary[1]!;
    const page = pdfLayout(await renderStudioCardPdf(input(c, c.data.students[0].id)))[0];
    const values = valuesOf(page, "TOTALS");
    const cols = ["W", "FA", "IA", "CA", "TO"].map((h) => heading(page, h));
    // The term percentage is not repeated under the % column: the PERCENTAGE row gives it.
    expect(values).toHaveLength(5);
    values.forEach((v, i) => expect(Math.abs(centre(v) - centre(cols[i]))).toBeLessThan(1.5));
    const num = (i: number) => Number(norm(values[i].str));
    expect(num(0)).toBeCloseTo(sm.max, 2);
    expect(num(1)).toBeCloseTo(sm.parts.FA!, 2);
    expect(num(3)).toBeCloseTo(sm.parts.CA!, 2);
    expect(num(4)).toBeCloseTo(sm.total, 2);
    // The components add up to the term total.
    expect(num(1) + (sm.parts.IA ?? 0) + num(3)).toBeCloseTo(num(4), 1);
  });

  it("PERCENTAGE and POSITION are centred across the term's marks group, not under FA", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    const page = pdfLayout(await renderStudioCardPdf(input(c, c.data.students[0].id)))[0];
    const fa = heading(page, "FA");
    // Two heading groups: TERM 1 over the marks, Term over % and C/NYC.
    expect(heading(page, "TERM 1")).toBeTruthy();
    expect(Math.abs(centre(heading(page, "Term")) - (centre(heading(page, "%")) + centre(heading(page, "C/NYC"))) / 2)).toBeLessThan(2);
    const to = heading(page, "TO");
    const half = fa.x + fa.w / 2 - (to.x + to.w / 2);
    expect(Math.abs(half)).toBeGreaterThan(40);
    for (const label of ["PERCENTAGE", "POSITION"]) {
      const values = valuesOf(page, label);
      expect(values).toHaveLength(1);
      // The cell runs from FA's column to TO, the marks group: its middle is midway between the two outer headings' columns.
      const mid = (centre(fa) + centre(to)) / 2;
      expect(Math.abs(centre(values[0]) - mid)).toBeLessThan(2);
    }
  });

  it("each module carries its own C or NYC after the % column", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    expect(c.def.layout.table.period).toEqual(["comp:FA", "comp:IA", "comp:CA", "total", "pct", "grade"]);
    const page = pdfLayout(await renderStudioCardPdf(input(c, c.data.students[0].id)))[0];
    const pct = heading(page, "%");
    const dec = heading(page, "C/NYC");
    expect(centre(dec)).toBeGreaterThan(centre(pct));
    const marks = page.items.filter((i) => !i.rot && /^(C|NYC)$/.test(norm(i.str)) && Math.abs(centre(i) - centre(dec)) < 2);
    expect(marks.length).toBeGreaterThanOrEqual(8);
  });

  it("a layout with no weight column keeps the total with its maximum under the total column", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    c.def.layout.table.leading = [];
    const page = pdfLayout(await renderStudioCardPdf(input(c, c.data.students[0].id)))[0];
    const values = valuesOf(page, "TOTALS");
    const last = values[values.length - 1];
    expect(norm(last.str)).toMatch(/^[\d.]+ \/ [\d.]+$/);
    expect(Math.abs(centre(last) - centre(heading(page, "TO")))).toBeLessThan(1.5);
  });
});

describe("the official table header", () => {
  it("draws the school lines, learner details, title and qualification in one table, once each", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    c.def.layout.blocks.find((b: any) => b.type === "header")!.variant = "official_table";
    const pdf = await renderStudioCardPdf(input(c, c.data.students[0].id));
    if (process.env.RC_PDF_OUT) require("fs").writeFileSync(require("path").join(process.env.RC_PDF_OUT, "tvet-official-header.pdf"), pdf);
    const page = pdfLayout(pdf)[0];
    const find = (re: RegExp) => page.items.filter((i) => !i.rot && re.test(norm(i.str)));
    const title = find(/^LEARNER'S ASSESSMENT REPORT$/);
    expect(title).toHaveLength(1);
    const name = find(/^LEARNER'S NAME:/);
    const year = find(/^ACADEMIC YEAR:/);
    const cls = find(/^CLASS:/);
    const sdms = find(/^SDMS ID:/);
    const qual = find(/^QUALIFICATION TITLE:/);
    const rqf = find(/^RQF LEVEL:/);
    const trade = find(/^TRADE:/);
    const ministry = find(/^MINISTRY OF EDUCATION$/);
    for (const x of [name, year, cls, sdms, qual, rqf, trade]) expect(x).toHaveLength(1);
    // School lines on top, then the title, then the learner's section, then the qualification section.
    expect(ministry[0].y).toBeLessThan(title[0].y);
    expect(year[0].y).toBeGreaterThan(title[0].y);
    expect(qual[0].y).toBeGreaterThan(name[0].y);
    // Each section: year over name on the left, class over SDMS ID on the right; title over RQF level, trade on the right.
    expect(Math.abs(year[0].x - name[0].x)).toBeLessThan(1);
    expect(Math.abs(cls[0].y - year[0].y)).toBeLessThan(1);
    expect(Math.abs(sdms[0].y - name[0].y)).toBeLessThan(1);
    expect(cls[0].x).toBeGreaterThan(year[0].x + 150);
    expect(Math.abs(rqf[0].x - qual[0].x)).toBeLessThan(1);
    expect(Math.abs(trade[0].y - qual[0].y)).toBeLessThan(1);
  });
});

describe("the official table header with a real school", () => {
  it("prints the national lines when the school gives none, and keeps a long qualification title in its own cell", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 1 });
    c.def.layout.blocks.find((b: any) => b.type === "header")!.variant = "official_table";
    (c.data as any).qualification = { title: "TVET Certificate 3 in Software Programming and Embedded Systems", trade: "Software Programming and Embedded Systems (SPEs)", rqf: "3", sector: "ICT and Multimedia" };
    const school = { ...SCHOOL, country_line: "", ministry_line: "", name: "Sample Technical Secondary School" };
    const pdf = await renderStudioCardPdf(input(c, c.data.students[0].id, { school }));
    if (process.env.RC_PDF_OUT) require("fs").writeFileSync(require("path").join(process.env.RC_PDF_OUT, "tvet-real-school.pdf"), pdf);
    const page = pdfLayout(pdf)[0];
    const text = page.items.map((i) => norm(i.str)).join(" ");
    expect(text).toContain("REPUBLIC OF RWANDA");
    expect(text).toContain("MINISTRY OF EDUCATION");
    const label = (re: RegExp) => page.items.find((i) => !i.rot && re.test(norm(i.str)))!;
    // Trade sits in the right cell of the qualification section, beside the title.
    expect(label(/^TRADE:/).x).toBeGreaterThan(label(/^QUALIFICATION TITLE:/).x + 150);
  });
});

describe("theme colours", () => {
  it("default theme: the header band and group band are the accent's tints", async () => {
    const c = computeCase("normal", { kind: "termly", term: 2 });
    const pdf = await renderStudioCardPdf(input(c, 1));
    const page = pdfLayout(pdf)[0];
    const t = resolveTheme(c.def);
    expect(near(cellColour(pdf, page, "Subject"), hexRgb(bandFallback("head_band", t)))).toBe(true);
    expect(near(cellColour(pdf, page, "Core subjects"), hexRgb(bandFallback("group_band", t)))).toBe(true);
  });

  it("the school brand kit colours the card (bands, crest), and the template's own theme wins over it", async () => {
    const c = computeCase("normal", { kind: "termly", term: 2 });
    const brand: Partial<Theme> = { accent: "#0B5FFF", head_band: "#DCE8FF", group_band: "#C7D9FF" };
    const pdf = await renderStudioCardPdf(input(c, 1, { brand }));
    const page = pdfLayout(pdf)[0];
    expect(near(cellColour(pdf, page, "Subject"), hexRgb("#DCE8FF"))).toBe(true);
    expect(near(cellColour(pdf, page, "Core subjects"), hexRgb("#C7D9FF"))).toBe(true);
    // The built-in crest is filled with the accent (header area, above the school name).
    const name = findItem(page, SCHOOL.name)!;
    const r = rasterPage(pdf, 1, 150);
    expect(countColour(r, "#0B5FFF", { x: 0, y: 0, w: page.width, h: name.y })).toBeGreaterThan(200);
    expect(countColour(r, "#16324F", { x: 0, y: 0, w: page.width, h: name.y })).toBe(0);

    c.def.layout.theme = { ...(c.def.layout.theme || {}), head_band: "#E8EEFF" };
    const own = await renderStudioCardPdf(input(c, 1, { brand }));
    expect(near(cellColour(own, pdfLayout(own)[0], "Subject"), hexRgb("#E8EEFF"))).toBe(true);
  });

  it("an invalid brand colour falls back to the default instead of breaking the PDF", async () => {
    const c = computeCase("cambridge", { kind: "termly", term: 2 });
    const pdf = await renderStudioCardPdf(input(c, 1, { brand: { accent: "red; drop", head_band: "#12" } as Partial<Theme> }));
    const page = pdfLayout(pdf)[0];
    expect(near(cellColour(pdf, page, "SUBJECTS"), hexRgb(mix("#16324F", 0.11)))).toBe(true);
  });
});

// ─── watermarks and the QR slot ─────────────────────────────────────────────

describe("watermark and QR slot", () => {
  const c = computeCase("tvet", { kind: "annual" });

  it("a card not approved yet: PROVISIONAL across the page, no QR, the slot says why", async () => {
    const pdf = await renderStudioCardPdf(input(c, 101, { issued: false, verification: null }));
    const page = pdfLayout(pdf)[0];
    expect(watermarksOf(page)).toEqual(["PROVISIONAL"]);
    expect(decodeQr(pdf)).toBeNull();
    expect(pdfPagesText(pdf)[0]).toContain("The QR code is added when the card is approved.");
  });

  it("PROVISIONAL stays visible even when the brand turned the watermark opacity to 0", async () => {
    const pdf = await renderStudioCardPdf(input(c, 101, { issued: false, verification: null, brand: { watermark_opacity: 0 } }));
    expect(watermarksOf(pdfLayout(pdf)[0])).toEqual(["PROVISIONAL"]);
    expect(pdf.toString("latin1")).toMatch(/\/ca 0\.05\b/);
  });

  it("an approved card has no watermark; an explicit watermark option is printed as given", async () => {
    const issued = await renderStudioCardPdf(input(c, 101));
    expect(watermarksOf(pdfLayout(issued)[0])).toEqual([]);
    const copy = await renderStudioCardPdf(input(c, 101), { watermark: "COPY" });
    expect(watermarksOf(pdfLayout(copy)[0])).toEqual(["COPY"]);
  });

  it("preview mode: the theme's SAMPLE watermark and a sample QR that is clearly not a real code", async () => {
    const pdf = await renderStudioCardPdf(input(c, 101, { verification: null, issued: false }), { mode: "preview", previewVerifyBase: "https://verify.example/rc" });
    expect(watermarksOf(pdfLayout(pdf)[0])).toEqual(["SAMPLE"]);
    const sample = previewVerifyInfo({ schoolCode: SCHOOL.code, year: c.R.data.year, annual: true, term: c.R.periods[0], studentId: 101, base: "https://verify.example/rc" });
    expect(decodeQr(pdf)).toBe(sample.url);
    expect(sample.code).toMatch(/^HLS-2025-Y-0101$/);
  });
});

// ─── images ─────────────────────────────────────────────────────────────────

describe("brand images", () => {
  const c = computeCase("normal", { kind: "termly", term: 2 });
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  /** The logo area of the centred header: above the school name (which is printed in the accent). */
  const headerBox = (page: PageLayout) => {
    const name = findItem(page, SCHOOL.name)!;
    return { x: 0, y: 0, w: page.width, h: name.y - name.h - 1 };
  };

  it("embeds an uploaded PNG logo in place of the crest", async () => {
    const pdf = await renderStudioCardPdf(input(c, 1, { brand: { logo: "asset:5" } }), { getAssetBytes: assets({ 5: solidPng(120, 60, LOGO_BLUE) }) });
    const page = pdfLayout(pdf)[0];
    expect(imageObjects(pdf)).toBeGreaterThanOrEqual(1);
    const r = rasterPage(pdf, 1, 150);
    expect(countColour(r, LOGO_BLUE, headerBox(page))).toBeGreaterThan(2000);
    expect(countColour(r, "#16324F", headerBox(page), 2)).toBe(0); // no crest
    expect(warn).not.toHaveBeenCalled();
  });

  const magick = (args: string[]): Buffer | null => {
    try {
      return execFileSync("magick", args);
    } catch {
      return null; // ImageMagick missing: the JPEG cases are skipped
    }
  };

  it("embeds a colour JPEG logo in colour (baseline and progressive), not as grey stripes", async () => {
    for (const extra of [[], ["-interlace", "JPEG"]]) {
      const jpeg = magick(["-size", "120x60", `xc:${LOGO_BLUE}`, "-quality", "95", ...extra, "jpg:-"]);
      if (!jpeg) return;
      expect(jpegComponents(jpeg)).toBe(3);
      const pdf = await renderStudioCardPdf(input(c, 1, { brand: { logo: "asset:6" } }), { getAssetBytes: assets({ 6: jpeg }) });
      const raw = pdf.toString("latin1");
      expect(raw).toContain("/DCTDecode");
      expect(raw).toMatch(/\/ColorSpace \/DeviceRGB\s*\/Filter \/DCTDecode/);
      expect(countColour(rasterPage(pdf, 1, 150), LOGO_BLUE, headerBox(pdfLayout(pdf)[0]), 12)).toBeGreaterThan(2000);
    }
  });

  it("embeds greyscale and CMYK JPEGs with their own colour space", async () => {
    const grey = magick(["-size", "120x60", "xc:#777777", "-colorspace", "Gray", "jpg:-"]);
    const cmyk = magick(["-size", "120x60", `xc:${LOGO_BLUE}`, "-colorspace", "CMYK", "jpg:-"]);
    if (!grey || !cmyk) return;
    expect(jpegComponents(grey)).toBe(1);
    expect(jpegComponents(cmyk)).toBe(4);
    const g = await renderStudioCardPdf(input(c, 1, { brand: { logo: "asset:7" } }), { getAssetBytes: assets({ 7: grey }) });
    expect(g.toString("latin1")).toMatch(/\/ColorSpace \/DeviceGray\s*\/Filter \/DCTDecode/);
    expect(countColour(rasterPage(g, 1, 150), "#777777", headerBox(pdfLayout(g)[0]), 8)).toBeGreaterThan(2000);
    const k = await renderStudioCardPdf(input(c, 1, { brand: { logo: "asset:8" } }), { getAssetBytes: assets({ 8: cmyk }) });
    const raw = k.toString("latin1");
    expect(raw).toMatch(/\/ColorSpace \/DeviceCMYK/);
    expect(raw).toMatch(/\/Decode \[1 0 1 0 1 0 1 0\]/);
  });

  it("embeds a data-URL logo (local previews)", async () => {
    const dataUrl = `data:image/png;base64,${solidPng(120, 60, LOGO_BLUE).toString("base64")}`;
    const pdf2 = await renderStudioCardPdf(input(c, 1, { brand: { logo: dataUrl } }));
    expect(countColour(rasterPage(pdf2, 1, 150), LOGO_BLUE, headerBox(pdfLayout(pdf2)[0]))).toBeGreaterThan(2000);
  });

  it("jpegComponents reads the frame header and ignores non-JPEG bytes", () => {
    expect(jpegComponents(solidPng(2, 2, LOGO_BLUE))).toBeNull();
    expect(jpegComponents(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    // SOI, APP0 (length 4), SOF0 with Nf = 3.
    expect(jpegComponents(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x3c, 0x00, 0x78, 0x03, 0x01, 0x11, 0x00]))).toBe(3);
  });

  it.each([
    ["SVG", SVG_LOGO],
    ["WebP", WEBP_LOGO],
  ])("an %s logo is left out of the PDF with a warning and the crest is drawn instead (documented limit)", async (_kind, bytes) => {
    const pdf = await renderStudioCardPdf(input(c, 1, { brand: { logo: "asset:9" } }), { getAssetBytes: assets({ 9: bytes }) });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(imageObjects(pdf)).toBe(0);
    expect(warn.mock.calls.map((a) => String(a[0])).join("\n")).toMatch(/asset:9 is not PNG or JPEG; the image is left out of the PDF/);
    const page = pdfLayout(pdf)[0];
    expect(countColour(rasterPage(pdf, 1, 150), "#16324F", headerBox(page))).toBeGreaterThan(200); // crest
    expect(pdfPagesText(pdf)[0]).toContain(SCHOOL.name);
  });

  it.each([
    ["a truncated PNG", Buffer.concat([solidPng(120, 60, LOGO_BLUE).subarray(0, 40)])],
    ["a PNG signature with garbage", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("not really an image at all, sorry")])],
    ["a corrupt JPEG", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)])],
  ])("%s does not break the card (left out, crest drawn)", async (_kind, bytes) => {
    const pdf = await renderStudioCardPdf(input(c, 1, { brand: { logo: "asset:10" } }), { getAssetBytes: assets({ 10: bytes }) });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const text = pdfPagesText(pdf);
    expect(text).toHaveLength(1);
    expect(text[0]).toContain("REPORT CARD");
    expect(decodeQr(pdf)).toBe(verificationFor(1).url);
  });

  it("a missing asset, a failing asset store or an image over 8 MB leaves the image out without failing", async () => {
    const failing: GetAssetBytes = async () => {
      throw new Error("file server down");
    };
    for (const opts of [{ getAssetBytes: assets({}) }, { getAssetBytes: failing }, { getAssetBytes: assets({ 11: Buffer.concat([solidPng(4, 4, LOGO_BLUE), Buffer.alloc(8 * 1024 * 1024)]) }) }]) {
      const pdf = await renderStudioCardPdf(input(c, 1, { brand: { logo: "asset:11" } }), opts);
      expect(imageObjects(pdf)).toBe(0);
      expect(pdfPagesText(pdf)[0]).toContain("REPORT CARD");
    }
  });

  it("prints signature images, the stamp beside the head's signature, and the accreditation logo", async () => {
    const cam = computeCase("cambridge", { kind: "annual" });
    const calls: number[] = [];
    const brand: Partial<Theme> = { signatures: { class_teacher: "asset:21", principal: "asset:22" }, stamp: "asset:23", accreditation_logo: "asset:24" };
    const pdf = await renderStudioCardPdf(input(cam, 1, { brand }), {
      getAssetBytes: assets({ 21: solidPng(160, 34, "#1D4ED8"), 22: solidPng(160, 34, "#1E40AF"), 23: solidPng(74, 74, "#2563EB"), 24: solidPng(240, 66, LOGO_BLUE) }, calls),
    });
    expect(calls.sort()).toEqual([21, 22, 23, 24]);
    const page = pdfLayout(pdf)[0];
    const r = rasterPage(pdf, 1, 150);
    const ct = findItem(page, "Signature of Class Teacher:") || page.items.find((i) => i.str.includes("Class Teacher"))!;
    const below = { x: ct.x - 5, y: ct.y, w: 160, h: 60 };
    expect(countColour(r, "#1D4ED8", below)).toBeGreaterThan(300);
    expect(countColour(r, "#2563EB", { x: 0, y: ct.y - 40, w: page.width, h: 120 }, 30)).toBeGreaterThan(100); // stamp (85% opacity)
    expect(countColour(r, LOGO_BLUE, headerBox(page))).toBeGreaterThan(2000); // accreditation, top right
  });
});

// ─── layout under stress ────────────────────────────────────────────────────

describe("long and wide cards", () => {
  /** A Normal class with `n` subjects (alternating groups), marks reused from the sample class. */
  function manySubjects(n: number, nameLen = 0) {
    const base = bigCohort("normal", 4);
    const subjects = Array.from({ length: n }, (_, i) => ({ code: `S${i}`, name: `Subject ${i + 1}${nameLen ? " " + "with a long descriptive title".slice(0, nameLen) : ""}`, group: i % 3 ? "core" : "non_core", teacher: "A. Uwimana" }));
    const students = base.students.map((st) => ({
      ...st,
      marks: Object.fromEntries(Object.entries(st.marks || {}).map(([t, m]) => [t, Object.fromEntries(subjects.map((s, k) => [s.code, Object.values(m)[k % 9]]))])),
    }));
    return { ...base, subjects, students };
  }

  it("a card longer than a page breaks inside the table: header repeated, no group band left alone at a page end, watermark on every page", async () => {
    const data = manySubjects(70);
    const c = computeCase("normal", { kind: "termly", term: 2 }, data);
    const id = data.students[0].id;
    const pdf = await renderStudioCardPdf(input(c, id, { issued: false, verification: null }));
    const layout = pdfLayout(pdf);
    expect(layout.length).toBeGreaterThanOrEqual(2);
    const bands = c.def.structure.subject_groups.map((g) => g.label);
    const names = new Set(data.subjects.map((s) => s.name));
    let printed = 0;
    for (const page of layout) {
      expect(watermarksOf(page)).toEqual(["PROVISIONAL"]);
      const rows = page.items.filter((i) => !i.rot && (names.has(i.str.trim()) || bands.includes(i.str.trim())));
      if (!rows.length) continue;
      printed += rows.filter((i) => names.has(i.str.trim())).length;
      // The header ("Subject", "Total") is on every page that carries table rows, above them.
      const head = findItem(page, "Subject")!;
      expect(head).toBeDefined();
      expect(head.y).toBeLessThan(Math.min(...rows.map((i) => i.y)));
      const last = rows.sort((a, b) => b.y - a.y)[0];
      expect(bands).not.toContain(last.str.trim());
      // Nothing is drawn below the page's bottom padding.
      for (const it of page.items.filter((i) => !i.rot)) expect(it.y).toBeLessThanOrEqual(page.height - 20);
    }
    expect(printed).toBe(70); // every subject once, none lost at a break
  });

  it("wherever the page break falls, a group band never ends a page (sweep of class sizes)", async () => {
    const offenders: string[] = [];
    let multi = 0;
    for (let core = 44; core <= 66; core += 2) {
      const base = manySubjects(core + 12);
      // `core` core subjects first, then 12 others: the "Other subjects" band moves down the page.
      const subjects = base.subjects.map((s, i) => ({ ...s, group: i < core ? "core" : "non_core" }));
      const data = { ...base, subjects };
      const c = computeCase("normal", { kind: "termly", term: 2 }, data);
      const pdf = await renderStudioCardPdf(input(c, data.students[0].id));
      const layout = pdfLayout(pdf);
      if (layout.length > 1) multi++;
      const bands = c.def.structure.subject_groups.map((g) => g.label);
      const names = new Set(subjects.map((s) => s.name));
      layout.forEach((page, pi) => {
        const rows = page.items.filter((i) => !i.rot && (names.has(i.str.trim()) || bands.includes(i.str.trim()))).sort((a, b) => b.y - a.y);
        if (rows.length && bands.includes(rows[0].str.trim())) offenders.push(`${core} core subjects: page ${pi + 1} ends with "${rows[0].str}"`);
      });
    }
    expect(multi).toBeGreaterThan(5);
    expect(offenders).toEqual([]);
  });

  it("long names, contacts and comments never overlap each other or leave the page (every preset)", async () => {
    const problems: string[] = [];
    for (const key of ["normal", "tvet", "cambridge"] as const)
      for (const view of [{ kind: "termly", term: 2 } as const, { kind: "annual" } as const]) {
        const data = presetCohort(key);
        data.class_name = "Senior Six Mathematics Physics Computer Science Stream B";
        data.class_teacher = "Mukamana-Uwase Keza Ineza Amani";
        data.students[0].name = "Ineza-Mugabo Keza Amani Teta Uwera";
        data.students[0].comments = { [data.subjects[0].code]: "{{student.preferred_name}} " + "works with great care and curiosity, asks good questions and helps classmates. ".repeat(3) };
        data.subjects[0].name = "Information and Communication Technology with Robotics and Coding";
        data.subjects[0].teacher = "Habimana-Kamanzi Uwimana Ishimwe";
        const c = computeCase(key, view, data);
        const school = { ...SCHOOL, name: "Hillside International Academy of Science and Technology", tagline: "Learning for life, leading with integrity and excellence", email: "admissions.office@hillside-international.example", website: "www.hillside-international-academy.example" };
        const pdf = await renderStudioCardPdf(input(c, data.students[0].id, { school }));
        for (const [pi, p] of pdfLayout(pdf).entries()) {
          const it = p.items.filter((i) => !i.rot);
          for (let a = 0; a < it.length; a++)
            for (let b = a + 1; b < it.length; b++) {
              const A = it[a];
              const B = it[b];
              const vy = Math.min(A.y, B.y) - Math.max(A.y - A.h, B.y - B.h);
              const vx = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
              if (vy > 1 && vx > 1) problems.push(`${key} ${view.kind} p${pi + 1}: "${A.str}" overlaps "${B.str}"`);
            }
          for (const i of it) if (i.x + i.w > p.width - 22.5 + 0.75 || i.y > p.height) problems.push(`${key} ${view.kind} p${pi + 1}: "${i.str}" leaves the page`);
        }
      }
    expect(problems).toEqual([]);
  });

  it("characters the standard PDF fonts cannot print become \"?\" instead of breaking the card", async () => {
    const data = presetCohort("normal");
    data.students[0].name = "Zoë Łucja Ngoga 🙂";
    const c = computeCase("normal", { kind: "termly", term: 2 }, data);
    const pdf = await renderStudioCardPdf(input(c, data.students[0].id));
    const t = pdfPagesText(pdf)[0];
    expect(t).toContain("Zoë");
    expect(t).toContain("?ucja Ngoga");
  });

  it("a single card renders within the plan's PDF budget (<= 400 ms)", async () => {
    const c = computeCase("cambridge", { kind: "annual" });
    await renderStudioCardPdf(input(c, 1)); // warm-up (fonts, QR)
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) await renderStudioCardPdf(input(c, (i % 8) + 1));
    expect((Date.now() - t0) / 5).toBeLessThanOrEqual(400);
  });

  it("a card a little too tall is shrunk to stay on one page", async () => {
    const data = manySubjects(24);
    const c = computeCase("normal", { kind: "termly", term: 2 }, data);
    const pdf = await renderStudioCardPdf(input(c, data.students[0].id));
    const layout = pdfLayout(pdf);
    expect(layout).toHaveLength(1);
    expect(decodeQr(pdf, 1, 200)).toBe(verificationFor(data.students[0].id).url);
    const names = layout[0].items.filter((i) => /^Subject \d+$/.test(i.str.trim()));
    expect(names).toHaveLength(24);
  });

  it("a very wide table (every component in every term, annual, long names) stays inside the right margin", async () => {
    const data = manySubjects(10, 30);
    const c = computeCase("normal", { kind: "annual" }, data, (def) => {
      def.layout.table.period_annual = ["comp:CW", "comp:HW", "comp:MD", "comp:EOT", "total", "grade", "class_avg"];
      def.layout.table.annual = ["total", "pct", "grade", "class_avg"];
      def.layout.table.trailing = ["comment", "teacher"];
    });
    const pdf = await renderStudioCardPdf(input(c, data.students[1].id));
    const page = pdfLayout(pdf)[0];
    const right = page.width - 30 * 0.75 + 0.75;
    expect(page.items.filter((i) => !i.rot && i.x + i.w > right).map((i) => `${i.str}@${(i.x + i.w).toFixed(1)}`)).toEqual([]);
    expect(page.items.filter((i) => !i.rot && i.x < 30 * 0.75 - 0.75).map((i) => i.str)).toEqual([]);
    // Text is shrunk (to at least 6 px = 4.5 pt), not dropped: every total is still there.
    expect(pdfPagesText(pdf)[0]).toMatch(/Not enrolled/);
  });

  it("the grading scale prints every band of the template", async () => {
    const c = computeCase("cambridge", { kind: "termly", term: 2 });
    const t = pdfPagesText(await renderStudioCardPdf(input(c, 1)))[0];
    for (const b of BANDS.cambridge) expect(t).toContain(b.letter);
  });
});

// ─── the optional blocks ────────────────────────────────────────────────────

describe("optional blocks print the card's data", () => {
  function withEveryBlock(def: Case["def"]) {
    def.structure.fields = [
      { key: "house", label: "House", type: "text", level: "learner", period: "term", required: false, enteredBy: "class_teacher" },
      { key: "trip_date", label: "School trip", type: "date", level: "class", period: "term", required: false, enteredBy: "admin" },
      { key: "prefect", label: "Prefect", type: "boolean", level: "learner", period: "year", required: false, enteredBy: "head_teacher" },
    ];
    def.layout.blocks.splice(
      def.layout.blocks.length - 1,
      0,
      { id: "x1", type: "attendance" },
      { id: "x2", type: "attributes" },
      { id: "x3", type: "next_term" },
      { id: "x4", type: "custom_fields" },
      { id: "x5", type: "comments", who: ["class_teacher", "head_teacher"] },
    );
  }

  it("issued card: attendance, attributes, next term, school fields and comments from the card's data", async () => {
    const data = presetCohort("tvet");
    data.students[0].fields = { house: "Kivu", prefect: true };
    const c = computeCase("tvet", { kind: "annual" }, data, withEveryBlock);
    const pdf = await renderStudioCardPdf(
      input(c, 101, {
        extras: {
          attendance: { present: 58, absent: 2, total: 60 },
          attributes: [{ name: "Punctuality", rating: "Excellent" }],
          next_term_begins_on: "2026-09-07",
          class_fields: { trip_date: "2026-06-12" },
          comments: { class_teacher: "A focused and kind learner.", head_teacher: "Promoted with distinction." },
        },
      }),
    );
    const t = pdfPagesText(pdf).join(" ");
    expect(t).toContain("Present: 58 · Absent: 2 · School days: 60");
    expect(t).toContain("Punctuality");
    expect(t).toContain("Excellent");
    expect(t).toContain("Next term begins: 7 September 2026");
    expect(t).toMatch(/House:? Kivu/);
    expect(t).toMatch(/School trip:? 12 June 2026/);
    expect(t).toMatch(/Prefect:? Yes/);
    expect(t).toContain("A focused and kind learner.");
    expect(t).toContain("Promoted with distinction.");
    expect(decodeQr(pdf, pdfLayout(pdf).length)).toBe(verificationFor(101).url);
  });

  it("issued card without that data: no invented comments or sample values; a termly card hides year fields", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 2 }, presetCohort("tvet"), withEveryBlock);
    const t = pdfPagesText(await renderStudioCardPdf(input(c, 101))).join(" ");
    expect(t).not.toContain("Promoted to the next class with encouragement."); // preview sample text
    expect(t).not.toContain("Next term begins");
    expect(t).not.toContain("Prefect");
    expect(t).toContain("Class Teacher's comment");
  });

  it("preview mode: sample comments and placeholders so the designer sees every block", async () => {
    const c = computeCase("tvet", { kind: "termly", term: 2 }, presetCohort("tvet"), withEveryBlock);
    const t = pdfPagesText(await renderStudioCardPdf(input(c, 101, { verification: null, issued: false }), { mode: "preview" })).join(" ");
    expect(t).toContain("Promoted to the next class with encouragement.");
    expect(t).toContain("No attendance recorded.");
    expect(t).toContain("Next term begins: —");
    expect(t).toContain("The decision appears on the annual card.");
  });
});

// ─── real cards: the document bridge and the legacy renderer ────────────────

describe("real report card documents", () => {
  const OPTS = { verificationBaseUrl: "https://tm.example" };
  const c = computeCase("normal", { kind: "termly", term: 2 });

  it("a Studio document is drawn by the Studio renderer with its own code", async () => {
    const pdf = await renderReportCardPdf(studioDoc(c, 1), OPTS);
    const t = pdfPagesText(pdf)[0];
    expect(t).toContain("REPORT CARD");
    expect(t).toContain("Verify this card");
    expect(decodeQr(pdf)).toBe(verificationFor(1).url);
  });

  it("an approved Studio card from before codes existed falls back to the legacy verification link", async () => {
    const doc = studioDoc(c, 1);
    doc.studio = { ...doc.studio!, verification: null };
    const pdf = await renderReportCardPdf(doc, OPTS);
    expect(decodeQr(pdf)).toBe(verificationUrl(doc, OPTS.verificationBaseUrl));
  });

  it("a Studio draft prints PROVISIONAL and its own QR, marked as a preview with no code", async () => {
    const doc = studioDoc(c, 2, "draft");
    const pdf = await renderReportCardPdf(doc, OPTS);
    expect(watermarksOf(pdfLayout(pdf)[0])).toEqual(["PROVISIONAL"]);
    expect(decodeQr(pdf)).toBe(verificationUrl(doc, OPTS.verificationBaseUrl));
    const t = pdfPagesText(pdf)[0];
    expect(t).toContain("Preview: not approved yet");
    expect(t).not.toContain("Scan with a phone camera. Code");
  });

  it("the payload's school block wins over the document's (the card prints the MIS profile)", async () => {
    const doc = studioDoc(c, 1);
    doc.school = { ...doc.school, name: "Old Name School" };
    const t = pdfPagesText(await renderReportCardPdf(doc, OPTS))[0];
    expect(t).toContain(SCHOOL.name);
    expect(t).not.toContain("Old Name School");
  });

  describe("legacy renderer (snapshots without template_version_id)", () => {
    const cases: Array<[string, () => ReportCardDocument]> = [
      ["no studio payload", () => legacyDoc(5, "Amani Keza")],
      ["a studio payload without template_version_id", () => ({ ...legacyDoc(5, "Amani Keza"), studio: { ...studioDoc(c, 1).studio!, template_version_id: undefined as unknown as number } })],
      ["a studio payload that is not an object", () => ({ ...legacyDoc(5, "Amani Keza"), studio: "broken" as unknown as ReportCardDocument["studio"] })],
      ["a studio payload with no result", () => ({ ...legacyDoc(5, "Amani Keza"), studio: { template_version_id: 3, student_id: 1 } as unknown as ReportCardDocument["studio"] })],
    ];

    it.each(cases)("%s: the legacy Normal card, with the legacy QR link", async (_name, make) => {
      const doc = make();
      const pdf = await renderReportCardPdf(doc, OPTS);
      const layout = pdfLayout(pdf);
      expect(layout[0].height).toBeGreaterThan(layout[0].width);
      const t = pdfPagesText(pdf).join(" ");
      expect(t).toContain("Amani Keza");
      expect(t).toContain("Mathematics");
      expect(t).not.toContain("Verify this card"); // a Studio block
      expect(decodeQr(pdf)).toBe("https://tm.example/api/public/verify/report-card/11111111-0000-4000-8000-000000000005?v=2");
    });

    it("a legacy draft: PROVISIONAL watermark and the card's own QR", async () => {
      const doc = legacyDoc(6, "Teta Ineza", "draft");
      const pdf = await renderReportCardPdf(doc, OPTS);
      expect(watermarksOf(pdfLayout(pdf)[0])).toEqual(["PROVISIONAL"]);
      expect(decodeQr(pdf)).toBe(verificationUrl(doc, OPTS.verificationBaseUrl));
    });

    it("the legacy TVET (CAMIS) card still renders, termly and final term", async () => {
      for (const final of [true, false]) {
        const pdf = await renderReportCardPdf(tvetDocument(final), OPTS);
        expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
        const t = pdfPagesText(pdf).join(" ");
        expect(t).not.toContain("Verify this card");
        expect(t.length).toBeGreaterThan(200);
      }
    });
  });
});
