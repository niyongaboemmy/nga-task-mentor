/**
 * Who still has no mark on one piece of work (a quiz, an assignment): a
 * count out of the class, a progress bar and the names, each with one button
 * to record or grade. Students who get no report card this term are not in
 * the class the server sends, so they are never listed here.
 */
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Search } from "lucide-react";

export interface MissingMarkItem {
  key: string;
  name: string;
  /** Second line: an e-mail or a registration number. */
  detail?: string | null;
  /** Why there is no mark, e.g. "No work handed in" or "Handed in, not graded". */
  reason?: string | null;
}

export default function MissingMarksPanel({
  items,
  total,
  loading = false,
  failed = false,
  actionLabel,
  onAction,
  canAct = true,
  className = "",
}: {
  items: MissingMarkItem[];
  /** Students expected to have a mark; null when the class could not be read. */
  total: number | null;
  loading?: boolean;
  failed?: boolean;
  actionLabel: string;
  onAction: (item: MissingMarkItem) => void;
  canAct?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => `${i.name} ${i.detail ?? ""}`.toLowerCase().includes(q)) : items;
  }, [items, query]);

  if (loading) {
    return (
      <div className={`rounded-2xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-gray-900 ${className}`} aria-busy="true" data-testid="missing-marks-skeleton">
        <div className="h-5 w-44 animate-pulse rounded-full bg-gray-200 dark:bg-white/10" />
        <div className="mt-3 h-2 w-full animate-pulse rounded-full bg-gray-200 dark:bg-white/10" />
        <div className="mt-3 flex flex-wrap gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-10 w-40 animate-pulse rounded-full bg-gray-200 dark:bg-white/10" />
          ))}
        </div>
      </div>
    );
  }
  if (failed || total == null) {
    return (
      <div className={`flex items-center gap-2 rounded-2xl border border-dashed border-gray-300 p-4 text-sm text-gray-600 dark:border-white/15 dark:text-gray-400 ${className}`} data-testid="missing-marks-unavailable">
        <AlertTriangle className="h-4 w-4 flex-none text-orange-500" aria-hidden />
        The class list could not be read, so missing marks can't be shown right now.
      </div>
    );
  }

  const missing = items.length;
  const done = Math.max(0, total - missing);
  const rate = total > 0 ? Math.round((done / total) * 100) : 100;

  if (missing === 0) {
    return (
      <div className={`flex items-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm font-medium text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100 ${className}`} data-testid="missing-marks-none">
        <CheckCircle2 className="h-4 w-4 flex-none text-blue-600 dark:text-blue-300" aria-hidden />
        Every student has a mark{total > 0 ? ` (${total} of ${total})` : ""}.
      </div>
    );
  }

  return (
    <section className={`rounded-2xl border border-orange-200 bg-orange-50/60 p-4 dark:border-orange-500/30 dark:bg-orange-500/[0.06] ${className}`} data-testid="missing-marks" aria-label="Students with no mark">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 rounded-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" data-testid="missing-marks-toggle">
          <AlertTriangle className="h-4 w-4 flex-none text-orange-600 dark:text-orange-300" aria-hidden />
          <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            <span className="tabular-nums" data-testid="missing-marks-count">{missing}</span> {missing === 1 ? "student has" : "students have"} no mark
          </span>
          <span className="text-xs tabular-nums text-gray-600 dark:text-gray-400">
            {done} of {total} marked
          </span>
          <ChevronDown className={`ml-auto h-4 w-4 flex-none text-gray-500 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </div>
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-orange-100 dark:bg-white/10" role="progressbar" aria-valuenow={rate} aria-valuemin={0} aria-valuemax={100} aria-label="Students marked">
        <div className="h-full rounded-full bg-blue-600 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${rate}%` }} />
      </div>
      {open ? (
        <>
          {items.length > 8 ? (
            <label className="relative mt-3 block">
              <span className="sr-only">Search students with no mark</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" aria-hidden />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a student" className="w-full rounded-full border border-gray-200 bg-white py-2 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-white/10 dark:bg-gray-900 dark:text-gray-100" />
            </label>
          ) : null}
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((i) => (
              <li key={i.key} className="flex min-w-0 items-center gap-2 rounded-2xl border border-gray-200 bg-white p-2.5 dark:border-white/10 dark:bg-gray-900" data-testid={`missing-mark-${i.key}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100" title={i.name}>
                    {i.name}
                  </span>
                  <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{i.reason ?? i.detail ?? "No mark yet"}</span>
                </span>
                {canAct ? (
                  <button type="button" onClick={() => onAction(i)} className="flex-none rounded-full bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900" data-testid={`missing-mark-act-${i.key}`}>
                    {actionLabel}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {shown.length === 0 ? <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">No student matches.</p> : null}
        </>
      ) : null}
    </section>
  );
}
