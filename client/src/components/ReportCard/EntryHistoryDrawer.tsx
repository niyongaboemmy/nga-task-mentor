import { useEffect, useState } from "react";
import { AlertCircle, ArrowRight, Download, History, Pencil, RefreshCw, Sparkles } from "lucide-react";
import { Drawer } from "../ui/Drawer";
import { ReportCardApiService, type EntryEvent, type EntrySource } from "../../services/reportCardApi";
import { apiMessage } from "../../services/reportCardWorkflowApi";

/**
 * Who typed what on one student's card: every saved change to the comment,
 * the attendance days, the behaviour mark and the ratings, newest first, with
 * the person, the time, and whether it was typed, an AI draft or an import.
 */

const SOURCE: Record<EntrySource, { label: string; icon: typeof Pencil; cls: string }> = {
  teacher: { label: "Typed", icon: Pencil, cls: "border-slate-200 bg-slate-50 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-white/70" },
  ai_draft: { label: "AI draft", icon: Sparkles, cls: "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-400/30 dark:bg-orange-500/10 dark:text-orange-300" },
  import: { label: "Imported", icon: Download, cls: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/10 dark:text-blue-300" },
  sync: { label: "Synced", icon: RefreshCw, cls: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/10 dark:text-blue-300" },
};

// eslint-disable-next-line react-refresh/only-export-components
export function showValue(v: unknown): string {
  if (v == null || v === "") return "empty";
  if (typeof v === "object") {
    const pairs = Object.entries(v as Record<string, unknown>).filter(([, x]) => x != null && x !== "");
    return pairs.length ? pairs.map(([k, x]) => `${k}: ${String(x)}`).join(" · ") : "empty";
  }
  return String(v);
}

const when = (at: string) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

function SourceChip({ source }: { source: EntrySource }) {
  const s = SOURCE[source] ?? SOURCE.teacher;
  const Icon = s.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${s.cls}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {s.label}
    </span>
  );
}

export default function EntryHistoryDrawer({
  student,
  term,
  academicYear,
  onClose,
}: {
  student: { id: number; name: string } | null;
  term: string;
  academicYear: string;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<EntryEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!student) return;
    let live = true;
    setEntries(null);
    setError(null);
    ReportCardApiService.getEntryHistory(student.id, { term, academic_year: academicYear })
      .then((r) => live && setEntries(r.data.entries ?? []))
      .catch((e) => live && setError(apiMessage(e, "Couldn't load the history. Try again.")));
    return () => {
      live = false;
    };
  }, [student, term, academicYear, attempt]);

  return (
    <Drawer
      open={!!student}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <History className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden />
          Entry history{student ? `: ${student.name}` : ""}
        </span>
      }
    >
      <div className="space-y-3 p-4" data-testid="entry-history">
        <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
          {term} · {academicYear}. Every saved change, newest first.
        </p>
        {error ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-300">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4" aria-hidden /> {error}
            </span>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded-full border border-red-300 px-3 py-1 text-xs font-semibold hover:bg-red-100 dark:border-red-400/40 dark:hover:bg-red-500/20">
              Retry
            </button>
          </div>
        ) : entries == null ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading history">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-text-secondary-light dark:border-white/10 dark:text-text-secondary-dark">
            <History className="mx-auto mb-2 h-6 w-6 opacity-40" aria-hidden />
            Nothing recorded yet for this term.
          </div>
        ) : (
          <ol className="space-y-3">
            {entries.map((e) => (
              <li key={e.id} className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">{e.actor_name || "Unknown"}</span>
                  <span className="text-[11px] tabular-nums text-text-secondary-light dark:text-text-secondary-dark">{when(e.at)}</span>
                </div>
                <ul className="mt-2 space-y-2">
                  {e.changes.map((c, i) => (
                    <li key={`${c.key}-${i}`} className="text-xs">
                      <div className="mb-1 flex items-center gap-2">
                        <span className="font-semibold text-text-primary-light dark:text-text-primary-dark">{c.label}</span>
                        <SourceChip source={c.source} />
                      </div>
                      <div className="flex items-start gap-2 text-text-secondary-light dark:text-text-secondary-dark">
                        <span className="min-w-0 flex-1 break-words rounded-xl bg-slate-50 px-2 py-1 line-through decoration-slate-400/60 dark:bg-white/5">{showValue(c.before)}</span>
                        <ArrowRight className="mt-1 h-3 w-3 flex-shrink-0" aria-hidden />
                        <span className="min-w-0 flex-1 break-words rounded-xl bg-blue-50 px-2 py-1 text-text-primary-light dark:bg-blue-500/10 dark:text-text-primary-dark">
                          {c.after === undefined ? "changed (new value not recorded)" : showValue(c.after)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Drawer>
  );
}
