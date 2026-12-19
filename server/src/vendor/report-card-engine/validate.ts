// DO NOT EDIT - synced from shared/report-card-engine/src/validate.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:cd465bea0fb42c0563cb0b4beca2bc016c10d100fe746fce0b6a0bef0806f3d8
/**
 * Definition validation (plan section 7: V1-V15, and V21 from 11.4).
 *
 * Pure and total: any input (even garbage from a request body) returns a
 * list of issues and never throws. Blockers stop a publish; warnings are
 * shown as suggestions. The server runs the same function and is the
 * authority; V16-V20 (assets, bindings, publish, etag, name) live in the API.
 */

import { hasUnsafeText, isFormatStyle, sum } from "./format";
import { ANNUAL_OPS, TERM_OPS } from "./operators";
import {
  BLOCK_TYPES,
  COMPONENT_CODE,
  FIELD_KEY,
  HEADER_VARIANTS,
  KNOWN_CATEGORIES,
  MAX_CUSTOM_FIELDS,
  MAX_LABEL,
  MAX_OPTION,
  MAX_TITLE,
  laneKeys,
} from "./registry";
import { HEX, contrast, resolveTheme, validateTheme } from "./theme";
import type { Block, TemplateDefinition, Theme, ValidationIssue } from "./types";

export interface ValidateOptions {
  /** Stored categories marks can be read from (default: KNOWN_CATEGORIES). */
  knownCategories?: readonly string[];
  /** Terms in the school year, for the column count (default 3). */
  terms?: number;
  /** The school brand, for the contrast checks (V12). */
  brand?: Partial<Theme> | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const strArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

export function validate(def: unknown, opts: ValidateOptions = {}): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  try {
    run(def, opts, out);
  } catch (e) {
    out.push({ path: "", code: "INVALID_SHAPE", message: `The template could not be read (${e instanceof Error ? e.message : String(e)}).`, severity: "blocker" });
  }
  return out;
}

/** True when nothing blocks a publish. */
export function hasBlockers(issues: readonly ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === "blocker");
}

/** The prototype's plain list of problem messages (blockers only). */
export function problemMessages(issues: readonly ValidationIssue[]): string[] {
  return issues.filter((i) => i.severity === "blocker").map((i) => i.message);
}

function run(raw: unknown, opts: ValidateOptions, out: ValidationIssue[]) {
  const block = (path: string, code: string, message: string, fix?: ValidationIssue["fix"]) => out.push({ path, code, message, severity: "blocker", ...(fix ? { fix } : {}) });
  const warn = (path: string, code: string, message: string, fix?: ValidationIssue["fix"]) => out.push({ path, code, message, severity: "warning", ...(fix ? { fix } : {}) });
  const text = (path: string, v: unknown, max: number, what: string, required = true) => {
    if (v == null || v === "") {
      if (required) block(path, "V14_TEXT", `${what} is empty.`);
      return;
    }
    if (typeof v !== "string") return block(path, "V14_TEXT", `${what} must be text.`);
    if (v.length > max) block(path, "V14_TEXT", `${what} is longer than ${max} characters.`);
    if (hasUnsafeText(v)) block(path, "V14_TEXT", `${what} may not contain < > or control characters.`);
  };

  if (!isObj(raw)) return block("", "INVALID_SHAPE", "The template is empty.");
  const structure = raw.structure;
  const calculation = raw.calculation;
  const layout = raw.layout;
  if (!isObj(structure)) block("structure", "INVALID_SHAPE", "The template has no structure.");
  if (!isObj(calculation)) block("calculation", "INVALID_SHAPE", "The template has no calculation.");
  if (!isObj(layout)) block("layout", "INVALID_SHAPE", "The template has no layout.");
  if (!isObj(structure) || !isObj(calculation) || !isObj(layout)) return;
  const def = raw as unknown as TemplateDefinition;
  const known = opts.knownCategories || KNOWN_CATEGORIES;

  // ── structure: components (V1-V3) ──
  const comps = Array.isArray(structure.components) ? (structure.components as unknown[]) : null;
  if (!comps) block("structure.components", "INVALID_SHAPE", "Components must be a list.");
  const codes: string[] = [];
  if (comps) {
    if (!comps.length) block("structure.components", "V2_COMPONENTS", "Add at least one component.");
    comps.forEach((c, i) => {
      const p = `structure.components[${i}]`;
      if (!isObj(c)) return block(p, "INVALID_SHAPE", "A component is not valid.");
      const code = typeof c.code === "string" ? c.code : "";
      if (!COMPONENT_CODE.test(code)) block(`${p}.code`, "V2_CODE_PATTERN", `"${code}" is not a valid code: capital letters and digits, starting with a letter, at most 8.`);
      else if (codes.indexOf(code) >= 0) block(`${p}.code`, "V2_CODE_DUPLICATE", `The code ${code} is used twice.`);
      codes.push(code);
      text(`${p}.label`, c.label, MAX_LABEL, `The label of ${code || "a component"}`);
      if (!isNum(c.weight) || c.weight < 0 || c.weight > 1000) block(`${p}.weight`, "V2_WEIGHT", `The weight of ${code || "a component"} must be a number from 0.`);
      if (c.reads != null && !strArr(c.reads)) block(`${p}.reads`, "INVALID_SHAPE", "Reads must be a list of categories.");
      const reads = strArr(c.reads) && c.reads.length ? c.reads : [code];
      const unknown = reads.filter((r) => known.indexOf(r) < 0);
      if (unknown.length) block(`${p}.reads`, "V3_READS_UNKNOWN", `${code || "A component"} reads ${unknown.join(", ")}, which no marks are recorded under.`);
    });
  }

  // ── structure: groups, comments, fields ──
  const groups = Array.isArray(structure.subject_groups) ? (structure.subject_groups as unknown[]) : null;
  const groupKeys: string[] = [];
  if (!groups) block("structure.subject_groups", "INVALID_SHAPE", "Subject groups must be a list.");
  else
    groups.forEach((g, i) => {
      const p = `structure.subject_groups[${i}]`;
      if (!isObj(g) || typeof g.key !== "string" || !g.key) return block(p, "INVALID_SHAPE", "A subject group needs a key.");
      if (groupKeys.indexOf(g.key) >= 0) block(`${p}.key`, "GROUP_DUPLICATE", `The group ${g.key} is listed twice.`);
      groupKeys.push(g.key);
      text(`${p}.label`, g.label, MAX_LABEL, "A group label");
    });
  if (!isObj(structure.comments)) block("structure.comments", "INVALID_SHAPE", "Comment settings are missing.");
  else if (structure.comments.max_chars != null && (!isNum(structure.comments.max_chars) || structure.comments.max_chars < 20 || structure.comments.max_chars > 1000))
    block("structure.comments.max_chars", "V14_TEXT", "A comment may be 20 to 1000 characters long.");
  if (structure.conduct_max != null && (!isNum(structure.conduct_max) || structure.conduct_max <= 0 || structure.conduct_max > 1000))
    block("structure.conduct_max", "CALC_PARAM", "The conduct maximum must be between 1 and 1000.");
  validateFields(structure.fields, block);

  // ── calculation ──
  const calc = calculation;
  const tt = calc.term_total;
  const op = isObj(tt) ? tt.op : undefined;
  if (!isObj(tt) || typeof op !== "string" || !(op in TERM_OPS)) block("calculation.term_total.op", "CALC_OP_UNKNOWN", "Pick how a term mark is made.");
  else {
    if (tt.scale_to != null && (!isNum(tt.scale_to) || tt.scale_to <= 0 || tt.scale_to > 1000)) block("calculation.term_total.scale_to", "CALC_PARAM", "The term total must be out of 1 to 1000.");
    if (tt.default_weight != null && (!isNum(tt.default_weight) || tt.default_weight <= 0 || tt.default_weight > 1000))
      block("calculation.term_total.default_weight", "CALC_PARAM", "The default module weight must be between 1 and 1000.");
    if (op === "weighted_mean" && comps && comps.length) {
      const w = sum(comps.map((c) => (isObj(c) && isNum(c.weight) ? c.weight : 0)));
      if (Math.abs(w - 100) > 0.001)
        block("structure.components", "V1_WEIGHTS_SUM", `Component weights add up to ${Math.round(w * 100) / 100}, not 100.`, { id: "balance_weights", label: "Balance to 100" });
    }
  }
  const an = calc.annual;
  if (!isObj(an) || typeof an.op !== "string" || !(an.op in ANNUAL_OPS)) block("calculation.annual.op", "CALC_OP_UNKNOWN", "Pick how the year is made.");
  else if (an.op === "weighted_terms") {
    const w = isObj(an.term_weights) ? an.term_weights : {};
    const vals = Object.values(w).map(Number);
    if (vals.some((x) => !Number.isFinite(x) || x < 0)) block("calculation.annual.term_weights", "V10_TERM_WEIGHTS", "Term weights must be numbers from 0.");
    if (!vals.some((x) => x > 0)) block("calculation.annual.term_weights", "V10_TERM_WEIGHTS", "Give the terms a weight.");
  }

  const gr = calc.grade;
  if (!isObj(gr) || (gr.type !== "band" && gr.type !== "competence")) block("calculation.grade.type", "INVALID_SHAPE", "Pick letter grades or competence.");
  else {
    if (gr.pass_mark != null && (!isNum(gr.pass_mark) || gr.pass_mark < 0 || gr.pass_mark > 100)) block("calculation.grade.pass_mark", "CALC_PARAM", "The pass mark is between 0 and 100.");
    const bands = Array.isArray(gr.bands) ? (gr.bands as unknown[]) : null;
    const sortFix = { id: "sort_bands" as const, label: "Sort and fill gaps" };
    if (gr.type === "band" && (!bands || !bands.length)) block("calculation.grade.bands", "V4_BANDS", "Add the grade bands.");
    if (bands && bands.length) {
      const letters: string[] = [];
      const mins: number[] = [];
      bands.forEach((b, i) => {
        const p = `calculation.grade.bands[${i}]`;
        if (!isObj(b)) return block(p, "INVALID_SHAPE", "A grade band is not valid.");
        if (typeof b.letter !== "string" || !b.letter.trim() || b.letter.length > 4) block(`${p}.letter`, "V4_BANDS", "A band letter is 1 to 4 characters.");
        else if (letters.indexOf(b.letter) >= 0) block(`${p}.letter`, "V4_BANDS", `The letter ${b.letter} is used twice.`);
        else letters.push(b.letter);
        if (!isNum(b.min) || b.min < 0 || b.min > 100) block(`${p}.min`, "V4_BANDS", "A band starts between 0 and 100.");
        else if (mins.indexOf(b.min) >= 0) block(`${p}.min`, "V4_BANDS", `Two bands start at ${b.min}%.`, sortFix);
        else mins.push(b.min);
        if (b.remark != null) text(`${p}.remark`, b.remark, MAX_LABEL, "A band remark", false);
      });
      if (mins.indexOf(0) < 0) block("calculation.grade.bands", "V4_BANDS", "The grade bands must start at 0.", sortFix);
    }
    if (gr.type === "competence" || gr.thresholds != null) {
      const th = isObj(gr.thresholds) ? gr.thresholds : {};
      const dflt = gr.default_threshold;
      if (dflt != null && (!isNum(dflt) || dflt < 0 || dflt > 100)) block("calculation.grade.default_threshold", "V5_THRESHOLDS", "The default pass line is between 0 and 100.");
      for (const k of groupKeys) {
        const v = th[k] ?? dflt;
        if (gr.type === "competence" && v == null) block(`calculation.grade.thresholds.${k}`, "V5_THRESHOLDS", `Set a pass line for ${k}.`);
        else if (v != null && (!isNum(v) || v < 0 || v > 100)) block(`calculation.grade.thresholds.${k}`, "V5_THRESHOLDS", `The pass line for ${k} is between 0 and 100.`);
      }
    }
  }
  if (!isObj(calc.overall) || (calc.overall.weighting !== "equal" && calc.overall.weighting !== "by_max" && calc.overall.weighting !== "by_weight"))
    block("calculation.overall.weighting", "INVALID_SHAPE", "Pick how the overall average is made.");
  if (!isObj(calc.rank) || typeof calc.rank.enabled !== "boolean") block("calculation.rank.enabled", "INVALID_SHAPE", "Ranking is on or off.");

  const dec = calc.decision;
  if (!isObj(dec) || ["none", "manual", "rule"].indexOf(String(dec.mode)) < 0) block("calculation.decision.mode", "INVALID_SHAPE", "Pick how the decision is made.");
  else if (dec.mode !== "none") {
    const options = strArr(dec.options) ? dec.options : [];
    const uniq = new Set(options.map((o) => o.trim().toLowerCase()));
    if (options.length < 2 || options.length > 5) block("calculation.decision.options", "V11_DECISION_OPTIONS", "Give the decision 2 to 5 options.");
    if (uniq.size !== options.length) block("calculation.decision.options", "V11_DECISION_OPTIONS", "Each decision option must be different.");
    options.forEach((o, i) => text(`calculation.decision.options[${i}]`, o, MAX_OPTION, "A decision option"));
    if (dec.on !== "annual" && dec.on !== "term") block("calculation.decision.on", "INVALID_SHAPE", "Pick the card the decision is printed on.");
    if (dec.mode === "rule") {
      if (dec.rule !== "all_passed" && dec.rule !== "average_at_least") block("calculation.decision.rule", "V11_DECISION_OPTIONS", "Pick the decision rule.");
      if (dec.rule === "average_at_least" && (!isNum(dec.threshold) || dec.threshold < 0 || dec.threshold > 100))
        block("calculation.decision.threshold", "V11_DECISION_OPTIONS", "The decision threshold is between 0 and 100.");
    }
  }
  if (calc.compat != null && calc.compat !== "tm_legacy") block("calculation.compat", "INVALID_SHAPE", "Unknown compatibility mode.");

  // ── layout: page ──
  const page = layout.page;
  if (!isObj(page)) block("layout.page", "INVALID_SHAPE", "Page settings are missing.");
  else {
    if (page.size !== "A4" && page.size !== "Letter") block("layout.page.size", "V15_THEME", "The page is A4 or Letter.");
    if (page.orientation !== "portrait" && page.orientation !== "landscape") block("layout.page.orientation", "V15_THEME", "The page is portrait or landscape.");
    if (page.font !== "serif" && page.font !== "sans") block("layout.page.font", "V15_THEME", "The type is serif or sans.");
    if (page.style != null && ["classic", "modern", "compact"].indexOf(String(page.style)) < 0) block("layout.page.style", "V15_THEME", "Pick classic, modern or compact.");
    if (page.accent != null && page.accent !== "" && !HEX.test(String(page.accent))) block("layout.page.accent", "V15_THEME", "The colour must look like #1F4FA8.");
  }

  // ── layout: table (V6, V7, V13) ──
  const tbl = layout.table;
  const shownKeys: string[] = [];
  if (!isObj(tbl)) block("layout.table", "INVALID_SHAPE", "Table settings are missing.");
  else {
    for (const lane of ["leading", "period", "period_annual", "annual", "trailing", "summary"] as const) {
      const v = tbl[lane];
      if (v == null && lane === "period_annual") continue;
      if (!strArr(v)) {
        block(`layout.table.${lane}`, "INVALID_SHAPE", `The ${lane} columns must be a list.`);
        continue;
      }
      const ok = laneKeys(lane, codes);
      const seen: string[] = [];
      v.forEach((key, i) => {
        if (ok.indexOf(key) < 0)
          block(`layout.table.${lane}[${i}]`, "V6_COLUMN_UNKNOWN", `The column "${key}" shows something this template doesn't have.`, {
            id: "remove_column",
            label: "Remove column",
            params: { lane, key },
          });
        else if (seen.indexOf(key) >= 0) block(`layout.table.${lane}[${i}]`, "V6_COLUMN_DUPLICATE", `The column "${key}" is shown twice.`, { id: "remove_column", label: "Remove column", params: { lane, key } });
        seen.push(key);
        shownKeys.push(key);
      });
    }
    if (strArr(tbl.period) && !tbl.period.length) block("layout.table.period", "V6_COLUMN_UNKNOWN", "Show at least one column per term.");
    if (tbl.not_enrolled !== "collapse" && tbl.not_enrolled !== "blank") block("layout.table.not_enrolled", "INVALID_SHAPE", "Pick how a term not enrolled is shown.");
    if (isObj(tbl.formats)) for (const [k, f] of Object.entries(tbl.formats)) if (!isFormatStyle(f)) block(`layout.table.formats.${k}`, "V6_FORMAT", `"${String(f)}" is not a number format.`);
    if (shownKeys.indexOf("position") >= 0 && isObj(calc.rank) && !calc.rank.enabled)
      block("calculation.rank.enabled", "V7_RANK_OFF", "The card shows a position but ranking is off.", { id: "turn_ranking_on", label: "Turn ranking on" });

    // V13: column count on the year card (the widest card).
    if (isObj(page) && page.orientation === "portrait" && strArr(tbl.period) && strArr(tbl.leading) && strArr(tbl.trailing) && strArr(tbl.annual)) {
      const terms = opts.terms && opts.terms > 0 ? opts.terms : 3;
      const perTerm = strArr(tbl.period_annual) && tbl.period_annual.length ? tbl.period_annual.length : tbl.period.length;
      const cols = 1 + tbl.leading.length + perTerm * terms + tbl.annual.length + tbl.trailing.length;
      if (cols > 15) warn("layout.page.orientation", "V13_COLUMNS", `${cols} columns on a portrait page: the table gets small.`, { id: "use_landscape", label: "Use landscape" });
    }
  }

  // ── layout: labels (V14) ──
  if (layout.labels != null && !isObj(layout.labels)) block("layout.labels", "INVALID_SHAPE", "Labels must be a list of names.");
  else if (isObj(layout.labels)) for (const [k, v] of Object.entries(layout.labels)) text(`layout.labels.${k}`, v, MAX_LABEL, `The label "${k}"`, false);

  // ── layout: blocks (V8, V9, V14) ──
  const blocks = Array.isArray(layout.blocks) ? (layout.blocks as unknown[]) : null;
  if (!blocks) block("layout.blocks", "INVALID_SHAPE", "Blocks must be a list.");
  else {
    const ids: string[] = [];
    const visible: Record<string, number> = {};
    const total: Record<string, number> = {};
    blocks.forEach((b, i) => {
      const p = `layout.blocks[${i}]`;
      if (!isObj(b) || typeof b.id !== "string" || !b.id) return block(p, "INVALID_SHAPE", "A block needs an id.");
      if (ids.indexOf(b.id) >= 0) block(`${p}.id`, "V9_BLOCK_ID", `Two blocks share the id ${b.id}.`);
      ids.push(b.id);
      const type = String(b.type);
      if ((BLOCK_TYPES as string[]).indexOf(type) < 0) return block(`${p}.type`, "V6_BLOCK_UNKNOWN", `"${type}" is not a block this card can show.`);
      total[type] = (total[type] || 0) + 1;
      if (!b.hidden) visible[type] = (visible[type] || 0) + 1;
      validateBlock(b as unknown as Block, p, text, block);
    });
    const ver = visible.verification || 0;
    if (ver === 0) block("layout.blocks", "V8_VERIFICATION", "Every card needs its QR verification.", { id: "add_verification", label: "Add it" });
    else if ((total.verification || 0) > 1) block("layout.blocks", "V8_VERIFICATION", "Keep one QR verification block.");
    for (const t of ["header", "title", "results_table"]) {
      if ((total[t] || 0) > 1) block("layout.blocks", "V9_REQUIRED_BLOCK", `The card has more than one ${t.replace("_", " ")} block.`);
      else if (!visible[t]) block("layout.blocks", "V9_REQUIRED_BLOCK", `The card needs its ${t.replace("_", " ")} block.`, { id: "add_block", label: "Add it", params: { type: t } });
    }
    const fieldBlocks = blocks.filter((b) => isObj(b) && b.type === "custom_fields" && !b.hidden);
    const fields = Array.isArray(structure.fields) ? structure.fields : [];
    if (fieldBlocks.length && !fields.length) warn("layout.blocks", "V21_FIELDS", "The school fields block has no fields to show.");
  }

  // ── theme (V15) and contrast (V12) ──
  for (const issue of validateTheme(layout.theme as Partial<Theme> | undefined, "layout.theme")) out.push(issue);
  for (const issue of validateTheme(opts.brand, "brand")) out.push({ ...issue, severity: "warning" });
  const th = resolveTheme(def, { brand: opts.brand || null });
  if (contrast(th.ink, "#FFFFFF") < 4.5)
    warn("layout.theme.ink", "V12_CONTRAST", `Text contrast on white paper is ${contrast(th.ink, "#FFFFFF").toFixed(1)}:1; print needs 4.5:1.`, { id: "use_dark_text", label: "Use dark text" });
  if (contrast(th.accent, "#FFFFFF") < 3) warn("layout.theme.accent", "V12_CONTRAST", "The main colour is too light for headings on white.", { id: "darken_accent", label: "Darken it" });
  if (th.head_band && contrast(th.ink, th.head_band) < 4.5) warn("layout.theme.head_band", "V12_CONTRAST", "The table heading colour hides the text.", { id: "reset_head_band", label: "Reset it" });
}

function validateBlock(
  b: Block,
  p: string,
  text: (path: string, v: unknown, max: number, what: string, required?: boolean) => void,
  block: (path: string, code: string, message: string) => void,
) {
  if (b.type === "title") {
    text(`${p}.termly`, b.termly, MAX_TITLE, "The term card title");
    text(`${p}.annual`, b.annual, MAX_TITLE, "The year card title");
  }
  if (b.type === "header" && b.variant != null && (HEADER_VARIANTS as readonly string[]).indexOf(b.variant) < 0) block(`${p}.variant`, "V6_BLOCK_UNKNOWN", "Pick a header layout.");
  if (b.type === "verification") {
    if (b.size != null && ["sm", "md", "lg"].indexOf(b.size) < 0) block(`${p}.size`, "V15_THEME", "The QR is small, medium or large.");
    if (b.align != null && ["left", "center", "right"].indexOf(b.align) < 0) block(`${p}.align`, "V15_THEME", "The QR sits left, centre or right.");
    text(`${p}.text`, b.text, 60, "The QR heading", false);
  }
  if (b.field_labels != null) {
    if (typeof b.field_labels !== "object") block(`${p}.field_labels`, "INVALID_SHAPE", "Field labels are not valid.");
    else for (const [k, v] of Object.entries(b.field_labels)) text(`${p}.field_labels.${k}`, v, MAX_LABEL, `The label "${k}"`, false);
  }
  for (const k of ["fields", "signatures", "who"] as const) if (b[k] != null && !strArr(b[k])) block(`${p}.${k}`, "INVALID_SHAPE", `The block's ${k} must be a list.`);
}

/** V21: custom field definitions. */
function validateFields(raw: unknown, block: (path: string, code: string, message: string) => void) {
  if (raw == null) return;
  if (!Array.isArray(raw)) return block("structure.fields", "INVALID_SHAPE", "School fields must be a list.");
  if (raw.length > MAX_CUSTOM_FIELDS) block("structure.fields", "V21_FIELDS", `A template has at most ${MAX_CUSTOM_FIELDS} school fields.`);
  const keys: string[] = [];
  raw.forEach((f, i) => {
    const p = `structure.fields[${i}]`;
    if (!isObj(f)) return block(p, "INVALID_SHAPE", "A school field is not valid.");
    const key = typeof f.key === "string" ? f.key : "";
    if (!FIELD_KEY.test(key)) block(`${p}.key`, "V21_FIELDS", `"${key}" is not a valid key: lower case letters, digits and _, 2 to 31 long.`);
    else if (keys.indexOf(key) >= 0) block(`${p}.key`, "V21_FIELDS", `The key ${key} is used twice.`);
    keys.push(key);
    if (typeof f.label !== "string" || !f.label.trim()) block(`${p}.label`, "V21_FIELDS", "A school field needs a label.");
    else if (f.label.length > MAX_LABEL) block(`${p}.label`, "V21_FIELDS", `A field label is at most ${MAX_LABEL} characters.`);
    else if (hasUnsafeText(f.label)) block(`${p}.label`, "V14_TEXT", "A field label may not contain < > or control characters.");
    if (["text", "number", "select", "date", "boolean"].indexOf(String(f.type)) < 0) block(`${p}.type`, "V21_FIELDS", "Pick the field type.");
    if (f.level !== "learner" && f.level !== "class") block(`${p}.level`, "V21_FIELDS", "A field is per learner or per class.");
    if (f.period !== "term" && f.period !== "year") block(`${p}.period`, "V21_FIELDS", "A field is per term or per year.");
    if (typeof f.required !== "boolean") block(`${p}.required`, "V21_FIELDS", "Say whether the field is required.");
    if (["class_teacher", "subject_teacher", "head_teacher", "admin"].indexOf(String(f.enteredBy)) < 0) block(`${p}.enteredBy`, "V21_FIELDS", "Pick who enters the field.");
    if (f.type === "select") {
      const o = strArr(f.options) ? f.options : [];
      if (o.length < 2 || o.length > 20) block(`${p}.options`, "V21_FIELDS", "A choice field has 2 to 20 options.");
      if (new Set(o.map((x) => x.trim().toLowerCase())).size !== o.length) block(`${p}.options`, "V21_FIELDS", "Each option must be different.");
      o.forEach((x, j) => {
        if (!x.trim() || x.length > MAX_OPTION || hasUnsafeText(x)) block(`${p}.options[${j}]`, "V21_FIELDS", `An option is 1 to ${MAX_OPTION} characters, without < >.`);
      });
    }
    for (const k of ["min", "max", "step", "maxChars"]) if (f[k] != null && !isNum(f[k])) block(`${p}.${k}`, "V21_FIELDS", `"${k}" must be a number.`);
    if (isNum(f.min) && isNum(f.max) && f.min > f.max) block(`${p}.min`, "V21_FIELDS", "The minimum is above the maximum.");
    if (isNum(f.step) && f.step <= 0) block(`${p}.step`, "V21_FIELDS", "The step must be above 0.");
    if (isNum(f.maxChars) && (f.maxChars < 1 || f.maxChars > 1000)) block(`${p}.maxChars`, "V21_FIELDS", "A text field holds 1 to 1000 characters.");
    if (f.help != null && (typeof f.help !== "string" || f.help.length > 200)) block(`${p}.help`, "V21_FIELDS", "Help text is at most 200 characters.");
  });
}
