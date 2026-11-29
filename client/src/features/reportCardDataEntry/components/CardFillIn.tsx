import { useEffect, useMemo, useState } from "react";
import { dataEntryApi } from "../api/dataEntryApi";
import type { ReportCardDocument } from "../../../services/reportCardApi";
import { studioPayloadOf } from "../../../components/ReportCard/studioPayload";
import { Skeleton } from "../../../components/ui/Skeleton";
import { useDelayedFlag } from "../../reportCardStudio/hooks/useDelayedFlag";
import RealCardFillIn from "./RealCardFillIn";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import type { LearnerRow } from "../api/types";
import { canEdit, type GridColumn } from "../model/columns";
import { displayValue, isEmpty, MISSING_STATES } from "../model/values";
import { useEntry } from "../state/context";
import { useMotionSafe } from "../../reportCardStudio/ui/motion";
import { DE_STRINGS as T } from "../strings";
import { Pill } from "../ui/Overlay";
import { CompletenessRing } from "./Completeness";
import EmptyNote from "./EmptyNote";
import FieldInput from "./FieldInput";

type Section = "results" | "summary" | "comments" | "decision" | "synced";

const sectionOf = (c: GridColumn): Section =>
  c.requirement.kind === "subject_comment"
    ? "results"
    : c.requirement.kind === "class_teacher_comment" || c.requirement.kind === "head_teacher_comment"
      ? "comments"
      : c.requirement.kind === "decision"
        ? "decision"
        : c.group === "synced"
          ? "synced"
          : "summary";
const ORDER: Section[] = ["results", "summary", "comments", "decision", "synced"];

const isMissing = (row: LearnerRow, col: GridColumn) => {
  const c = row.cells[col.id];
  return !!c && c.required && MISSING_STATES.has(c.state);
};

/**
 * Fill-in on the card (plan 11.2 item 3): the learner's card on light paper,
 * every missing required item as an amber dashed "Add" box. Clicking opens
 * the small editor right there (same validation and autosave); saving moves
 * to the next missing item on this card ("Next missing →").
 *
 * "Real card" (the default when the class uses a published template) draws
 * the learner's actual card with the amber boxes on the blocks that need
 * them; "Simple view" is the plain list of slots (and the fallback).
 */
export default function CardFillIn({
  rows,
  cardId,
  onCardChange,
  onOpenDrawer,
}: {
  rows: LearnerRow[];
  cardId: number | null;
  onCardChange: (cardId: number) => void;
  onOpenDrawer: (cardId: number, colId: string) => void;
}) {
  const entry = useEntry();
  const m = useMotionSafe();
  const idx = Math.max(0, rows.findIndex((r) => r.report_card_id === cardId));
  const row = rows[idx];
  const [editing, setEditing] = useState<string | null>(null);
  const [dir, setDir] = useState(1);

  const cols = useMemo(() => {
    const list = entry.columns.filter((c) => row?.cells[c.id] && c.requirement.kind !== "marks" && c.requirement.kind !== "registration");
    return ORDER.flatMap((s) => list.filter((c) => sectionOf(c) === s));
  }, [entry.columns, row]);

  useEffect(() => setEditing(null), [cardId]);

  // The real card: refetched when the learner changes or an item is completed.
  const [view, setView] = useState<"real" | "simple">("real");
  const [real, setReal] = useState<{ cardId: number; doc: ReportCardDocument | null; error: boolean } | null>(null);
  const realKey = row ? `${row.report_card_id}:${row.complete}` : "";
  useEffect(() => {
    if (view !== "real" || !row || entry.cycleId == null) return;
    let live = true;
    const t = setTimeout(() => {
      dataEntryApi
        .cardDocument(entry.cycleId!, row.report_card_id)
        .then((doc) => live && setReal({ cardId: row.report_card_id, doc, error: false }))
        .catch(() => live && setReal({ cardId: row.report_card_id, doc: null, error: true }));
    }, real?.cardId === row.report_card_id ? 600 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, realKey, entry.cycleId]);
  const realLoading = view === "real" && !!row && real?.cardId !== row.report_card_id;
  const realSkeleton = useDelayedFlag(realLoading);
  const payload = real?.doc && real.cardId === row?.report_card_id ? studioPayloadOf(real.doc) : null;

  if (!row) return <EmptyNote title={T.grid.none} hint={T.grid.noneHint} />;

  const missing = cols.filter((c) => isMissing(row, c) && canEdit(row, c));
  const nextMissing = (after: string | null) => {
    const start = after ? cols.findIndex((c) => c.id === after) : -1;
    for (let i = 1; i <= cols.length; i++) {
      const c = cols[(start + i) % cols.length];
      if (c && c.id !== after && isMissing(row, c) && canEdit(row, c)) return c.id;
    }
    return null;
  };
  const step = (d: 1 | -1) => {
    const next = rows[idx + d];
    if (!next) return;
    void entry.flush(row.report_card_id);
    setDir(d);
    onCardChange(next.report_card_id);
  };
  const saveAndNext = (colId: string) => {
    void entry.flush(row.report_card_id);
    setEditing(nextMissing(colId));
  };

  const slot = (col: GridColumn) => {
    const cell = row.cells[col.id]!;
    const editable = canEdit(row, col);
    const text = displayValue(col, cell);
    const open = editing === col.id;
    if (open && editable) {
      return (
        <div className="rounded-xl border border-blue-500 bg-white p-2 [color-scheme:light]">
          <FieldInput
            col={col}
            cell={cell}
            autoFocus
            rows={3}
            onValue={(v) => entry.setValue(row.report_card_id, col.id, v)}
            onSubmit={() => saveAndNext(col.id)}
            onCancel={() => setEditing(null)}
          />
          <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
            {col.editor === "longtext" ? (
              <Pill variant="ghost" onClick={() => onOpenDrawer(row.report_card_id, col.id)}>
                {T.grid.open}
              </Pill>
            ) : null}
            <Pill
              variant="secondary"
              onClick={() => {
                void entry.flush(row.report_card_id);
                setEditing(null);
              }}
            >
              {T.fillIn.save}
            </Pill>
            <Pill variant="primary" onClick={() => saveAndNext(col.id)}>
              {T.fillIn.nextMissing}
            </Pill>
          </div>
        </div>
      );
    }
    if (isMissing(row, col) && cell.state !== "draft" && isEmpty(cell.value)) {
      return editable ? (
        <button
          type="button"
          onClick={() => setEditing(col.id)}
          className="w-full rounded-full border-2 border-dashed border-amber-400 bg-amber-50/60 px-3 py-1.5 text-left text-[12px] font-semibold text-amber-800 hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          + {T.fillIn.add(col.requirement.kind === "subject_comment" ? T.fillIn.comment : col.requirement.label)}
        </button>
      ) : (
        <span className="text-[12px] font-medium text-amber-700">{T.states.missing}</span>
      );
    }
    const face =
      cell.state === "waived" ? (
        <span className="italic text-gray-500">–</span>
      ) : cell.state === "draft" ? (
        <span className="rounded border border-dashed border-blue-400 px-1">
          <Sparkles className="mr-1 inline h-3 w-3 text-blue-600" />
          {text}
        </span>
      ) : (
        <span className={isEmpty(cell.value) && col.group !== "synced" ? "text-gray-400" : ""}>{text || "—"}</span>
      );
    return editable ? (
      <button type="button" onClick={() => setEditing(col.id)} className="w-full rounded-md px-1 text-left hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
        {face}
      </button>
    ) : (
      face
    );
  };

  const results = cols.filter((c) => sectionOf(c) === "results");
  const rest = cols.filter((c) => sectionOf(c) !== "results");

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Pill variant="ghost" onClick={() => step(-1)} disabled={idx === 0} aria-label={T.phone.prev}>
          <ChevronLeft className="h-4 w-4" />
        </Pill>
        <span className="text-sm text-text-secondary-light dark:text-text-secondary-dark">{T.fillIn.learnerOf(idx + 1, rows.length)}</span>
        <Pill variant="ghost" onClick={() => step(1)} disabled={idx >= rows.length - 1} aria-label={T.phone.next}>
          <ChevronRight className="h-4 w-4" />
        </Pill>
        <CompletenessRing complete={row.complete} required={row.required} severity={entry.matrix?.cycle.severity} />
        <div role="group" aria-label={T.fillIn.viewLabel} className="inline-flex rounded-full border border-gray-200 p-0.5 text-xs dark:border-panel-line">
          {(["real", "simple"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`rounded-full px-3 py-1 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                view === v ? "bg-blue-600 text-white" : "text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5"
              }`}
            >
              {v === "real" ? T.fillIn.realCard : T.fillIn.simpleCard}
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-text-secondary-light dark:text-text-secondary-dark">{T.fillIn.subtitle}</span>
        {missing.length ? (
          <Pill variant="primary" onClick={() => setEditing(nextMissing(editing))}>
            {T.fillIn.nextMissing}
          </Pill>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-3xl bg-gray-100 p-4 dark:bg-black/40">
        {view === "real" && realLoading ? (
          <div className="mx-auto max-w-[794px]" aria-busy="true" aria-label={T.fillIn.loadingCard}>
            {realSkeleton ? <Skeleton className="h-[900px] w-full rounded-md" /> : <div className="h-[900px]" />}
          </div>
        ) : view === "real" && payload && real?.doc ? (
          <RealCardFillIn
            doc={real.doc}
            payload={payload}
            cols={cols.filter((c) => editing === c.id || (isMissing(row, c) && canEdit(row, c)))}
            slot={slot}
          />
        ) : (
        <>
        {view === "real" && real && real.cardId === row.report_card_id ? (
          <p className="mx-auto mb-3 max-w-[760px] rounded-2xl border border-gray-200 bg-white px-3 py-2 text-xs text-text-secondary-light dark:border-panel-line dark:bg-panel-dark dark:text-text-secondary-dark">
            {real.error ? T.fillIn.cardFailed : T.fillIn.noStudioCard}
          </p>
        ) : null}
        <AnimatePresence mode="wait" initial={false}>
          <motion.article
            key={row.report_card_id}
            initial={{ opacity: 0, x: m.px(12 * dir) }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: m.px(-12 * dir) }}
            transition={m.t(0.18)}
            aria-label={T.fillIn.title}
            className="relative mx-auto max-w-[760px] rounded-md border border-gray-300 bg-white p-6 font-serif text-[13px] text-gray-900 [color-scheme:light]"
          >
            <span aria-hidden="true" className="pointer-events-none absolute right-6 top-5 rotate-6 text-[11px] font-bold tracking-[0.3em] text-gray-300">
              {T.fillIn.provisional}
            </span>
            <header className="border-b-2 border-gray-800 pb-2 text-center">
              <p className="text-[11px] uppercase tracking-widest text-gray-500">
                {entry.matrix?.cycle.term} · {entry.matrix?.cycle.academic_year}
              </p>
              <p className="text-lg font-bold">{entry.matrix?.cycle.class_name}</p>
            </header>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1">
              <div className="flex gap-2">
                <dt className="text-gray-500">{T.learner}</dt>
                <dd className="font-semibold">{row.name ?? `#${row.report_card_id}`}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-gray-500">{T.fillIn.registration}</dt>
                <dd>{row.registration_number ?? "—"}</dd>
              </div>
            </dl>

            {results.length ? (
              <table className="mt-4 w-full border-collapse text-[12px]">
                <caption className="mb-1 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">{T.fillIn.results}</caption>
                <thead>
                  <tr className="bg-gray-100">
                    <th className="w-[34%] border border-gray-300 px-2 py-1 text-left">{T.fillIn.subject}</th>
                    <th className="border border-gray-300 px-2 py-1 text-left">{T.fillIn.comment}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((c) => (
                    <tr key={c.id}>
                      <td className="border border-gray-300 px-2 py-1 align-top">{c.subjectName}</td>
                      <td className="border border-gray-300 px-2 py-1 align-top">{slot(c)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}

            <dl className="mt-4 space-y-2">
              {rest.map((c) => (
                <div key={c.id} className="grid grid-cols-[34%_1fr] gap-2 border-b border-dotted border-gray-300 pb-1.5">
                  <dt className="text-gray-600">{c.requirement.label}</dt>
                  <dd>{slot(c)}</dd>
                </div>
              ))}
            </dl>

            {!missing.length ? <p className="mt-4 text-center font-sans text-xs font-medium text-blue-700">{T.fillIn.allDone}</p> : null}
          </motion.article>
        </AnimatePresence>
        </>
        )}
      </div>
    </div>
  );
}
