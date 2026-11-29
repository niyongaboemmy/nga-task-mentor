// DO NOT EDIT - synced from shared/report-card-engine/src/suggestions.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:f134c5bc5f792635865530bc0e22c6aa233a159fdd7e0a9830b61f683558442f
/**
 * Suggestions (the Studio's "Properties & suggestions" list) and the
 * one-click fixes behind them. Ported from the prototype; fixes are
 * descriptors applied by applyFix(), so they work in the client store and
 * in server-side validation responses alike.
 */

import { compute } from "./compute";
import { balanceToHundred, isShown, setBlockShown, toggleIn } from "./edits";
import { sortBands } from "./operators";
import { contrast, darken, resolveTheme } from "./theme";
import { ensureVerification } from "./verification";
import type { BlockType, CardView, CohortData, Fix, ResultSet, Suggestion, TemplateDefinition, Theme } from "./types";

export interface SuggestionOptions {
  /** The school brand (contrast checks read the effective theme). */
  brand?: Partial<Theme> | null;
  /** The preview class; enables the data-based suggestions. */
  data?: CohortData | null;
  /** A ResultSet already computed for the preview (saves a compute). */
  result?: ResultSet | null;
  /** The card being previewed (default: the year card). */
  view?: CardView;
}

export function suggestions(def: TemplateDefinition, opts: SuggestionOptions = {}): Suggestion[] {
  const c = def.calculation;
  const tb = def.layout.table;
  const out: Suggestion[] = [];
  let res: ResultSet | null = opts.result || null;
  if (!res && opts.data) {
    try {
      res = compute(def, opts.data, opts.view || { kind: "annual" });
    } catch {
      res = null;
    }
  }
  const annual = res ? res.annual : !opts.view || opts.view.kind === "annual";
  const periods = res ? res.periods.length : annual ? 3 : 1;

  if (c.term_total.op === "weighted_mean") {
    const w = def.structure.components.reduce((a, k) => a + Number(k.weight || 0), 0);
    if (Math.abs(w - 100) > 0.001)
      out.push({ id: "weights_sum", level: "bad", text: `Weights add up to ${w}`, detail: "They must add up to 100.", fix: { id: "balance_weights", label: "Balance them" } });
  }
  if (tb.summary.indexOf("position") >= 0 && !c.rank.enabled)
    out.push({ id: "rank_off", level: "bad", text: "Position shown, ranking off", detail: "The card would print an empty position.", fix: { id: "turn_ranking_on", label: "Turn ranking on" } });
  const perTerm = annual && tb.period_annual && tb.period_annual.length ? tb.period_annual.length : tb.period.length;
  const cols = 1 + tb.leading.length + perTerm * periods + (annual ? tb.annual.length : 0) + tb.trailing.length;
  if (def.layout.page.orientation === "portrait" && cols > 15)
    out.push({ id: "too_many_columns", level: "warn", text: `${cols} columns on a portrait page`, detail: "The table gets small. Landscape gives it room.", fix: { id: "use_landscape", label: "Use landscape" } });
  if (annual && !tb.period_annual && tb.period.some((k) => k.indexOf("comp:") === 0))
    out.push({
      id: "year_repeats_parts",
      level: "warn",
      text: "The year card repeats every part for every term",
      detail: "Show only the term totals on the year card; term cards keep the parts.",
      fix: { id: "totals_only", label: "Totals only" },
    });

  const th = resolveTheme(def, { brand: opts.brand || null });
  if (contrast(th.ink, "#FFFFFF") < 4.5)
    out.push({
      id: "ink_contrast",
      level: "bad",
      text: "Text colour is hard to read",
      detail: `Contrast on white paper is ${contrast(th.ink, "#FFFFFF").toFixed(1)}:1; print needs 4.5:1.`,
      fix: { id: "use_dark_text", label: "Use dark text" },
    });
  if (contrast(th.accent, "#FFFFFF") < 3)
    out.push({ id: "accent_contrast", level: "warn", text: "Main colour is too light for headings", detail: "School name and headings use it on white.", fix: { id: "darken_accent", label: "Darken it" } });
  if (th.head_band && contrast(th.ink, th.head_band) < 4.5)
    out.push({ id: "head_band_contrast", level: "warn", text: "Table heading colour hides the text", detail: "Pick a lighter heading colour.", fix: { id: "reset_head_band", label: "Reset it" } });

  const addBlock = (type: BlockType, label: string): Fix => ({ id: "add_block", label, params: { type } });
  if (c.decision.mode !== "none" && !isShown(def, "decision"))
    out.push({ id: "decision_hidden", level: "warn", text: "Decision is set but not on the card", detail: "Add the decision block so families see it.", fix: addBlock("decision", "Add it") });
  if (c.grade.type === "band" && !isShown(def, "grading_scale"))
    out.push({ id: "no_grading_scale", level: "info", text: "Letters without a grading scale", detail: "Families read letters more easily with the scale.", fix: addBlock("grading_scale", "Add the scale") });
  if (!isShown(def, "key") && (tb.period.some((k) => k.indexOf("comp:") === 0) || tb.period.indexOf("class_avg") >= 0))
    out.push({ id: "no_key", level: "info", text: "Abbreviations without a key", detail: "G.R, C.A, FA… are clearer with a key.", fix: addBlock("key", "Add the key") });

  const data = opts.data;
  if (data) {
    if (tb.not_enrolled !== "collapse" && data.students.some((s) => (s.enrolled || data.terms).length < data.terms.length))
      out.push({
        id: "joined_mid_year",
        level: "info",
        text: "Some learners joined mid-year",
        detail: 'Show one "Not enrolled" column instead of empty ones.',
        fix: { id: "collapse_not_enrolled", label: "Collapse" },
      });
    if (tb.trailing.indexOf("comment") >= 0) {
      const missing = data.students.filter((s) => data.subjects.some((sub) => !(s.comments && s.comments[sub.code]))).length;
      if (missing)
        out.push({
          id: "drafted_comments",
          level: "info",
          text: `${missing} learners have drafted comments`,
          detail: "Drafts come from the comment bank. Teachers approve or edit them in the workbench.",
        });
    }
  }
  return out;
}

export interface ApplyFixOptions {
  /** The school brand (theme fixes on the "school" scope change it). */
  brand?: Partial<Theme> | null;
  /** Where theme fixes go: the whole school (default) or this card only. */
  scope?: "school" | "card";
}

/**
 * Apply a fix to copies of the definition and brand. Unknown fixes return
 * the copies unchanged (`applied: false`), never throw.
 */
export function applyFix(
  def: TemplateDefinition,
  fix: Fix,
  opts: ApplyFixOptions = {},
): { definition: TemplateDefinition; brand: Partial<Theme>; applied: boolean } {
  const d = JSON.parse(JSON.stringify(def)) as TemplateDefinition;
  const brand = JSON.parse(JSON.stringify(opts.brand || {})) as Partial<Theme>;
  const scope = (): Partial<Theme> => {
    if (opts.scope === "card") {
      if (!d.layout.theme) d.layout.theme = {};
      return d.layout.theme;
    }
    return brand;
  };
  const p = fix.params || {};
  let applied = true;
  switch (fix.id) {
    case "balance_weights":
      balanceToHundred(d);
      break;
    case "turn_ranking_on":
      d.calculation.rank.enabled = true;
      break;
    case "add_verification":
      ensureVerification(d);
      break;
    case "sort_bands": {
      const seen = new Set<number>();
      const bands = sortBands(d.calculation.grade.bands)
        .map((b) => ({ ...b, min: Math.max(0, Math.min(100, Number(b.min) || 0)) }))
        .filter((b) => (seen.has(b.min) ? false : (seen.add(b.min), true)));
      if (bands.length && !seen.has(0)) bands[bands.length - 1].min = 0;
      d.calculation.grade.bands = bands;
      break;
    }
    case "remove_column": {
      const lane = p.lane as keyof TemplateDefinition["layout"]["table"];
      const arr = d.layout.table[lane];
      if (Array.isArray(arr) && p.key) toggleIn(arr as string[], p.key, false);
      else applied = false;
      break;
    }
    case "use_landscape":
      d.layout.page.orientation = "landscape";
      break;
    case "totals_only": {
      const keep = d.layout.table.period.filter((k) => ["total", "grade", "class_avg"].indexOf(k) >= 0);
      d.layout.table.period_annual = keep.length ? keep : ["total"];
      break;
    }
    case "use_dark_text":
      scope().ink = "#111827";
      break;
    case "darken_accent":
      scope().accent = darken(resolveTheme(d, { brand }).accent, 0.55);
      break;
    case "reset_head_band":
      scope().head_band = "";
      break;
    case "reset_theme_field": {
      const target = scope() as Record<string, unknown>;
      const key = p.key || "";
      if (key.indexOf("signatures.") === 0) {
        const sigs = target.signatures as Record<string, string> | undefined;
        if (sigs) delete sigs[key.slice(11)];
      } else if (key) delete target[key];
      else applied = false;
      break;
    }
    case "add_block":
      if (p.type) setBlockShown(d, p.type as BlockType, true);
      else applied = false;
      break;
    case "collapse_not_enrolled":
      d.layout.table.not_enrolled = "collapse";
      break;
    default:
      applied = false;
  }
  return { definition: d, brand, applied };
}
