import { useState } from "react";
import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import type { LearnerRow } from "../api/types";
import { canEdit, type GridColumn } from "../model/columns";
import { displayValue, MISSING_STATES } from "../model/values";
import { useEntry } from "../state/context";
import { useMotionSafe } from "../../reportCardStudio/ui/motion";
import { DE_STRINGS as T } from "../strings";
import { Pill } from "../ui/Overlay";
import { CompletenessRing } from "./Completeness";
import EmptyNote from "./EmptyNote";
import FieldInput from "./FieldInput";
import RequirementTip from "./RequirementTip";

const SWIPE_PX = 80;

/**
 * Phone-friendly entry (plan 11.2 item 4, ≤ 860 px): one learner at a time
 * with large inputs, swipe or Previous / Next. For teachers entering conduct
 * and comments on a phone.
 */
export default function PhoneEntry({ rows, cols, onOpenDrawer }: { rows: LearnerRow[]; cols: GridColumn[]; onOpenDrawer: (cardId: number, colId: string) => void }) {
  const entry = useEntry();
  const m = useMotionSafe();
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState(1);
  const i = Math.min(idx, Math.max(0, rows.length - 1));
  const row = rows[i];
  if (!row) return <EmptyNote title={T.grid.none} hint={T.grid.noneHint} />;

  const go = (d: 1 | -1) => {
    const next = i + d;
    if (next < 0 || next >= rows.length) return;
    void entry.flush(row.report_card_id);
    setDir(d);
    setIdx(next);
  };
  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x < -SWIPE_PX) go(1);
    else if (info.offset.x > SWIPE_PX) go(-1);
  };
  const editable = cols.filter((c) => row.cells[c.id] && canEdit(row, c));
  const readOnly = cols.filter((c) => row.cells[c.id] && !canEdit(row, c));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 pb-2">
        <CompletenessRing complete={row.complete} required={row.required} size={32} label={false} severity={entry.matrix?.cycle.severity} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-text-primary-light dark:text-text-primary-dark">{row.name ?? `#${row.report_card_id}`}</p>
          <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            {T.phone.of(i + 1, rows.length)} · {T.completeness.ring(row.complete, row.required)}
          </p>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={row.report_card_id}
            drag={m.reduce ? false : "x"}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.25}
            onDragEnd={onDragEnd}
            initial={{ opacity: 0, x: m.px(40 * dir) }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: m.px(-40 * dir) }}
            transition={m.t(0.18)}
            aria-roledescription={T.phone.swipe}
            className="h-full space-y-4 overflow-y-auto overscroll-contain rounded-3xl border border-gray-200 bg-white p-4 dark:border-panel-line dark:bg-panel-dark"
          >
            {editable.map((c) => {
              const cell = row.cells[c.id]!;
              const missing = cell.required && MISSING_STATES.has(cell.state);
              return (
                <div key={c.id}>
                  <label htmlFor={`de-ph-${c.id}`} className="mb-1 flex items-center gap-1.5 text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    {missing ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{T.states.missing}</span> : null}
                    <RequirementTip requirement={c.requirement} title={c.label} />
                    {c.editor === "longtext" ? (
                      <button type="button" onClick={() => onOpenDrawer(row.report_card_id, c.id)} aria-label={T.grid.open} className="grid h-8 w-8 place-items-center rounded-full text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5">
                        <Maximize2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </label>
                  <FieldInput id={`de-ph-${c.id}`} col={c} cell={cell} large rows={4} onValue={(v) => entry.setValue(row.report_card_id, c.id, v)} />
                </div>
              );
            })}
            {readOnly.length ? (
              <dl className="space-y-1.5 border-t border-gray-100 pt-3 text-sm dark:border-white/5">
                {readOnly.map((c) => (
                  <div key={c.id} className="flex justify-between gap-3">
                    <dt className="text-text-secondary-light dark:text-text-secondary-dark">{c.label}</dt>
                    <dd className="text-right text-text-primary-light dark:text-text-primary-dark">{displayValue(c, row.cells[c.id]) || T.states[row.cells[c.id]?.state ?? "optional"]}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="flex gap-2 pt-3">
        <Pill onClick={() => go(-1)} disabled={i === 0} className="flex-1 py-3 text-base">
          <ChevronLeft className="h-5 w-5" /> {T.phone.prev}
        </Pill>
        <Pill variant="primary" onClick={() => go(1)} disabled={i >= rows.length - 1} className="flex-1 py-3 text-base">
          {T.phone.next} <ChevronRight className="h-5 w-5" />
        </Pill>
      </div>
    </div>
  );
}
