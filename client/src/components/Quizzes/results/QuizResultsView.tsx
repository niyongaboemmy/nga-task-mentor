/**
 * Quiz results: who has a mark, who is waiting and who has none, on one
 * screen. A completion ring and a clickable grade distribution on top, then
 * one class list filtered by state chips. Presentational: the page owns the
 * data and the dialogs.
 */
import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, BarChart3, CheckCircle2, ClipboardList, Clock, Eye, Hourglass, PenLine, Search, Timer, Trash2, Trophy, UserX, X } from "lucide-react";
import UserAvatar from "../../ui/UserAvatar";
import { MarksLockBadge, MarksLockBanner } from "../../ui/MarksLock";
import type { MarksLock } from "../../../hooks/useMarksLock";
import Select from "../../ui/Select";
import { useCountUp } from "../../ReportCard/cycles/useCountUp";
import { BANDS, BAND_RANGE, filterRows, formatDuration, formatWhen, sortRows, type Band, type ResultRow, type ResultStats, type RosterStudent, type RowFilter, type RowSort, type RowState } from "./model";

const CARD = "rounded-2xl border border-gray-200 bg-white dark:border-white/10 dark:bg-gray-900";
const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-950";
const GHOST = `inline-flex items-center justify-center gap-1.5 rounded-full border border-gray-200 px-3.5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-white/10 dark:text-gray-200 dark:hover:bg-white/5 ${FOCUS}`;
const SOLID = `inline-flex items-center justify-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 ${FOCUS}`;
const ICON_BTN = `inline-flex h-8 w-8 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 dark:text-gray-300 dark:hover:bg-blue-500/10 dark:hover:text-blue-300 ${FOCUS}`;
const SMALL_SOLID = `inline-flex items-center justify-center gap-1 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 ${FOCUS}`;
const PASS = 50;

const STATE: Record<RowState, { label: string; chip: string; Icon: typeof Clock }> = {
  marked: { label: "Marked", chip: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300", Icon: CheckCircle2 },
  to_grade: { label: "To grade", chip: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300", Icon: PenLine },
  in_progress: { label: "In progress", chip: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300", Icon: Hourglass },
  expired: { label: "Expired", chip: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300", Icon: Clock },
  no_mark: { label: "No mark", chip: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300", Icon: UserX },
};

function Ring({ rate, marked, of }: { rate: number | null; marked: number; of: number | null }) {
  const shown = useCountUp(rate ?? 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 flex-none" data-testid="results-ring" role="img" aria-label={of == null ? `${marked} marked` : `${marked} of ${of} students marked`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-gray-100 dark:stroke-white/10" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          className="stroke-blue-600 transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - (rate ?? 0) / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold tabular-nums text-gray-900 dark:text-white">{rate == null ? marked : `${shown}%`}</span>
        <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">marked</span>
      </div>
    </div>
  );
}

function Figure({ label, value, suffix = "", icon, warn = false, testId }: { label: string; value: number | null; suffix?: string; icon: ReactNode; warn?: boolean; testId: string }) {
  const shown = useCountUp(value ?? 0);
  return (
    <div className="min-w-0 rounded-2xl bg-gray-50 p-3 dark:bg-white/[0.04]" data-testid={testId}>
      <div className={`flex items-center gap-1.5 text-xs font-medium ${warn ? "text-orange-700 dark:text-orange-300" : "text-gray-600 dark:text-gray-400"}`}>
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 text-xl font-bold tabular-nums text-gray-900 dark:text-white">{value == null ? "–" : `${shown}${suffix}`}</div>
    </div>
  );
}

function Distribution({ bands, active, onPick }: { bands: Record<Band, number>; active: Band | null; onPick: (b: Band | null) => void }) {
  const max = Math.max(1, ...BANDS.map((b) => bands[b]));
  const any = BANDS.some((b) => bands[b] > 0);
  return (
    <div className="min-w-0" data-testid="results-distribution">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-400">
        <BarChart3 className="h-3.5 w-3.5" aria-hidden /> Grades
        {active ? (
          <button type="button" onClick={() => onPick(null)} className={`ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10 ${FOCUS}`} data-testid="band-clear">
            <X className="h-3 w-3" aria-hidden /> {active}
          </button>
        ) : null}
      </div>
      <div className="flex h-24 items-end gap-2" role="group" aria-label="Students per grade">
        {BANDS.map((b) => {
          const n = bands[b];
          const on = active === b;
          return (
            <button
              key={b}
              type="button"
              disabled={!n}
              aria-pressed={on}
              onClick={() => onPick(on ? null : b)}
              title={`${b} (${BAND_RANGE[b]}): ${n} student${n === 1 ? "" : "s"}`}
              data-testid={`band-${b}`}
              className={`group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-full ${FOCUS} disabled:cursor-default`}
            >
              <span className={`text-[11px] font-semibold tabular-nums ${n ? "text-gray-900 dark:text-white" : "text-gray-400 dark:text-gray-600"}`}>{n}</span>
              <span
                className={`w-full max-w-[2.25rem] rounded-t-md transition-[height,background-color] duration-500 ease-out motion-reduce:transition-none ${
                  !n ? "bg-gray-100 dark:bg-white/5" : on ? "bg-blue-700 dark:bg-blue-400" : active ? "bg-blue-200 dark:bg-blue-500/30" : "bg-blue-500 group-hover:bg-blue-600"
                }`}
                style={{ height: `${n ? Math.max(8, Math.round((n / max) * 60)) : 3}px` }}
                aria-hidden
              />
              <span className={`text-[11px] font-semibold ${on ? "text-blue-700 dark:text-blue-300" : "text-gray-500 dark:text-gray-400"}`}>{b}</span>
            </button>
          );
        })}
      </div>
      {!any ? <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">No marks yet.</p> : null}
    </div>
  );
}

export interface QuizResultsViewProps {
  title: string | null;
  loading: boolean;
  error: string | null;
  rows: ResultRow[];
  stats: ResultStats;
  /** The class list is still loading, or could not be read. */
  rosterLoading: boolean;
  canGrade: boolean;
  canManage: boolean;
  /** Marks on approved/published report cards; those students' rows are read-only. */
  lock?: MarksLock | null;
  /** Known quiz, but the caller may only look. */
  viewOnly: boolean;
  deletingId: number | null;
  resettingAll: boolean;
  onBack: () => void;
  onRetry: () => void;
  onRecord: (student?: RosterStudent) => void;
  onResetAll: () => void;
  onView: (submissionId: number) => void;
  onAdjust: (submissionId: number) => void;
  onDelete: (row: ResultRow) => void;
  /** Practical grading banner, linked projects. */
  children?: ReactNode;
}

export default function QuizResultsView(p: QuizResultsViewProps) {
  const [filter, setFilter] = useState<RowFilter>("all");
  const [band, setBand] = useState<Band | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<RowSort>("name");
  const shown = useMemo(() => sortRows(filterRows(p.rows, filter, band, query), sort), [p.rows, filter, band, query, sort]);
  const s = p.stats;
  const isLocked = (r: ResultRow) => !!p.lock && p.lock.local_ids.includes(r.student_id);

  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={p.onBack} className={`${GHOST} !px-3`} aria-label="Back" data-testid="results-back">
        <ArrowLeft className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">Back</span>
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">Quiz results</p>
        <h1 className="truncate text-xl font-bold text-gray-900 dark:text-white sm:text-2xl" title={p.title ?? undefined}>
          {p.title ?? "Quiz"}
        </h1>
      </div>
      {p.canGrade ? (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <button type="button" onClick={() => p.onRecord()} className={SOLID} data-testid="results-record">
            <ClipboardList className="h-4 w-4" aria-hidden /> Record marks
          </button>
          {p.canManage && !p.lock && s.marked + s.to_grade + s.in_progress + s.expired > 0 ? (
            <button
              type="button"
              onClick={p.onResetAll}
              disabled={p.resettingAll}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-red-200 px-3.5 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 dark:border-red-500/30 dark:text-red-300 dark:hover:bg-red-500/10 ${FOCUS}`}
              data-testid="results-reset"
            >
              <Trash2 className="h-4 w-4" aria-hidden /> Reset all
            </button>
          ) : null}
        </div>
      ) : p.viewOnly ? (
        <span className="rounded-full border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 dark:border-white/10 dark:text-gray-300" title="Only a teacher of this quiz's subject, its creator or a super admin can grade or record marks">
          View only
        </span>
      ) : null}
    </div>
  );

  if (p.loading) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-4 sm:py-6 lg:px-6" aria-busy="true" data-testid="results-skeleton">
        {header}
        <div className={`${CARD} flex flex-col gap-4 p-5 sm:flex-row sm:items-center`}>
          <div className="h-28 w-28 flex-none animate-pulse rounded-full bg-gray-100 dark:bg-white/10" />
          <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-16 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
            ))}
          </div>
        </div>
        <div className="h-11 animate-pulse rounded-full bg-gray-100 dark:bg-white/10" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-16 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/10" />
        ))}
      </div>
    );
  }

  if (p.error) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-4 sm:py-6 lg:px-6">
        {header}
        <div className={`${CARD} flex flex-col items-center gap-3 p-10 text-center`} data-testid="results-error">
          <AlertTriangle className="h-8 w-8 text-red-500" aria-hidden />
          <p className="text-sm text-gray-700 dark:text-gray-300">{p.error}</p>
          <button type="button" onClick={p.onRetry} className={SOLID}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const chips: Array<{ key: RowFilter; label: string; n: number; warn?: boolean; hideWhenZero?: boolean }> = [
    { key: "all", label: "Everyone", n: p.rows.length },
    { key: "marked", label: "Marked", n: s.marked },
    { key: "to_grade", label: "To grade", n: s.to_grade, warn: true, hideWhenZero: true },
    { key: "no_mark", label: "No mark", n: s.no_mark, warn: true },
    { key: "in_progress", label: "In progress", n: s.in_progress, hideWhenZero: true },
    { key: "expired", label: "Expired", n: s.expired, hideWhenZero: true },
  ];
  const classNote = p.rosterLoading
    ? "Reading the class list…"
    : s.class_size == null
      ? "The class list could not be read, so students with no mark are not shown."
      : s.no_mark + s.to_grade === 0
        ? `Every student of the class has a mark (${s.class_size}).`
        : null;

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-4 sm:py-6 lg:px-6" data-testid="quiz-results">
      {header}
      <MarksLockBanner lock={p.lock ?? null} />

      {/* Summary: completion, figures, distribution */}
      <section className={`${CARD} rc-rise grid gap-5 p-5 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,15rem)] lg:items-center`} aria-label="Summary">
        <div className="flex items-center gap-4">
          <Ring rate={s.rate} marked={s.marked} of={s.class_size} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 dark:text-white" data-testid="results-headline">
              {s.class_size == null ? `${s.marked} marked` : `${Math.min(s.marked, s.class_size)} of ${s.class_size} students marked`}
            </p>
            {s.no_mark > 0 ? (
              <button type="button" onClick={() => (setFilter("no_mark"), setBand(null))} className={`mt-1 inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100 dark:bg-orange-500/10 dark:text-orange-300 dark:hover:bg-orange-500/20 ${FOCUS}`} data-testid="results-show-missing">
                <UserX className="h-3.5 w-3.5" aria-hidden /> {s.no_mark} with no mark
              </button>
            ) : null}
            {classNote ? <p className="mt-1 text-xs text-gray-500 dark:text-gray-400" data-testid="results-class-note">{classNote}</p> : null}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure testId="figure-average" label="Average" value={s.average} suffix="%" icon={<BarChart3 className="h-3.5 w-3.5" aria-hidden />} />
          <Figure testId="figure-best" label="Best" value={s.best} suffix="%" icon={<Trophy className="h-3.5 w-3.5" aria-hidden />} />
          <Figure testId="figure-lowest" label="Lowest" value={s.lowest} suffix="%" icon={<BarChart3 className="h-3.5 w-3.5 rotate-180" aria-hidden />} />
          <Figure testId="figure-to-grade" label="To grade" value={s.to_grade} warn={s.to_grade > 0} icon={<PenLine className="h-3.5 w-3.5" aria-hidden />} />
        </div>
        <Distribution bands={s.bands} active={band} onPick={(b) => (setBand(b), b && setFilter("all"))} />
      </section>

      {p.children}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2" data-testid="results-toolbar">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          {chips
            .filter((c) => !(c.hideWhenZero && c.n === 0 && filter !== c.key))
            .map((c) => {
              const on = filter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(c.key)}
                  data-testid={`filter-${c.key}`}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${FOCUS} ${
                    on
                      ? "bg-blue-600 text-white"
                      : c.warn && c.n > 0
                        ? "border border-orange-200 text-orange-700 hover:bg-orange-50 dark:border-orange-500/30 dark:text-orange-300 dark:hover:bg-orange-500/10"
                        : "border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-gray-200 dark:hover:bg-white/5"
                  }`}
                >
                  {c.label} <span className="tabular-nums opacity-80">{c.n}</span>
                </button>
              );
            })}
        </div>
        <label className="relative min-w-[11rem] flex-1">
          <span className="sr-only">Search students</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a student"
            data-testid="results-search"
            className="w-full rounded-full border border-gray-200 bg-white py-2 pl-10 pr-4 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-white/10 dark:bg-gray-900 dark:text-white"
          />
        </label>
        <Select size="sm" value={sort} onValueChange={(v) => setSort(v as RowSort)} aria-label="Sort by" className="w-44">
          <option value="name">Name A–Z</option>
          <option value="high">Highest mark</option>
          <option value="low">Lowest mark</option>
          <option value="latest">Latest</option>
        </Select>
      </div>

      {/* The class */}
      {shown.length === 0 ? (
        <div className={`${CARD} flex flex-col items-center gap-2 p-10 text-center`} data-testid="results-empty">
          <Search className="h-7 w-7 text-gray-400" aria-hidden />
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {p.rows.length === 0 ? "No student has taken this quiz yet." : filter === "no_mark" ? "Every student of the class has taken the quiz." : "No student matches."}
          </p>
          {p.rows.length > 0 && (filter !== "all" || band || query) ? (
            <button type="button" onClick={() => (setFilter("all"), setBand(null), setQuery(""))} className={GHOST}>
              Show everyone
            </button>
          ) : null}
        </div>
      ) : (
        <ul className={`${CARD} divide-y divide-gray-100 overflow-hidden dark:divide-white/5`} data-testid="results-list">
          {shown.map((r, i) => {
            const st = STATE[r.state];
            const low = r.pct != null && r.pct < PASS;
            return (
              <li
                key={r.key}
                data-testid={`row-${r.key}`}
                data-state={r.state}
                style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
                className={`rc-rise grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2 transition-colors hover:bg-gray-50 dark:hover:bg-white/[0.03] sm:px-4 lg:grid-cols-[minmax(0,1.3fr)_7rem_minmax(0,1fr)_12rem_8.5rem] ${
                  r.state === "no_mark" ? "bg-orange-50/40 dark:bg-orange-500/[0.04]" : ""
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar decorative plain userId={r.student_id} name={r.name} size={32} />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium leading-tight text-gray-900 dark:text-white">
                      <span className="truncate">{r.name}</span>
                      {r.pct != null && s.best != null && Math.round(r.pct) === s.best && s.marked > 1 ? <Trophy className="h-3.5 w-3.5 flex-none text-blue-600 dark:text-blue-300" aria-label="Best mark" /> : null}
                    </p>
                    {r.email ? <p className="truncate text-[11px] leading-tight text-gray-500 dark:text-gray-400">{r.email}</p> : null}
                  </div>
                </div>

                <div className="max-lg:justify-self-end">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.chip}`}>
                    <st.Icon className="h-3.5 w-3.5" aria-hidden /> {st.label}
                  </span>
                </div>

                <div className="min-w-0">
                  {r.pct != null ? (
                    <div className="flex items-center gap-3">
                      <span className={`w-12 flex-none text-right text-sm font-bold tabular-nums ${low ? "text-orange-700 dark:text-orange-300" : "text-gray-900 dark:text-white"}`}>{Math.round(r.pct)}%</span>
                      <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10" aria-hidden>
                        <span className={`block h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${low ? "bg-orange-500" : "bg-blue-600"}`} style={{ width: `${Math.max(2, Math.min(100, r.pct))}%` }} />
                      </span>
                      <span className="w-6 flex-none text-center text-xs font-bold text-gray-600 dark:text-gray-300">{r.band}</span>
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {r.state === "no_mark" ? "Has not taken the quiz" : r.state === "to_grade" ? "Handed in, waiting for a mark" : r.state === "in_progress" ? "Started, not finished" : "Ran out of time"}
                    </p>
                  )}
                </div>

                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-gray-600 dark:text-gray-400 max-lg:hidden">
                  {r.score != null && r.max != null ? (
                    <span className="tabular-nums" title="Marks">
                      {r.score}/{r.max}
                    </span>
                  ) : null}
                  {r.submission_id != null ? (
                    <>
                      <span className="inline-flex items-center gap-1" title="Time taken">
                        <Timer className="h-3.5 w-3.5" aria-hidden /> {formatDuration(r.time_taken)}
                      </span>
                      <span title="Finished">{formatWhen(r.completed_at)}</span>
                      {r.attempt && r.attempt > 1 ? <span title="Attempt">#{r.attempt}</span> : null}
                    </>
                  ) : null}
                </div>

                <div className="flex items-center justify-end gap-1">
                  {r.state === "no_mark" ? (
                    isLocked(r) ? <MarksLockBadge lock={p.lock!} /> : p.canGrade && r.student ? (
                      <button type="button" onClick={() => p.onRecord(r.student!)} className={SMALL_SOLID} data-testid={`record-${r.student_id}`}>
                        <ClipboardList className="h-3.5 w-3.5" aria-hidden /> Record marks
                      </button>
                    ) : null
                  ) : (
                    <>
                      <button type="button" onClick={() => p.onView(r.submission_id!)} className={ICON_BTN} title="View answers" aria-label={`View ${r.name}'s answers`} data-testid={`view-${r.submission_id}`}>
                        <Eye className="h-4 w-4" aria-hidden />
                      </button>
                      {isLocked(r) ? <MarksLockBadge lock={p.lock!} /> : null}
                      {p.canGrade && !isLocked(r) && r.state !== "in_progress" ? (
                        r.state === "to_grade" ? (
                          <button type="button" onClick={() => p.onAdjust(r.submission_id!)} className={SMALL_SOLID} data-testid={`grade-${r.submission_id}`}>
                            <PenLine className="h-3.5 w-3.5" aria-hidden /> Grade
                          </button>
                        ) : (
                          <button type="button" onClick={() => p.onAdjust(r.submission_id!)} className={ICON_BTN} title="Adjust the mark" aria-label={`Adjust ${r.name}'s mark`} data-testid={`adjust-${r.submission_id}`}>
                            <PenLine className="h-4 w-4" aria-hidden />
                          </button>
                        )
                      ) : null}
                      {p.canManage && !isLocked(r) ? (
                        <button
                          type="button"
                          onClick={() => p.onDelete(r)}
                          disabled={p.deletingId === r.submission_id}
                          className={`${ICON_BTN} hover:!bg-red-50 hover:!text-red-700 dark:hover:!bg-red-500/10 dark:hover:!text-red-300`}
                          title="Delete this attempt"
                          aria-label={`Delete ${r.name}'s attempt`}
                          data-testid={`delete-${r.submission_id}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
