/**
 * Shared helpers for the Report Card Studio PDF specs
 * (reportCardStudioPdf*.spec.ts). No database: PDFs are rendered in memory
 * from invented cohorts and read back with the real tools a person would
 * use: pdftotext (poppler), pdfjs-dist (text positions, run in a child
 * process because pdfjs 5 is ESM only), pdftoppm (rasterising) + pngjs +
 * jsQR (decoding the printed QR code).
 *
 * Every learner, school and code here is invented (preset names: Amani
 * Keza, Teta Ineza, Hillside Academy ...). Never put real people here.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {
  DATASETS,
  clone,
  compute,
  fmt,
  generateVerificationCode,
  presetDefinition,
  rng,
  splitTotal,
  verificationUrl as studioVerificationUrl,
  type CardView,
  type CohortData,
  type CohortStudent,
  type PresetKey,
  type ResultSet,
  type StudentResult,
  type TemplateDefinition,
} from "../vendor/report-card-engine";
import { sliceResultForStudent, type SchoolDetails, type VerificationInfo } from "../services/reportCardPdf";
import type { ReportCardDocument } from "../services/reportCardDocument";
import { NGA_GRADING_BANDS } from "../services/tenantSettings";

/** pngjs has no type declarations installed (none may be added): the slice of it used here. */
interface PngImage {
  width: number;
  height: number;
  data: Buffer;
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PNG } = require("pngjs") as {
  PNG: { new (o: { width: number; height: number }): PngImage; sync: { read(b: Buffer): PngImage; write(p: PngImage): Buffer } };
};

// ─── fixtures ───────────────────────────────────────────────────────────────

export const SCHOOL: SchoolDetails = {
  name: "Hillside Academy",
  tagline: "Learning for life",
  phone: "+250 700 000 000",
  email: "office@hillside.example",
  website: "www.hillside.example",
  district: "Sample District",
  head_name: "J. Head Teacher",
  country_line: "REPUBLIC OF RWANDA",
  ministry_line: "MINISTRY OF EDUCATION",
  code: "HLS",
};

export const VERIFY_BASE = "https://taskmentor.example/taskmentor/verify";

/** A deterministic, valid-looking 80-bit code per learner, and its link (with a tenant id, like production). */
export function verificationFor(studentId: number | string, version = 1): VerificationInfo {
  const seed = rng(9000 + Number(String(studentId).replace(/\D/g, "") || 1));
  const code = generateVerificationCode((n) => Array.from({ length: n }, () => Math.floor(seed() * 256)));
  return { code, version, url: `${studioVerificationUrl(VERIFY_BASE, code, version)}&tid=2` };
}

/** The preset's own sample class (Normal and Cambridge: primary; TVET: tvet), cloned. */
export function presetCohort(key: PresetKey): CohortData {
  const def = presetDefinition(key);
  const data = clone(DATASETS[def.dataset as "primary" | "tvet"]);
  if (def.dataset === "tvet") {
    // The TVET sample has no late joiner: make the last learner start in Term 2.
    const late = data.students[data.students.length - 1];
    late.enrolled = [2, 3];
    if (late.marks) delete late.marks[1];
    if (late.behaviour) delete late.behaviour[1];
  }
  return data;
}

/** Ids of a learner with every term and one not enrolled in Term 1, in a preset's sample class. */
export function sampleLearners(key: PresetKey): { full: number; late: number } {
  return key === "tvet" ? { full: 101, late: 106 } : { full: 1, late: 2 };
}

const FIRST = ["Amani", "Teta", "Ganza", "Keza", "Hirwa", "Isaro", "Bwiza", "Shema", "Ineza", "Mugisha", "Neza", "Gisa", "Ishimwe", "Kamana", "Umutesi", "Rukundo", "Iradukunda", "Mutoni", "Cyusa", "Ingabire"];
const LAST = ["Keza", "Ineza", "Mugabo", "Uwera", "Nshuti", "Umutoni", "Ikirezi", "Kalisa"];

/**
 * An invented class of `n` learners for a preset: learner 2 joined in Term 2,
 * learner 3 has one subject not assessed in Term 2, a spread of levels so
 * grades, decisions and positions vary.
 */
export function bigCohort(key: PresetKey, n = 40, seed = 42): CohortData {
  const base = presetCohort(key);
  const r = rng(seed);
  const tvet = base.key === "tvet";
  const students: CohortStudent[] = [];
  for (let i = 0; i < n; i++) {
    const id = 1000 + i + 1;
    const name = `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length + i) % LAST.length]}`;
    const level = 38 + Math.round(r() * 58);
    const enrolled = i === 1 ? [2, 3] : [1, 2, 3];
    const marks: NonNullable<CohortStudent["marks"]> = {};
    for (const t of enrolled) {
      marks[t] = {};
      for (const s of base.subjects) {
        if (i === 2 && t === 2 && s === base.subjects[0]) continue; // not assessed
        const v = Math.round(Math.max(20, Math.min(99, level + (r() - 0.5) * 24)));
        if (tvet) {
          marks[t][s.code] = { FA: v, CA: Math.max(20, Math.min(99, v + 3)) };
          if (t === 3 && s.group === "specific") marks[t][s.code].IA = v;
        } else marks[t][s.code] = splitTotal(v);
      }
    }
    students.push({
      id,
      name,
      preferred_name: name.split(" ")[0],
      registration: `DEMO-26-${String(id).padStart(4, "0")}`,
      enrolled,
      marks,
      decision: level < 50 ? "Advised to repeat" : "Promoted",
      behaviour: tvet ? { 1: 30 + (i % 9), 2: 31 + (i % 8), 3: 32 + (i % 7) } : undefined,
      term_comments: tvet ? { 1: "Good start.", 2: "Steady progress.", 3: "Well done this year." } : undefined,
    });
  }
  return { ...base, class_name: `${base.class_name} (big)`, students };
}

export interface Case {
  key: PresetKey;
  def: TemplateDefinition;
  data: CohortData;
  view: CardView;
  R: ResultSet;
}

export function computeCase(key: PresetKey, view: CardView, data = presetCohort(key), mutate?: (def: TemplateDefinition) => void): Case {
  const def = presetDefinition(key);
  mutate?.(def);
  return { key, def, data, view, R: compute(def, data, view) };
}

export const studentOf = (R: ResultSet, id: number | string): StudentResult => {
  const s = R.students.find((z) => String(z.st.id) === String(id));
  if (!s) throw new Error(`learner ${id} not in result`);
  return s;
};

// ─── the engine oracle: what each row of the results table must print ───────

/** Columns a period shows on this card (collapsed to none when the learner was not enrolled). */
export function periodColumns(c: Case, s: StudentResult, t: number): string[] | "not_enrolled" {
  const T = c.def.layout.table;
  const ne = c.data.subjects.every((subj) => s.cells[subj.code]?.[t]?.status === "not_enrolled");
  if (ne && T.not_enrolled === "collapse") return "not_enrolled";
  return c.R.annual && T.period_annual && T.period_annual.length ? T.period_annual : T.period;
}

/** The printed value of one table cell, straight from the ResultSet ("" = blank cell). */
export function expectedCell(c: Case, s: StudentResult, code: string, period: number | "annual", key: string): string {
  const f = c.def.layout.table.formats || {};
  if (key === "class_avg") {
    const ca = c.R.classAvg[code]?.[period];
    return ca ? fmt(ca.value, f.class_avg || "fixed2") : "";
  }
  const cell = period === "annual" ? s.annualCells[code] : s.cells[code]?.[period];
  if (!cell || cell.status !== "ok") return cell?.status === "not_assessed" ? "–" : "";
  if (key.startsWith("comp:")) {
    const p = "parts" in cell ? cell.parts[key.slice(5)] : undefined;
    return p ? fmt(p.mark, f.comp || "auto2") : "–";
  }
  if (key === "total") return fmt(cell.total, f.total || "auto1");
  if (key === "pct") return fmt(cell.pct, f.pct || "fixed2");
  if (key === "max") return fmt(cell.max, f.max || "auto2");
  if (key === "grade") return cell.grade?.label || "";
  return "";
}

/** The values a subject's row prints, left to right (leading, terms, year), blanks dropped. */
export function expectedRow(c: Case, s: StudentResult, code: string): string[] {
  const T = c.def.layout.table;
  const subj = c.data.subjects.find((x) => x.code === code)!;
  const out: string[] = [];
  for (const k of T.leading || []) out.push(k === "weight" ? (subj.weight == null ? "" : String(subj.weight)) : subj.code);
  for (const t of c.R.periods) {
    const cols = periodColumns(c, s, t);
    if (cols === "not_enrolled") continue;
    for (const k of cols) out.push(expectedCell(c, s, code, t, k));
  }
  if (c.R.annual) for (const k of T.annual) out.push(expectedCell(c, s, code, "annual", k));
  return out.filter((v) => v !== "");
}

/** The overall % per period printed on the summary row. */
export function expectedOverall(c: Case, s: StudentResult): string[] {
  const f = c.def.layout.table.formats || {};
  const keys: Array<number | "annual"> = [...c.R.periods.filter((t) => periodColumns(c, s, t) !== "not_enrolled"), ...(c.R.annual ? (["annual"] as const) : [])];
  return keys.map((k) => s.summary[k]).filter((sm): sm is NonNullable<typeof sm> => !!sm).map((sm) => `${fmt(sm.pct, f.overall || "fixed2")}%`);
}

// ─── report card documents (the snapshot / live-render shape) ──────────────

/** A ReportCardDocument carrying a Studio payload sliced to one learner (what a real card stores). */
export function studioDoc(c: Case, studentId: number, status = "approved", over: Partial<ReportCardDocument> = {}): ReportCardDocument {
  const s = studentOf(c.R, studentId);
  const k = c.R.annual ? "annual" : c.R.periods[0];
  const sm = s.summary[k];
  const pos = c.R.positions[k];
  return {
    schema: 1,
    card: { id: studentId, uuid: `00000000-0000-4000-8000-${String(studentId).padStart(12, "0")}`, version: 1, status, term: c.R.annual ? "Term 3" : `Term ${c.R.periods[0]}`, academic_year: "2025-2026", approved_at: status === "draft" ? null : "2026-07-01T08:00:00Z", published_at: null },
    school: { name: SCHOOL.name, address_line: "Sample District", contact_line: SCHOOL.email!, logo: null },
    student: { id: studentId, name: s.st.name!, registration_number: s.st.registration ?? null, gender: null, class_group_id: 1, class_name: c.data.class_name ?? null, grade_name: null, program_name: null },
    scheme: { category_weights: { CW: 15, HW: 10, MD: 25, EOT: 50, IA: 50, FA: 100, CA: 100 }, pass_mark: 50, bands: [...NGA_GRADING_BANDS], show_position: true, show_class_average: true, show_subject_teacher: true, head_title: "Head Teacher" },
    groups: [],
    summary: { average: sm ? sm.pct : null, grade: sm?.band?.letter ?? null, remark: null, total_marks: sm ? sm.total : 0, subjects_counted: sm ? sm.n : 0, subjects_passed: 0, subjects_failed: 0, position: pos?.ranks[String(studentId)] ?? null, position_of: pos?.of ?? null, class_average: null },
    attendance: { present: 60, absent: 2, excused: 0, late: 1, sick: 0, total: 62, source: "manual" },
    attributes: [],
    comments: { class_teacher: "Works steadily.", head_teacher: "Well done." },
    next_term_begins_on: "2026-09-07",
    grades: [],
    studio: { template_version_id: 7, result: sliceResultForStudent(c.R, studentId), student_id: studentId, school: SCHOOL, verification: status === "draft" ? null : verificationFor(studentId) },
    ...over,
  };
}

/** A pre-Studio document (no `studio`): drawn by the legacy Normal renderer. */
export function legacyDoc(id: number, name: string, status = "published", average = 61): ReportCardDocument {
  return {
    schema: 1,
    card: { id, uuid: `11111111-0000-4000-8000-${String(id).padStart(12, "0")}`, version: 2, status, term: "Term 2", academic_year: "2025-2026", approved_at: "2026-04-01T08:00:00Z", published_at: null },
    school: { name: SCHOOL.name, address_line: "Sample District", contact_line: SCHOOL.email!, logo: null },
    student: { id, name, registration_number: `DEMO-25-${id}`, gender: null, class_group_id: 3, class_name: "Grade 1 A", grade_name: null, program_name: null },
    scheme: { category_weights: { CW: 15, HW: 10, MD: 25, EOT: 50, IA: 50, FA: 100, CA: 100 }, pass_mark: 50, bands: [...NGA_GRADING_BANDS], show_position: true, show_class_average: true, show_subject_teacher: true, head_title: "Head Teacher" },
    groups: [
      {
        name: "Core subjects",
        subjects: [
          { subject_id: 1, name: "Mathematics", group: "Core subjects", teacher: "D. Kamanzi", categories: { CW: 14, HW: 9, MD: 22, EOT: 42, IA: null, FA: null, CA: null }, total: 87, grade: "A", remark: "Excellent", passed: true, class_average: 78, missing_marks: 0 },
          { subject_id: 2, name: "English", group: "Core subjects", teacher: "B. Mukamana", categories: { CW: 5, HW: null, MD: 10, EOT: 20, IA: null, FA: null, CA: null }, total: 35, grade: "F", remark: "Weak", passed: false, class_average: 60, missing_marks: 0 },
        ],
      },
    ],
    summary: { average, grade: "C", remark: "Good", total_marks: 122, subjects_counted: 2, subjects_passed: 1, subjects_failed: 1, position: null, position_of: null, class_average: 70 },
    attendance: { present: 50, absent: 2, excused: 1, late: 3, sick: 0, total: 56, source: "imported" },
    attributes: [{ attribute_name: "Punctuality", rating: "Excellent" }],
    comments: { class_teacher: "Keep it up.", head_teacher: "Well done." },
    next_term_begins_on: "2026-04-20",
    grades: [],
  };
}

// ─── reading a PDF back ─────────────────────────────────────────────────────

let tmpRoot: string | null = null;
export function tmpDir(): string {
  if (!tmpRoot) tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rcs-pdf-"));
  return tmpRoot;
}
export function cleanTmp(): void {
  if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  tmpRoot = null;
}

let fileN = 0;
export function writeTmp(buf: Buffer, ext = "pdf"): string {
  const f = path.join(tmpDir(), `f${++fileN}.${ext}`);
  fs.writeFileSync(f, buf);
  return f;
}

/** Text of every page (pdftotext reading order), whitespace collapsed. */
export function pdfPagesText(buf: Buffer): string[] {
  const out = execFileSync("pdftotext", ["-enc", "UTF-8", writeTmp(buf), "-"], { maxBuffer: 64 * 1024 * 1024 }).toString("utf8");
  const pages = out.split("\f");
  if (pages.length && !pages[pages.length - 1].trim()) pages.pop();
  return pages.map((p) => p.replace(/\s+/g, " ").trim());
}

export interface TextItem {
  str: string;
  /** Left edge, points from the page's left. */
  x: number;
  /** Baseline, points from the page's top. */
  y: number;
  w: number;
  h: number;
  /** Rotated text (the watermark). */
  rot: boolean;
}
export interface PageLayout {
  width: number;
  height: number;
  items: TextItem[];
}

const SERVER_DIR = path.resolve(__dirname, "../..");
const PDFJS_SCRIPT = `
import fs from "fs";
import { createRequire } from "module";
const require = createRequire(${JSON.stringify(SERVER_DIR + "/")});
const pdfjs = await import(require.resolve("pdfjs-dist/legacy/build/pdf.mjs"));
const data = new Uint8Array(fs.readFileSync(process.argv[1]));
const doc = await pdfjs.getDocument({ data, verbosity: 0, disableFontFace: true, isEvalSupported: false }).promise;
const out = [];
for (let i = 1; i <= doc.numPages; i++) {
  const p = await doc.getPage(i);
  const vp = p.getViewport({ scale: 1 });
  const tc = await p.getTextContent();
  out.push({ width: vp.width, height: vp.height, items: tc.items.filter((t) => t.str && t.str.trim()).map((t) => ({ str: t.str, x: t.transform[4], y: vp.height - t.transform[5], w: t.width, h: t.height, rot: Math.abs(t.transform[1]) > 1e-6 || Math.abs(t.transform[2]) > 1e-6 })) });
}
process.stdout.write(JSON.stringify(out));
`;

/** Page sizes and positioned text items (pdfjs-dist). */
export function pdfLayout(buf: Buffer): PageLayout[] {
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", PDFJS_SCRIPT, writeTmp(buf)], { maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(out.toString("utf8")) as PageLayout[];
}

/** Items on the same line as `anchor` (baselines within `tol` points), left to right. */
export function rowItems(page: PageLayout, anchor: TextItem, tol = 3): TextItem[] {
  return page.items.filter((i) => !i.rot && Math.abs(i.y - anchor.y) <= tol).sort((a, b) => a.x - b.x);
}

/** Rotated (watermark) text on a page, e.g. ["PROVISIONAL"]. pdftotext scatters its letters, so read it here. */
export const watermarksOf = (page: PageLayout) => page.items.filter((i) => i.rot).map((i) => i.str.trim());

export const norm = (s: string) => s.replace(/\s+/g, " ").trim();

export function findItem(page: PageLayout, str: string, from = 0): TextItem | undefined {
  return page.items.filter((i) => !i.rot && norm(i.str) === str).sort((a, b) => a.y - b.y || a.x - b.x)[from];
}

export interface Raster {
  width: number;
  height: number;
  data: Buffer;
  /** Pixels per point. */
  scale: number;
}

/** Rasterises one page (1-based) with pdftoppm. */
export function rasterPage(buf: Buffer, page = 1, dpi = 150): Raster {
  const pdf = writeTmp(buf);
  const prefix = path.join(tmpDir(), `r${++fileN}`);
  execFileSync("pdftoppm", ["-r", String(dpi), "-f", String(page), "-l", String(page), "-png", "-singlefile", pdf, prefix]);
  const png = PNG.sync.read(fs.readFileSync(`${prefix}.png`));
  return { width: png.width, height: png.height, data: png.data, scale: dpi / 72 };
}

/** Colour at a point given in PDF points. */
export function pixelAt(r: Raster, xPt: number, yPt: number): [number, number, number] {
  const x = Math.max(0, Math.min(r.width - 1, Math.round(xPt * r.scale)));
  const y = Math.max(0, Math.min(r.height - 1, Math.round(yPt * r.scale)));
  const i = (y * r.width + x) * 4;
  return [r.data[i], r.data[i + 1], r.data[i + 2]];
}

export const hexRgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
export const near = (a: [number, number, number], b: [number, number, number], tol = 4) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

/** Pixels close to `hex` inside a box given in points (default: the whole page). */
export function countColour(r: Raster, hex: string, box?: { x: number; y: number; w: number; h: number }, tol = 4): number {
  const target = hexRgb(hex);
  const x0 = box ? Math.max(0, Math.floor(box.x * r.scale)) : 0;
  const y0 = box ? Math.max(0, Math.floor(box.y * r.scale)) : 0;
  const x1 = box ? Math.min(r.width, Math.ceil((box.x + box.w) * r.scale)) : r.width;
  const y1 = box ? Math.min(r.height, Math.ceil((box.y + box.h) * r.scale)) : r.height;
  let n = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * r.width + x) * 4;
      if (near([r.data[i], r.data[i + 1], r.data[i + 2]], target, tol)) n++;
    }
  return n;
}

/** Dark pixels (all channels below 100) inside a box given in points. */
export function darkPixels(r: Raster, box: { x: number; y: number; w: number; h: number }): number {
  let n = 0;
  for (let y = Math.floor(box.y * r.scale); y < Math.ceil((box.y + box.h) * r.scale); y++)
    for (let x = Math.floor(box.x * r.scale); x < Math.ceil((box.x + box.w) * r.scale); x++) {
      const i = (y * r.width + x) * 4;
      if (r.data[i] < 100 && r.data[i + 1] < 100 && r.data[i + 2] < 100) n++;
    }
  return n;
}

// jsQR lives in the client's node_modules (no server dependency may be added).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const jsQR = require(path.resolve(SERVER_DIR, "../client/node_modules/jsqr")) as (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null;

/** The text of the QR code printed on a page, or null when there is none. */
export function decodeQr(buf: Buffer, page = 1, dpi = 150): string | null {
  const r = rasterPage(buf, page, dpi);
  const got = jsQR(new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.data.length), r.width, r.height);
  return got ? got.data : null;
}

/** Number of image XObjects in a PDF (pdfkit writes their dictionaries uncompressed). */
export const imageObjects = (buf: Buffer) => (buf.toString("latin1").match(/\/Subtype \/Image/g) || []).length;

// ─── images ─────────────────────────────────────────────────────────────────

/** A solid-colour PNG (pngjs). */
export function solidPng(w: number, h: number, hex: string): Buffer {
  const png = new PNG({ width: w, height: h });
  const [r, g, b] = hexRgb(hex);
  for (let i = 0; i < w * h; i++) {
    png.data[i * 4] = r;
    png.data[i * 4 + 1] = g;
    png.data[i * 4 + 2] = b;
    png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png);
}

export const SVG_LOGO = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#0033CC"/></svg>');
/** The smallest valid lossless WebP header (RIFF ... WEBPVP8L) with a 1x1 image. */
export const WEBP_LOGO = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");
