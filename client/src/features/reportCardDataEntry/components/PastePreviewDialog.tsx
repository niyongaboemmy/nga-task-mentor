import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { EntryDialog, Pill } from "../ui/Overlay";
import { DE_STRINGS as T } from "../strings";
import type { PastePlan } from "./DataGrid";

const PREVIEW_ROWS = 200;

/** What a paste from Excel / Sheets will change, before anything is saved (plan 11.2). */
export default function PastePreviewDialog({ plan, onApply, onClose }: { plan: PastePlan | null; onApply: (plan: PastePlan) => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const n = plan?.changes.length ?? 0;
  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      await onApply(plan);
    } finally {
      setBusy(false);
    }
  };
  return (
    <EntryDialog
      open={!!plan}
      onClose={busy ? () => undefined : onClose}
      title={T.paste.title(n)}
      subtitle={T.paste.subtitle}
      size="lg"
      busy={busy}
      footer={
        <>
          <span className="mr-auto text-xs text-text-secondary-light dark:text-text-secondary-dark">
            {plan?.skipped ? T.paste.skipped(plan.skipped) : ""}
            {plan?.skipped && plan.invalid.length ? " · " : ""}
            {plan?.invalid.length ? T.paste.invalid(plan.invalid.length) : ""}
          </span>
          <Pill onClick={onClose} disabled={busy}>
            {T.paste.cancel}
          </Pill>
          <Pill variant="primary" onClick={() => void apply()} disabled={!n} busy={busy} data-autofocus>
            {T.paste.apply(n)}
          </Pill>
        </>
      }
    >
      {!plan ? null : n === 0 && !plan.invalid.length ? (
        <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">{T.paste.nothing}</p>
      ) : (
        <div className="space-y-4">
          {n ? (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-text-secondary-light dark:text-text-secondary-dark">
                <tr>
                  <th className="py-1 pr-2 font-medium">{T.learner}</th>
                  <th className="py-1 pr-2 font-medium">{T.paste.col}</th>
                  <th className="py-1 pr-2 font-medium">{T.paste.from}</th>
                  <th className="py-1 font-medium">{T.paste.to}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                {plan.changes.slice(0, PREVIEW_ROWS).map((c) => (
                  <tr key={`${c.cardId}|${c.colId}`}>
                    <td className="max-w-[160px] truncate py-1.5 pr-2 text-text-primary-light dark:text-text-primary-dark">{c.name}</td>
                    <td className="max-w-[180px] truncate py-1.5 pr-2 text-text-secondary-light dark:text-text-secondary-dark">{c.label}</td>
                    <td className="max-w-[160px] truncate py-1.5 pr-2 text-text-secondary-light line-through decoration-gray-300 dark:text-text-secondary-dark dark:decoration-white/20">{c.from || "—"}</td>
                    <td className="max-w-[220px] py-1.5 text-text-primary-light dark:text-text-primary-dark">
                      <span className="inline-flex items-center gap-1">
                        <ArrowRight className="h-3 w-3 flex-none text-blue-600 dark:text-blue-400" />
                        <span className="truncate">{c.toText || "—"}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {plan.invalid.length ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm dark:border-red-500/30 dark:bg-red-500/10">
              <p className="font-medium text-red-800 dark:text-red-200">{T.paste.invalid(plan.invalid.length)}</p>
              <ul className="mt-1 space-y-0.5 text-xs text-red-700 dark:text-red-300">
                {plan.invalid.slice(0, 20).map((x, i) => (
                  <li key={i}>
                    {x.name} · {x.label}: “{x.text}” — {x.error}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </EntryDialog>
  );
}
