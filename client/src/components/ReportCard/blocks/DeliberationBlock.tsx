import type { BlockRendererProps } from "./types";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** How modules are judged, and the pass lines used. */
export default function DeliberationBlock({ ctx }: BlockRendererProps) {
  const g = ctx.def.calculation.grade;
  const lines: string[] = [S.deliberationEach];
  if (g.type === "competence") for (const [k, v] of Object.entries(g.thresholds || {})) lines.push(S.deliberationPassLine(k, v));
  else lines.push(S.deliberationPassMark(g.pass_mark ?? 50));
  return (
    <div data-lines="box" className={`panel${lineClass(ctx.selection, "box")}`}>
      <div className="ph">{S.deliberationTitle}</div>
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
}
