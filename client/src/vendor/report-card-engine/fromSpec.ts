// DO NOT EDIT - synced from shared/report-card-engine/src/fromSpec.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:daf3d4e418f378a4ac7296696c873d25ff461a9bd16e4714cff726dfaa5c1437
/**
 * "Build it from my example": a vision model reads a school's printed card
 * and returns a CardSpec (what it saw, in plain terms); buildFromSpec maps
 * that spec onto a valid TemplateDefinition, deterministically.
 *
 *  - Starts from the closest preset (tvet / cambridge / normal), then applies
 *    each part of the spec in turn.
 *  - Every part is applied to a copy and kept only when it adds no blocker
 *    (validate()); a part that would break the card is skipped and listed in
 *    check[]. The result always passes validate() with no blockers.
 *  - Every CardSpec field is optional and the input is treated as untrusted
 *    (it comes from a model): wrong types, unknown tokens and unknown keys
 *    are ignored and listed in check[].
 *  - built[] says, in plain sentences, what was set; check[] what the person
 *    should look at.
 */

import { apportion } from "./edits";
import { hasUnsafeText, isFormatStyle } from "./format";
import { BANDS, clone, presetDefinition, type PresetKey } from "./presets";
import { COMPONENT_CODE, HEADER_VARIANTS, KNOWN_CATEGORIES, LEADING, MAX_LABEL, MAX_OPTION, MAX_TITLE, METRICS, ROLE_LABELS, SUMMARY, TRAILING } from "./registry";
import { HEX, contrast } from "./theme";
import { hasBlockers, validate } from "./validate";
import { ensureVerification } from "./verification";
import type { Block, BlockType, Component, GradeBandDef, HeaderVariant, IdentityField, SignatureRole, SubjectGroup, TemplateDefinition } from "./types";

// ─── the spec ───────────────────────────────────────────────────────────────

export type CardSpecKind = "normal" | "tvet" | "cambridge" | "other";
export type CardSpecIdentityField = IdentityField;

/**
 * What the AI reads off a printed card. Table column tokens are normalised
 * names: total, grade, class_avg, pct, max, position, weight, code, comment,
 * teacher, comp:<CODE> (and the summary rows overall, totals, position,
 * conduct, term_comment).
 */
export interface CardSpec {
  kind?: CardSpecKind;
  orientation?: "portrait" | "landscape";
  header?: {
    variant?: HeaderVariant;
    has_accreditation_logo?: boolean;
    title_termly?: string;
    title_annual?: string;
  };
  identity?: Array<{ field: CardSpecIdentityField; label?: string }>;
  qualification?: boolean;
  table?: {
    per_term?: string[];
    year?: string[];
    before?: string[];
    after?: string[];
    summary_rows?: string[];
    groups?: Array<{ label: string; counts_in_average?: boolean }>;
  };
  components?: Array<{ code: string; label?: string; weight?: number }>;
  grading?: {
    type?: "letters" | "competence";
    bands?: Array<{ letter: string; min: number }>;
    pass_mark?: number;
    /** Pass line per subject group (group label or key -> %). */
    thresholds?: Record<string, number>;
  };
  comments?: { per_subject?: boolean; per_term?: boolean; class_teacher?: boolean; head_teacher?: boolean };
  decision?: { mode?: "none" | "manual" | "rule"; options?: string[] };
  signatures?: string[];
  key?: boolean;
  deliberation?: boolean;
  conduct?: { max?: number };
  colors?: { accent?: string };
  /** Printed column / row headings by token (e.g. { total: "TOT", grade: "G.R" }). Optional extension. */
  labels?: Record<string, string>;
  /** Number formats by token (int, auto1, fixed2 ...). Optional extension. */
  formats?: Record<string, string>;
  notes?: string;
}

export interface BuildFromSpecResult {
  definition: TemplateDefinition;
  built: string[];
  check: string[];
}

export const CARD_SPEC_KEYS = [
  "kind",
  "orientation",
  "header",
  "identity",
  "qualification",
  "table",
  "components",
  "grading",
  "comments",
  "decision",
  "signatures",
  "key",
  "deliberation",
  "conduct",
  "colors",
  "labels",
  "formats",
  "notes",
] as const;

// ─── small readers (untrusted input) ────────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: unknown): number | null => {
  if (isNum(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v.replace(/%$/, "")))) return Number(v.replace(/%$/, ""));
  return null;
};
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Printable text: one line, no < > or control characters, at most `max` long. Empty → null. */
function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return s && !hasUnsafeText(s) ? s : null;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30);

/** A component code from what was printed ("C.A" → "CA", "Exam" → "EXAM"); null when nothing usable. */
export function specCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let c = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!c) return null;
  if (!/^[A-Z]/.test(c)) c = `C${c}`;
  c = c.slice(0, 8);
  return COMPONENT_CODE.test(c) ? c : null;
}

const COLUMN_SYNONYMS: Record<string, string> = {
  tot: "total",
  to: "total",
  marks: "total",
  score: "total",
  gr: "grade",
  g_r: "grade",
  letter: "grade",
  c_nyc: "grade",
  ca: "class_avg",
  c_a: "class_avg",
  class_average: "class_avg",
  classavg: "class_avg",
  average: "class_avg",
  percent: "pct",
  percentage: "pct",
  "%": "pct",
  out_of: "max",
  maximum: "max",
  rank: "position",
  pos: "position",
  w: "weight",
  module_weight: "weight",
  credits: "weight",
  subject_code: "code",
  module_code: "code",
  remark: "comment",
  remarks: "comment",
  comments: "comment",
  trainer: "teacher",
  subject_teacher: "teacher",
  signature: "teacher",
};

const SUMMARY_SYNONYMS: Record<string, string> = {
  average: "overall",
  overall_average: "overall",
  percentage: "overall",
  pct: "overall",
  total: "totals",
  total_marks: "totals",
  rank: "position",
  pos: "position",
  behaviour: "conduct",
  behavior: "conduct",
  discipline: "conduct",
  comment: "term_comment",
  term_comments: "term_comment",
  class_teacher_comment: "term_comment",
};

/** A normalised column token, or null. comp:<CODE> keeps its code (upper case). */
function columnToken(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  const m = /^comp\s*:\s*(.+)$/i.exec(t);
  if (m) {
    const code = specCode(m[1]);
    return code ? `comp:${code}` : null;
  }
  const s = t === "%" ? "%" : slug(t);
  return COLUMN_SYNONYMS[s] ?? s;
}

const summaryToken = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const s = slug(raw);
  return SUMMARY_SYNONYMS[s] ?? s;
};

const COMPONENT_NAMES: Record<string, string> = {
  CW: "Class work",
  HW: "Homework",
  MD: "Mid-term",
  EOT: "End of term",
  FA: "Formative assessment",
  IA: "Integrated assessment",
  CA: "Comprehensive assessment",
  TOT: "Total",
  EX: "Exam",
  EXAM: "Exam",
  TEST: "Test",
};

/** Stored categories a printed code most likely means. */
const READ_SYNONYMS: Array<[RegExp, string]> = [
  [/^(EOT|EX|EXAM|EXM|END|ET|ETE|SE|FINAL|TERM)/, "EOT"],
  [/^(MD|MID|MT|MTE|MOT|MIDTERM)/, "MD"],
  [/^(HW|HOME|HWK|ASSIGN|ASG)/, "HW"],
  [/^(CW|CLASS|CWK|CAT|QUIZ|TEST|CT)/, "CW"],
  [/^(FA|FORM)/, "FA"],
  [/^(IA|INT)/, "IA"],
  [/^(CA|COMP|SUM|SA)/, "CA"],
];

const IDENTITY_FIELDS: IdentityField[] = ["name", "class", "registration", "year", "term", "program"];
const IDENTITY_SYNONYMS: Record<string, IdentityField> = {
  student: "name",
  learner: "name",
  names: "name",
  student_name: "name",
  learner_name: "name",
  grade: "class",
  level: "class",
  stream: "class",
  reg: "registration",
  reg_no: "registration",
  registration_number: "registration",
  sdms: "registration",
  sdms_id: "registration",
  id: "registration",
  student_id: "registration",
  academic_year: "year",
  school_year: "year",
  programme: "program",
  trade: "program",
  option: "program",
  combination: "program",
};

const ROLE_SYNONYMS: Record<string, SignatureRole> = {
  class_teacher: "class_teacher",
  teacher: "class_teacher",
  class_trainer: "class_teacher",
  trainer: "class_teacher",
  form_teacher: "class_teacher",
  principal: "principal",
  director: "principal",
  school_director: "principal",
  head_teacher: "head_teacher",
  headteacher: "head_teacher",
  head_of_school: "head_teacher",
  headmaster: "headmaster",
  headmistress: "headmaster",
  parent: "parent",
  guardian: "parent",
  parent_guardian: "parent",
  parents: "parent",
};

const NAMES: Record<string, string> = {
  total: "Total",
  grade: "Grade",
  class_avg: "Class average",
  pct: "%",
  max: "Max",
  position: "Position",
  weight: "Weight",
  code: "Code",
  comment: "Comment",
  teacher: "Teacher",
  overall: "Overall average",
  totals: "Totals",
  conduct: "Conduct",
  term_comment: "Comment per term",
};

// ─── the build ──────────────────────────────────────────────────────────────

/** The preset a spec is closest to (see the module comment). */
export function specPreset(raw: unknown): PresetKey {
  const s = isObj(raw) ? raw : {};
  if (s.kind === "normal" || s.kind === "tvet" || s.kind === "cambridge") return s.kind;
  const codes = arr(s.components).map((c) => (isObj(c) ? specCode(c.code) : null));
  const table = isObj(s.table) ? s.table : {};
  const perTerm = arr(table.per_term).map(columnToken);
  for (const t of perTerm) if (t && t.startsWith("comp:")) codes.push(t.slice(5));
  const grading = isObj(s.grading) ? s.grading : {};
  const letters = arr(grading.bands).map((b) => (isObj(b) && typeof b.letter === "string" ? b.letter.trim().toUpperCase() : ""));
  const before = arr(table.before).map(columnToken);
  if (codes.some((c) => c === "FA" || c === "CA" || c === "IA") || grading.type === "competence" || isObj(grading.thresholds) || before.includes("weight")) return "tvet";
  const yearCols = arr(table.year).map(columnToken);
  const annualStyle = yearCols.includes("total") && perTerm.length > 0 && !perTerm.some((t) => t?.startsWith("comp:")) && perTerm.includes("class_avg");
  if (letters.includes("A*") || (letters.includes("U") && letters.includes("G")) || annualStyle) return "cambridge";
  return "normal";
}

const PRESET_NAMES: Record<PresetKey, string> = { normal: "Normal (general education)", tvet: "TVET (RTB / CAMIS)", cambridge: "Cambridge" };

function blockOf(def: TemplateDefinition, type: BlockType): Block | undefined {
  return def.layout.blocks.find((b) => b.type === type);
}

function nextId(def: TemplateDefinition): string {
  const used = new Set(def.layout.blocks.map((b) => b.id));
  let n = def.layout.blocks.length + 1;
  while (used.has(`b${n}`)) n++;
  return `b${n}`;
}

const BLOCK_ORDER: BlockType[] = [
  "header",
  "title",
  "identity",
  "qualification",
  "results_table",
  "comments",
  "deliberation",
  "decision",
  "grading_scale",
  "key",
  "signatures",
  "verification",
  "footer_contacts",
];

/** Show (adding when missing, in the usual place) or hide a block type. */
function showBlock(def: TemplateDefinition, type: BlockType, on: boolean, init: Partial<Block> = {}): Block | null {
  const blocks = def.layout.blocks;
  let b = blockOf(def, type);
  if (!on) {
    if (b) b.hidden = true;
    return b ?? null;
  }
  if (!b) {
    b = { id: nextId(def), type, ...clone(init) } as Block;
    const rank = BLOCK_ORDER.indexOf(type);
    let at = blocks.length;
    for (let i = 0; i < blocks.length; i++) {
      const r = BLOCK_ORDER.indexOf(blocks[i].type);
      if (r > rank && r >= 0) {
        at = i;
        break;
      }
    }
    blocks.splice(at, 0, b);
  }
  b.hidden = false;
  return b;
}

const list = (xs: string[]) => xs.join(", ");
const label = (def: TemplateDefinition, token: string) => {
  if (token.startsWith("comp:")) return token.slice(5);
  return def.layout.labels[token] || NAMES[token] || token;
};

export function buildFromSpec(spec: CardSpec): BuildFromSpecResult {
  const raw: Obj = isObj(spec) ? (spec as unknown as Obj) : {};
  const built: string[] = [];
  const check: string[] = [];
  if (!isObj(spec)) check.push("The AI answer could not be read: the starting card is shown as it is.");

  const preset = specPreset(raw);
  let def = presetDefinition(preset);
  built.push(`Started from the ${PRESET_NAMES[preset]} card`);
  if (raw.kind === "other") check.push("The card did not look like a Normal, TVET or Cambridge card: check the columns and the grading.");

  for (const k of Object.keys(raw)) if (!(CARD_SPEC_KEYS as readonly string[]).includes(k)) check.push(`Ignored "${k}": the Studio does not know this setting.`);

  /** Run one part on a copy; keep it only when it adds no blocker. */
  const step = (what: string, fn: (d: TemplateDefinition, b: string[], c: string[]) => void) => {
    const draft = clone(def);
    const b: string[] = [];
    const c: string[] = [];
    try {
      fn(draft, b, c);
    } catch {
      check.push(`${what} could not be read: the starting card's setting was kept.`);
      return;
    }
    const issues = validate(draft);
    if (hasBlockers(issues)) {
      const first = issues.find((i) => i.severity === "blocker");
      check.push(`${what} was left as on the starting card (${first ? first.message.replace(/\.$/, "") : "it did not fit"}).`);
      return;
    }
    def = draft;
    built.push(...b);
    check.push(...c);
  };

  // ── page ──
  if (raw.orientation != null) {
    step("The page orientation", (d, b, c) => {
      if (raw.orientation !== "portrait" && raw.orientation !== "landscape") return void c.push(`Page orientation "${String(raw.orientation)}" is unknown: kept ${d.layout.page.orientation}.`);
      d.layout.page.orientation = raw.orientation;
      b.push(raw.orientation === "landscape" ? "Landscape page" : "Portrait page");
    });
  }

  // ── header and title ──
  if (raw.header != null) {
    step("The header", (d, b, c) => {
      const h = isObj(raw.header) ? raw.header : {};
      const header = showBlock(d, "header", true)!;
      if (h.variant != null) {
        if ((HEADER_VARIANTS as readonly string[]).includes(String(h.variant))) {
          header.variant = h.variant as HeaderVariant;
          b.push(`Header layout: ${h.variant === "government" ? "government (country and ministry lines)" : h.variant === "centered" ? "centred school name" : "crest, contacts and accreditation logo"}`);
        } else c.push(`Header layout "${String(h.variant)}" is unknown: kept the starting card's.`);
      }
      const acc = bool(h.has_accreditation_logo);
      if (acc != null) {
        header.accreditation = acc;
        b.push(acc ? "Accreditation logo slot on the header (upload the logo in Brand)" : "No accreditation logo");
        if (acc) c.push("Upload the accreditation logo under Brand so it prints on the header.");
      }
      const termly = cleanText(h.title_termly, MAX_TITLE);
      const annual = cleanText(h.title_annual, MAX_TITLE);
      if (termly || annual) {
        const title = showBlock(d, "title", true)!;
        if (termly) title.termly = termly;
        if (annual) title.annual = annual;
        if (termly && annual) b.push(`Titles: "${termly}" (term) and "${annual}" (year)`);
        else b.push(`Title: "${termly || annual}"`);
        if (!termly || !annual) c.push(`Only the ${termly ? "term" : "year"} card title was printed: check the ${termly ? "year" : "term"} card title.`);
      }
    });
  }

  // ── learner details ──
  if (raw.identity != null) {
    step("The learner details", (d, b, c) => {
      const fields: string[] = [];
      const labels: Record<string, string> = {};
      for (const it of arr(raw.identity)) {
        const f = isObj(it) ? it.field : it;
        const key = typeof f === "string" ? slug(f) : "";
        const field = (IDENTITY_FIELDS as string[]).includes(key) ? (key as IdentityField) : IDENTITY_SYNONYMS[key];
        if (!field) {
          if (key) c.push(`Learner detail "${String(f)}" is not one the card can print: left out.`);
          continue;
        }
        if (fields.includes(field)) continue;
        fields.push(field);
        const l = isObj(it) ? cleanText(it.label, MAX_LABEL) : null;
        if (l) labels[field] = l.replace(/\s*:\s*$/, "");
      }
      if (!fields.length) return void c.push("No learner details were recognised: kept the starting card's.");
      const block = showBlock(d, "identity", true)!;
      block.fields = fields;
      if (Object.keys(labels).length) block.field_labels = labels;
      else delete block.field_labels;
      b.push(`Learner details: ${fields.map((f) => labels[f] || f).join(", ")}`);
    });
  }

  // ── qualification ──
  const qual = bool(raw.qualification);
  if (qual != null) {
    step("The qualification block", (d, b) => {
      showBlock(d, "qualification", qual);
      b.push(qual ? "Qualification block (title, trade, RQF level, sector)" : "No qualification block");
    });
  } else if (raw.qualification != null) check.push("Qualification was not yes or no: kept the starting card's.");

  // ── components ──
  const table = isObj(raw.table) ? raw.table : {};
  const perTermTokens = arr(table.per_term).map(columnToken).filter((t): t is string => !!t);
  const specComps = arr(raw.components).filter(isObj);
  const compSource: Array<{ code: unknown; label?: unknown; weight?: unknown }> = specComps.length
    ? specComps.map((c) => ({ code: c.code, label: c.label, weight: c.weight }))
    : perTermTokens.filter((t) => t.startsWith("comp:")).map((t) => ({ code: t.slice(5) }));
  if (raw.components != null && !Array.isArray(raw.components)) check.push("Components were not a list: kept the starting card's.");
  if (compSource.length) {
    step("The marks parts (components)", (d, b, c) => {
      const presetComps = d.structure.components;
      const comps: Component[] = [];
      const weights: Array<number | null> = [];
      for (const s of compSource) {
        const code = specCode(s.code);
        if (!code) {
          c.push(`Component "${String(s.code)}" has no usable code: left out.`);
          continue;
        }
        if (comps.some((x) => x.code === code)) continue;
        const from = presetComps.find((x) => x.code === code);
        comps.push({ code, label: cleanText(s.label, MAX_LABEL) || from?.label || COMPONENT_NAMES[code] || code, weight: 0, reads: from ? [...from.reads] : [] });
        const w = num(s.weight);
        weights.push(w != null && w > 0 && w <= 1000 ? w : null);
      }
      if (!comps.length) return void c.push("No component code was usable: kept the starting card's parts.");
      if (comps.length > 8) {
        c.push(`The card showed ${comps.length} parts: kept the first 8.`);
        comps.length = 8;
        weights.length = 8;
      }
      // Which stored marks each part reads.
      const used = new Set(comps.flatMap((x) => x.reads));
      const pool = d.calculation.term_total.op === "sum_scaled" ? ["FA", "IA", "CA"] : ["CW", "HW", "MD", "EOT"];
      for (const comp of comps) {
        if (comp.reads.length) continue;
        if ((KNOWN_CATEGORIES as readonly string[]).includes(comp.code)) comp.reads = [comp.code];
        else {
          const syn = READ_SYNONYMS.find(([re]) => re.test(comp.code));
          if (syn && !used.has(syn[1])) comp.reads = [syn[1]];
          else {
            const free = pool.find((p) => !used.has(p)) ?? [...KNOWN_CATEGORIES].find((p) => !used.has(p));
            comp.reads = [free ?? (syn ? syn[1] : "EOT")];
            c.push(`${comp.code} (${comp.label}) reads the marks recorded as ${comp.reads[0]}: check the marks mapping.`);
          }
        }
        comp.reads.forEach((r) => used.add(r));
      }
      // Weights.
      if (d.calculation.term_total.op === "sum_scaled") {
        comps.forEach((x) => (x.weight = 100));
        if (weights.some((w) => w != null)) c.push("This card adds marks out of each module's weight, so the printed component weights are not used.");
      } else if (weights.every((w) => w != null)) {
        const total = weights.reduce<number>((a, w) => a + (w as number), 0);
        if (Math.abs(total - 100) < 0.001) weights.forEach((w, i) => (comps[i].weight = w as number));
        else {
          const shares = apportion(weights as number[], 100);
          shares.forEach((w, i) => (comps[i].weight = w));
          c.push(`The printed weights added up to ${Math.round(total * 100) / 100}: scaled to 100 (${shares.join("/")}).`);
        }
      } else {
        const same = comps.length === presetComps.length && comps.every((x, i) => x.code === presetComps[i].code);
        if (same) comps.forEach((x, i) => (x.weight = presetComps[i].weight));
        else apportion(comps.map(() => 1), 100).forEach((w, i) => (comps[i].weight = w));
        c.push(`Weights were not printed: ${same ? "kept" : "split equally as"} ${comps.map((x) => x.weight).join("/")}.`);
      }
      // Re-point the table's component columns at the new parts.
      const codes = comps.map((x) => `comp:${x.code}`);
      for (const lane of ["period", "period_annual"] as const) {
        const cols = d.layout.table[lane];
        if (!cols) continue;
        const at = cols.findIndex((k) => k.startsWith("comp:"));
        const rest = cols.filter((k) => !k.startsWith("comp:"));
        if (at >= 0) rest.splice(Math.min(at, rest.length), 0, ...codes);
        d.layout.table[lane] = rest;
      }
      d.structure.components = comps;
      const sumScaled = d.calculation.term_total.op === "sum_scaled";
      b.push(`Marks parts: ${comps.map((x) => (sumScaled ? x.code : `${x.code} ${x.weight}%`)).join(", ")}`);
    });
  }

  // ── subject groups ──
  const groupsRaw = arr(table.groups);
  if (groupsRaw.length) {
    step("The subject groups", (d, b, c) => {
      const groups: SubjectGroup[] = [];
      for (const g of groupsRaw) {
        const l = cleanText(isObj(g) ? g.label : g, MAX_LABEL);
        if (!l) continue;
        let key = slug(l) || `group_${groups.length + 1}`;
        if (!/^[a-z]/.test(key)) key = `g_${key}`;
        while (groups.some((x) => x.key === key)) key = `${key}_2`.slice(0, 30);
        const counts = isObj(g) ? bool(g.counts_in_average) : null;
        groups.push({ key, label: l, counts_in_average: counts ?? true });
      }
      if (!groups.length) return void c.push("The subject group names could not be read: kept the starting card's groups.");
      if (groups.length > 8) {
        c.push(`The card showed ${groups.length} subject groups: kept the first 8.`);
        groups.length = 8;
      }
      // Pass lines follow the groups (competence cards need one per group).
      const g = d.calculation.grade;
      if (g.thresholds) {
        const old = g.thresholds;
        const next: Record<string, number> = {};
        for (const grp of groups) if (old[grp.key] != null) next[grp.key] = old[grp.key];
        g.thresholds = next;
      }
      if (g.type === "competence" && g.default_threshold == null) g.default_threshold = g.pass_mark ?? 50;
      d.structure.subject_groups = groups;
      d.layout.table.group_bands = true;
      b.push(`Subject groups: ${groups.map((x) => x.label + (x.counts_in_average ? "" : " (not in the average)")).join(", ")}`);
      c.push("Put each subject in its group when you link the card to classes.");
    });
  }

  // ── grading ──
  if (raw.grading != null) {
    step("The grading", (d, b, c) => {
      const gs = isObj(raw.grading) ? raw.grading : {};
      const g = d.calculation.grade;
      if (gs.type === "letters") {
        g.type = "band";
        if (d.layout.labels.grade === "C/NYC") d.layout.labels.grade = "Grade";
      } else if (gs.type === "competence") {
        g.type = "competence";
        if (g.default_threshold == null) g.default_threshold = 50;
        if (!d.layout.labels.grade || d.layout.labels.grade === "Grade" || d.layout.labels.grade === "G.R") d.layout.labels.grade = "C/NYC";
        b.push("Competent / not yet competent per module");
      } else if (gs.type != null) c.push(`Grading type "${String(gs.type)}" is unknown: kept ${g.type === "band" ? "letter grades" : "competence"}.`);

      const pass = num(gs.pass_mark);
      if (pass != null) {
        if (pass >= 0 && pass <= 100) {
          g.pass_mark = pass;
          if (g.type === "competence") g.default_threshold = pass;
          if (d.calculation.decision.rule === "average_at_least") d.calculation.decision.threshold = pass;
          b.push(`Pass mark ${pass}%`);
        } else c.push(`Pass mark ${pass} is not a percentage: kept ${g.pass_mark ?? 50}%.`);
      }

      if (gs.bands != null) {
        const seenL = new Set<string>();
        const seenM = new Set<number>();
        const bands: GradeBandDef[] = [];
        for (const it of arr(gs.bands)) {
          if (!isObj(it)) continue;
          const letter = cleanText(it.letter, 4);
          const min = num(it.min);
          if (!letter || min == null || min < 0 || min > 100) {
            c.push(`Grade band "${String(isObj(it) ? it.letter : it)}" could not be read: left out.`);
            continue;
          }
          const m = Math.round(min * 100) / 100;
          if (seenL.has(letter) || seenM.has(m)) continue;
          seenL.add(letter);
          seenM.add(m);
          const known = [...BANDS.general, ...BANDS.cambridge].find((x) => x.letter === letter && x.remark);
          bands.push({ letter, min: m, ...(known?.remark && g.band_set === "general" ? { remark: known.remark } : {}) });
        }
        bands.sort((a, z) => z.min - a.min);
        if (bands.length >= 2) {
          const low = bands[bands.length - 1];
          if (low.min > 0) {
            c.push(`The lowest band (${low.letter}) started at ${low.min}%: it now starts at 0 so every mark gets a letter.`);
            low.min = 0;
          }
          g.bands = bands;
          g.band_set = bands.some((x) => x.letter === "A*") ? "cambridge" : "custom";
          b.push(`Grading scale ${bands[0].letter} to ${low.letter} (${bands.length} bands)`);
        } else c.push("Fewer than two grade bands could be read: kept the starting card's grading scale.");
      }

      if (gs.thresholds != null) {
        const th = isObj(gs.thresholds) ? gs.thresholds : {};
        const next: Record<string, number> = { ...(g.thresholds ?? {}) };
        const set: string[] = [];
        for (const [k, v] of Object.entries(th)) {
          const n = num(v);
          const grp = d.structure.subject_groups.find((x) => x.key === k || x.key === slug(k) || slug(x.label) === slug(k));
          if (!grp) {
            if (slug(k) === "default" && n != null && n >= 0 && n <= 100) g.default_threshold = n;
            else c.push(`Pass line for "${k}" matches no subject group: left out.`);
            continue;
          }
          if (n == null || n < 0 || n > 100) {
            c.push(`Pass line for ${grp.label} is not a percentage: left out.`);
            continue;
          }
          next[grp.key] = n;
          set.push(`${grp.label} ${n}%`);
        }
        g.thresholds = next;
        if (g.type === "competence" && g.default_threshold == null) g.default_threshold = g.pass_mark ?? 50;
        if (set.length) b.push(`Pass lines: ${list(set)}`);
      }
    });
  }

  // ── results table ──
  if (Object.keys(table).some((k) => k !== "groups")) {
    step("The results table", (d, b, c) => {
      const t = d.layout.table;
      const codes = d.structure.components.map((x) => x.code);
      let movedPosition = false;
      const lane = (name: string, rawCols: unknown, allowed: string[], reader: (v: unknown) => string | null) => {
        const out: string[] = [];
        for (const v of arr(rawCols)) {
          const tok = reader(v);
          if (!tok) continue;
          if (!allowed.includes(tok)) {
            if (tok === "position" && name !== "summary") {
              movedPosition = true;
              if (!t.summary.includes("position")) t.summary.push("position");
              continue;
            }
            c.push(`Column "${String(v)}" ${tok.startsWith("comp:") ? "is not one of the marks parts" : "is not something the card can show"} (${name}): left out.`);
            continue;
          }
          if (!out.includes(tok)) out.push(tok);
        }
        return out;
      };
      const metrics = Object.keys(METRICS);
      const periodOk = [...codes.map((x) => `comp:${x}`), ...metrics];
      if (table.per_term != null) {
        const p = lane("per term", table.per_term, periodOk, columnToken);
        if (p.length) {
          t.period = p;
          b.push(`Columns per term: ${p.map((k) => label(d, k)).join(", ")}`);
        } else c.push("No column per term could be read: kept the starting card's.");
      }
      if (table.year != null) {
        const y = lane("year", table.year, metrics, columnToken);
        t.annual = y;
        b.push(y.length ? `Year columns: ${y.map((k) => label(d, k)).join(", ")}` : "No year columns");
      }
      // On the year card, the terms show only their totals when the term columns are many.
      const comps = t.period.filter((k) => k.startsWith("comp:"));
      const rest = t.period.filter((k) => !k.startsWith("comp:"));
      if (table.per_term != null) {
        if (comps.length && rest.length && t.annual.length) {
          t.period_annual = rest;
          b.push(`On the year card each term shows ${rest.map((k) => label(d, k)).join(", ")}`);
        } else delete t.period_annual;
      }
      if (table.before != null) {
        t.leading = lane("before the terms", table.before, Object.keys(LEADING), columnToken);
        if (t.leading.length) b.push(`Before the terms: ${t.leading.map((k) => label(d, k)).join(", ")}`);
        if (t.leading.includes("weight")) c.push("Enter each module's weight (W) on the subjects so totals are out of the right maximum.");
      }
      if (table.after != null) {
        t.trailing = lane("after the terms", table.after, Object.keys(TRAILING), columnToken);
        if (t.trailing.length) b.push(`After the terms: ${t.trailing.map((k) => label(d, k)).join(", ")}`);
      }
      if (table.summary_rows != null) {
        const s = lane("summary", table.summary_rows, Object.keys(SUMMARY), summaryToken);
        // A position seen in a column lane was moved to the summary above.
        if (movedPosition && !s.includes("position")) s.push("position");
        t.summary = s;
        b.push(s.length ? `Rows under the table: ${s.map((k) => label(d, k)).join(", ")}` : "No rows under the table");
      }
      const shown = [...t.leading, ...t.period, ...(t.period_annual ?? []), ...t.annual, ...t.trailing, ...t.summary];
      if (shown.includes("position") && !d.calculation.rank.enabled) {
        d.calculation.rank.enabled = true;
        b.push("Ranking on (the card prints a position)");
      }
      if (comps.length && !t.formats.comp) t.formats.comp = "auto1";
      if (!t.period.length) t.period = ["total"];
    });
  }

  // ── comments ──
  if (raw.comments != null) {
    step("The comments", (d, b, c) => {
      const cs = isObj(raw.comments) ? raw.comments : {};
      const cfg = d.structure.comments;
      const said: string[] = [];
      for (const k of ["per_subject", "per_term", "class_teacher", "head_teacher"] as const) {
        const v = bool(cs[k]);
        if (v == null) {
          if (cs[k] != null) c.push(`Comment setting "${k}" was not yes or no: kept.`);
          continue;
        }
        cfg[k] = v;
        if (v) said.push({ per_subject: "per subject", per_term: "per term", class_teacher: "class teacher", head_teacher: "head teacher" }[k]);
      }
      const t = d.layout.table;
      // Only add the matching column / row when the table lanes were not read from the card.
      const afterRead = isObj(raw.table) && (raw.table as Obj).after != null;
      if (!afterRead && cfg.per_subject && !t.trailing.includes("comment")) t.trailing.push("comment");
      if (!afterRead && !cfg.per_subject) t.trailing = t.trailing.filter((k) => k !== "comment");
      const summaryRead = isObj(raw.table) && (raw.table as Obj).summary_rows != null;
      if (cfg.per_term && !summaryRead && !t.summary.includes("term_comment")) t.summary.push("term_comment");
      if (!cfg.per_term && !summaryRead) t.summary = t.summary.filter((k) => k !== "term_comment");
      const who = (["class_teacher", "head_teacher"] as const).filter((k) => cfg[k]);
      const block = showBlock(d, "comments", who.length > 0);
      if (block && who.length) block.who = [...who];
      b.push(said.length ? `Comments: ${list(said)}` : "No comments on the card");
    });
  }

  // ── decision ──
  if (raw.decision != null) {
    step("The decision", (d, b, c) => {
      const ds = isObj(raw.decision) ? raw.decision : {};
      const dec = d.calculation.decision;
      if (ds.mode != null) {
        if (ds.mode === "none" || ds.mode === "manual" || ds.mode === "rule") dec.mode = ds.mode;
        else c.push(`Decision "${String(ds.mode)}" is unknown: kept ${dec.mode}.`);
      }
      if (ds.options != null) {
        const opts: string[] = [];
        for (const o of arr(ds.options)) {
          const s = cleanText(o, MAX_OPTION);
          if (s && !opts.some((x) => x.toLowerCase() === s.toLowerCase())) opts.push(s);
        }
        if (opts.length >= 2) {
          if (opts.length > 5) c.push(`The card listed ${opts.length} decisions: kept the first 5.`);
          dec.options = opts.slice(0, 5);
        } else if (dec.mode !== "none") c.push(`The decision options could not be read: kept ${list(dec.options)}.`);
      }
      if (dec.mode === "rule") {
        dec.rule = dec.rule ?? (d.calculation.grade.type === "competence" ? "all_passed" : "average_at_least");
        if (dec.rule === "average_at_least" && !isNum(dec.threshold)) dec.threshold = d.calculation.grade.pass_mark ?? 50;
        c.push(`The decision is worked out by a rule (${dec.rule === "all_passed" ? "every module passed" : `average at least ${dec.threshold}%`}): check it in Rules.`);
      }
      const block = showBlock(d, "decision", dec.mode !== "none", { style: "statement" });
      if (block && dec.mode !== "none" && !block.style) block.style = "statement";
      b.push(dec.mode === "none" ? "No decision on the card" : `Decision (${dec.mode === "rule" ? "by rule" : "chosen by staff"}): ${list(dec.options)}`);
    });
  }

  // ── signatures ──
  if (raw.signatures != null) {
    step("The signatures", (d, b, c) => {
      const roles: SignatureRole[] = [];
      for (const r of arr(raw.signatures)) {
        const key = typeof r === "string" ? slug(r) : "";
        const role = ROLE_SYNONYMS[key];
        if (!role) {
          if (key) c.push(`Signature "${String(r)}" is not a role the card knows: left out.`);
          continue;
        }
        if (!roles.includes(role)) roles.push(role);
      }
      const scale = blockOf(d, "grading_scale");
      const sigBlock = blockOf(d, "signatures");
      if (scale && !scale.hidden && scale.signatures && scale.signatures.length && !sigBlock) scale.signatures = roles;
      else {
        if (scale && scale.signatures) scale.signatures = [];
        const blk = showBlock(d, "signatures", roles.length > 0);
        if (blk && roles.length) blk.signatures = roles;
      }
      b.push(roles.length ? `Signatures: ${roles.map((r) => ROLE_LABELS[r] || r).join(", ")}` : "No signatures");
      if (roles.length) c.push("Upload the signatures and stamp under Brand if they should print.");
    });
  }

  // ── simple blocks ──
  const toggles: Array<[keyof CardSpec, BlockType, string, string]> = [
    ["key", "key", "Key of abbreviations", "No key"],
    ["deliberation", "deliberation", "Deliberation conditions", "No deliberation conditions"],
  ];
  for (const [k, type, on, off] of toggles) {
    if (raw[k] == null) continue;
    const v = bool(raw[k]);
    if (v == null) {
      check.push(`"${k}" was not yes or no: kept the starting card's.`);
      continue;
    }
    step(on, (d, b) => {
      showBlock(d, type, v);
      b.push(v ? on : off);
    });
  }
  const gradingObj = isObj(raw.grading) ? raw.grading : null;
  if (gradingObj && arr(gradingObj.bands).length >= 2) {
    step("The grading scale block", (d, b) => {
      if (blockOf(d, "grading_scale") && !blockOf(d, "grading_scale")!.hidden) return;
      showBlock(d, "grading_scale", true, { signatures: [] });
      b.push("Grading scale printed on the card");
    });
  }

  // ── conduct ──
  if (raw.conduct != null) {
    step("The conduct mark", (d, b, c) => {
      const cs = isObj(raw.conduct) ? raw.conduct : {};
      const max = num(cs.max);
      if (max == null || max <= 0 || max > 1000) return void c.push("The conduct maximum could not be read: kept the starting card's.");
      d.structure.conduct_max = max;
      const summaryRead = isObj(raw.table) && (raw.table as Obj).summary_rows != null;
      if (!summaryRead && !d.layout.table.summary.includes("conduct")) d.layout.table.summary.push("conduct");
      d.layout.labels.conduct = `Conduct /${max}`;
      b.push(`Conduct out of ${max}`);
    });
  }

  // ── colour ──
  if (raw.colors != null) {
    step("The main colour", (d, b, c) => {
      const accent = isObj(raw.colors) && typeof raw.colors.accent === "string" ? raw.colors.accent.trim() : "";
      const hex = /^#?[0-9a-fA-F]{6}$/.test(accent) ? (accent.startsWith("#") ? accent : `#${accent}`).toUpperCase() : /^#?[0-9a-fA-F]{3}$/.test(accent) ? `#${accent.replace("#", "").split("").map((x) => x + x).join("")}`.toUpperCase() : "";
      if (!HEX.test(hex)) return void c.push(accent ? `Colour "${accent}" could not be read: kept the starting colour.` : "No main colour was read.");
      d.layout.theme = { ...(d.layout.theme ?? {}), accent: hex };
      d.layout.page.accent = hex;
      b.push(`Main colour ${hex}`);
      if (contrast(hex, "#FFFFFF") < 3) c.push(`The main colour ${hex} is light for headings on white paper: check the preview.`);
    });
  }

  // ── labels and number formats (extensions) ──
  if (raw.labels != null) {
    step("The printed headings", (d, b, c) => {
      const ls = isObj(raw.labels) ? raw.labels : {};
      const allowed = new Set([...Object.keys(d.layout.labels), ...Object.keys(NAMES), "subjects", "annual", "annual_total", "term_comment"]);
      const set: string[] = [];
      for (const [k, v] of Object.entries(ls)) {
        const tok = columnToken(k) ?? "";
        const key = allowed.has(k) ? k : allowed.has(tok) ? tok : "";
        const text = cleanText(v, MAX_LABEL);
        if (!key || key.startsWith("comp:") || !text) {
          c.push(`Heading "${k}" was left out.`);
          continue;
        }
        d.layout.labels[key] = text;
        set.push(`${key} "${text}"`);
      }
      if (set.length) b.push(`Printed headings: ${list(set)}`);
    });
  }
  if (raw.formats != null) {
    step("The number formats", (d, b, c) => {
      const fs = isObj(raw.formats) ? raw.formats : {};
      const set: string[] = [];
      for (const [k, v] of Object.entries(fs)) {
        const key = k === "comp" || k.startsWith("comp:") ? "comp" : (columnToken(k) ?? "");
        if (!key || !isFormatStyle(v)) {
          c.push(`Number format "${k}: ${String(v)}" was left out.`);
          continue;
        }
        d.layout.table.formats[key] = v as string;
        set.push(`${key} ${String(v)}`);
      }
      if (set.length) b.push(`Number formats: ${list(set)}`);
    });
  }

  // ── notes from the AI ──
  const note = cleanText(raw.notes, 400);
  if (note) check.push(`AI note: ${note}`);

  // ── verification (always) ──
  ensureVerification(def);
  if (hasBlockers(validate(def))) {
    // Should not happen (every step was checked); never hand back a broken card.
    def = presetDefinition(preset);
    check.push("The card could not be built safely: the starting card is shown as it is.");
  }
  built.push("QR verification kept (required on every card)");
  return { definition: def, built, check: [...new Set(check)] };
}
