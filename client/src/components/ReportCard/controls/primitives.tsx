import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, Loader2 } from "lucide-react";

/**
 * Small shared controls of the report card screens (settings, workbench,
 * sample card): a help tip and a compact switch. Flat, blue only.
 */

const RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
const MARGIN = 8;

/**
 * A "?" that explains a setting. Opens on hover and keyboard focus, and
 * toggles on tap (touch has no hover); Escape or a tap elsewhere closes it.
 * The bubble is portaled to <body>, so a scrolling table can't clip it.
 */
export function InfoTip({ text, label = "What is this?", className = "" }: { text: ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const id = useId();
  const shown = open || pinned;

  useLayoutEffect(() => {
    if (!shown) return;
    const place = () => {
      const a = btn.current?.getBoundingClientRect();
      if (!a) return;
      const b = bubble.current?.getBoundingClientRect();
      const w = b?.width ?? 260;
      const h = b?.height ?? 60;
      const above = a.top - h - 6 >= MARGIN;
      const left = Math.max(MARGIN, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - MARGIN));
      setPos({ top: above ? a.top - h - 6 : a.bottom + 6, left });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setPinned(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (btn.current?.contains(e.target as Node) || bubble.current?.contains(e.target as Node)) return;
      setPinned(false);
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [shown]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-describedby={shown ? id : undefined}
        aria-expanded={shown}
        data-testid="info-tip"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned((p) => !p);
        }}
        className={`inline-flex h-6 w-6 flex-none items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-blue-50 hover:text-blue-700 dark:text-gray-500 dark:hover:bg-white/10 dark:hover:text-blue-300 ${RING} ${className}`}
      >
        <HelpCircle className="h-4 w-4" aria-hidden />
      </button>
      {shown
        ? createPortal(
            <div
              ref={bubble}
              id={id}
              role="tooltip"
              style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999, zIndex: 1000 }}
              className="max-w-[min(20rem,calc(100vw-1rem))] rounded-2xl border border-gray-200 bg-white px-3 py-2 text-xs leading-relaxed text-gray-700 dark:border-white/15 dark:bg-gray-900 dark:text-gray-200"
            >
              {text}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/**
 * A compact switch. `busy` shows a spinner in the knob while its change is
 * being saved; `disabledReason` is read out and shown as the title when the
 * switch can't be used.
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  busy = false,
  disabledReason,
  size = "md",
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name (the visible label lives next to the switch). */
  label: string;
  disabled?: boolean;
  busy?: boolean;
  disabledReason?: string;
  size?: "sm" | "md";
  testId?: string;
}) {
  const off = disabled || busy;
  const track = size === "sm" ? "h-5 w-9" : "h-6 w-11";
  const knob = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  const move = size === "sm" ? (checked ? "translate-x-[1.125rem]" : "translate-x-1") : checked ? "translate-x-6" : "translate-x-1";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={disabled && disabledReason ? `${label}. ${disabledReason}` : label}
      aria-busy={busy || undefined}
      title={disabled ? disabledReason : undefined}
      disabled={off}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex ${track} flex-none items-center rounded-full transition-colors ${RING} ${checked ? "bg-blue-600" : "bg-gray-300 dark:bg-white/20"} ${
        disabled ? "cursor-not-allowed opacity-40" : busy ? "cursor-progress" : ""
      }`}
    >
      <span className={`inline-flex ${knob} items-center justify-center rounded-full bg-white transition-transform ${move}`}>
        {busy ? <Loader2 className="h-3 w-3 animate-spin text-blue-600" aria-hidden /> : null}
      </span>
    </button>
  );
}

/** A small flat status chip (blue = on / informational, gray = neutral, amber = needs attention). */
export function Chip({ tone = "gray", children, title, testId }: { tone?: "blue" | "gray" | "amber"; children: ReactNode; title?: string; testId?: string }) {
  const tones = {
    blue: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300",
    gray: "border-gray-200 bg-gray-50 text-gray-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-300",
    amber: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
  } as const;
  return (
    <span title={title} data-testid={testId} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tones[tone]}`}>
      {children}
    </span>
  );
}
