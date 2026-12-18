/** Small controls shared by the Image Studio's panels. Blue only, pill buttons, no shadows. */
import { useId, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";

const RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
export const PILL = `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${RING}`;
export const PILL_OFF =
  "border-gray-200 bg-white text-gray-700 hover:border-blue-300 hover:text-blue-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-200 dark:hover:border-blue-400/60 dark:hover:text-blue-300";
export const PILL_ON = "border-blue-600 bg-blue-600 text-white";
export const FIELD = `h-9 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-[13px] text-gray-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-100 ${RING}`;

export function Pill({ on, children, className = "", ...rest }: { on?: boolean; children: ReactNode; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-pressed={on} {...rest} className={`${PILL} ${on ? PILL_ON : PILL_OFF} ${className}`}>
      {children}
    </button>
  );
}

export function IconPill({ label, children, className = "", ...rest }: { label: string; children: ReactNode; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={label} {...rest} className={`${PILL} ${PILL_OFF} w-9 flex-none !px-0 ${className}`}>
      {children}
    </button>
  );
}

export function Group({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div>
        <h3 className="text-[13px] font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
        {hint ? <p className="mt-0.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  neutral = 0,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** The value the reset button puts back. */
  neutral?: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className={disabled ? "opacity-50" : undefined}>
      <div className="flex h-7 items-center justify-between gap-2 text-[13px]">
        <label htmlFor={id} className="text-gray-700 dark:text-gray-300">
          {label}
        </label>
        <span className="flex items-center gap-1">
          <output htmlFor={id} className="tabular-nums text-gray-500 dark:text-gray-400">
            {Number.isInteger(value) ? value : value.toFixed(1)}
            {unit}
          </output>
          {value !== neutral ? (
            <button
              type="button"
              onClick={() => onChange(neutral)}
              disabled={disabled}
              aria-label={`Reset ${label.toLowerCase()}`}
              title="Reset"
              className={`grid h-7 w-7 place-items-center rounded-full text-gray-400 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-white/10 dark:hover:text-blue-300 ${RING}`}
            >
              <RotateCcw size={12} aria-hidden />
            </button>
          ) : null}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={`${value}${unit}`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-blue-600 disabled:cursor-not-allowed"
      />
    </div>
  );
}

export function Switch({ label, hint, checked, disabled, onChange }: { label: string; hint?: ReactNode; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${disabled ? "opacity-50" : ""}`}>
      <div className="min-w-0">
        <p className="text-[13px] text-gray-800 dark:text-gray-200">{label}</p>
        {hint ? <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">{hint}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 flex-none rounded-full transition-colors focus-visible:ring-offset-1 ${RING} ${checked ? "bg-blue-600" : "bg-gray-300 dark:bg-white/20"}`}
      >
        <span className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-white transition-transform ${checked ? "translate-x-5" : ""}`} />
      </button>
    </div>
  );
}

const SWATCHES = ["#ffffff", "#111827", "#16324f", "#2563eb", "#059669", "#d97706", "#dc2626"];

/** Ready colours, any colour, and (optionally) none. */
export function ColorRow({ label, value, none, onChange }: { label: string; value: string | null; none?: string; onChange: (v: string | null) => void }) {
  const current = value?.toLowerCase() ?? null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {none ? (
        <Pill on={!current} onClick={() => onChange(null)}>
          {none}
        </Pill>
      ) : null}
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`${label} ${c}`}
          aria-pressed={current === c}
          onClick={() => onChange(c)}
          className={`h-8 w-8 rounded-full border ${RING} ${current === c ? "border-blue-600 ring-2 ring-blue-500/50" : "border-gray-300 dark:border-white/20"}`}
          style={{ background: c }}
        />
      ))}
      <label
        className="relative h-8 w-8 cursor-pointer overflow-hidden rounded-full border border-gray-300 dark:border-white/20"
        title="Any colour"
        style={{ background: "conic-gradient(#dc2626,#d97706,#059669,#2563eb,#dc2626)" }}
      >
        <input type="color" aria-label={`${label}: any colour`} value={current ?? "#2563eb"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}
