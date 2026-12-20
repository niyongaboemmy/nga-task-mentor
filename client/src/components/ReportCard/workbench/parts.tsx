import type { ReactNode } from "react";
import { Check, ChevronRight, Lock } from "lucide-react";
import type { FlowStep } from "../ApprovalFlow";
import { stepDone, type GapStudent } from "./model";

/** Shared pieces of the class report card page: ring, segmented switch, dot strip, step cards. */

export const CARD = "rounded-3xl border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark";
export const TEXT = "text-text-primary-light dark:text-text-primary-dark";
export const MUTED = "text-text-secondary-light dark:text-text-secondary-dark";
export const PILL =
  "inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
export const PILL_PRIMARY = `${PILL} bg-blue-600 text-white hover:bg-blue-700`;
export const PILL_QUIET = `${PILL} border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-panel-line dark:text-gray-200 dark:hover:bg-panel-raised`;

const TONE = {
  blue: "stroke-blue-600 dark:stroke-blue-400",
  amber: "stroke-amber-500",
  green: "stroke-emerald-600 dark:stroke-emerald-400",
} as const;

/** A progress ring; `children` sit in its centre. */
export function Ring({
  pct,
  size = 56,
  stroke = 4,
  tone = "blue",
  children,
  label,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  tone?: keyof typeof TONE;
  children?: ReactNode;
  label?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  return (
    <span className="relative inline-grid flex-none place-items-center" style={{ width: size, height: size }} role={label ? "img" : undefined} aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-gray-200 dark:stroke-white/10" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(p / 100) * c} ${c}`}
          className={`${TONE[tone]} transition-[stroke-dasharray] duration-500 motion-reduce:transition-none`}
        />
      </svg>
      <span className="relative">{children}</span>
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  testId,
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
  label: string;
  testId?: string;
}) {
  return (
    <div role="group" aria-label={label} data-testid={testId} className="inline-flex max-w-full flex-wrap rounded-full border border-gray-200 p-1 dark:border-panel-line">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          data-testid={testId ? `${testId}-${id}` : undefined}
          onClick={() => onChange(id)}
          className={`min-h-[36px] whitespace-nowrap rounded-full px-3 text-[13px] font-semibold sm:px-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            value === id ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** One dot per student: filled = mark in, hollow amber = still missing. */
export function DotStrip({ students, missing }: { students: GapStudent[]; missing: GapStudent[] }) {
  const out = new Set(missing.map((m) => m.student_id));
  return (
    <span
      className="flex flex-wrap gap-1"
      role="img"
      aria-label={`${students.length - out.size} of ${students.length} entered, ${out.size} missing`}
    >
      {students.map((s) => (
        <span
          key={s.student_id}
          title={`${s.name}: ${out.has(s.student_id) ? "missing" : "entered"}`}
          className={`h-2.5 w-2.5 rounded-full border ${out.has(s.student_id) ? "border-amber-500 bg-transparent" : "border-blue-600 bg-blue-600 dark:border-blue-400 dark:bg-blue-400"}`}
        />
      ))}
    </span>
  );
}

/** A thin bar of how much is missing, against the heaviest row. */
export function MissingBar({ value, max, label }: { value: number; max: number; label: string }) {
  const w = max > 0 ? Math.max(3, Math.round((value / max) * 100)) : 0;
  return (
    <span className="block h-2 min-w-[48px] flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-white/5" title={label}>
      <span className="block h-full rounded-r bg-amber-500" style={{ width: `${w}%` }} />
    </span>
  );
}


/**
 * The five steps as cards: a ring of progress around the step's icon, its
 * count and where it stands (Now, Done, Open, Up next). Picking one shows
 * its detail panel under the row.
 */
export function StepCards({
  steps,
  icons,
  picked,
  current,
  onPick,
}: {
  steps: FlowStep[];
  icons: Record<string, ReactNode>;
  picked: number;
  /** First step not done (-1 = all done). */
  current: number;
  onPick: (i: number) => void;
}) {
  return (
    <ol className="flex flex-wrap items-stretch gap-1.5" role="tablist" aria-label="Report card steps">
      {steps.map((s, i) => {
        const done = stepDone(s);
        const now = i === current;
        const sel = i === picked;
        // Comments can be written while marks still come in; the steps after it wait their turn.
        const later = current !== -1 && i > current && !done && s.key !== "comments";
        const pct = s.pct != null ? Math.min(100, Math.round(s.pct)) : s.total ? Math.min(100, Math.round((s.done / s.total) * 100)) : 0;
        return (
          <li key={s.key} className="relative flex min-w-[140px] flex-1 items-center gap-1.5" data-testid={`flow-step-${s.key}`} aria-current={now ? "step" : undefined}>
            <button
              type="button"
              role="tab"
              aria-selected={sel}
              aria-controls={`flow-panel-${s.key}`}
              onClick={() => onPick(i)}
              title={done ? "Done" : now ? "Happening now" : later ? "Opens as the steps before it finish" : "Open"}
              className={`group relative flex min-h-[84px] w-full items-center gap-3 rounded-[20px] border px-3.5 py-3 text-left transition-[transform,background-color,border-color] duration-200 hover:-translate-y-0.5 hover:border-blue-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
                sel ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10" : "border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark"
              }`}
            >
              <span className="relative flex-none">
                <Ring pct={pct} size={52} stroke={3} tone={done ? "green" : "blue"}>
                  <span className={done ? "text-emerald-600 dark:text-emerald-400" : now || sel ? "text-blue-600 dark:text-blue-300" : MUTED}>
                    {done ? <Check className="h-5 w-5" /> : icons[s.key]}
                  </span>
                </Ring>
                {later ? (
                  <span
                    aria-label="Up next"
                    className={`absolute -bottom-0.5 -right-0.5 grid h-[18px] w-[18px] place-items-center rounded-full border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark ${MUTED}`}
                  >
                    <Lock className="h-2.5 w-2.5" />
                  </span>
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`flex items-center gap-1.5 text-[15px] font-semibold ${TEXT}`}>
                  <span className={`text-[11px] font-bold ${MUTED}`}>{i + 1}</span>
                  <span className="truncate">{s.title}</span>
                </span>
                <span className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] tabular-nums ${MUTED}`}>
                  <span>
                    <b className={`font-bold ${TEXT}`}>{s.done}</b> of {s.total}
                  </span>
                  {now ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-1.5 text-[11px] font-bold text-blue-700 dark:border-blue-500/40 dark:bg-transparent dark:text-blue-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600 motion-safe:animate-pulse dark:bg-blue-400" />
                      Now
                    </span>
                  ) : null}
                  {s.note ? (
                    <span data-testid={`flow-step-note-${s.key}`} className="inline-flex items-center rounded-full border border-orange-300 px-1.5 text-[11px] font-bold text-orange-700 dark:border-orange-400/40 dark:text-orange-300">
                      {s.note}
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
            {i < steps.length - 1 ? <ChevronRight className="hidden h-4 w-4 flex-none text-gray-300 dark:text-white/20 lg:block" aria-hidden="true" /> : null}
          </li>
        );
      })}
    </ol>
  );
}
