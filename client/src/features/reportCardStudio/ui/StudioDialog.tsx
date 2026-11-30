import { useEffect, useRef, type ReactNode } from "react";
import { motion } from "framer-motion";
import StudioPortal from "./StudioPortal";
import { useMotionSafe } from "./motion";

/**
 * Studio modal: scrim, focus trapped inside, Esc closes the top layer,
 * focus returns to where it was. Rendered only while open.
 */
export default function StudioDialog({
  label,
  onClose,
  children,
  wide,
  closeOnScrim = true,
  className = "",
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  closeOnScrim?: boolean;
  /** Extra classes on the dialog box (e.g. a custom layout). */
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const m = useMotionSafe();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("[autofocus], input, button, select, textarea, [tabindex]:not([tabindex='-1'])");
    first?.focus();
    return () => prev?.focus?.();
  }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !ref.current) return;
    const f = Array.from(ref.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])"));
    if (!f.length) return;
    const a = f[0];
    const z = f[f.length - 1];
    if (e.shiftKey && document.activeElement === a) {
      e.preventDefault();
      z.focus();
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault();
      a.focus();
    }
  };
  return (
    <StudioPortal>
      <motion.div className="rcs-scrim" style={{ zIndex: 71 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={m.t(0.12)} onClick={closeOnScrim ? onClose : undefined} />
      <div className="rcs-dialog-wrap">
        <motion.div
          ref={ref}
          className={`rcs-dialog${wide ? " wide" : ""}${className ? ` ${className}` : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onKeyDown={onKeyDown}
          initial={{ opacity: 0, y: m.px(8) }}
          animate={{ opacity: 1, y: 0 }}
          transition={m.t(0.16)}
        >
          {children}
        </motion.div>
      </div>
    </StudioPortal>
  );
}
