import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, RotateCcw } from "lucide-react";
import type { ReportCardBuilderKind } from "../../../services/reportCardApi";
import type { WeightSubject } from "../../../services/reportCardControlsApi";
import { showWeight, stepWeight, type WeightLimits } from "./subjectWeights";

/**
 * A subject's weight on the sample card: a chip in the subject's row
 * (WeightChip) that opens a small editor next to it (WeightPopover): type or
 * step the weight, pick a usual value, go back to the default, see what the
 * weight does to the overall average, Save or Cancel. Enter saves, Escape
 * cancels. Flat, blue only; the popover is portaled to <body>, so the scaled
 * card can't clip it and it never prints.
 */

const SOURCE_LABEL: Record<WeightSubject["source"], string> = { mis: "From Amashuri", school: "Set by your school", default: "Default" };
const PRESETS: Record<ReportCardBuilderKind, number[]> = { normal: [0.5, 1, 1.5, 2, 3], tvet: [30, 60, 80, 100, 120] };

/** Screen-only looks of the chips: printed, a chip is just its number. */
export const WEIGHT_CHIP_CSS = `
  .rc-weight-chip { font: inherit; font-weight: 700; line-height: 1.3; border: 1px solid #BFDBFE; background: #EFF6FF; color: #1D4ED8; border-radius: 999px; padding: 1px 6px; cursor: pointer; white-space: nowrap; transition: background-color .12s, border-color .12s; }
  .rc-weight-chip:hover, .rc-weight-chip[aria-expanded="true"] { background: #DBEAFE; border-color: #2563EB; }
  .rc-weight-chip:focus-visible { outline: 2px solid #2563EB; outline-offset: 1px; }
  .rc-weight-chip[data-changed="true"] { background: #2563EB; border-color: #2563EB; color: #fff; }
  .rc-weight-chip[aria-busy="true"] { cursor: progress; animation: rc-weight-busy 1s ease-in-out infinite; }
  .rc-weight-chip[data-readonly="true"] { cursor: default; border-color: #E5E7EB; background: #F9FAFB; color: #4B5563; }
  .rc-weight-chip[data-plain="true"][data-readonly="true"] { border-color: transparent; background: transparent; color: inherit; font-weight: inherit; padding: 0; }
  @keyframes rc-weight-busy { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
  @media (prefers-reduced-motion: reduce) { .rc-weight-chip[aria-busy="true"] { animation: none; opacity: .5; } }
  @media print {
    .rc-weight-chip { border-color: transparent !important; background: transparent !important; color: inherit !important; padding: 0 !important; animation: none !important; }
    .rc-weight-pop { display: none !important; }
  }
`;

export function WeightChip({
  subjectId,
  name,
  weight,
  variant,
  open = false,
  busy = false,
  changed = false,
  readOnlyReason,
  onOpen,
}: {
  subjectId: number;
  name: string;
  weight: number;
  /** tvet: the weight column's own cell (just the number). normal: "×1" by the subject's name. */
  variant: ReportCardBuilderKind;
  open?: boolean;
  busy?: boolean;
  /** Showing a weight being tried, not saved yet. */
  changed?: boolean;
  /** Set = the chip can't be used; said in its tooltip. */
  readOnlyReason?: string | null;
  onOpen: (anchor: HTMLElement) => void;
}) {
  const text = variant === "tvet" ? showWeight(weight) : `×${showWeight(weight)}`;
  const size: CSSProperties = variant === "tvet" ? {} : { fontSize: 9 };
  if (readOnlyReason) {
    return (
      <span
        className="rc-weight-chip"
        data-readonly="true"
        data-plain={variant === "tvet" || undefined}
        data-testid={`weight-chip-${subjectId}`}
        title={readOnlyReason}
        aria-label={`${name}: weight ${showWeight(weight)}. ${readOnlyReason}`}
        style={{ display: "inline-block", ...size }}
        onClick={(e) => e.stopPropagation()}
      >
        {text}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="rc-weight-chip"
      data-testid={`weight-chip-${subjectId}`}
      data-changed={changed || undefined}
      aria-label={`${name}: weight ${showWeight(weight)}. Change`}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-busy={busy || undefined}
      disabled={busy}
      title={busy ? "Saving…" : "Change this weight"}
      style={size}
      onClick={(e) => {
        // The row behind opens the subject's details: the chip only opens its editor.
        e.stopPropagation();
        onOpen(e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
      }}
    >
      {text}
    </button>
  );
}

const MARGIN = 8;
const RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
const STEP_BTN = `inline-flex h-10 w-10 flex-none items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 transition-colors hover:border-blue-400 hover:text-blue-700 disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-100 ${RING}`;

export function WeightPopover({
  anchor,
  subject,
  builder,
  limits,
  defaultWeight,
  text,
  onText,
  problem,
  canSave,
  canReset,
  preview,
  onSave,
  onReset,
  onCancel,
}: {
  /** The chip the editor belongs to. */
  anchor: HTMLElement | null;
  subject: WeightSubject;
  builder: ReportCardBuilderKind;
  limits: WeightLimits;
  defaultWeight: number;
  /** What is typed. */
  text: string;
  onText: (next: string) => void;
  /** What is wrong with it; null when it can be saved. */
  problem: string | null;
  canSave: boolean;
  canReset: boolean;
  /** The sample's overall figure with the typed weight, and as saved. */
  preview: { now: number | null; was: number | null } | null;
  onSave: () => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const id = useId();
  const tvet = builder === "tvet";

  useLayoutEffect(() => {
    const place = () => {
      const a = anchor?.getBoundingClientRect();
      if (!a) return;
      const b = box.current?.getBoundingClientRect();
      const w = b?.width ?? 300;
      const h = b?.height ?? 280;
      const below = a.bottom + 6 + h <= window.innerHeight - MARGIN || a.top - h - 6 < MARGIN;
      const left = Math.max(MARGIN, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - MARGIN));
      setPos({ top: Math.max(MARGIN, below ? a.bottom + 6 : a.top - h - 6), left });
    };
    place();
    let raf = requestAnimationFrame(place);
    // An anchor that is itself moved by a scroll listener (the Studio's marker) may move
    // after this one has run: place now, and once more on the next frame.
    const follow = () => {
      place();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [anchor, problem, preview]);

  // Start in the field; give the focus back to the chip when the editor closes.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
    return () => {
      if (anchor && document.contains(anchor)) anchor.focus();
    };
  }, [anchor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      onCancel();
    };
    // Escape belongs to the editor alone: caught on the way down, so the page behind
    // (the Studio's own Escape, a dialog under the card) doesn't also act on it.
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [onCancel]);

  const typed = Number(text.trim().replace(",", "."));
  const presets = PRESETS[builder].filter((p) => p >= limits.min && p <= limits.max);
  const pct = (n: number | null) => (n == null ? "–" : `${showWeight(n)}%`);
  const sourceTone =
    subject.source === "default"
      ? "border-gray-200 bg-gray-50 text-gray-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-300"
      : "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300";

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-labelledby={`${id}-title`}
      data-testid="weight-popover"
      className="rc-weight-pop w-[21rem] max-w-[calc(100vw-1rem)] rounded-2xl border border-gray-200 bg-white p-4 text-gray-800 dark:border-white/15 dark:bg-gray-900 dark:text-gray-100"
      style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999, zIndex: 1000 }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p id={`${id}-title`} className="truncate text-sm font-semibold" title={subject.name}>
            {subject.name}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {subject.code ? `${subject.code} · ` : ""}
            {tvet ? "Module weight" : "Weight in the overall average"}
          </p>
        </div>
        <span data-testid="weight-source" className={`flex-none whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${sourceTone}`}>
          {SOURCE_LABEL[subject.source]}
        </span>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button type="button" className={STEP_BTN} aria-label="Lower the weight" data-testid="weight-minus" disabled={Number.isFinite(typed) && typed <= limits.min} onClick={() => onText(showWeight(stepWeight(text, -1, limits)))}>
          <Minus className="h-4 w-4" aria-hidden />
        </button>
        <input
          ref={input}
          type="text"
          inputMode={tvet ? "numeric" : "decimal"}
          autoComplete="off"
          value={text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (canSave) onSave();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              onText(showWeight(stepWeight(text, e.key === "ArrowUp" ? 1 : -1, limits)));
            }
          }}
          aria-label={`Weight of ${subject.name}`}
          aria-invalid={problem ? true : undefined}
          aria-describedby={`${id}-help`}
          data-testid="weight-input"
          className={`h-10 min-w-0 flex-1 rounded-full border bg-white px-3 text-center text-base font-semibold tabular-nums text-gray-900 dark:bg-white/[0.04] dark:text-gray-100 ${RING} ${
            problem ? "border-red-400 dark:border-red-500/60" : "border-gray-200 focus:border-blue-400 dark:border-white/10"
          }`}
        />
        <button type="button" className={STEP_BTN} aria-label="Raise the weight" data-testid="weight-plus" disabled={Number.isFinite(typed) && typed >= limits.max} onClick={() => onText(showWeight(stepWeight(text, 1, limits)))}>
          <Plus className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {presets.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Usual weights">
          {presets.map((p) => {
            const on = typed === p;
            return (
              <button
                key={p}
                type="button"
                aria-pressed={on}
                data-testid={`weight-preset-${p}`}
                onClick={() => onText(showWeight(p))}
                className={`min-h-8 rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors ${RING} ${
                  on ? "border-blue-600 bg-blue-600 text-white" : "border-gray-200 text-gray-700 hover:border-blue-400 hover:text-blue-700 dark:border-white/10 dark:text-gray-200"
                }`}
              >
                {tvet ? p : `×${p}`}
              </button>
            );
          })}
        </div>
      )}

      <div id={`${id}-help`} className="mt-3 min-h-[2.25rem] text-xs leading-relaxed">
        {problem ? (
          <p role="alert" data-testid="weight-problem" className="font-medium text-red-600 dark:text-red-400">
            {problem}
          </p>
        ) : preview && preview.now != null ? (
          <p data-testid="weight-preview" className="text-gray-600 dark:text-gray-300" aria-live="polite">
            {tvet ? "Overall percentage" : "Overall average"} with this weight: <strong className="text-blue-700 dark:text-blue-300">{pct(preview.now)}</strong>
            {preview.was != null && preview.was !== preview.now ? ` (was ${pct(preview.was)})` : preview.was != null ? " (no change)" : ""}
          </p>
        ) : null}
        {!problem && tvet && <p className="mt-1 text-gray-500 dark:text-gray-400">Saved in Amashuri: every class that takes this module uses it.</p>}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onReset}
          disabled={!canReset}
          data-testid="weight-reset"
          title={`Back to the default weight (${showWeight(defaultWeight)})`}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-2 text-xs font-semibold text-blue-700 transition-colors hover:underline disabled:text-gray-400 disabled:no-underline dark:text-blue-300 dark:disabled:text-gray-600 ${RING}`}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset to default
        </button>
        <span className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            data-testid="weight-cancel"
            className={`inline-flex min-h-10 items-center rounded-full border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 transition-colors hover:border-blue-400 hover:text-blue-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-100 ${RING}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={!canSave}
            data-testid="weight-save"
            className={`inline-flex min-h-10 items-center rounded-full bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40 ${RING}`}
          >
            Save
          </button>
        </span>
      </div>
    </div>,
    document.body,
  );
}
