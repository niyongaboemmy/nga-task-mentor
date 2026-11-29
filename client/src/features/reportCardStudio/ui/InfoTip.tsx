import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Info } from "lucide-react";
import { glossaryEntry } from "../glossary/studioGlossary";
import { openLearnMore, useLearnMoreAvailable } from "../glossary/learnMore";
import { useMotionSafe } from "./motion";
import { STUDIO_STRINGS as T } from "./strings";

/**
 * Info icon with a glossary explanation (plan section 9): 16 px, opens on
 * hover or keyboard focus, on tap for touch; "Learn more" opens the help
 * article in the guide panel when the help centre is registered.
 */
export default function InfoTip({ term, className = "" }: { term: string; className?: string }) {
  const entry = glossaryEntry(term);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const id = useId();
  const canLearn = useLearnMoreAvailable();
  const m = useMotionSafe();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Esc puts focus back on the icon: that focus must not reopen the bubble. */
  const skipFocus = useRef(false);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const w = bubble.current?.offsetWidth ?? 260;
      const h = bubble.current?.offsetHeight ?? 80;
      const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      const top = r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8;
      setPos({ top, left });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  // Esc dismisses the bubble however it was opened (hover, focus or tap: WCAG 1.4.13).
  useEffect(() => {
    if (!open && !pinned) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (closeTimer.current) clearTimeout(closeTimer.current);
      setPinned(false);
      setOpen(false);
      if (document.activeElement !== btn.current && !bubble.current?.contains(document.activeElement)) return;
      skipFocus.current = true;
      btn.current?.focus();
      skipFocus.current = false;
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, pinned]);

  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (btn.current?.contains(e.target as Node) || bubble.current?.contains(e.target as Node)) return;
      setPinned(false);
      setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [pinned]);

  if (!entry) return null;
  const show = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hide = () => {
    if (pinned) return;
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`inline-grid h-4 w-4 flex-none place-items-center rounded-full align-middle text-[var(--muted,#64748b)] hover:text-[var(--accent-text,#2563eb)] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${className}`}
        aria-label={T.info(entry.term)}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={() => {
          if (!skipFocus.current) show();
        }}
        onBlur={hide}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((p) => !p);
          setOpen(true);
        }}
      >
        <Info size={14} aria-hidden="true" />
      </button>
      {createPortal(
        <AnimatePresence>
          {open ? (
            <motion.div
              ref={bubble}
              id={id}
              role="tooltip"
              onMouseEnter={show}
              onMouseLeave={hide}
              initial={{ opacity: 0, y: m.px(4) }}
              animate={{ opacity: pos ? 1 : 0, y: 0 }}
              exit={{ opacity: 0 }}
              transition={m.t(0.12)}
              style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
              className="z-tooltip w-64 rounded-2xl border border-gray-200 bg-white px-3 py-2.5 text-left text-xs leading-relaxed text-text-primary-light dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark"
            >
              <b className="mb-0.5 block text-[13px] font-semibold">{entry.term}</b>
              <span>{entry.text}</span>
              {canLearn && entry.article ? (
                <button
                  type="button"
                  className="mt-1.5 block rounded-full font-semibold text-blue-600 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-400"
                  onClick={() => {
                    openLearnMore(entry.article!, term);
                    setPinned(false);
                    setOpen(false);
                  }}
                >
                  {T.learnMore}
                </button>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
