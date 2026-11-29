/**
 * Template status pill (Draft · Live vN · Live vN · edits not live ·
 * Archived). The colour and text cross-fade when the status flips, e.g.
 * right after a publish (plan 8.7: 400 ms, instant with reduced motion).
 */
import { AnimatePresence, motion } from "framer-motion";
import { useMotionSafe } from "../ui/motion";
import InfoTip from "../ui/InfoTip";
import { statusOf, type StatusInput } from "./helpers";

export default function StatusPill({ info = false, ...s }: StatusInput & { info?: boolean }) {
  const m = useMotionSafe();
  const { tone, text } = statusOf(s);
  return (
    <span className="inline-flex items-center gap-1">
      <span className="relative inline-grid" aria-live="polite">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={`${tone}:${text}`}
            className={`rcs-pill ${tone}`}
            initial={{ opacity: 0, scale: m.reduce ? 1 : 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={m.t(0.4)}
          >
            {text}
          </motion.span>
        </AnimatePresence>
      </span>
      {info ? <InfoTip term="draft_live" /> : null}
    </span>
  );
}
