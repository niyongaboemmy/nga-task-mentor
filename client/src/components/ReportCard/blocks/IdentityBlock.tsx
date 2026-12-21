import { FIELD_LABELS, inFramedHeader } from "../../../vendor/report-card-engine";
import type { BlockRendererProps } from "./types";
import type { BlockContext as CardContext } from "./types";
import { CARD_STRINGS as S } from "./strings";

/** Learner details: the chosen fields, each label editable on the card. */
/** What each learner detail shows on this card. */
export function identityValues(ctx: CardContext): Record<string, string | null | undefined> {
  const { s, data, R } = ctx;
  return {
    name: s.st.name,
    class: data.class_name,
    registration: s.st.registration,
    year: data.year,
    term: R.annual ? S.annual : S.term(R.periods[0]),
    program: data.program,
  };
}

export default function IdentityBlock({ block: b, ctx }: BlockRendererProps) {
  if (inFramedHeader(ctx.def.layout.blocks, b)) return null;
  const val = identityValues(ctx);
  const labels: Record<string, string> = { ...FIELD_LABELS, ...(b.field_labels || {}) };
  return (
    <div className="idn">
      {(b.fields || []).map((f) => (
        <div className="idf" key={f}>
          <span>
            <span data-edit={`block:${b.id}:field_labels.${f}`}>{labels[f] || f}</span>:
          </span>{" "}
          <b>{val[f] ?? ""}</b>
        </div>
      ))}
    </div>
  );
}
