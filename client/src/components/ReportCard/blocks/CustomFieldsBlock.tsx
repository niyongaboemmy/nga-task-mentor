import type { CustomField } from "../../../vendor/report-card-engine";
import type { BlockRendererProps } from "./types";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

function show(field: CustomField, v: unknown): string {
  if (v == null || v === "") return "";
  if (field.type === "boolean") return v ? S.customFields.yes : S.customFields.no;
  return String(v);
}

/** School-defined fields (structure.fields): learner values from the cohort, class values from extras. */
export default function CustomFieldsBlock({ block: b, ctx }: BlockRendererProps) {
  const fields = ctx.def.structure.fields || [];
  const listed = b.fields && b.fields.length ? fields.filter((f) => b.fields?.includes(f.key)) : fields;
  const box = lineClass(ctx.selection, "box");
  if (!listed.length)
    return ctx.editing ? (
      <div data-lines="box" className={`panel${box}`}>
        <div className="note">{S.customFields.empty}</div>
      </div>
    ) : null;
  const valueOf = (f: CustomField) => (f.level === "class" ? ctx.extras.classFields?.[f.key] : ctx.s.st.fields?.[f.key]);
  const twoCol = b.style === "two_column";
  return (
    <div data-lines="box" className={`panel cf${twoCol ? " cf-2" : ""}${box}`}>
      {listed.map((f) => (
        <div key={f.key} className="cf-row">
          <span data-edit={`block:${b.id}:field_labels.${f.key}`}>{b.field_labels?.[f.key] || f.label}</span>: <b>{show(f, valueOf(f))}</b>
        </div>
      ))}
    </div>
  );
}
