import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import type { CommentTone } from "../api/types";
import { EntryDialog, Pill } from "../ui/Overlay";
import { DE_STRINGS as T } from "../strings";

const TONES: CommentTone[] = ["encouraging", "balanced", "concise"];

/**
 * Confirm AI drafts for empty comment cells, under the school's AI policy
 * (decision 4). Drafts stay marked until a teacher approves or edits them.
 */
export default function AiDraftDialog({
  count,
  open,
  progress,
  onStart,
  onClose,
}: {
  count: number;
  open: boolean;
  progress: { done: number; total: number } | null;
  onStart: (tone: CommentTone) => void;
  onClose: () => void;
}) {
  const [tone, setTone] = useState<CommentTone>("balanced");
  useEffect(() => {
    if (open) setTone("balanced");
  }, [open]);
  const busy = !!progress;
  return (
    <EntryDialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={T.ai.confirmTitle(count)}
      subtitle={T.ai.confirmText}
      size="sm"
      busy={busy}
      footer={
        <>
          <Pill onClick={onClose} disabled={busy}>
            {T.ai.cancel}
          </Pill>
          <Pill variant="primary" onClick={() => onStart(tone)} busy={busy} disabled={!count} data-autofocus>
            <Sparkles className="h-4 w-4" /> {busy ? T.ai.drafting(progress.done, progress.total) : T.ai.start}
          </Pill>
        </>
      }
    >
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-text-primary-light dark:text-text-primary-dark">{T.ai.tone}</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup">
          {TONES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={tone === t}
              disabled={busy}
              onClick={() => setTone(t)}
              className={`rounded-full border px-3 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                tone === t
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-200 text-text-primary-light hover:bg-gray-50 dark:border-panel-line dark:text-text-primary-dark dark:hover:bg-white/5"
              }`}
            >
              {T.ai.tones[t]}
            </button>
          ))}
        </div>
      </fieldset>
      {busy ? (
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
          <div className="h-full rounded-full bg-blue-600 transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
        </div>
      ) : null}
    </EntryDialog>
  );
}
