/**
 * Smart start (prototype smartStart): reads a description and applies what
 * it recognises, as plain keyword rules. Pure: it mutates the document copy
 * it is given (inside one undoable edit) and returns the list of changes.
 */
import { PRESETS, presetDefinition, toggleIn } from "../../../vendor/report-card-engine";
import type { PresetKey, TemplateDefinition } from "../../../vendor/report-card-engine";
import type { StudioDoc } from "../store/studioSlice";
import { GUIDE_STRINGS } from "./strings";

export const SMART_START_MAX = 400;
const S = GUIDE_STRINGS;

export function presetFor(text: string): PresetKey {
  const t = text.toLowerCase();
  if (/tvet|module|competen|rtb|camis|level [3-5]/.test(t)) return "tvet";
  if (/cambridge|a\*|igcse|checkpoint|annual/.test(t)) return "cambridge";
  return "normal";
}

/** A preset's prepared copy that keeps the current page style and accent (prototype usePreset). */
export function startFrom(current: TemplateDefinition | null, key: PresetKey): TemplateDefinition {
  const next = presetDefinition(key);
  if (current?.layout.page.accent) next.layout.page.accent = current.layout.page.accent;
  if (key !== "cambridge" && current?.layout.page.style) {
    next.layout.page.style = current.layout.page.style;
    next.layout.page.font = current.layout.page.font;
  }
  // The card's own brand overrides belong to the school's look, not to the preset.
  if (current?.layout.theme) next.layout.theme = current.layout.theme;
  return next;
}

export function applySmartStart(doc: StudioDoc, text: string): string[] {
  const t = text.toLowerCase();
  const did: string[] = [];
  const key = presetFor(t);
  doc.draft = startFrom(doc.draft, key);
  did.push(S.start.started(S.start.names[key] || PRESETS[key].name || key));
  const d = doc.draft;
  const c = d.calculation;
  const tb = d.layout.table;
  if (/landscape|wide/.test(t)) {
    d.layout.page.orientation = "landscape";
    did.push(S.smart.landscape);
  }
  if (/portrait/.test(t)) {
    d.layout.page.orientation = "portrait";
    did.push(S.smart.portrait);
  }
  if (/no position|without position|no rank/.test(t)) {
    toggleIn(tb.summary, "position", false);
    c.rank.enabled = false;
    did.push(S.smart.noPosition);
  } else if (/position|rank/.test(t)) {
    toggleIn(tb.summary, "position", true);
    c.rank.enabled = true;
    did.push(S.smart.position);
  }
  if (/comment/.test(t)) {
    toggleIn(tb.trailing, "comment", true, 0);
    d.structure.comments.per_subject = true;
    did.push(S.smart.comments);
  }
  if (/class average|class avg/.test(t)) {
    toggleIn(tb.period, "class_avg", true);
    did.push(S.smart.classAverage);
  }
  if (/out of 300|sum|add.*terms/.test(t)) {
    c.annual.op = "sum_of_terms";
    did.push(S.smart.sum);
  }
  if (/average of (the )?terms|mean of/.test(t)) {
    c.annual.op = "mean_of_terms";
    did.push(S.smart.mean);
  }
  if (/qr|verify/.test(t)) did.push(S.smart.qr);
  if (/modern|clean/.test(t)) {
    d.layout.page.style = "modern";
    d.layout.page.font = "sans";
    did.push(S.smart.modern);
  }
  if (/compact|one page|fits/.test(t)) {
    d.layout.page.style = "compact";
    did.push(S.smart.compact);
  }
  return did;
}
