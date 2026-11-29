import { useEffect, useRef, useState } from "react";
import type { Cell } from "../api/types";
import type { GridColumn } from "../model/columns";
import { checkValue, editText, isEmpty, parseInput } from "../model/values";
import { DE_STRINGS as T } from "../strings";
import { AttributesEditor } from "./CellEditor";

/**
 * A labelled input for one requirement, used by the card fill-in, the phone
 * view and "My comments". Valid values autosave through `onValue` (the
 * controller debounces); invalid ones show the V22 message and wait.
 */
export default function FieldInput({
  col,
  cell,
  large,
  autoFocus,
  onValue,
  onSubmit,
  onCancel,
  id,
  rows = 3,
}: {
  col: GridColumn;
  cell: Cell;
  large?: boolean;
  autoFocus?: boolean;
  onValue: (value: unknown) => void;
  /** Enter (⌘Enter in long text): save and move on. */
  onSubmit?: () => void;
  onCancel?: () => void;
  id?: string;
  rows?: number;
}) {
  const [text, setText] = useState(editText(cell));
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(null);
  const focused = useRef(false);

  // Follow server echoes and AI drafts unless the person is typing here.
  useEffect(() => {
    if (!focused.current) setText(editText(cell));
  }, [cell]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const parsed = parseInput(col, text);
  const error = text.trim() === "" ? null : parsed.ok ? checkValue(col, parsed.value, cell) : parsed.error;
  const max = col.requirement.validation.maxChars;
  const size = large ? "px-4 py-3 text-base" : "px-3 py-2 text-sm";
  const base = `w-full rounded-2xl border bg-white text-text-primary-light focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-panel-raised dark:text-text-primary-dark ${size} ${
    error ? "border-red-400 focus:ring-red-500/30" : "border-gray-200 focus:border-blue-500 focus:ring-blue-500/20 dark:border-panel-line"
  }`;
  const disabled = !cell.editable;

  const change = (next: string) => {
    setText(next);
    const p = parseInput(col, next);
    if (!p.ok) return;
    if (!isEmpty(p.value) && checkValue(col, p.value, cell)) return;
    onValue(p.value);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && onCancel) {
      e.preventDefault();
      onCancel();
    }
    if (e.key === "Enter" && onSubmit && (col.editor !== "longtext" || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (!error) onSubmit();
    }
  };
  const common = {
    id,
    disabled,
    "aria-label": col.label,
    "aria-invalid": !!error,
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
    },
    onKeyDown: keys,
  };

  let control: React.ReactNode;
  if (col.editor === "attributes") {
    control = disabled ? (
      <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">{T.drawer.readOnly}</p>
    ) : (
      <AttributesEditor inline cell={cell} onCommit={(v) => onValue(v)} onCancel={() => onCancel?.()} />
    );
  } else if (col.editor === "longtext") {
    control = <textarea ref={ref} {...common} rows={rows} value={text} onChange={(e) => change(e.target.value)} className={`${base} resize-y leading-relaxed`} />;
  } else if (col.editor === "select") {
    control = (
      <select ref={ref} {...common} value={parsed.ok && typeof parsed.value === "string" ? parsed.value : ""} onChange={(e) => change(e.target.value)} className={base}>
        <option value="">—</option>
        {(col.requirement.validation.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else if (col.editor === "boolean") {
    control = (
      <span className="flex gap-1.5" role="radiogroup" aria-label={col.label}>
        {[true, false].map((b) => (
          <button
            key={String(b)}
            type="button"
            role="radio"
            disabled={disabled}
            aria-checked={cell.value === b}
            onClick={() => onValue(cell.value === b ? null : b)}
            className={`rounded-full border px-4 ${large ? "py-2.5 text-base" : "py-1.5 text-sm"} font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              cell.value === b ? "border-blue-600 bg-blue-600 text-white" : "border-gray-200 text-text-primary-light hover:bg-gray-50 dark:border-panel-line dark:text-text-primary-dark dark:hover:bg-white/5"
            }`}
          >
            {b ? T.grid.yes : T.grid.no}
          </button>
        ))}
      </span>
    );
  } else {
    control = (
      <input
        ref={ref}
        {...common}
        type={col.editor === "date" ? "date" : "text"}
        inputMode={col.editor === "number" ? "decimal" : undefined}
        value={col.editor === "date" && parsed.ok && typeof parsed.value === "string" ? parsed.value : text}
        onChange={(e) => change(e.target.value)}
        className={base}
      />
    );
  }

  return (
    <div>
      {control}
      {col.editor !== "attributes" && col.editor !== "boolean" ? (
        <div className="mt-1 flex justify-between gap-2 text-xs" aria-live="polite">
          <span className={error ? "text-red-600 dark:text-red-400" : "text-text-secondary-light dark:text-text-secondary-dark"}>{error ?? ""}</span>
          {max ? (
            <span className={`tabular-nums ${text.trim().length > max ? "text-red-600 dark:text-red-400" : "text-text-secondary-light dark:text-text-secondary-dark"}`}>{T.drawer.counter(text.trim().length, max)}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
