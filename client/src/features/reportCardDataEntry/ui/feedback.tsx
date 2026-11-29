/* eslint-disable react-refresh/only-export-components -- toast helpers and their body belong together */
/**
 * Toasts for data entry, on their own container (<DataEntryToaster/>,
 * mounted by DataEntryTab and the My comments page): bottom centre, at most
 * three, flat (no shadow, no progress bar), as plan §8.4 asks. Every action
 * outcome goes through these: success with Undo when reversible, errors with
 * a recovery action, a progress toast for long bulk work. Buttons are
 * rounded-full and flat.
 */
import { ToastContainer, toast, type Id, type ToastOptions } from "react-toastify";
import { useTheme } from "../../../contexts/ThemeContext";

export const DATA_ENTRY_TOASTS = "rc-data-entry";
const base: ToastOptions = { containerId: DATA_ENTRY_TOASTS };

const TOASTER_CSS = `.rcde-toaster .Toastify__toast{box-shadow:none!important;border:1px solid #E2E8F0;border-radius:16px}
.dark .rcde-toaster .Toastify__toast{border-color:rgba(255,255,255,.07);background:#12151c}`;

/** The data-entry toast container (mount once per page that uses feedback). */
export function DataEntryToaster() {
  const { theme } = useTheme();
  return (
    <>
      <style>{TOASTER_CSS}</style>
      <ToastContainer
        containerId={DATA_ENTRY_TOASTS}
        position="bottom-center"
        limit={3}
        autoClose={2600}
        hideProgressBar
        newestOnTop
        closeOnClick={false}
        pauseOnHover
        pauseOnFocusLoss
        theme={theme}
        className="rcde-toaster"
      />
    </>
  );
}

function Body({ message, detail, actionLabel, onAction, closeToast }: { message: string; detail?: string; actionLabel?: string; onAction?: () => void; closeToast?: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm">{message}</div>
        {detail ? <div className="mt-0.5 text-xs opacity-80">{detail}</div> : null}
      </div>
      {actionLabel && onAction ? (
        <button
          type="button"
          data-testid="toast-action"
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

export interface FeedbackAction {
  id?: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const feedback = {
  success(message: string, opts: { undo?: () => void; id?: string; detail?: string } = {}): Id {
    return toast.success(({ closeToast }) => <Body message={message} detail={opts.detail} actionLabel={opts.undo ? "Undo" : undefined} onAction={opts.undo} closeToast={closeToast} />, {
      ...base,
      toastId: opts.id,
      autoClose: opts.undo ? 6000 : 2600,
    });
  },
  info(message: string, opts: FeedbackAction = {}): Id {
    return toast.info(({ closeToast }) => <Body message={message} {...opts} closeToast={closeToast} />, { ...base, toastId: opts.id, autoClose: 3200 });
  },
  warn(message: string, opts: FeedbackAction = {}): Id {
    return toast.warning(({ closeToast }) => <Body message={message} {...opts} closeToast={closeToast} />, { ...base, toastId: opts.id, autoClose: 6000 });
  },
  error(message: string, opts: FeedbackAction & { sticky?: boolean } = {}): Id {
    return toast.error(({ closeToast }) => <Body message={message} {...opts} closeToast={closeToast} />, { ...base, toastId: opts.id, autoClose: opts.sticky ? false : 7000 });
  },
  loading(message: string, id?: string): Id {
    return toast.loading(message, { ...base, toastId: id });
  },
  progress(id: Id, message: string) {
    toast.update(id, { ...base, render: message });
  },
  done(id: Id, message: string, opts: { undo?: () => void; detail?: string } = {}) {
    toast.update(id, {
      ...base,
      render: ({ closeToast }) => <Body message={message} detail={opts.detail} actionLabel={opts.undo ? "Undo" : undefined} onAction={opts.undo} closeToast={closeToast} />,
      type: "success",
      isLoading: false,
      autoClose: opts.undo ? 6000 : 2600,
      closeButton: true,
    });
  },
  fail(id: Id, message: string, opts: FeedbackAction = {}) {
    toast.update(id, {
      ...base,
      render: ({ closeToast }) => <Body message={message} {...opts} closeToast={closeToast} />,
      type: "error",
      isLoading: false,
      autoClose: 7000,
      closeButton: true,
    });
  },
  dismiss(id: Id) {
    toast.dismiss(id);
  },
};
