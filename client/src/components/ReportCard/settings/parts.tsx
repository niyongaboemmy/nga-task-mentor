/** Building blocks of the report card settings page. Blue only, pill buttons, borders instead of shadows. */
import { useEffect, useRef, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Loader2, Save } from "lucide-react";
import { Skeleton } from "../../ui/Skeleton";
import { InfoTip } from "../controls/primitives";

const RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
export const PANEL = "rounded-3xl border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark";
export const INPUT =
  "h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 placeholder-gray-400 transition-colors hover:border-gray-300 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-100 dark:placeholder-white/25 dark:hover:border-white/20";
export const ICON_BTN = `inline-flex h-10 w-10 flex-none items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-blue-50 hover:text-blue-700 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-500 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-blue-300 ${RING}`;
export const GHOST_BTN = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 transition-colors hover:border-blue-400 hover:text-blue-700 disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-100 dark:hover:border-blue-400/60 dark:hover:text-blue-300 ${RING}`;
export const PRIMARY_BTN = `inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40 ${RING}`;
export const LABEL = "text-xs font-medium text-gray-600 dark:text-gray-400";
export const HINT = "text-xs leading-relaxed text-gray-500 dark:text-gray-400";

/** A small pill button for row actions (Reset, Show more, filters). */
export const SMALL_BTN = `inline-flex min-h-8 items-center justify-center gap-1 rounded-full border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 transition-colors hover:border-blue-400 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-200 dark:hover:border-blue-400/60 dark:hover:text-blue-300 ${RING}`;

/** A field's visible label with an optional "?" beside it (the tip stays outside the label so it never names the input). */
export function FieldLabel({ htmlFor, children, tip }: { htmlFor: string; children: ReactNode; tip?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <label htmlFor={htmlFor} className={`truncate ${LABEL}`}>
        {children}
      </label>
      {tip ? <InfoTip text={tip} label={`About ${typeof children === "string" ? children : "this setting"}`} /> : null}
    </div>
  );
}

export function Section({
  id,
  icon,
  title,
  hint,
  tip,
  aside,
  children,
  footer,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  hint?: ReactNode;
  /** A longer explanation behind a "?" beside the title. */
  tip?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`${PANEL} scroll-mt-32 lg:scroll-mt-20 p-4 sm:p-6`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">{icon}</span>
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex items-center gap-1">
            <h2 id={`${id}-title`} className="text-base font-semibold text-gray-900 dark:text-gray-50">
              {title}
            </h2>
            {tip || hint ? (
              <InfoTip
                text={
                  tip && hint ? (
                    <>
                      {hint} {tip}
                    </>
                  ) : (
                    (tip ?? hint)
                  )
                }
                label={`About ${title}`}
              />
            ) : null}
          </div>
        </div>
        {aside ? <div className="flex flex-wrap gap-2">{aside}</div> : null}
      </div>
      <div className="mt-5">{children}</div>
      {footer ? <div className="mt-5 border-t border-gray-100 pt-4 dark:border-panel-line">{footer}</div> : null}
    </section>
  );
}

export function Errors({ items, testId }: { items: string[]; testId: string }) {
  if (!items.length) return null;
  return (
    <ul data-testid={testId} className="space-y-1 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-300">
      {items.map((e) => (
        <li key={e} className="flex items-start gap-1.5">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />
          {e}
        </li>
      ))}
    </ul>
  );
}

export function Toggle({
  label,
  hint,
  tip,
  icon,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  tip?: ReactNode;
  icon?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const about = tip && hint ? `${hint} ${typeof tip === "string" ? tip : ""}`.trim() : (tip ?? hint);
  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border p-3.5 transition-colors ${
        checked ? "border-blue-200 bg-blue-50/60 dark:border-blue-500/30 dark:bg-blue-500/[0.07]" : "border-gray-200 dark:border-white/10"
      }`}
    >
      {icon ? (
        <span
          className={`grid h-9 w-9 flex-none place-items-center rounded-full transition-colors ${checked ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-400"}`}
          aria-hidden
        >
          {icon}
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 items-center gap-0.5">
        <p className="min-w-0 text-sm font-medium text-gray-900 dark:text-gray-100">{label}</p>
        {about ? <InfoTip text={about} label={`About ${label}`} /> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${RING} ${checked ? "bg-blue-600" : "bg-gray-300 dark:bg-white/20"}`}
      >
        <span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`} />
      </button>
    </div>
  );
}

/**
 * A number set with a slider or typed exactly: the slider for a quick change,
 * the box for a precise one. Both carry the same value.
 */
export function SliderField({
  id,
  label,
  ariaLabel,
  tip,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 5,
  swatch,
}: {
  id: string;
  label: string;
  /** The typed box's accessible name (the slider is "<name> slider"). */
  ariaLabel: string;
  tip?: ReactNode;
  value: string;
  onChange: (next: string) => void;
  min?: number;
  max?: number;
  step?: number;
  /** A colour square before the label (ties the row to its share of a bar). */
  swatch?: string;
}) {
  const n = Number(value);
  const at = value.trim() !== "" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_4.75rem] items-center gap-x-3 gap-y-1 sm:grid-cols-[9.5rem_minmax(0,1fr)_4.75rem]">
      <div className="flex min-w-0 items-center gap-2 max-sm:col-span-2">
        {swatch ? <span className="h-3 w-3 flex-none rounded" style={{ background: swatch }} aria-hidden /> : null}
        <FieldLabel htmlFor={id} tip={tip}>
          {label}
        </FieldLabel>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={at}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`${ariaLabel} slider`}
        className="h-7 w-full cursor-pointer accent-blue-600"
      />
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={ariaLabel}
        className={`${INPUT} w-full text-right font-semibold tabular-nums`}
      />
    </div>
  );
}

export function SaveBar({ saving, disabled, dirty, onSave, label, testId }: { saving: boolean; disabled: boolean; dirty: boolean; onSave: () => void; label: string; testId: string }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400" role="status">
        {saving ? null : dirty ? (
          <>
            <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden /> Unsaved changes
          </>
        ) : (
          <>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" aria-hidden /> No unsaved changes
          </>
        )}
      </span>
      <button type="button" onClick={onSave} disabled={saving || disabled || !dirty} data-testid={testId} className={`${PRIMARY_BTN} max-sm:w-full`}>
        {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}
        {saving ? "Saving…" : label}
      </button>
    </div>
  );
}

/** Blue from pale (weakest) to full (strongest); text stays readable on both. */
const tone = (i: number, n: number) => {
  const k = n <= 1 ? 1 : i / (n - 1);
  return { background: `rgba(37, 99, 235, ${(0.14 + 0.86 * k).toFixed(2)})`, strong: k > 0.55 };
};

/** The grading scale from 0 to 100, each band as wide as the marks it covers. */
export function ScaleBar({ bands, passMark }: { bands: Array<{ min: number; letter: string }>; passMark: number }) {
  const list = bands.filter((b) => Number.isFinite(b.min) && b.min >= 0 && b.min < 100).sort((a, b) => a.min - b.min);
  if (!list.length) return null;
  const showPass = Number.isFinite(passMark) && passMark > 0 && passMark < 100;
  return (
    <div className="mb-5 select-none" aria-hidden data-testid="scale-bar">
      <div className="relative">
        <div className="flex h-11 gap-0.5 overflow-hidden rounded-2xl">
          {list.map((b, i) => {
            const t = tone(i, list.length);
            return (
              <span
                key={`${b.min}-${i}`}
                className={`grid min-w-0 place-items-center overflow-hidden text-sm font-bold transition-all ${t.strong ? "text-white" : "text-blue-900 dark:text-blue-100"}`}
                style={{ width: `${(list[i + 1]?.min ?? 100) - b.min}%`, background: t.background }}
              >
                {b.letter || "?"}
              </span>
            );
          })}
        </div>
        {showPass ? <span className="absolute -bottom-1.5 -top-1.5 w-0.5 rounded-full bg-gray-900 dark:bg-white" style={{ left: `${passMark}%` }} /> : null}
      </div>
      <div className="relative mt-2 h-4 text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
        <span className="absolute left-0">0</span>
        {showPass && passMark > 12 && passMark < 86 ? (
          <span className="absolute -translate-x-1/2 whitespace-nowrap font-semibold text-gray-800 dark:text-gray-200" style={{ left: `${passMark}%` }}>
            Pass {passMark}
          </span>
        ) : null}
        <span className="absolute right-0">100</span>
      </div>
    </div>
  );
}

/** How the category weights share a subject's total. */
export function WeightBar({ items }: { items: Array<{ key: string; value: number }> }) {
  const list = items.map((x, i) => ({ ...x, i, v: Number.isFinite(x.value) && x.value > 0 ? x.value : 0 }));
  const total = Math.max(100, list.reduce((s, x) => s + x.v, 0));
  return (
    <div className="mb-4 flex h-11 gap-0.5 overflow-hidden rounded-2xl bg-gray-100 dark:bg-white/5" aria-hidden>
      {list.map((x) => {
        const t = tone(x.i, list.length);
        return x.v ? (
          <span
            key={x.key}
            className={`grid min-w-0 place-items-center overflow-hidden whitespace-nowrap text-xs font-semibold transition-all ${t.strong ? "text-white" : "text-blue-900 dark:text-blue-100"}`}
            style={{ width: `${(x.v / total) * 100}%`, background: t.background }}
          >
            {x.v >= 8 ? `${x.key} ${x.v}%` : ""}
          </span>
        ) : null;
      })}
    </div>
  );
}

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  /** Something here is unsaved or wrong. */
  mark?: "unsaved" | "error" | null;
  /** A small number beside the label (e.g. how many holds are on); hidden when 0. */
  count?: number;
  countLabel?: string;
}

/** The page's sections: a list beside them on a computer, a row of pills above them on a phone. */
export function SectionNav({ items, active, onPick }: { items: NavItem[]; active: string; onPick: (id: string) => void }) {
  const row = useRef<HTMLUListElement>(null);
  // On a phone the row scrolls sideways: keep the current section's pill in it.
  useEffect(() => {
    const ul = row.current;
    const li = ul?.children[items.findIndex((n) => n.id === active)] as HTMLElement | undefined;
    if (ul && li && ul.scrollWidth > ul.clientWidth) ul.scrollLeft += li.getBoundingClientRect().left - ul.getBoundingClientRect().left - (ul.clientWidth - li.offsetWidth) / 2;
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <nav aria-label="Settings sections" className="sticky top-16 z-sticky -mx-4 min-w-0 bg-gray-100 px-4 py-2 dark:bg-black md:-mx-6 md:px-6 lg:top-20 lg:mx-0 lg:self-start lg:bg-transparent lg:p-0 dark:lg:bg-transparent">
      <ul ref={row} className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] lg:flex-col lg:gap-1">
        {items.map((n) => (
          <li key={n.id} className="flex-none">
            <button
              type="button"
              aria-current={active === n.id ? "true" : undefined}
              onClick={() => onPick(n.id)}
              className={`relative flex min-h-10 w-full items-center gap-2.5 whitespace-nowrap rounded-full px-4 text-left text-sm transition-colors max-lg:border ${RING} ${
                active === n.id
                  ? "border-blue-600 bg-blue-600 font-semibold text-white"
                  : "border-gray-200 bg-white text-gray-600 hover:bg-blue-50 lg:bg-transparent dark:bg-transparent hover:text-blue-700 dark:border-white/10 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-blue-300"
              }`}
            >
              {n.icon}
              <span className="flex-1">{n.label}</span>
              {n.count ? (
                <span
                  data-testid={`nav-count-${n.id}`}
                  className={`flex-none rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${active === n.id ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"}`}
                >
                  {n.count}
                  <span className="sr-only"> {n.countLabel ?? ""}</span>
                </span>
              ) : null}
              {n.mark ? (
                <span className={`h-2 w-2 flex-none rounded-full ${n.mark === "error" ? "bg-red-500" : "bg-amber-500"}`}>
                  <span className="sr-only">{n.mark === "error" ? "Needs attention" : "Unsaved changes"}</span>
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function PageSkeleton() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[210px_minmax(0,1fr)]" data-testid="settings-skeleton">
      <div className="flex gap-2 overflow-hidden lg:flex-col">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-32 flex-none rounded-full lg:w-full" />
        ))}
      </div>
      <div className="space-y-5">
        {[5, 2, 4].map((rows, i) => (
          <div key={i} className={`${PANEL} p-5`}>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-2 h-3 w-64 max-w-full" />
            <div className="mt-5 space-y-3">
              {Array.from({ length: rows }, (_, j) => (
                <Skeleton key={j} className="h-10 w-full rounded-xl" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface SettingsTab {
  id: string;
  label: string;
  icon: ReactNode;
  /** A small picture of the section's state (a ring, a bar, dots). */
  visual?: ReactNode;
  /** The section's state in a few characters ("9 / 12", "Pass 50"). */
  value?: string;
  mark?: "unsaved" | "error" | null;
  count?: number;
  countLabel?: string;
}

/** The page's sections as cards: each shows its state at a glance and opens its panel. */
export function SettingsTabs({ tabs, active, onPick }: { tabs: SettingsTab[]; active: string; onPick: (id: string) => void }) {
  return (
    <nav aria-label="Settings sections" data-testid="settings-tabs">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
        {tabs.map((t) => {
          const on = active === t.id;
          return (
            <li key={t.id} className="min-w-0">
              <button
                type="button"
                aria-current={on ? "page" : undefined}
                data-testid={`settings-tab-${t.id}`}
                onClick={() => onPick(t.id)}
                className={`flex h-full min-h-[6.5rem] w-full flex-col gap-2.5 rounded-3xl border p-3.5 text-left transition-colors ${RING} ${
                  on
                    ? "border-blue-500 bg-blue-50 dark:border-blue-400/70 dark:bg-blue-500/10"
                    : "border-gray-200 bg-white hover:border-blue-300 dark:border-panel-line dark:bg-panel-dark dark:hover:border-blue-400/40"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className={`grid h-9 w-9 flex-none place-items-center rounded-full ${on ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300"}`}>{t.icon}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900 dark:text-gray-50">{t.label}</span>
                  {t.count ? (
                    <span data-testid={`nav-count-${t.id}`} className="flex-none rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold tabular-nums text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                      {t.count}
                      <span className="sr-only"> {t.countLabel ?? ""}</span>
                    </span>
                  ) : null}
                  {t.mark ? (
                    <span className={`h-2.5 w-2.5 flex-none rounded-full ${t.mark === "error" ? "bg-red-500" : "bg-amber-500"}`}>
                      <span className="sr-only">{t.mark === "error" ? "Needs attention" : "Unsaved changes"}</span>
                    </span>
                  ) : null}
                </span>
                <span className="flex min-h-7 items-center gap-2.5">
                  {t.visual}
                  {t.value ? <span className="whitespace-nowrap text-base font-bold tabular-nums text-gray-900 dark:text-gray-50">{t.value}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
