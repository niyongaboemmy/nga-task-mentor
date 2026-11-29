import type { BlockRendererProps } from "./types";
import { componentLabel } from "./cells";
import { CARD_STRINGS as S } from "./strings";

/** Abbreviations used by the visible columns. */
export default function KeyBlock({ ctx }: BlockRendererProps) {
  const { def, R } = ctx;
  const T = def.layout.table;
  const L = def.layout.labels;
  const competence = def.calculation.grade.type === "competence";
  const pArr = R.annual && Array.isArray(T.period_annual) && T.period_annual.length ? T.period_annual : T.period;
  const used = new Set([...pArr, ...(R.annual ? T.annual : []), ...(T.leading || [])]);
  const items: Array<[string, string]> = [];
  for (const k of used) {
    if (k.startsWith("comp:")) items.push([k.slice(5), componentLabel(def, k.slice(5))]);
    else if (k === "grade") items.push([competence ? "C / NYC" : L.grade, competence ? S.keyItems.competence : S.keyItems.grade]);
    else if (k === "total") items.push([L.total, S.keyItems.total]);
    else if (k === "class_avg") items.push([L.class_avg, S.keyItems.classAvg]);
    else if (k === "weight") items.push([L.weight, S.keyItems.weight]);
    else if (k === "pct") items.push(["%", S.keyItems.pct]);
  }
  if (R.annual && L.annual_total) items.push([L.annual_total, S.keyItems.annualTotal]);
  const seen = new Set<string>();
  const uniq = items.filter(([a]) => (seen.has(a) ? false : (seen.add(a), true)));
  return (
    <div className="key">
      <b>{S.key}</b>{" "}
      {uniq.map(([a, m], i) => (
        <span key={a}>
          <b>{a}:</b> {m}
          {i < uniq.length - 1 ? ", " : ""}
        </span>
      ))}
    </div>
  );
}
