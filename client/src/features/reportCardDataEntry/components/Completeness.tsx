import { motion } from "framer-motion";
import { CountUp, useMotionSafe } from "../../reportCardStudio/ui/motion";
import type { DeadlineSeverity } from "../api/types";
import { DE_STRINGS as T } from "../strings";
import { toneFor, type Tone } from "../model/tone";

/**
 * Completeness indicators (plan 11.3): a ring for a learner ("9 of 11
 * complete"), a bar with a missing chip for a class. Required + missing is
 * amber, red within 48 h of the deadline; complete is blue (status colours
 * only for status).
 */


const STROKE: Record<Tone, string> = {
  done: "stroke-blue-600 dark:stroke-blue-400",
  amber: "stroke-amber-500",
  red: "stroke-red-500",
  grey: "stroke-gray-400",
};
const FILL: Record<Tone, string> = {
  done: "bg-blue-600 dark:bg-blue-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  grey: "bg-gray-400",
};
const CHIP: Record<Tone, string> = {
  done: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300",
  amber: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
  red: "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300",
  grey: "border-gray-200 bg-gray-50 text-gray-600 dark:border-panel-line dark:bg-panel-raised dark:text-gray-300",
};

export function CompletenessRing({
  complete,
  required,
  size = 28,
  severity,
  label = true,
  className = "",
}: {
  complete: number;
  required: number;
  size?: number;
  severity?: DeadlineSeverity;
  /** Show "9/11" beside the ring. */
  label?: boolean;
  className?: string;
}) {
  const m = useMotionSafe();
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  const pct = required ? Math.min(1, complete / required) : 1;
  const tone = toneFor(required - complete, severity);
  const text = T.completeness.ring(complete, required);
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} title={text} role="img" aria-label={text}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 flex-none" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={3} className="stroke-gray-200 dark:stroke-white/10" />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={3}
          strokeLinecap="round"
          className={STROKE[tone]}
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={m.t(0.3)}
        />
      </svg>
      {label ? (
        <span className="text-[11px] font-semibold tabular-nums text-text-secondary-light dark:text-text-secondary-dark">
          {complete}/{required}
        </span>
      ) : null}
    </span>
  );
}

export function CompletenessBar({ pct, missing, severity, className = "", showChip = true }: { pct: number; missing: number; severity?: DeadlineSeverity; className?: string; showChip?: boolean }) {
  const m = useMotionSafe();
  const tone = toneFor(missing, severity);
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span className="relative h-1.5 min-w-[48px] flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}%`}>
        <motion.span className={`absolute inset-y-0 left-0 rounded-full ${FILL[tone]}`} initial={false} animate={{ width: `${pct}%` }} transition={m.t(0.3)} />
      </span>
      {showChip ? <MissingChip missing={missing} severity={severity} /> : null}
    </span>
  );
}

export function MissingChip({ missing, severity, onClick }: { missing: number; severity?: DeadlineSeverity; onClick?: () => void }) {
  const tone = toneFor(missing, severity);
  const body = missing > 0 ? <CountUp value={missing} format={(n) => T.completeness.missing(Math.round(n))} /> : T.completeness.ready;
  const cls = `inline-flex flex-none items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${CHIP[tone]}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`}>
      {body}
    </button>
  ) : (
    <span className={cls}>{body}</span>
  );
}

/** "Due Fri 12 Dec · 30 h left", coloured by the deadline severity. */
export function DeadlineText({ deadline, hoursLeft, severity }: { deadline: string | null; hoursLeft: number | null; severity: DeadlineSeverity }) {
  if (!deadline) return null;
  const when = new Date(deadline).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const cls =
    severity === "overdue" || severity === "red" ? "font-semibold text-red-600 dark:text-red-400" : "text-text-secondary-light dark:text-text-secondary-dark";
  return (
    <span className={`text-xs ${cls}`}>
      {severity === "overdue" ? T.completeness.overdue : T.completeness.deadline(when)}
      {severity !== "overdue" && hoursLeft != null ? ` · ${T.completeness.hoursLeft(hoursLeft)}` : ""}
    </span>
  );
}
