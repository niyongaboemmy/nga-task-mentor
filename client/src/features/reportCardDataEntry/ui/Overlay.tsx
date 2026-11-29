import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useMotionSafe } from "../../reportCardStudio/ui/motion";

/**
 * Flat overlays for data entry (no shadows, rounded, light and dark):
 * EntryDialog is centred, EntrySheet slides in from the right. Both trap
 * focus, close on Esc and give focus back to where it was.
 */

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

function useTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const el = ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE);
      el?.focus();
    }, 0);
    return () => {
      clearTimeout(t);
      prev?.focus?.();
    };
  }, [open]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !ref.current) return;
    const f = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return { ref, onKeyDown };
}

function Header({ title, subtitle, onClose }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-panel-line">
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-sm text-text-secondary-light dark:text-text-secondary-dark">{subtitle}</p> : null}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="grid h-8 w-8 flex-none place-items-center rounded-full text-text-secondary-light hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-text-secondary-dark dark:hover:bg-white/10"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function EntryDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
  busy,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  busy?: boolean;
}) {
  const m = useMotionSafe();
  const { ref, onKeyDown } = useTrap(open, onClose);
  const width = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-3xl", xl: "max-w-5xl" }[size];
  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" key="dlg">
          <motion.div className="absolute inset-0 bg-black/40 dark:bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={m.t(0.12)} onClick={onClose} />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-busy={busy || undefined}
            aria-label={typeof title === "string" ? title : undefined}
            onKeyDown={onKeyDown}
            initial={{ opacity: 0, y: m.px(8) }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: m.px(8) }}
            transition={m.t(0.16)}
            className={`relative flex max-h-[min(88dvh,820px)] w-full ${width} flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark`}
          >
            <Header title={title} subtitle={subtitle} onClose={onClose} />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
            {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 px-5 py-3 dark:border-panel-line">{footer}</div> : null}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

export function EntrySheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 720,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const m = useMotionSafe();
  const { ref, onKeyDown } = useTrap(open, onClose);
  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[1000] flex justify-end" key="sheet">
          <motion.div className="absolute inset-0 bg-black/30 dark:bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={m.t(0.12)} onClick={onClose} />
          <motion.aside
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === "string" ? title : undefined}
            onKeyDown={onKeyDown}
            initial={{ opacity: 0, x: m.px(40) }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: m.px(40) }}
            transition={m.t(0.2)}
            style={{ maxWidth: width }}
            className="relative flex h-full w-full flex-col border-l border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark"
          >
            <Header title={title} subtitle={subtitle} onClose={onClose} />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
            {footer ? <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-5 py-3 dark:border-panel-line">{footer}</div> : null}
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

/** Flat rounded-full buttons used across data entry. */
export function Pill({
  children,
  onClick,
  variant = "secondary",
  disabled,
  busy,
  title,
  type = "button",
  className = "",
  ...rest
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
  busy?: boolean;
  title?: string;
  type?: "button" | "submit";
  className?: string;
  [attr: `aria-${string}` | `data-${string}`]: string | boolean | undefined;
}) {
  const tone = {
    primary: "bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600",
    secondary:
      "border border-gray-200 bg-white text-text-primary-light hover:bg-gray-50 dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark dark:hover:bg-white/5",
    ghost: "text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5",
    danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50 dark:border-red-500/30 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-500/10",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || busy}
      title={title}
      aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 ${tone} ${className}`}
      {...rest}
    >
      {busy ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
