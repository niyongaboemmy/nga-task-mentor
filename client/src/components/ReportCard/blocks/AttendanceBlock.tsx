import type { BlockRendererProps } from "./types";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** Days present / absent / late for the card's period (synced from Tendo). */
export default function AttendanceBlock({ ctx }: BlockRendererProps) {
  const a = ctx.extras.attendance?.[String(ctx.s.st.id)];
  const box = lineClass(ctx.selection, "box");
  if (!a) {
    return (
      <div data-lines="box" className={`panel att${box}`}>
        <div className="ph">{S.attendance.title}</div>
        {ctx.editing ? <div className="note">{S.attendance.notRecorded}</div> : <div>&nbsp;</div>}
      </div>
    );
  }
  const items: Array<[string, number | null | undefined]> = [
    [S.attendance.present, a.present],
    [S.attendance.absent, a.absent],
    [S.attendance.late, a.late],
    [S.attendance.total, a.total],
  ];
  return (
    <div data-lines="box" className={`panel att${box}`}>
      <div className="ph">{S.attendance.title}</div>
      <div className="att-row">
        {items
          .filter(([, v]) => v != null)
          .map(([label, v]) => (
            <span key={label}>
              {label}: <b>{v}</b>
            </span>
          ))}
      </div>
    </div>
  );
}
