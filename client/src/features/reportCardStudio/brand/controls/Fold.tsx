import { useEffect, useId, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useMotionSafe } from "../../ui/motion";
import { brandUi, useBrandUi } from "../brandUi";

/**
 * A collapsible brand kit section. Open state is per viewer (brandUi);
 * `focusAt` scrolls the fold into view and outlines it briefly (used when a
 * line is clicked on the card).
 */
export default function Fold({ id, title, extra, children, focusAt }: { id: string; title: ReactNode; extra?: ReactNode; children: ReactNode; focusAt?: number | null }) {
  const open = useBrandUi((s) => !!s.folds[id]);
  const m = useMotionSafe();
  const bodyId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusAt || !ref.current) return;
    const el = ref.current;
    el.scrollIntoView({ block: "nearest", behavior: m.reduce ? "auto" : "smooth" });
    el.classList.add("focus");
    const t = setTimeout(() => el.classList.remove("focus"), 1400);
    return () => clearTimeout(t);
  }, [focusAt, m.reduce]);

  return (
    <div className="rcb-fold" data-open={open} ref={ref}>
      <button type="button" className="rcb-sum" aria-expanded={open} aria-controls={bodyId} onClick={() => brandUi.setFold(id, !open)}>
        <span className="inline-flex min-w-0 items-center gap-1.5">{title}</span>
        <span className="inline-flex items-center gap-2">
          {extra}
          <ChevronDown size={14} className="chev" aria-hidden="true" />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="b"
            id={bodyId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={m.t(0.18)}
            style={{ overflow: "hidden" }}
          >
            <div className="rcb-body">{children}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
