import { ROLE_LABELS } from "../../../vendor/report-card-engine";
import type { BlockRendererProps } from "./types";
import { classTeacherComment } from "./cells";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** Class teacher / head teacher comment boxes. */
export default function CommentsBlock({ block: b, ctx }: BlockRendererProps) {
  const id = String(ctx.s.st.id);
  const textFor = (who: string) =>
    who === "class_teacher" ? classTeacherComment(ctx.R, ctx.s, ctx.extras) : ctx.extras.headTeacherComments?.[id] || S.headComment;
  return (
    <div className="cmts">
      {(b.who || []).map((w) => (
        <div data-lines="box" className={`cbox${lineClass(ctx.selection, "box")}`} key={w}>
          <div className="ph">{S.commentOf(ROLE_LABELS[w] || w)}</div>
          <div>{textFor(w)}</div>
        </div>
      ))}
    </div>
  );
}
