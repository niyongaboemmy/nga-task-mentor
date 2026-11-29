// DO NOT EDIT - synced from shared/report-card-engine/src/operators.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:d037ef7ed08d18b1259c675c7fe0ec8861572f61aca287592f8817f2bce1ab5e
/**
 * Operator registry. Each operator is a pure function of its inputs plus its
 * params, and returns an `explain` sentence saying what it did, so every
 * number on a card can show how it was worked out.
 */

import { fixed2, fmt, legacyRound2, mean, round, roundN, sum } from "./format";
import type {
  AnnualConfig,
  AnnualOp,
  AnnualResult,
  CohortSubject,
  Component,
  DecisionConfig,
  DecisionResult,
  GradeBandDef,
  GradeConfig,
  GradeResult,
  PartResult,
  RankResult,
  StudentId,
  TermResult,
  TermTotalConfig,
  TermTotalOp,
  ValueExplained,
} from "./types";

/** Options shared by every operator. */
export interface OpContext {
  /** Reproduce the pre-engine Task Mentor rounding (calculation.compat = "tm_legacy"). */
  legacy: boolean;
}

const NO_LEGACY: OpContext = { legacy: false };

/** A component's % from the stored categories it reads (mean of those present). */
export function componentPct(component: Component, stored: Record<string, number | null | undefined> | null | undefined): number | null {
  const reads = component.reads && component.reads.length ? component.reads : [component.code];
  const vals: number[] = [];
  for (const k of reads) {
    const v = stored ? stored[k] : undefined;
    if (v != null && Number.isFinite(v)) vals.push(v);
  }
  return vals.length ? mean(vals) : null;
}

// ─── term total ─────────────────────────────────────────────────────────────

export type TermOp = (
  components: Component[],
  pcts: Record<string, number | null>,
  params: TermTotalConfig,
  subject: CohortSubject,
  ctx?: OpContext,
) => TermResult | null;

/** Normal / Cambridge: weighted mean over the components that have marks, out of scale_to. */
const weighted_mean: TermOp = (components, pcts, params, _subject, ctx = NO_LEGACY) => {
  const present = components.filter((c) => pcts[c.code] != null);
  if (!present.length) return null;
  const w = sum(present.map((c) => c.weight));
  const allW = sum(components.map((c) => c.weight));
  const scale = params.scale_to || 100;
  const parts: Record<string, PartResult> = {};
  let pct: number;
  let points: number;
  if (ctx.legacy) {
    // reportCardGrader.calculateSubjectGrade: each part rounded with toFixed(2), then points / covered.
    for (const c of present) parts[c.code] = { pct: pcts[c.code] as number, mark: fixed2(((pcts[c.code] as number) * c.weight) / 100), max: c.weight };
    points = sum(present.map((c) => parts[c.code].mark));
    pct = w > 0 ? fixed2((points / w) * 100) : 0;
    points = fixed2(points);
  } else {
    for (const c of present) parts[c.code] = { pct: pcts[c.code] as number, mark: ((pcts[c.code] as number) * c.weight) / 100, max: c.weight };
    pct = w > 0 ? sum(present.map((c) => (pcts[c.code] as number) * c.weight)) / w : (mean(present.map((c) => pcts[c.code] as number)) as number);
    points = sum(present.map((c) => parts[c.code].mark));
  }
  const partial = w < allW;
  return {
    total: (pct * scale) / 100,
    max: scale,
    pct,
    score_pct: pct,
    parts,
    points,
    weight_covered: w,
    explain:
      present.map((c) => `${c.code} ${round(pcts[c.code], 1)}%×${c.weight}`).join(" + ") +
      ` ÷ ${w}${partial ? ` (assessed weight only, of ${allW})` : ""} = ${round(pct, 2)}%`,
  };
};

/** TVET: each component is a mark out of the module weight W; the total is their sum, out of W x the number assessed. */
const sum_scaled: TermOp = (components, pcts, params, subject, ctx = NO_LEGACY) => {
  const present = components.filter((c) => pcts[c.code] != null);
  if (!present.length) return null;
  const W = subject.weight || params.default_weight || 100;
  const r2 = ctx.legacy ? legacyRound2 : (n: number) => roundN(n, 2);
  const parts: Record<string, PartResult> = {};
  for (const c of present) parts[c.code] = { pct: pcts[c.code] as number, mark: r2(((pcts[c.code] as number) * W) / 100), max: W };
  const total = r2(sum(present.map((c) => parts[c.code].mark)));
  const max = W * present.length;
  // Legacy grader: each component's % was stored rounded to 2 decimals (scaled to a weight of 100).
  const rawPcts = present.map((c) => (ctx.legacy ? fixed2(pcts[c.code] as number) : (pcts[c.code] as number)));
  const pct = ctx.legacy ? legacyRound2((total / max) * 100) : (total / max) * 100;
  // Historic TVET module mark: the equal-weight mean of the component percentages.
  const score_pct = ctx.legacy ? fixed2((sum(rawPcts) / (100 * present.length)) * 100) : pct;
  return {
    total,
    max,
    pct,
    score_pct,
    parts,
    points: ctx.legacy ? fixed2(sum(rawPcts)) : sum(rawPcts),
    weight_covered: 100 * present.length,
    explain: present.map((c) => `${c.code} ${round(pcts[c.code], 2)}% of ${W} = ${parts[c.code].mark}`).join("; ") + ` → TO ${total} / ${max}`,
  };
};

export const TERM_OPS: Record<TermTotalOp, TermOp> = { weighted_mean, sum_scaled };

// ─── annual ─────────────────────────────────────────────────────────────────

export interface TermEntry {
  term: number;
  res: TermResult;
}

export type AnnualOpFn = (terms: TermEntry[], params: AnnualConfig, ctx?: OpContext) => Omit<AnnualResult, "grade">;

/** Cambridge / TVET: add the terms up, out of the sum of their maxima (a term not enrolled drops out). */
const sum_of_terms: AnnualOpFn = (terms, _params, ctx = NO_LEGACY) => {
  const raw = sum(terms.map((t) => t.res.total));
  const rawMax = sum(terms.map((t) => t.res.max));
  const total = ctx.legacy ? legacyRound2(raw) : raw;
  const pct = ctx.legacy ? legacyRound2((raw / rawMax) * 100) : (raw / rawMax) * 100;
  // Legacy: the year's maximum is rounded too (33.33 x 5 = 166.65, not 166.64999…).
  const max = ctx.legacy ? legacyRound2(rawMax) : rawMax;
  return {
    total,
    max,
    pct,
    score_pct: pct,
    terms: terms.map((t) => t.term),
    explain: `${terms.map((t) => `T${t.term} ${fmt(t.res.total, "auto2")}`).join(" + ")} = ${fmt(total, "auto2")} / ${max}`,
  };
};

/** Normal (current Task Mentor): the mean of the term percentages present. */
const mean_of_terms: AnnualOpFn = (terms, params, ctx = NO_LEGACY) => {
  const m = mean(terms.map((t) => t.res.score_pct)) as number;
  const pct = ctx.legacy ? fixed2(m) : m;
  const scale = params.scale_to || 100;
  return {
    total: (pct * scale) / 100,
    max: scale,
    pct,
    score_pct: pct,
    terms: terms.map((t) => t.term),
    explain: `mean of ${terms.map((t) => `T${t.term} ${round(t.res.score_pct, 2)}%`).join(", ")} = ${round(pct, 2)}%`,
  };
};

/** Weighted terms (e.g. 30 / 30 / 40), rescaled over the terms present. */
const weighted_terms: AnnualOpFn = (terms, params, ctx = NO_LEGACY) => {
  const w = params.term_weights || {};
  const ws = terms.map((t) => {
    const v = Number(w[String(t.term)] ?? 1);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  });
  const wSum = sum(ws);
  const raw = wSum > 0 ? sum(terms.map((t, i) => t.res.score_pct * ws[i])) / wSum : (mean(terms.map((t) => t.res.score_pct)) as number);
  const pct = ctx.legacy ? fixed2(raw) : raw;
  const scale = params.scale_to || 100;
  return {
    total: (pct * scale) / 100,
    max: scale,
    pct,
    score_pct: pct,
    terms: terms.map((t) => t.term),
    explain: terms.map((t, i) => `T${t.term} ${round(t.res.score_pct, 2)}%×${ws[i]}`).join(" + ") + ` ÷ ${wSum} = ${round(pct, 2)}%`,
  };
};

export const ANNUAL_OPS: Record<AnnualOp, AnnualOpFn> = { sum_of_terms, mean_of_terms, weighted_terms };

// ─── grades ─────────────────────────────────────────────────────────────────

/** Bands sorted high -> low by min. */
export function sortBands(bands: readonly GradeBandDef[]): GradeBandDef[] {
  return [...bands].sort((a, b) => b.min - a.min);
}

/** The letter band of a % (the lowest band when none matches). Null without bands. */
export function bandFor(bands: readonly GradeBandDef[] | undefined, pct: number | null | undefined): GradeBandDef | null {
  if (pct == null || !bands || !bands.length) return null;
  const sorted = sortBands(bands);
  const p = round(pct, 2) as number;
  return sorted.find((x) => p >= x.min) || sorted[sorted.length - 1];
}

/** The pass line of a subject's group (competence / thresholds). */
export function thresholdFor(cfg: GradeConfig, subject: Pick<CohortSubject, "group">): number {
  const t = cfg.thresholds ? cfg.thresholds[subject.group] : undefined;
  return t ?? cfg.default_threshold ?? 50;
}

/** Letter band or competence for a %. */
export function grade(cfg: GradeConfig, pct: number | null | undefined, subject: Pick<CohortSubject, "group">): GradeResult | null {
  if (pct == null) return null;
  const p = round(pct, 2) as number;
  const passMark = cfg.pass_mark ?? 50;
  const band = bandFor(cfg.bands, pct);
  const hasThresholds = !!cfg.thresholds || cfg.default_threshold != null;
  if (cfg.type === "competence") {
    const thr = thresholdFor(cfg, subject);
    const ok = p >= thr;
    return {
      label: ok ? "C" : "NYC",
      ok,
      remark: band ? band.remark || "" : "",
      explain: `${p}% ${ok ? "≥" : "<"} ${thr}% (${subject.group} pass line)`,
      letter: band ? band.letter : undefined,
      passed: p >= passMark,
      competent: ok,
      threshold: thr,
    };
  }
  const b = band || { letter: "", min: 0, remark: "" };
  const out: GradeResult = {
    label: b.letter,
    ok: p >= passMark,
    remark: b.remark || "",
    explain: `${p}% → ${b.letter} (${b.min}+)`,
    letter: b.letter,
    passed: p >= passMark,
  };
  if (hasThresholds) {
    const thr = thresholdFor(cfg, subject);
    out.competent = p >= thr;
    out.threshold = thr;
  }
  return out;
}

// ─── class statistics ───────────────────────────────────────────────────────

/** Standard competition ranking (1, 1, 3) on a value, higher first. */
export function rank(entries: Array<{ id: StudentId; value: number | null | undefined }>, what = "overall average"): RankResult {
  const sorted = entries.filter((e): e is { id: StudentId; value: number } => e.value != null).sort((a, b) => b.value - a.value);
  const ranks: Record<string, number> = {};
  sorted.forEach((e, i) => {
    const prev = sorted[i - 1];
    ranks[String(e.id)] = prev && round(prev.value, 4) === round(e.value, 4) ? ranks[String(prev.id)] : i + 1;
  });
  return { ranks, of: sorted.length, explain: `rank on the ${what} among ${sorted.length} learners; equal values share a place (1, 1, 3)` };
}

/** Mean of the values present, explained. Null when none. */
export function classMean(values: number[], what: string, ctx: OpContext = NO_LEGACY): ValueExplained | null {
  if (!values.length) return null;
  const m = mean(values) as number;
  return { value: ctx.legacy ? legacyRound2(m) : m, n: values.length, explain: `mean of ${values.length} learners' ${what}` };
}

// ─── decision ───────────────────────────────────────────────────────────────

/** A rule-based decision from the subject cells used and the overall %. */
export function decide(
  d: DecisionConfig,
  input: { manual?: string | null; grades: Array<GradeResult | null | undefined>; overallPct: number | null | undefined },
): DecisionResult | null {
  if (d.mode === "none") return null;
  if (d.mode === "manual") return { value: input.manual ?? null, explain: "chosen by the class teacher, approved by the reviewer" };
  // A reviewer's approved decision overrides the rule (plan §20 default 3).
  if (input.manual && String(input.manual).trim()) return { value: String(input.manual).trim(), explain: "approved by the reviewer (overrides the rule)" };
  const yes = d.options[0] ?? null;
  const no = d.options[1] ?? null;
  if (d.rule === "all_passed") {
    const judged = input.grades.filter((g): g is GradeResult => !!g);
    if (!judged.length) return { value: null, explain: "no results yet" };
    const fails = judged.filter((g) => !g.ok).length;
    return { value: fails === 0 ? yes : no, explain: fails === 0 ? "every subject passed" : `${fails} subject(s) below the pass line` };
  }
  if (d.rule === "average_at_least") {
    const p = input.overallPct;
    const thr = d.threshold ?? 50;
    if (p == null) return { value: null, explain: "no overall average yet" };
    return { value: p >= thr ? yes : no, explain: `overall ${round(p, 2)}% ${p >= thr ? "≥" : "<"} ${thr}%` };
  }
  return null;
}
