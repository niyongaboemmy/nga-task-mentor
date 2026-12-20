import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlarmClock, ArrowRight, BookOpenCheck, Check, EyeOff, GraduationCap, Users } from "lucide-react";
import type { CycleRow } from "../../../services/reportCardWorkflowApi";
import { Ring } from "../workbench/parts";
import { useCountUp } from "./useCountUp";
import { BAR, LABEL, ORDER, STAGES, STAGE_ICON, deadlineOf, pluralClasses, stageOf } from "./model";

/**
 * The school at a glance: a ring for the cards published, the five stages as
 * a clickable pipeline, and four small figures. Everything is worked out from
 * the class rows the page already loaded.
 */

const TEXT = "text-text-primary-light dark:text-text-primary-dark";
const MUTED = "text-text-secondary-light dark:text-text-secondary-dark";

/** The card statuses as one bar; each part names itself on hover. */
export function ProgressBar({ counts, total, className = "" }: { counts: Partial<Record<string, number>>; total: number; className?: string }) {
  return (
    <div className={`flex w-full gap-px overflow-hidden rounded-full bg-gray-100 dark:bg-panel-raised ${className}`} role="img" aria-label="Card progress">
      {ORDER.map((k) => {
        const n = counts[k] ?? 0;
        if (!n || !total) return null;
        return <span key={k} className={`${BAR[k]} transition-[width] duration-500 motion-reduce:transition-none`} style={{ width: `${(n / total) * 100}%` }} title={`${LABEL[k]}: ${n}`} />;
      })}
    </div>
  );
}

function Tile({
  icon,
  label,
  value,
  sub,
  tone = "plain",
  to,
  testId,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "plain" | "warn" | "bad";
  to?: string;
  testId: string;
  children?: ReactNode;
}) {
  const box =
    tone === "bad"
      ? "border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10"
      : tone === "warn"
        ? "border-orange-200 bg-orange-50 dark:border-orange-500/30 dark:bg-orange-500/10"
        : "border-gray-200 dark:border-panel-line";
  const chip =
    tone === "bad"
      ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300"
      : tone === "warn"
        ? "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
        : "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300";
  const body = (
    <>
      <span className="flex items-center gap-2">
        <span className={`grid h-7 w-7 flex-none place-items-center rounded-full ${chip}`}>{icon}</span>
        <span className={`min-w-0 truncate text-[11px] ${MUTED}`}>{label}</span>
      </span>
      <span className={`mt-1.5 block text-lg font-semibold tabular-nums leading-tight ${TEXT}`}>{value}</span>
      {children}
      {sub ? <span className={`mt-0.5 block truncate text-[11px] ${MUTED}`}>{sub}</span> : null}
    </>
  );
  const cls = `block min-w-0 rounded-2xl border px-3 py-2.5 text-left ${box}`;
  return to ? (
    <Link to={to} data-testid={testId} className={`${cls} transition-colors hover:border-blue-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`}>
      {body}
    </Link>
  ) : (
    <div data-testid={testId} className={cls}>
      {body}
    </div>
  );
}

export default function SchoolSummary({
  rows,
  subjectsOff,
  canSettings,
  stageFilter,
  onStage,
}: {
  rows: CycleRow[];
  subjectsOff: number;
  canSettings: boolean;
  /** The stage the list is filtered to, or null. */
  stageFilter: number | null;
  onStage: (stage: number | null) => void;
}) {
  const totals = { students: 0, not_started: 0, draft: 0, reviewed: 0, approved: 0, published: 0 };
  const byStage = [0, 0, 0, 0, 0];
  let subjects = 0;
  let subjectsIn = 0;
  let overdue = 0;
  let soonest: { label: string; text: string; days: number } | null = null;
  for (const r of rows) {
    totals.students += r.students;
    for (const k of ORDER) totals[k] += r.counts[k];
    if (r.students > 0) byStage[stageOf(r)]++;
    subjects += r.subjects_total;
    subjectsIn += r.subjects_submitted;
    const d = deadlineOf(r);
    if (d?.overdue) overdue++;
    else if (d && (!soonest || d.days < soonest.days)) soonest = d;
  }
  const classCount = rows.filter((r) => r.students > 0).length;
  const pct = totals.students ? Math.round((totals.published / totals.students) * 100) : 0;
  const shownPct = useCountUp(pct);
  const nextStage = byStage.findIndex((n, i) => i < 4 && n > 0);
  const subjPct = subjects ? Math.round((subjectsIn / subjects) * 100) : 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <Ring pct={pct} size={84} stroke={7} label={`${pct}% of cards published`}>
          <span className={`text-lg font-bold tabular-nums ${TEXT}`}>{shownPct}%</span>
        </Ring>
        <div className="min-w-0 flex-1 basis-56">
          <p className={`text-sm font-semibold ${TEXT}`}>
            {totals.published} of {totals.students} cards published
            <span className={`ml-2 font-normal ${MUTED}`}>· {pluralClasses(classCount)}</span>
          </p>
          <ProgressBar counts={totals} total={totals.students} className="mt-2 h-2" />
          <ul className={`mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] ${MUTED}`} aria-label="Cards by status">
            {ORDER.filter((k) => totals[k] > 0).map((k) => (
              <li key={k} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${BAR[k]}`} aria-hidden="true" />
                {LABEL[k]} <b className={`font-semibold tabular-nums ${TEXT}`}>{totals[k]}</b>
              </li>
            ))}
          </ul>
        </div>
        {nextStage >= 0 ? (
          <button
            type="button"
            onClick={() => onStage(nextStage)}
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-panel-dark"
            data-testid="next-step"
          >
            Next: {pluralClasses(byStage[nextStage])} {STAGES[nextStage].title.toLowerCase()}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : totals.students > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
            <Check className="h-3.5 w-3.5" aria-hidden="true" /> Every class is published
          </span>
        ) : null}
      </div>

      {/* The five stages: a node per stage, joined by a line; a click filters the classes. */}
      <ol className="relative mt-5 grid grid-cols-5" data-testid="stage-pipeline">
        <span className="pointer-events-none absolute left-[10%] right-[10%] top-5 h-0.5 rounded-full bg-gray-200 dark:bg-white/10" aria-hidden="true" />
        {STAGES.map((st, i) => {
          const Icon = STAGE_ICON[i];
          const active = stageFilter === i;
          const n = byStage[i];
          return (
            <li key={st.key} className="relative flex justify-center">
              <button
                type="button"
                onClick={() => onStage(active ? null : i)}
                aria-pressed={active}
                aria-label={`${st.title}: ${pluralClasses(n)}`}
                title={st.hint}
                data-testid={`stage-${i}`}
                className="group flex w-full max-w-[9rem] flex-col items-center rounded-2xl px-1 pb-1.5 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <span
                  className={`relative grid h-10 w-10 place-items-center rounded-full border-2 transition-transform duration-200 group-hover:scale-110 motion-reduce:transition-none motion-reduce:group-hover:scale-100 ${
                    active
                      ? "border-blue-600 bg-blue-600 text-white"
                      : n
                        ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-[#12203a] dark:text-blue-300"
                        : "border-gray-200 bg-white text-gray-400 dark:border-white/10 dark:bg-panel-dark dark:text-gray-500"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {n > 0 && (
                    <span className="absolute -right-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-blue-600 px-1 text-[11px] font-bold tabular-nums text-white ring-2 ring-white dark:ring-panel-dark">
                      {n}
                    </span>
                  )}
                </span>
                <span className={`mt-1.5 hidden text-[11px] leading-tight sm:block ${active || n ? `font-semibold ${TEXT}` : MUTED}`}>{st.title}</span>
                <span className={`mt-1.5 text-[10px] leading-tight sm:hidden ${active || n ? `font-semibold ${TEXT}` : MUTED}`}>{st.short}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile testId="tile-students" icon={<Users className="h-3.5 w-3.5" aria-hidden="true" />} label="Students" value={totals.students} sub={pluralClasses(classCount)} />
        <Tile testId="tile-subjects" icon={<BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />} label="Subjects in" value={`${subjectsIn}/${subjects}`} sub={subjects - subjectsIn > 0 ? `${subjects - subjectsIn} still to submit` : "All submitted"}>
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10" role="img" aria-label={`${subjPct}% of subjects submitted`}>
            <span className="block h-full rounded-full bg-blue-500 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${subjPct}%` }} />
          </span>
        </Tile>
        <Tile
          testId="tile-deadlines"
          icon={<AlarmClock className="h-3.5 w-3.5" aria-hidden="true" />}
          label="Deadlines"
          tone={overdue ? "bad" : "plain"}
          value={overdue ? `${overdue} overdue` : soonest ? soonest.text : "—"}
          sub={overdue ? pluralClasses(overdue) : soonest ? soonest.label : "No date set"}
        />
        <Tile
          testId="tile-subjects-off"
          icon={subjectsOff ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />}
          label="Subjects off"
          value={subjectsOff}
          sub="this term"
          to={canSettings ? "/report-cards/settings?tab=subjects" : undefined}
        />
      </div>
    </>
  );
}
