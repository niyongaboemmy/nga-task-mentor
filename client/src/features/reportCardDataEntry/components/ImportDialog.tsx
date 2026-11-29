import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { Skeleton } from "../../../components/ui/Skeleton";
import { useDelayedFlag } from "../../reportCardStudio/hooks/useDelayedFlag";
import { toStudioError } from "../../reportCardStudio/api/errors";
import { dataEntryApi } from "../api/dataEntryApi";
import type { ImportResult } from "../api/types";
import { EntryDialog, Pill } from "../ui/Overlay";
import { feedback } from "../ui/feedback";
import { DE_STRINGS as T } from "../strings";

const MAX_BYTES = 5 * 1024 * 1024;
const XLSX = /\.xlsx$/i;

const show = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : typeof v === "boolean" ? (v ? T.grid.yes : T.grid.no) : String(v));

/**
 * Excel round trip, upload side (plan 11.2): choose the filled template,
 * see a dry run (rows matched by registration then name, changes, errors
 * per cell), then commit. Undo puts back the values from before.
 */
export default function ImportDialog({
  open,
  cycleId,
  labelOf,
  onClose,
  onCommitted,
  undoImport,
}: {
  open: boolean;
  cycleId: number;
  labelOf: (key: string, subjectId: number | null) => string;
  onClose: () => void;
  onCommitted: () => Promise<void>;
  undoImport: (rows: ImportResult["rows"]) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [dry, setDry] = useState<ImportResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const skeleton = useDelayedFlag(checking);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setDry(null);
      setError(null);
    }
  }, [open]);

  const check = async (f: File) => {
    setError(null);
    setDry(null);
    if (!XLSX.test(f.name)) return setError(T.excel.wrongType);
    if (f.size > MAX_BYTES) return setError(T.excel.tooBig);
    setFile(f);
    setChecking(true);
    try {
      setDry(await dataEntryApi.importInputs(cycleId, f, true));
    } catch (e) {
      const err = toStudioError(e);
      setError(err.message);
      feedback.error(err.message, { id: "de-import" });
    } finally {
      setChecking(false);
    }
  };

  const commit = async () => {
    if (!file || !dry) return;
    setSaving(true);
    try {
      const res = await dataEntryApi.importInputs(cycleId, file, false);
      const saved = res.counts.saved ?? res.counts.changes;
      const failed = res.counts.failed ?? 0;
      await onCommitted();
      const before = dry.rows;
      if (failed) feedback.warn(T.excel.partial(saved, failed));
      else feedback.success(T.excel.saved(saved), { undo: () => void undoImport(before) });
      onClose();
    } catch (e) {
      const err = toStudioError(e);
      setError(err.message);
      feedback.error(err.message, { id: "de-import", actionLabel: T.errors.retry, onAction: () => void commit() });
    } finally {
      setSaving(false);
    }
  };

  const listed = (dry?.rows ?? []).filter((r) => r.changes.length || r.errors.length || !r.matched_by);

  return (
    <EntryDialog
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={T.excel.title}
      subtitle={T.excel.subtitle}
      size="xl"
      busy={checking || saving}
      footer={
        <>
          {dry ? (
            <span className="mr-auto text-xs text-text-secondary-light dark:text-text-secondary-dark">{T.excel.counts(dry.counts.rows, dry.counts.matched, dry.counts.changes, dry.counts.errors)}</span>
          ) : null}
          {dry ? (
            <Pill onClick={() => input.current?.click()} disabled={saving}>
              {T.excel.another}
            </Pill>
          ) : null}
          <Pill onClick={onClose} disabled={saving}>
            {T.excel.cancel}
          </Pill>
          <Pill variant="primary" onClick={() => void commit()} disabled={!dry || !dry.counts.changes} busy={saving}>
            {T.excel.commit(dry?.counts.changes ?? 0)}
          </Pill>
        </>
      }
    >
      <input
        ref={input}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void check(f);
        }}
      />
      {!dry && !checking ? (
        <button
          type="button"
          data-autofocus
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void check(f);
          }}
          className={`flex w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed px-6 py-10 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            dragOver ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10" : "border-gray-300 hover:border-blue-400 dark:border-white/15"
          }`}
        >
          <FileSpreadsheet className="h-8 w-8 text-blue-600 dark:text-blue-400" />
          <span className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">
            <Upload className="mr-1 inline h-4 w-4" /> {T.excel.choose}
          </span>
          <span className="text-xs text-text-secondary-light dark:text-text-secondary-dark">{T.excel.drop}</span>
        </button>
      ) : null}
      {error ? <p className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</p> : null}
      {checking ? (
        <div aria-busy="true" className="space-y-2">
          <span className="sr-only" aria-live="polite">
            {T.excel.checking}
          </span>
          {skeleton
            ? Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="h-5 w-10" />
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-5 flex-1" />
                </div>
              ))
            : null}
        </div>
      ) : null}
      {dry ? (
        listed.length === 0 ? (
          <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">{T.excel.noChanges}</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-text-secondary-light dark:text-text-secondary-dark">{T.excel.onlyErrors}</p>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-text-secondary-light dark:text-text-secondary-dark">
                <tr>
                  <th className="py-1 pr-2 font-medium">{T.excel.row}</th>
                  <th className="py-1 pr-2 font-medium">{T.excel.learner}</th>
                  <th className="py-1 pr-2 font-medium">{T.excel.changes}</th>
                  <th className="py-1 font-medium">{T.excel.errors}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 align-top dark:divide-white/5">
                {listed.map((r) => (
                  <tr key={r.row}>
                    <td className="py-1.5 pr-2 tabular-nums text-text-secondary-light dark:text-text-secondary-dark">{r.row}</td>
                    <td className="py-1.5 pr-2">
                      <span className="block text-text-primary-light dark:text-text-primary-dark">{r.name ?? "—"}</span>
                      <span className={`text-[11px] ${r.matched_by ? "text-text-secondary-light dark:text-text-secondary-dark" : "font-semibold text-red-600 dark:text-red-400"}`}>
                        {r.matched_by ? T.excel.matchedBy[r.matched_by] : T.excel.unmatched}
                      </span>
                    </td>
                    <td className="py-1.5 pr-2">
                      {r.changes.length ? (
                        <ul className="space-y-0.5 text-xs">
                          {r.changes.map((c, i) => (
                            <li key={i} className="text-text-primary-light dark:text-text-primary-dark">
                              <span className="text-text-secondary-light dark:text-text-secondary-dark">{labelOf(c.key, c.subject_id)}:</span>{" "}
                              <span className="line-through decoration-gray-300 opacity-70 dark:decoration-white/20">{show(c.from)}</span> → <span className="font-medium">{show(c.to)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs text-text-secondary-light dark:text-text-secondary-dark">{T.excel.noChanges}</span>
                      )}
                    </td>
                    <td className="py-1.5 text-xs text-red-700 dark:text-red-300">
                      {r.errors.map((e, i) => (
                        <span key={i} className="block">
                          {labelOf(e.key, null)}: {e.message}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )
      ) : null}
    </EntryDialog>
  );
}
