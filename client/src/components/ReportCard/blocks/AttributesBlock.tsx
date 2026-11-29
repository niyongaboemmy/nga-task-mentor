import type { BlockRendererProps } from "./types";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** General attributes the class teacher rates (report_card_attributes). */
export default function AttributesBlock({ ctx }: BlockRendererProps) {
  const list = ctx.extras.attributes?.[String(ctx.s.st.id)] || [];
  return (
    <div data-lines="box" className={`panel attr${lineClass(ctx.selection, "box")}`}>
      <div className="ph">{S.attributes.title}</div>
      {list.length ? (
        <div className="attr-grid">
          {list.map((a) => (
            <div key={a.label}>
              <span>{a.label}</span> <b>{a.rating}</b>
            </div>
          ))}
        </div>
      ) : ctx.editing ? (
        <div className="note">{S.attributes.notRecorded}</div>
      ) : (
        <div>&nbsp;</div>
      )}
    </div>
  );
}
