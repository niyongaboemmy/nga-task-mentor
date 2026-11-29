import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Info } from "lucide-react";
import type { Requirement } from "../../../vendor/report-card-engine";
import { useMotionSafe } from "../../reportCardStudio/ui/motion";
import { ruleText } from "../model/values";
import { DE_STRINGS as T } from "../strings";

/**
 * The info icon on every requirement column (plan 11.2): the requirement's
 * help, who enters it, whether it blocks approval and its validation rule.
 * Opens on hover, focus or tap; Esc closes.
 */
export default function RequirementTip({ requirement, title, className = "" }: { requirement: Requirement; title?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const id = useId();
  const m = useMotionSafe();
  const who = T.enteredBy[requirement.entered_by] ?? requirement.entered_by.replace(/_/g, " ");
  const rule = ruleText(requirement);
  const label = title ?? requirement.label;

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = bubble.current?.offsetWidth ?? 264;
    const h = bubble.current?.offsetHeight ?? 96;
    setPos({
      left: Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)),
      top: r.bottom + 8 + h < window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - h - 8),
    });
  }, [open]);

  useLayoutEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (btn.current?.contains(e.target as Node) || bubble.current?.contains(e.target as Node)) return;
      setPinned(false);
      setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [pinned]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        tabIndex={-1}
        aria-label={T.tip.info(label)}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => !pinned && setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => !pinned && setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setPinned(false);
            setOpen(false);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((p) => !p);
          setOpen(true);
        }}
        className={`inline-grid h-4 w-4 flex-none place-items-center rounded-full text-gray-400 hover:text-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-gray-500 dark:hover:text-blue-400 ${className}`}
      >
        <Info size={13} aria-hidden="true" />
      </button>
      {createPortal(
        <AnimatePresence>
          {open ? (
            <motion.div
              ref={bubble}
              id={id}
              role="tooltip"
              initial={{ opacity: 0, y: m.px(-4) }}
              animate={{ opacity: pos ? 1 : 0, y: 0 }}
              exit={{ opacity: 0 }}
              transition={m.t(0.12)}
              style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
              className="z-tooltip w-[264px] rounded-2xl border border-gray-200 bg-white px-3 py-2.5 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-text-primary-light dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark"
            >
              <b className="mb-0.5 block text-[13px] font-semibold">{label}</b>
              <span className="block">{requirement.help}</span>
              <span className="mt-1.5 block text-text-secondary-light dark:text-text-secondary-dark">
                {T.tip.enteredBy(who)} {requirement.required ? T.tip.required : T.tip.optional}
              </span>
              {rule ? <span className="mt-0.5 block text-text-secondary-light dark:text-text-secondary-dark">{T.tip.rule(rule)}</span> : null}
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
