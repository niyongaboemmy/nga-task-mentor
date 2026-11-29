import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Maximize2, Sparkles, Trash2 } from "lucide-react";
import type { LearnerRow } from "../api/types";
import { canEdit, type GridColumn } from "../model/columns";
import { isEmpty, MISSING_STATES } from "../model/values";
import { useEntry } from "../state/context";
import { DE_STRINGS as T } from "../strings";
import { Pill } from "../ui/Overlay";
import { feedback } from "../ui/feedback";
import { CompletenessRing } from "./Completeness";
import EmptyNote from "./EmptyNote";
import FieldInput from "./FieldInput";

const written = (r: LearnerRow, col: GridColumn) => {
  const c = r.cells[col.id];
  return !!c && !isEmpty(c.value) && !MISSING_STATES.has(c.state);
};

/**
 * "My comments" for subject teachers (plan 11.2): one list per subject they
 * can write for, a progress ring, J / K to the next / previous missing
 * comment (when the cursor is not in a text box; Alt+J / Alt+K anywhere).
 */
export default function MyCommentsView({
  rows,
  aiAllowed,
  onOpenDrawer,
  onAiDraft,
  subjectColId,
  hideSubjects = false,
  keyboard = true,
  title,
}: {
  rows: LearnerRow[];
  aiAllowed: boolean;
  onOpenDrawer: (cardId: number, colId: string) => void;
  onAiDraft: (targets: Array<{ cardId: number; colId: string }>) => void;
  /** Show this subject's column (the cross-class "My comments" page picks it). */
  subjectColId?: string;
  /** Leave out the subject list (the page shows its own, across classes). */
  hideSubjects?: boolean;
  /** J / K shortcuts (only one list on a page should own them). */
  keyboard?: boolean;
  /** Heading instead of the subject name (e.g. the class). */
  title?: string;
}) {
  const entry = useEntry();
  const subjects = useMemo(() => entry.columns.filter((c) => c.requirement.kind === "subject_comment" && rows.some((r) => canEdit(r, c))), [entry.columns, rows]);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const col = subjects.find((s) => s.id === (subjectColId ?? subjectId)) ?? (subjectColId ? null : (subjects[0] ?? null));
  const list = useMemo(() => (col ? rows.filter((r) => r.cells[col.id]) : []), [rows, col]);
  const done = col ? list.filter((r) => written(r, col)).length : 0;
  const [focusIdx, setFocusIdx] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);

  const focusRow = useCallback((i: number) => {
    setFocusIdx(i);
    const el = listRef.current?.querySelector<HTMLElement>(`[data-mc="${i}"] textarea`);
    el?.focus();
    el?.closest("li")?.scrollIntoView({ block: "nearest" });
  }, []);

  const jump = useCallback(
    (dir: 1 | -1) => {
      if (!col || !list.length) return;
      for (let k = 1; k <= list.length; k++) {
        const i = (focusIdx + dir * k + list.length) % list.length;
        if (!written(list[i], col) && canEdit(list[i], col)) return focusRow(i);
      }
      feedback.info(T.myComments.allDone, { id: "de-mc-done" });
    },
    [col, list, focusIdx, focusRow],
  );

  useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest("textarea, input, select, [contenteditable]");
      const k = e.key.toLowerCase();
      if ((k === "j" || k === "k") && !e.metaKey && !e.ctrlKey && (e.altKey || !typing)) {
        e.preventDefault();
        jump(k === "j" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jump, keyboard]);

  if (!col) return <EmptyNote title={T.myComments.none} />;

  const empty = list.filter((r) => canEdit(r, col) && isEmpty(r.cells[col.id]?.value)).map((r) => ({ cardId: r.report_card_id, colId: col.id }));
  const drafts = list.filter((r) => canEdit(r, col) && r.cells[col.id]?.state === "draft");

  const approveAll = async () => {
    const out = await entry.setMany(drafts.map((r) => ({ cardId: r.report_card_id, colId: col.id, value: r.cells[col.id]?.value, approve: true })));
    if (out.errors.length) feedback.error(T.bulk.errors(out.errors.length), { detail: out.errors[0].message });
    else feedback.success(T.ai.approved(out.saved));
  };

  return (
    <div className={`grid h-full min-h-0 gap-3 ${hideSubjects ? "" : "lg:grid-cols-[240px_1fr]"}`}>
      {hideSubjects ? null : (
      <nav aria-label={T.myComments.title} className="min-h-0 overflow-y-auto overscroll-contain rounded-3xl border border-gray-200 bg-white p-2 dark:border-panel-line dark:bg-panel-dark">
        <ul className="flex gap-1 overflow-x-auto lg:flex-col">
          {subjects.map((s) => {
            const items = rows.filter((r) => r.cells[s.id]);
            const n = items.filter((r) => written(r, s)).length;
            const on = s.id === col.id;
            return (
              <li key={s.id} className="flex-none">
                <button
                  type="button"
                  aria-current={on || undefined}
                  onClick={() => {
                    setSubjectId(s.id);
                    setFocusIdx(0);
                  }}
                  className={`flex w-full items-center gap-2 rounded-full px-3 py-1.5 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    on ? "bg-blue-600 text-white" : "text-text-primary-light hover:bg-gray-100 dark:text-text-primary-dark dark:hover:bg-white/5"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{s.short}</span>
                  <span className={`text-[11px] tabular-nums ${on ? "text-white/80" : "text-text-secondary-light dark:text-text-secondary-dark"}`}>
                    {n}/{items.length}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      )}

      <section className="flex min-h-0 flex-col rounded-3xl border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark">
        <header className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-3 dark:border-panel-line">
          <CompletenessRing complete={done} required={list.length} size={36} label={false} severity={entry.matrix?.cycle.severity} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">{title ?? col.short}</p>
            <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
              {done === list.length ? T.myComments.allDone : T.myComments.progress(done, list.length)} · {T.myComments.subtitle}
            </p>
          </div>
          <Pill variant="ghost" onClick={() => jump(-1)} aria-label={T.myComments.prevMissing} title={`${T.myComments.prevMissing} (K)`}>
            <ChevronUp className="h-4 w-4" />
          </Pill>
          <Pill onClick={() => jump(1)} title={`${T.myComments.nextMissing} (J)`}>
            <ChevronDown className="h-4 w-4" /> {T.myComments.nextMissing}
          </Pill>
          {drafts.length ? (
            <Pill onClick={() => void approveAll()}>
              <Check className="h-4 w-4" /> {T.toolbar.aiApproveAll(drafts.length)}
            </Pill>
          ) : null}
          {aiAllowed && empty.length ? (
            <Pill onClick={() => onAiDraft(empty)}>
              <Sparkles className="h-4 w-4" /> {T.toolbar.aiDraftEmpty(empty.length)}
            </Pill>
          ) : null}
        </header>
        <ol ref={listRef} className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto overscroll-contain dark:divide-white/5">
          {list.map((r, i) => {
            const cell = r.cells[col.id]!;
            const ui = entry.cellUi[`${r.report_card_id}|${col.id}`];
            const draft = cell.state === "draft";
            return (
              <li key={r.report_card_id} data-mc={i} className={`px-4 py-3 ${i === focusIdx ? "bg-blue-50/60 dark:bg-blue-500/5" : ""}`} onFocus={() => setFocusIdx(i)}>
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary-light dark:text-text-primary-dark">{r.name ?? `#${r.report_card_id}`}</span>
                  {draft ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-blue-400 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                      <Sparkles className="h-3 w-3" /> {T.drawer.draftBadge}
                    </span>
                  ) : null}
                  {cell.state === "waived" ? <span className="text-[11px] italic text-text-secondary-light dark:text-text-secondary-dark">{T.states.waived}</span> : null}
                  <span className="text-[11px] text-text-secondary-light dark:text-text-secondary-dark" aria-live="polite">
                    {ui?.status === "saving" ? T.states.saving : ui?.status === "saved" ? T.states.saved : ui?.status === "drafting" ? T.states.drafting : ""}
                  </span>
                  {draft && cell.editable ? (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          const out = await entry.setMany([{ cardId: r.report_card_id, colId: col.id, value: cell.value, approve: true }]);
                          if (out.errors.length) feedback.error(out.errors[0].message);
                          else feedback.success(T.ai.approved(1));
                        }}
                        className="grid h-7 w-7 place-items-center rounded-full text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
                        aria-label={T.drawer.approve}
                        title={T.drawer.approve}
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const before = cell.value;
                          const out = await entry.setMany([{ cardId: r.report_card_id, colId: col.id, value: null }]);
                          if (out.errors.length) feedback.error(out.errors[0].message);
                          else feedback.success(T.ai.discarded, { undo: () => void entry.setMany([{ cardId: r.report_card_id, colId: col.id, value: before }], { record: false }) });
                        }}
                        className="grid h-7 w-7 place-items-center rounded-full text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                        aria-label={T.drawer.discard}
                        title={T.drawer.discard}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onOpenDrawer(r.report_card_id, col.id)}
                    className="grid h-7 w-7 place-items-center rounded-full text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5"
                    aria-label={T.grid.open}
                    title={T.grid.open}
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {ui?.status === "drafting" ? (
                  <span className="block h-[68px] animate-pulse rounded-2xl bg-blue-50 motion-reduce:animate-none dark:bg-blue-500/10" />
                ) : (
                  <FieldInput
                    col={col}
                    cell={cell}
                    rows={2}
                    onValue={(v) => entry.setValue(r.report_card_id, col.id, v)}
                    onSubmit={() => jump(1)}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
