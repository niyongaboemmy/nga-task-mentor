/* eslint-disable react-refresh/only-export-components -- motion primitives and their helpers belong together */
/**
 * Motion primitives (plan 8.7): quick, purposeful, and reduced-motion aware
 * (movement becomes an instant change; fades stay at or under 100 ms).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion, type Transition } from "framer-motion";

export function useMotionSafe() {
  const reduce = !!useReducedMotion();
  return {
    reduce,
    /** A transition, shortened to a <= 100 ms fade when motion is reduced. */
    t: (duration: number, extra: Transition = {}): Transition => (reduce ? { duration: Math.min(0.1, duration) } : { duration, ease: "easeOut", ...extra }),
    /** Pixels to move, 0 when motion is reduced. */
    px: (n: number) => (reduce ? 0 : n),
  };
}

/** Drawer panes at <= 1240 px: slide + fade, 200 ms. */
export function PaneTransition({ open, side, children, className = "", label, onKeyDown }: { open: boolean; side: "left" | "right"; children: ReactNode; className?: string; label: string; onKeyDown?: (e: React.KeyboardEvent) => void }) {
  const m = useMotionSafe();
  const off = side === "left" ? -m.px(40) : m.px(40);
  return (
    <AnimatePresence>
      {open ? (
        <motion.aside
          key="pane"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className={className}
          initial={{ opacity: 0, x: off }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: off }}
          transition={m.t(0.2)}
          onKeyDown={onKeyDown}
        >
          {children}
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}

/** Step change: content slides 12 px in the direction of travel + fade, 180 ms. */
export function StepTransition({ stepKey, direction, children, className = "" }: { stepKey: string | number; direction: 1 | -1; children: ReactNode; className?: string }) {
  const m = useMotionSafe();
  return (
    <AnimatePresence mode="wait" initial={false} custom={direction}>
      <motion.div
        key={stepKey}
        className={className}
        initial={{ opacity: 0, x: m.px(12) * direction }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -m.px(12) * direction }}
        transition={m.t(0.18)}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** Content that replaces a skeleton: cross-fade (160 ms), optional rise and stagger index. */
export function FadeIn({ children, className = "", rise = 0, index = 0, duration = 0.16 }: { children: ReactNode; className?: string; rise?: number; index?: number; duration?: number }) {
  const m = useMotionSafe();
  return (
    <motion.div className={className} initial={{ opacity: 0, y: m.px(rise) }} animate={{ opacity: 1, y: 0 }} transition={m.t(duration, { delay: m.reduce ? 0 : index * 0.04 })}>
      {children}
    </motion.div>
  );
}

/** Fades presence in and out (overlays, scrims). */
export function Presence({ show, children }: { show: boolean; children: ReactNode }) {
  const m = useMotionSafe();
  return (
    <AnimatePresence>
      {show ? (
        <motion.div key="p" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={m.t(0.12)}>
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** A number that counts up to its value over 300 ms (dry-run results); instant when motion is reduced. */
export function CountUp({ value, format = (n) => String(Math.round(n)), duration = 300 }: { value: number; format?: (n: number) => string; duration?: number }) {
  const reduce = !!useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reduce) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      setShown(a + (value - a) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduce]);
  return <>{format(shown)}</>;
}

/** Publish success: a check mark that draws itself (400 ms). */
export function CheckDraw({ size = 40 }: { size?: number }) {
  const m = useMotionSafe();
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth="3" />
      <motion.path d="M12 21 l6 6 l11 -13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: m.reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={m.t(0.4)} />
    </svg>
  );
}
