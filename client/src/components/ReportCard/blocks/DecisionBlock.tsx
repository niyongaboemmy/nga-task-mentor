import type { BlockRendererProps } from "./types";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** The decision (manual or by rule) as a statement or checkboxes. */
export default function DecisionBlock({ block: b, ctx }: BlockRendererProps) {
  const { def, s, R } = ctx;
  const d = def.calculation.decision;
  if (d.mode === "none") return <div className="note">{S.decisionOff}</div>;
  if (d.on === "annual" && !R.annual) return <div className="note">{S.decisionAnnualOnly}</div>;
  const v = s.decision?.value;
  const x = s.decision?.explain || undefined;
  const box = lineClass(ctx.selection, "box");
  if (b.style === "checkboxes")
    return (
      <div data-lines="box" className={`dec chk${box}`} data-x={x}>
        <b>{S.decision}:</b>
        {d.options.map((o) => (
          <span className="opt" key={o}>
            {o === v ? "☑" : "☐"} {o}
          </span>
        ))}
      </div>
    );
  return (
    <div data-lines="box" className={`dec st${box}`} data-x={x}>
      <b>{S.decision}:</b> <span className="decv">{v || S.notDecided}</span>
    </div>
  );
}
