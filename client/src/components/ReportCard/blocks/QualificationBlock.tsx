import { inFramedHeader } from "../../../vendor/report-card-engine";
import type { BlockRendererProps } from "./types";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** TVET qualification box (title, trade, RQF level, sector). */
export default function QualificationBlock({ block, ctx }: BlockRendererProps) {
  if (inFramedHeader(ctx.def.layout.blocks, block)) return null;
  // The hint is for the Studio editor; a real card keeps the box (labels, empty values).
  if (!ctx.data.qualification && ctx.editing) return <div className="note">{S.noQualification}</div>;
  const q = ctx.data.qualification ?? {};
  return (
    <div data-lines="box" className={`qual${lineClass(ctx.selection, "box")}`}>
      <div>
        <span>{S.qualification.title}:</span> <b>{q.title}</b>
      </div>
      <div>
        <span>{S.qualification.trade}:</span> <b>{q.trade}</b>
      </div>
      <div>
        <span>{S.qualification.rqf}:</span> <b>{q.rqf}</b>
      </div>
      <div>
        <span>{S.qualification.sector}:</span> <b>{q.sector}</b>
      </div>
    </div>
  );
}
