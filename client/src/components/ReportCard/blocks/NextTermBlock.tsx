import type { BlockRendererProps } from "./types";
import { CARD_STRINGS as S } from "./strings";

function display(v: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
  const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** The first day of next term (from the report cycle). */
export default function NextTermBlock({ ctx }: BlockRendererProps) {
  const v = ctx.extras.nextTermBegins;
  return (
    <div className="nxt">
      <b>{S.nextTerm.label}:</b> {v ? display(v) : ctx.editing ? <span className="note">{S.nextTerm.notSet}</span> : "...................."}
    </div>
  );
}
