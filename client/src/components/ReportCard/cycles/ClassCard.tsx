import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarClock, Check, ChevronDown, Clock, MessageSquareText, UserRound, Users } from "lucide-react";
import type { CycleRow } from "../../../services/reportCardWorkflowApi";
import { Ring } from "../workbench/parts";
import { BAR, LABEL, ORDER, STAGES, STAGE_ICON, deadlineOf, plural, progressOf, shortDate, stageHint, stageOf } from "./model";
import { ProgressBar } from "./SchoolSummary";
import { useCountUp } from "./useCountUp";

/**
 * One class: how far it is, the three figures that matter, and one action.
 * Who is still to submit, the dates and the cards by status open on demand.
 */

const TEXT = "text-text-primary-light dark:text-text-primary-dark";
const MUTED = "text-text-secondary-light dark:text-text-secondary-dark";

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl bg-gray-50 px-2.5 py-2 dark:bg-white/[0.04]">
      <dt className={`truncate text-[11px] ${MUTED}`}>{label}</dt>
      <dd className={`text-sm font-semibold tabular-nums ${TEXT}`}>{children}</dd>
    </div>
  );
}

export default function ClassCard({
  row: r,
  query,
  index,
  selectable,
  selected,
  onToggle,
  extras,
  canComment = false,
}: {
  row: CycleRow;
  /** `term=…&year=…` for the workbench links. */
  query: string;
  /** Position in the list: staggers the entrance. */
  index: number;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
  /** The data-to-complete bar and the template chip. */
  extras?: ReactNode;
  /** Shows the shortcut to this class's comments, with how many are written. */
  canComment?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const st = stageOf(r);
  const stage = STAGES[st];
  const StageIcon = STAGE_ICON[st];
  const deadline = deadlineOf(r);
  const pct = progressOf(r);
  const shownPct = useCountUp(pct);
  const url = `/report-cards/${r.class_group_id}?${query}`;
  const ctaUrl = `${url}${st === 0 ? "&focus=subjects" : st === 2 ? "&view=reviewed" : st === 3 ? "&view=approved" : ""}`;
  const subjPct = r.subjects_total ? Math.round((r.subjects_submitted / r.subjects_total) * 100) : 0;
  const waiting = r.waiting_subjects ?? [];
  const dates: Array<[string, string | null]> = [
    ["Marks due", shortDate(r.cycle?.marks_due_at)],
    ["Review due", shortDate(r.cycle?.review_due_at)],
    ["Release", shortDate(r.cycle?.publish_at)],
    ["Next term", shortDate(r.cycle?.next_term_begins_on)],
  ];
  const panelId = `class-details-${r.class_group_id}`;

  return (
    <div
      data-testid={`class-${r.class_group_id}`}
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
      className={`rc-rise group relative flex flex-col rounded-3xl border bg-white p-4 transition-colors dark:bg-panel-dark ${
        selected ? "border-blue-500 dark:border-blue-400" : "border-gray-200 hover:border-blue-300 dark:border-panel-line dark:hover:border-blue-500/40"
      }`}
    >
      <div className="flex items-start gap-3">
        <Ring pct={pct} size={48} stroke={4} label={`${pct}% of the way to published`}>
          <span className={`text-[11px] font-bold tabular-nums ${TEXT}`}>{shownPct}%</span>
        </Ring>
        <div className="min-w-0 flex-1">
          <Link to={url} className={`block truncate text-sm font-semibold after:absolute after:inset-0 after:rounded-3xl focus:outline-none ${TEXT}`}>
            {r.name}
          </Link>
          <p className={`truncate text-xs ${MUTED}`}>{[r.grade_name, r.program_name].filter(Boolean).join(" · ") || "—"}</p>
          {r.i_teach && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <UserRound className="h-3 w-3" aria-hidden="true" /> You teach
            </span>
          )}
        </div>
        {selectable && (
          <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${r.name} to set dates`} className="relative z-10 mt-0.5 h-4 w-4 rounded accent-blue-600" />
        )}
      </div>

      {/* Stage: four steps, the current one named */}
      <div className="mt-3 flex items-center gap-1" aria-label={`Stage: ${stage.title}`}>
        {STAGES.slice(0, 4).map((x, i) => (
          <span key={x.key} title={x.title} className={`h-1.5 flex-1 rounded-full ${i < st ? "bg-blue-600" : i === st ? "bg-blue-400" : "bg-gray-200 dark:bg-white/10"}`} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${TEXT}`}>
          {st === 4 ? <Check className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" /> : <span className="h-1.5 w-1.5 rounded-full bg-blue-500" aria-hidden="true" />}
          {stage.title}
        </span>
        {deadline && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${
              deadline.overdue ? "bg-red-50 font-semibold text-red-700 dark:bg-red-500/10 dark:text-red-300" : `bg-gray-100 dark:bg-white/[0.06] ${MUTED}`
            }`}
          >
            <Clock className="h-3 w-3" aria-hidden="true" /> {deadline.label} {deadline.text}
          </span>
        )}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="Students">
          <span className="inline-flex items-center gap-1">
            <Users className="h-3.5 w-3.5 opacity-60" aria-hidden="true" /> {r.students}
          </span>
        </Stat>
        <Stat label="Subjects in">
          {r.subjects_submitted}/{r.subjects_total}
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-gray-200 dark:bg-white/10">
            <span className="block h-full rounded-full bg-blue-500 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${subjPct}%` }} />
          </span>
        </Stat>
        <Stat label="Published">
          {r.counts.published}/{r.students}
        </Stat>
      </dl>

      {extras}

      {canComment && r.comments_written != null && r.counts.draft + r.counts.not_started > 0 ? (
        <Link
          to={`/report-cards/${r.class_group_id}/comments?${query}${r.comments_written < r.students ? "&show=nocomment" : ""}`}
          data-testid={`comments-${r.class_group_id}`}
          title={r.comments_written < r.students ? "Write the comments still missing" : "Open comments, ratings and attendance"}
          className={`group/c relative z-10 mt-3 flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            r.comments_written < r.students
              ? "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"
              : `border-gray-200 hover:border-blue-400 hover:text-blue-700 dark:border-panel-line dark:hover:border-blue-400/60 dark:hover:text-blue-300 ${MUTED}`
          }`}
        >
          {r.comments_written >= r.students ? <Check className="h-3.5 w-3.5 flex-none text-emerald-600" aria-hidden="true" /> : <MessageSquareText className="h-3.5 w-3.5 flex-none" aria-hidden="true" />}
          <span className="min-w-0 flex-1 truncate">
            {r.comments_written >= r.students ? "Comments written" : r.comments_written ? "Continue comments" : "Write comments"}
          </span>
          <span className="tabular-nums font-semibold">
            {r.comments_written}/{r.students}
          </span>
          <ArrowRight className="h-3.5 w-3.5 flex-none transition-transform group-hover/c:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
        </Link>
      ) : null}

      {/* Details on demand: who is still to submit, the dates, the cards by status */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        data-testid={`details-${r.class_group_id}`}
        className={`relative z-10 mt-3 flex w-full items-center justify-between gap-2 rounded-full border border-gray-200 px-3 py-1.5 text-xs font-medium transition-colors hover:border-blue-400 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-panel-line dark:hover:border-blue-400/60 dark:hover:text-blue-300 ${MUTED}`}
      >
        <span className="truncate">{waiting.length ? `${plural(waiting.length, "subject")} waiting` : "Dates and cards"}</span>
        <ChevronDown className={`h-3.5 w-3.5 flex-none transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} className="rc-rise relative z-10 mt-2 space-y-3 rounded-2xl bg-gray-50 p-3 dark:bg-white/[0.04]">
          {waiting.length > 0 && (
            <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-1" aria-label="Subjects still to submit">
              {waiting.map((w) => (
                <li key={w.subject_id} className="flex items-start gap-2 text-xs">
                  <span className={`mt-1 h-1.5 w-1.5 flex-none rounded-full ${w.mine ? "bg-blue-500" : "bg-gray-300 dark:bg-white/25"}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words font-medium ${TEXT}`}>
                      {w.name}
                      {w.mine && <span className="ml-1.5 rounded-full bg-blue-600 px-1.5 py-px text-[10px] font-semibold text-white">Yours</span>}
                    </span>
                    <span className={`block break-words text-[11px] ${MUTED}`}>{w.teachers.length ? w.teachers.join(", ") : "No teacher assigned"}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            {dates.map(([label, value]) => (
              <div key={label} className="flex min-w-0 items-start gap-1.5">
                <CalendarClock className={`mt-0.5 h-3 w-3 flex-none ${value ? "text-blue-600 dark:text-blue-400" : "opacity-40"}`} aria-hidden="true" />
                <span className="min-w-0">
                  <dt className={MUTED}>{label}</dt>
                  <dd className={`font-semibold ${value ? TEXT : MUTED}`}>{value ?? "—"}</dd>
                </span>
              </div>
            ))}
          </dl>
          <div>
            <ProgressBar counts={r.counts} total={r.students} className="h-1.5" />
            <ul className={`mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] ${MUTED}`} aria-label="Cards by status">
              {ORDER.filter((k) => r.counts[k] > 0).map((k) => (
                <li key={k} className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${BAR[k]}`} aria-hidden="true" />
                  {LABEL[k]} <b className={`font-semibold tabular-nums ${TEXT}`}>{r.counts[k]}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <Link
        to={ctaUrl}
        data-testid={`cta-${r.class_group_id}`}
        className={`relative z-10 mt-3 flex items-center gap-3 rounded-full py-1.5 pl-1.5 pr-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${
          st < 4
            ? "bg-blue-600 text-white hover:bg-blue-700"
            : "border border-gray-200 text-text-primary-light hover:bg-gray-50 dark:border-panel-line dark:text-text-primary-dark dark:hover:bg-panel-raised"
        }`}
      >
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${st < 4 ? "bg-white/20 text-white" : "bg-gray-100 text-blue-700 dark:bg-white/10 dark:text-blue-300"}`}>
          <StageIcon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-sm font-semibold">{stage.cta}</span>
          <span className="block truncate text-[11px] opacity-80">{stageHint(st, r)}</span>
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
      </Link>
    </div>
  );
}
