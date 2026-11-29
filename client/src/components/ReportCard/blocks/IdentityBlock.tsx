import { FIELD_LABELS } from "../../../vendor/report-card-engine";
import type { BlockRendererProps } from "./types";
import { CARD_STRINGS as S } from "./strings";

/** Learner details: the chosen fields, each label editable on the card. */
export default function IdentityBlock({ block: b, ctx }: BlockRendererProps) {
  const { s, data, R } = ctx;
  const val: Record<string, string | null | undefined> = {
    name: s.st.name,
    class: data.class_name,
    registration: s.st.registration,
    year: data.year,
    term: R.annual ? S.annual : S.term(R.periods[0]),
    program: data.program,
  };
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
