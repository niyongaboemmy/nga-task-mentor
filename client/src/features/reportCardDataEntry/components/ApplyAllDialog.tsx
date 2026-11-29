import { useEffect, useMemo, useState } from "react";
import type { LearnerRow } from "../api/types";
import { canEdit, type GridColumn } from "../model/columns";
import { checkValue, isEmpty, parseInput, sameValue } from "../model/values";
import { EntryDialog, Pill } from "../ui/Overlay";
import { DE_STRINGS as T } from "../strings";

/** "Apply to all" for a column (dates, the same decision, ...), undoable (plan 11.2). */
export default function ApplyAllDialog({
  col,
  rows,
  onApply,
  onClose,
}: {
  col: GridColumn | null;
  rows: LearnerRow[];
  onApply: (edits: Array<{ cardId: number; colId: string; value: unknown }>) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setText("");
    setOverwrite(false);
  }, [col]);
  const parsed = col ? parseInput(col, text) : null;
  const error = !col || !parsed ? null : parsed.ok ? checkValue(col, parsed.value) : parsed.error;
  const edits = useMemo(() => {
    if (!col || !parsed?.ok || error || isEmpty(parsed.value)) return [];
    return rows
      .filter((r) => canEdit(r, col) && (overwrite || isEmpty(r.cells[col.id]?.value)) && !sameValue(r.cells[col.id]?.value, parsed.value))
      .map((r) => ({ cardId: r.report_card_id, colId: col.id, value: parsed.value }));
  }, [col, rows, parsed, error, overwrite]);

  const input = !col ? null : col.editor === "select" ? (
    <select data-autofocus value={text} onChange={(e) => setText(e.target.value)} aria-label={col.label} className="w-full rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark">
      <option value="">—</option>
      {(col.requirement.validation.options ?? []).map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  ) : col.editor === "boolean" ? (
    <select data-autofocus value={text} onChange={(e) => setText(e.target.value)} aria-label={col.label} className="w-full rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark">
      <option value="">—</option>
      <option value="yes">{T.grid.yes}</option>
      <option value="no">{T.grid.no}</option>
    </select>
  ) : (
    <input
      data-autofocus
      type={col.editor === "date" ? "date" : "text"}
      inputMode={col.editor === "number" ? "decimal" : undefined}
      value={text}
      onChange={(e) => setText(e.target.value)}
      aria-label={col.label}
      aria-invalid={!!error}
      className={`w-full rounded-2xl border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 dark:bg-panel-raised dark:text-text-primary-dark ${error ? "border-red-400 focus:ring-red-500/30" : "border-gray-200 focus:ring-blue-500/20 dark:border-panel-line"}`}
    />
  );

  return (
    <EntryDialog
      open={!!col}
      onClose={busy ? () => undefined : onClose}
      title={col ? T.applyAll.title(col.label) : ""}
      subtitle={T.applyAll.subtitle(edits.length)}
      size="sm"
      busy={busy}
      footer={
        <>
          <Pill onClick={onClose} disabled={busy}>
            {T.applyAll.cancel}
          </Pill>
          <Pill
            variant="primary"
            disabled={!edits.length}
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onApply(edits);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            {T.applyAll.apply(edits.length)}
          </Pill>
        </>
      }
    >
      {input}
      {error && text ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p> : null}
      <label className="mt-3 flex items-center gap-2 text-sm text-text-primary-light dark:text-text-primary-dark">
        <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} className="h-4 w-4 rounded border-gray-300 text-blue-600" />
        {T.applyAll.overwrite}
      </label>
    </EntryDialog>
  );
}
