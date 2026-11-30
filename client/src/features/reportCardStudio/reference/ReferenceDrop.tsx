/**
 * Drop zone for the reference example (image or PDF, up to 10 MB). Checks
 * the type and size on this device, toasts why a file can't be used, and
 * hands a good file to onPick. The server sniffs the bytes again.
 */
import { useId, useRef, useState, type ReactNode } from "react";
import { FileUp } from "lucide-react";
import { notify } from "../ui/notify";
import { REFERENCE_ACCEPT, checkReferenceFile } from "./referenceFile";

export interface ReferenceDropProps {
  onPick: (file: File) => void;
  title: string;
  hint: string;
  chooseLabel: string;
  messages: { wrongType: string; tooBig: string };
  disabled?: boolean;
  stack?: boolean;
  /** Replaces the icon (e.g. upload progress). */
  icon?: ReactNode;
}

export default function ReferenceDrop({ onPick, title, hint, chooseLabel, messages, disabled, stack, icon }: ReferenceDropProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const id = useId();

  const take = (f: File | null | undefined) => {
    if (!f || disabled) return;
    const problem = checkReferenceFile(f);
    if (problem) {
      notify.error(problem === "type" ? messages.wrongType : messages.tooBig, { actionLabel: chooseLabel, onAction: () => input.current?.click() });
      return;
    }
    onPick(f);
  };

  return (
    <label
      htmlFor={id}
      className={`rcs-drop${over ? " over" : ""}${disabled ? " disabled" : ""}${stack ? " stack" : ""}`}
      data-testid="reference-drop"
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer?.files?.[0]);
      }}
    >
      <span className="ico" aria-hidden="true">
        {icon ?? <FileUp size={17} />}
      </span>
      <span className="txt">
        <b>{title}</b>
        <span>{hint}</span>
      </span>
      <input
        id={id}
        ref={input}
        type="file"
        accept={REFERENCE_ACCEPT}
        className="sr-only"
        aria-label={chooseLabel}
        disabled={disabled}
        onChange={(e) => {
          take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );
}
