/**
 * Subject weights on the sample card: the pure rules (no React, no API).
 *
 * The average follows the server (services/reportCardDocument.ts):
 *   Normal  overall average = the mean of the subject totals, each counted by
 *           its weight (1 when it has none): normalAverage().
 *   TVET    every mark is out of the module's weight, so the overall
 *           percentage = marks earned / marks possible = the mean of the
 *           module percentages counted by weight x components assessed.
 */

export interface WeightLimits {
  min: number;
  max: number;
  step: number;
}

export interface WeightedRow {
  /** The subject's total out of 100; null = not assessed, left out. */
  total: number | null | undefined;
  weight: number | null | undefined;
  /** TVET: how many components (FA, CA, IA across the terms) were assessed. Default 1. */
  parts?: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A weight that isn't a positive number counts as 1, like the server. */
const weightOf = (w: number | null | undefined) => (typeof w === "number" && Number.isFinite(w) && w > 0 ? w : 1);

/**
 * The overall average: the mean of the totals, each counted by its weight.
 * With every weight equal it is the plain mean. Subjects with no total are
 * skipped; null when nothing has a total.
 */
export function weightedAverage(rows: ReadonlyArray<WeightedRow>): number | null {
  let sum = 0;
  let by = 0;
  for (const r of rows) {
    if (r.total == null || !Number.isFinite(r.total)) continue;
    const w = weightOf(r.weight) * (r.parts && r.parts > 0 ? r.parts : 1);
    sum += r.total * w;
    by += w;
  }
  return by > 0 ? round2(sum / by) : null;
}

/** What is wrong with a typed weight, in plain words; null when the server will take it. */
export function weightProblem(raw: string, limits: WeightLimits, whole: boolean): string | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") return "Type a weight.";
  const n = Number(t);
  if (!Number.isFinite(n)) return "The weight must be a number.";
  if (n < limits.min || n > limits.max) return `The weight must be from ${limits.min} to ${limits.max}.`;
  if (whole && !Number.isInteger(n)) return "The weight must be a whole number.";
  if (!whole && round2(n) !== n) return "Use at most two decimals.";
  return null;
}

/** The typed weight as a number; null when it isn't valid. */
export function parseWeight(raw: string, limits: WeightLimits, whole: boolean): number | null {
  return weightProblem(raw, limits, whole) ? null : Number(raw.trim().replace(",", "."));
}

/** One step down (-1) or up (+1), kept inside the limits. Starts from the minimum when nothing valid is typed. */
export function stepWeight(raw: string, dir: 1 | -1, limits: WeightLimits): number {
  const n = Number(raw.trim().replace(",", "."));
  const from = raw.trim() !== "" && Number.isFinite(n) ? n : dir > 0 ? 0 : limits.min;
  return Math.min(limits.max, Math.max(limits.min, round2(from + dir * limits.step)));
}

/** A weight as printed: no trailing zeros. */
export const showWeight = (n: number) => String(round2(n));

export interface WeightShare {
  subject_id: number;
  name: string;
  code: string | null;
  weight: number;
  /** Share of all the weights, in % (one decimal). */
  share: number;
}

/** Each subject's share of the weights, biggest first (ties by name). */
export function weightShares(subjects: ReadonlyArray<{ subject_id: number; name: string; code?: string | null; weight: number }>): WeightShare[] {
  const sum = subjects.reduce((a, s) => a + weightOf(s.weight), 0);
  return subjects
    .map((s) => ({ subject_id: s.subject_id, name: s.name, code: s.code ?? null, weight: weightOf(s.weight), share: sum > 0 ? Math.round((weightOf(s.weight) / sum) * 1000) / 10 : 0 }))
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name));
}
