import type { ReactNode } from "react";
import { ClipboardList } from "lucide-react";

/** A quiet empty state inside a data-entry pane. */
export default function EmptyNote({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-gray-300 px-6 py-10 text-center dark:border-white/15">
      <ClipboardList className="h-6 w-6 text-blue-600 dark:text-blue-400" aria-hidden="true" />
      <p className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">{title}</p>
      {hint ? <p className="max-w-md text-xs text-text-secondary-light dark:text-text-secondary-dark">{hint}</p> : null}
      {action}
    </div>
  );
}
