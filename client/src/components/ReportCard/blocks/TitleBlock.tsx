import type { BlockRendererProps } from "./types";
import { Rule } from "./parts";

/** The card title (termly or annual text, editable on the card) and the line under it. */
export default function TitleBlock({ block: b, ctx }: BlockRendererProps) {
  const t = ctx.theme;
  const annual = ctx.R.annual;
  return (
    <>
      <div className="ttl">
        <span data-edit={`block:${b.id}:${annual ? "annual" : "termly"}`}>{annual ? b.annual : b.termly}</span>
      </div>
      <Rule lineKey="title_rule" width={t.title_rule_w} style={t.title_rule_style} color={t.title_rule_color} selection={ctx.selection} />
    </>
  );
}
