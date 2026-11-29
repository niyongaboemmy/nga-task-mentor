import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { BlockType } from "../../../vendor/report-card-engine";
import type { ReportCardDocument } from "../../../services/reportCardApi";
import StudioDocumentView from "../../../components/ReportCard/StudioDocumentView";
import type { StudioPayload } from "../../../components/ReportCard/studioPayload";
import type { GridColumn } from "../model/columns";
import { blockFor } from "../model/blockFor";
import { DE_STRINGS as T } from "../strings";

interface Anchor {
  type: BlockType;
  top: number;
  left: number;
  width: number;
}

/**
 * The learner's real card (the published template, drawn by the Studio
 * renderer) with the Problems overlay extended: every block that still
 * needs something gets a stack of amber "Add" boxes at its top-right corner,
 * which open the same editor as the simple view. Items whose block the card
 * does not print are listed above the card.
 */
export default function RealCardFillIn({
  doc,
  payload,
  cols,
  slot,
}: {
  doc: ReportCardDocument;
  payload: StudioPayload;
  /** Columns that still need input on this card (missing, editable). */
  cols: GridColumn[];
  slot: (col: GridColumn) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const types = [...new Set(cols.map(blockFor).filter((t): t is BlockType => !!t))];
  const typesKey = types.join(",");

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const base = el.getBoundingClientRect();
        const next: Anchor[] = [];
        for (const type of typesKey ? (typesKey.split(",") as BlockType[]) : []) {
          const node = el.querySelector<HTMLElement>(`[data-block-type="${type}"]`);
          if (!node) continue;
          const r = node.getBoundingClientRect();
          next.push({ type, top: r.top - base.top + el.scrollTop, left: r.left - base.left + el.scrollLeft, width: r.width });
        }
        setAnchors(next);
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const card = el.firstElementChild;
    if (card) ro.observe(card);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [typesKey, doc]);

  const placed = new Set(anchors.map((a) => a.type));
  const loose = cols.filter((c) => {
    const t = blockFor(c);
    return !t || !placed.has(t);
  });

  return (
    <div className="grid gap-3">
      {loose.length ? <div className="mx-auto grid w-full max-w-[794px] gap-1.5 rounded-2xl bg-white p-3 [color-scheme:light]">{loose.map((c) => <div key={c.id}>{slot(c)}</div>)}</div> : null}
      <div ref={box} className="relative mx-auto w-full max-w-[860px]">
        <StudioDocumentView doc={doc} payload={payload} layout="paper" />
        {anchors.map((a) => {
          const here = cols.filter((c) => blockFor(c) === a.type);
          if (!here.length) return null;
          return (
            <div
              key={a.type}
              role="group"
              aria-label={T.fillIn.missingHere(here.length)}
              className="absolute z-10 grid max-h-[60vh] w-[min(300px,90%)] gap-1.5 overflow-y-auto rounded-2xl border border-amber-300 bg-white/95 p-2 [color-scheme:light]"
              style={{ top: a.top + 4, left: Math.max(4, a.left + a.width - 304) }}
            >
              <span className="px-1 text-[11px] font-semibold text-amber-800">{T.fillIn.missingHere(here.length)}</span>
              {here.map((c) => (
                <div key={c.id} className="grid gap-0.5">
                  {c.subjectName ? <span className="px-1 text-[11px] text-gray-600">{c.subjectName}</span> : null}
                  {slot(c)}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
