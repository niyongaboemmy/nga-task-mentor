import type { ReactNode } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import { useNavigate } from "react-router-dom";
import Tooltip from "./Tooltip";
import { lockReason, lockWord, type MarksLock } from "../../hooks/useMarksLock";

/** A small "Published" pill with a padlock: these marks are on report cards. */
export function MarksLockBadge({ lock, className = "" }: { lock: MarksLock | null; className?: string }) {
  if (!lock) return null;
  return (
    <Tooltip label={lockReason(lock)}>
      <span
        tabIndex={0}
        data-testid="marks-lock-badge"
        aria-label={`Marks locked. ${lockReason(lock)}`}
        className={`inline-flex shrink-0 cursor-help items-center gap-1 whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300 ${className}`}
      >
        <Lock className="h-3 w-3" aria-hidden /> {lockWord(lock)}
      </span>
    </Tooltip>
  );
}

/** Why the page is read-only, once, above what would have been editable. */
export function MarksLockBanner({ lock, children, className = "" }: { lock: MarksLock | null; children?: ReactNode; className?: string }) {
  if (!lock) return null;
  return (
    <div
      role="status"
      data-testid="marks-lock-banner"
      className={`flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100 ${className}`}
    >
      <Lock className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
      <p>
        <span className="font-semibold">Marks locked. </span>
        {lockReason(lock)}
        {children ? <> {children}</> : null}
      </p>
    </div>
  );
}

/** Stands in for an edit form reached by its link while the marks are locked. */
export function MarksLockedPage({ lock, title, backTo }: { lock: MarksLock; title: string; backTo: string }) {
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-8" data-testid="marks-locked-page">
      <h1 className="text-xl font-bold text-text-primary-light dark:text-text-primary-dark">{title}</h1>
      <MarksLockBanner lock={lock} />
      <button
        type="button"
        onClick={() => navigate(backTo)}
        className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back
      </button>
    </div>
  );
}
