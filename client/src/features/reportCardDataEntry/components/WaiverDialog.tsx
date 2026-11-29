import { useEffect, useState } from "react";
import { EntryDialog, Pill } from "../ui/Overlay";
import { DE_STRINGS as T } from "../strings";

const MIN = 3;
const MAX = 240;

/**
 * Approver waiver for one missing required item (plan 11.3, decision 9):
 * a reason is required, 3-240 characters, logged in the audit.
 */
export default function WaiverDialog({
  target,
  onConfirm,
  onClose,
}: {
  target: { label: string; name: string } | null;
  onConfirm: (reason: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (target) {
      setReason("");
      setTouched(false);
    }
  }, [target]);
  const len = reason.replace(/\s+/g, " ").trim().length;
  const error = len < MIN ? T.waiver.reasonHelp : len > MAX ? T.waiver.reasonHelp : null;
  const submit = async () => {
    setTouched(true);
    if (error) return;
    setBusy(true);
    try {
      if (await onConfirm(reason.trim())) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <EntryDialog
      open={!!target}
      onClose={busy ? () => undefined : onClose}
      title={target ? T.waiver.title(target.label, target.name) : ""}
      subtitle={T.waiver.subtitle}
      size="sm"
      busy={busy}
      footer={
        <>
          <Pill onClick={onClose} disabled={busy}>
            {T.waiver.cancel}
          </Pill>
          <Pill variant="primary" onClick={() => void submit()} busy={busy} disabled={!!error && touched}>
            {T.waiver.confirm}
          </Pill>
        </>
      }
    >
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-text-primary-light dark:text-text-primary-dark">{T.waiver.reason}</span>
        <textarea
          data-autofocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
          }}
          rows={3}
          maxLength={MAX + 20}
          placeholder={T.waiver.placeholder}
          aria-invalid={touched && !!error}
          aria-describedby="de-waiver-help"
          className={`w-full rounded-2xl border bg-white px-3 py-2 text-sm text-text-primary-light focus:outline-none focus:ring-2 dark:bg-panel-raised dark:text-text-primary-dark ${
            touched && error ? "border-red-400 focus:ring-red-500/30" : "border-gray-200 focus:border-blue-500 focus:ring-blue-500/20 dark:border-panel-line"
          }`}
        />
      </label>
      <p id="de-waiver-help" className={`mt-1 flex justify-between text-xs ${touched && error ? "text-red-600 dark:text-red-400" : "text-text-secondary-light dark:text-text-secondary-dark"}`}>
        <span>{T.waiver.reasonHelp}</span>
        <span className="tabular-nums">
          {len} / {MAX}
        </span>
      </p>
    </EntryDialog>
  );
}
