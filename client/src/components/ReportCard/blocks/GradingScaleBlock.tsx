import type { BlockRendererProps } from "./types";
import { SignatureCells, lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** The grading scale (letter bands or C / NYC with pass lines), with optional signatures beside it. */
export default function GradingScaleBlock({ block: b, ctx }: BlockRendererProps) {
  const g = ctx.def.calculation.grade;
  const box = lineClass(ctx.selection, "box");
  let table;
  if (g.type === "competence") {
    table = (
      <table data-lines="box" className={`gs${box}`}>
        <tbody>
          <tr>
            <th>{S.result}</th>
            <th>{S.competent}</th>
            <th>{S.notCompetent}</th>
          </tr>
          <tr>
            <th>{S.passLine}</th>
            <td colSpan={2}>
              {Object.entries(g.thresholds || {})
                .map(([k, v]) => `${k} ${v}%`)
                .join(" · ")}
            </td>
          </tr>
        </tbody>
      </table>
    );
  } else {
    const bands = [...g.bands].sort((a, z) => z.min - a.min);
    const ranges = bands.map((bd, i) => `${bd.min}-${i === 0 ? 100 : bands[i - 1].min - 1}`);
    table = (
      <table data-lines="box" className={`gs${box}`}>
        <tbody>
          <tr>
            <th rowSpan={2}>{S.gradingScale}</th>
            {bands.map((bd) => (
              <td key={bd.letter}>{bd.letter}</td>
            ))}
          </tr>
          <tr>
            {ranges.map((r) => (
              <td key={r}>{r}</td>
            ))}
          </tr>
        </tbody>
      </table>
    );
  }
  return (
    <div className="gsrow">
      {table}
      {(b.signatures || []).length ? (
        <div className="gs-sigs">
          <SignatureCells roles={b.signatures || []} ctx={ctx} />
        </div>
      ) : null}
    </div>
  );
}
