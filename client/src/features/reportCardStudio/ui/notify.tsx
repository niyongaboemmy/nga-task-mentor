/* eslint-disable react-refresh/only-export-components -- the toaster and its helpers belong together */
/**
 * Studio notifications on react-toastify (plan 8.4): their own container,
 * bottom centre above the floating view bar, at most 3 visible. Every
 * action outcome goes through these helpers: success (with Undo when the
 * action can be reversed), error (with a recovery action), sticky warnings.
 */
import { ToastContainer, toast, type Id, type ToastOptions } from "react-toastify";
import { toastWithUndo } from "../../../components/ui/UndoToast";
import { useEffect } from "react";
import { useTheme } from "../../../contexts/ThemeContext";
import { flushCarriedToasts } from "./carryToast";

export const STUDIO_TOASTS = "rc-studio";
const base: ToastOptions = { containerId: STUDIO_TOASTS };

function ActionBody({ message, detail, actionLabel, onAction, closeToast }: { message: string; detail?: string; actionLabel?: string; onAction?: () => void; closeToast?: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm">{message}</div>
        {detail ? <div className="mt-0.5 text-xs opacity-80">{detail}</div> : null}
      </div>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={() => {
            onAction();
            closeToast?.();
          }}
          className="flex-shrink-0 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export interface ActionOpts {
  id?: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const notify = {
  /** A result, optionally with Undo (kept 2.6 s like every edit toast). */
  success(message: string, opts: { undo?: () => void; id?: string; detail?: string } = {}): Id {
    if (opts.undo) return toastWithUndo(message, opts.undo, { ...base, toastId: opts.id, autoClose: 2600 });
    return toast.success(({ closeToast }) => <ActionBody message={message} detail={opts.detail} closeToast={closeToast} />, { ...base, toastId: opts.id });
  },
  /** A reversible edit: short label + Undo, 2.6 s. */
  undo(message: string, onUndo: () => void): Id {
    return toastWithUndo(message, onUndo, { ...base, autoClose: 2600 });
  },
  info(message: string, opts: ActionOpts = {}): Id {
    return toast.info(({ closeToast }) => <ActionBody message={message} {...opts} closeToast={closeToast} />, { ...base, toastId: opts.id, autoClose: 2600 });
  },
  /** Errors name what failed and offer a way out (Retry, Show all, ...). */
  error(message: string, opts: ActionOpts & { sticky?: boolean } = {}): Id {
    return toast.error(({ closeToast }) => <ActionBody message={message} {...opts} closeToast={closeToast} />, {
      ...base,
      toastId: opts.id,
      autoClose: opts.sticky ? false : 6000,
    });
  },
  /** Stays until dismissed or resolved (repeated save failures, conflicts). */
  sticky(message: string, opts: ActionOpts & { kind?: "warning" | "error" | "info" } = {}): Id {
    const kind = opts.kind || "warning";
    const render = ({ closeToast }: { closeToast?: () => void }) => <ActionBody message={message} {...opts} closeToast={closeToast} />;
    const o: ToastOptions = { ...base, toastId: opts.id, autoClose: false, closeOnClick: false };
    return kind === "error" ? toast.error(render, o) : kind === "info" ? toast.info(render, o) : toast.warning(render, o);
  },
  /** A long task: create with loading(), then update with done() / fail(). */
  loading(message: string, id?: string): Id {
    return toast.loading(message, { ...base, toastId: id });
  },
  /** Update a loading toast's text (e.g. "Preparing 32 cards… 12/32"). */
  progress(id: Id, message: string) {
    toast.update(id, { ...base, render: message });
  },
  done(id: Id, message: string) {
    toast.update(id, { ...base, render: message, type: "success", isLoading: false, autoClose: 2600 });
  },
  fail(id: Id, message: string) {
    toast.update(id, { ...base, render: message, type: "error", isLoading: false, autoClose: 6000 });
  },
  dismiss(id?: Id) {
    if (id == null) toast.dismiss({ containerId: STUDIO_TOASTS });
    else toast.dismiss(id);
  },
};

/** The Studio's toast container: bottom centre, 78 px up (above the view bar), max 3. */
export function StudioToaster({ carry = true }: { carry?: boolean }) {
  const { theme } = useTheme();
  // Toasts raised just before the page changed (carryToast) show here; the
  // loading frame passes carry={false} because the shell's toaster replaces it.
  useEffect(() => {
    if (!carry) return;
    const t = setTimeout(flushCarriedToasts, 0);
    return () => clearTimeout(t);
  }, [carry]);
  return (
    <ToastContainer
      containerId={STUDIO_TOASTS}
      position="bottom-center"
      limit={3}
      autoClose={2600}
      hideProgressBar
      newestOnTop
      closeOnClick={false}
      pauseOnHover
      pauseOnFocusLoss
      theme={theme}
      className="rcs-toaster"
      style={{ bottom: "calc(78px + env(safe-area-inset-bottom, 0px))" }}
    />
  );
}
