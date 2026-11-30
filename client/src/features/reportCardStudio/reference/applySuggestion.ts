/**
 * Builds the card from the chosen AI suggestions: the starting card first
 * (when chosen), then the page orientation, then each change as a JSON merge
 * patch. A change that would leave the card with blockers is skipped, so the
 * result always passes validate().
 */
import { blankDefinition, hasBlockers, validate } from "../../../vendor/report-card-engine";
import type { PresetKey, TemplateDefinition } from "../../../vendor/report-card-engine";
import type { ReferenceSuggestion } from "../manager/types";
import { startFrom } from "../steps/smartStart";
import { mergePatch } from "./mergePatch";

export interface SuggestionPick {
  preset: boolean;
  orientation: boolean;
  /** Indexes into suggestion.changes. */
  changes: number[];
}

export interface AppliedSuggestion {
  definition: TemplateDefinition;
  applied: string[];
  skipped: string[];
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const valid = (d: TemplateDefinition) => !hasBlockers(validate(d));

export function blankFrom(current: TemplateDefinition | null): TemplateDefinition {
  const next = blankDefinition();
  if (current?.layout.page.accent) next.layout.page.accent = current.layout.page.accent;
  if (current?.layout.theme) next.layout.theme = current.layout.theme;
  return next;
}

/** The suggestion items worth showing for this card (the preset only when it differs, orientation only when it changes). */
export function suggestionItems(current: TemplateDefinition, s: ReferenceSuggestion) {
  return {
    preset: s.preset !== current.key,
    orientation: s.orientation !== current.layout.page.orientation,
  };
}

export function applySuggestion(current: TemplateDefinition, s: ReferenceSuggestion, pick: SuggestionPick, labels: { preset: string; orientation: string }): AppliedSuggestion {
  let def = clone(current);
  const applied: string[] = [];
  const skipped: string[] = [];
  if (pick.preset) {
    const next = s.preset === "blank" ? blankFrom(def) : startFrom(def, s.preset as PresetKey);
    if (valid(next)) {
      def = next;
      applied.push(labels.preset);
    } else skipped.push(labels.preset);
  }
  if (pick.orientation && def.layout.page.orientation !== s.orientation) {
    const next = clone(def);
    next.layout.page.orientation = s.orientation;
    if (valid(next)) {
      def = next;
      applied.push(labels.orientation);
    } else skipped.push(labels.orientation);
  }
  for (const i of pick.changes) {
    const c = s.changes[i];
    if (!c) continue;
    let next: TemplateDefinition;
    try {
      next = mergePatch(def, c.patch);
    } catch {
      skipped.push(c.label);
      continue;
    }
    if (valid(next)) {
      def = next;
      applied.push(c.label);
    } else skipped.push(c.label);
  }
  return { definition: def, applied, skipped };
}
