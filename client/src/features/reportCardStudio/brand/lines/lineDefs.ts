/** The four lines of the card the brand kit edits, and their theme fields. */
import { BOX_LINE_STYLES, LINE_STYLES, headerRuleWidth } from "../../../../vendor/report-card-engine";
import type { Theme } from "../../../../vendor/report-card-engine";

export type LineKey = "title_rule" | "header_rule" | "table" | "box";

export interface LineDef {
  w: keyof Theme;
  style: keyof Theme;
  color: keyof Theme;
  styles: readonly string[];
  max: number;
  step: number;
}

export const LINE_KEYS: LineKey[] = ["title_rule", "header_rule", "table", "box"];

export const LINE_DEFS: Record<LineKey, LineDef> = {
  title_rule: { w: "title_rule_w", style: "title_rule_style", color: "title_rule_color", styles: LINE_STYLES, max: 8, step: 0.5 },
  header_rule: { w: "header_rule_w", style: "header_rule_style", color: "header_rule_color", styles: LINE_STYLES, max: 8, step: 0.5 },
  table: { w: "table_w", style: "table_style", color: "rule", styles: BOX_LINE_STYLES, max: 3, step: 0.25 },
  box: { w: "box_w", style: "box_style", color: "rule", styles: BOX_LINE_STYLES, max: 4, step: 0.25 },
};

export const isLineKey = (k: string | null | undefined): k is LineKey => !!k && k in LINE_DEFS;

/** Effective width; the header rule's "automatic" (-1) depends on the header layout. */
export function lineWidth(key: LineKey, th: Theme, header: { variant?: string } | undefined): number {
  const w = Number(th[LINE_DEFS[key].w]);
  return key === "header_rule" && w === -1 ? headerRuleWidth(header, th) : w;
}

