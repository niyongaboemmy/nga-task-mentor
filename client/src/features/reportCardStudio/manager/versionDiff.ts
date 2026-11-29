/**
 * Area-level comparison of two template definitions (version history, the
 * publish dialog): which parts of the card changed, named the way the
 * guide names them, with how many values changed in each.
 */
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { diff } from "../store/patches";

/** Most specific first: a change is counted once, under the first area whose path it starts with. */
export const DIFF_AREAS: ReadonlyArray<readonly [string, string]> = [
  ["structure.components", "Term mark weights"],
  ["structure.subject_groups", "Subject groups"],
  ["structure.comments", "Comments"],
  ["structure.fields", "Extra fields"],
  ["structure", "What is assessed"],
  ["calculation.term_total", "How a term mark is made"],
  ["calculation.annual", "How the year is made"],
  ["calculation.grade", "Grades"],
  ["calculation.overall", "Overall average"],
  ["calculation.rank", "Ranking"],
  ["calculation.decision", "Decision"],
  ["calculation", "How marks are worked out"],
  ["layout.page", "Page style"],
  ["layout.table", "Table columns"],
  ["layout.labels", "Wording"],
  ["layout.blocks", "Blocks on the card"],
  ["layout.theme", "Look of this card"],
  ["layout", "Layout"],
  ["name", "Name"],
  ["dataset", "Sample class"],
];

export interface AreaChange {
  key: string;
  label: string;
  changes: number;
}

export function diffAreas(a: TemplateDefinition | null | undefined, b: TemplateDefinition | null | undefined): AreaChange[] {
  if (!a || !b) return [];
  const out = new Map<string, AreaChange>();
  for (const p of diff(a, b)) {
    const path = p.path.map(String).join(".");
    const hit = DIFF_AREAS.find(([k]) => path === k || path.startsWith(`${k}.`)) ?? null;
    const key = hit?.[0] ?? String(p.path[0] ?? "other");
    const label = hit?.[1] ?? key;
    const cur = out.get(key) ?? { key, label, changes: 0 };
    cur.changes++;
    out.set(key, cur);
  }
  const order = (k: string) => {
    const i = DIFF_AREAS.findIndex(([x]) => x === k);
    return i < 0 ? DIFF_AREAS.length : i;
  };
  return [...out.values()].sort((x, y) => order(x.key) - order(y.key));
}
