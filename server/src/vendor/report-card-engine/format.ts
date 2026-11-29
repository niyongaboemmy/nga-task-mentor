// DO NOT EDIT - synced from shared/report-card-engine/src/format.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:3eab46848c006cb720baf0590afa16e3f43c4cf8ea59e4941c88fb582ac0ce50
/**
 * Number formatting, rounding and template tokens.
 *
 * Two rounding families exist on purpose:
 *  - round(): the engine's half-up rounding with a tiny nudge, so 1.005 -> 1.01
 *    the way a person rounds on paper.
 *  - legacyRound2() / fixed2(): the exact arithmetic of the Task Mentor
 *    builders before the engine (Math.round(n*100)/100 and toFixed(2)). Used
 *    only when a definition asks for calculation.compat = "tm_legacy", so the
 *    engine can reproduce historic cards to the last digit.
 */

/** Round to `d` decimals (half up, nudged against binary error). Null for null / non-finite input. */
export function round(n: number | null | undefined, d = 2): number | null {
  if (n == null || !Number.isFinite(n)) return null;
  const f = Math.pow(10, d);
  return Math.round((n + Math.sign(n) * 1e-9) * f) / f;
}

/** round() for a value known to be finite. */
export function roundN(n: number, d = 2): number {
  const r = round(n, d);
  return r == null ? 0 : r;
}

/** Task Mentor's historic 2-decimal rounding (reportCardDocument r2 / round2). */
export function legacyRound2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Task Mentor's historic toFixed(2) rounding (reportCardGrader). */
export function fixed2(n: number): number {
  return parseFloat(n.toFixed(2));
}

export function sum(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}

export function mean(xs: readonly number[]): number | null {
  return xs.length ? sum(xs) / xs.length : null;
}

/**
 * Format styles a template can ask for:
 *  "int"     whole number
 *  "autoN"   up to N decimals, trailing zeros dropped (92.5, 79)
 *  "fixedN"  always N decimals
 */
export type FormatStyle = string;

export const FORMAT_STYLES = ["int", "auto1", "auto2", "fixed0", "fixed1", "fixed2", "fixed3"] as const;

export function isFormatStyle(s: unknown): boolean {
  return typeof s === "string" && /^(int|auto[0-4]?|fixed[0-4]?)$/.test(s);
}

/** Format a value the way the template asks. Empty string for null. */
export function fmt(n: number | null | undefined, style: FormatStyle = "fixed2"): string {
  if (n == null || !Number.isFinite(n)) return "";
  if (style === "int") return String(Math.round(n));
  if (style.indexOf("auto") === 0) {
    const d = Number(style.slice(4) || 1);
    return String(round(n, d));
  }
  const d = Number(style.replace("fixed", "") || 2);
  const r = round(n, d);
  return r == null ? "" : r.toFixed(d);
}

// ─── tokens ────────────────────────────────────────────────────────────────
// Template text may contain {{tokens}} from a closed set: no code, no HTML.

export const TOKEN_PATTERN = /\{\{\s*([a-z_.]+)\s*\}\}/g;

/** Every token a template text may use. */
export const KNOWN_TOKENS = [
  "student.name",
  "student.first_name",
  "student.preferred_name",
  "student.registration",
  "subject.name",
  "subject.code",
  "class.name",
  "term.name",
  "year.name",
  "school.name",
] as const;

/** Fill {{tokens}} from ctx (dot paths). Unknown or empty tokens become "". */
export function fillTokens(text: string | null | undefined, ctx: Record<string, unknown>): string {
  return String(text || "").replace(TOKEN_PATTERN, (_m, k: string) => {
    let v: unknown = ctx;
    for (const p of k.split(".")) v = v == null ? v : (v as Record<string, unknown>)[p];
    return v == null ? "" : String(v);
  });
}

/** The token names a text uses, in order of first appearance. */
export function tokensIn(text: string | null | undefined): string[] {
  const out: string[] = [];
  const re = new RegExp(TOKEN_PATTERN.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(text || "")))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
  return out;
}

/** Tokens in a text that are not in KNOWN_TOKENS (a typo would print empty). */
export function unknownTokens(text: string | null | undefined): string[] {
  return tokensIn(text).filter((t) => (KNOWN_TOKENS as readonly string[]).indexOf(t) < 0);
}

/** True when a text contains HTML-like markup or control characters (plan V14). */
export function hasUnsafeText(text: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /[<>]/.test(text) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text);
}
