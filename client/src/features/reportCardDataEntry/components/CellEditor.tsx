import { useEffect, useRef, useState } from "react";
import type { Cell } from "../api/types";
import type { GridColumn } from "../model/columns";
import { ATTRIBUTE_RATINGS, attributesExpected, checkValue, editText, parseInput } from "../model/values";
import { DE_STRINGS as T } from "../strings";

export type CommitMove = "down" | "right" | "left" | "none";

/**
 * The editor laid over a grid cell (spreadsheet style): Enter commits and
 * moves down, Tab right, Esc cancels. Typing a character starts it with that
 * character (type to replace); F2 / Enter start it with the current value.
 * Inline validation shows under the input as you type (V22).
 */
export default function CellEditor({
  col,
  cell,
  initial,
  onCommit,
  onCancel,
}: {
  col: GridColumn;
  cell: Cell;
  /** Starting text; undefined keeps the current value. */
  initial?: string;
  onCommit: (value: unknown, move: CommitMove) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial ?? editText(cell));
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null>(null);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if ((el instanceof HTMLInputElement && el.type === "text") || el instanceof HTMLTextAreaElement) {
      const n = el.value.length;
      el.setSelectionRange(n, n);
    }
  }, []);

  const parsed = parseInput(col, text);
  const error = parsed.ok ? checkValue(col, parsed.value, cell) : parsed.error;
  const max = col.requirement.validation.maxChars;

  const commit = (move: CommitMove) => {
    if (done.current) return;
    if (!parsed.ok) return; // keep the editor open on unparseable text
    done.current = true;
    onCommit(parsed.value, move);
  };
  const cancel = () => {
    if (done.current) return;
    done.current = true;
    onCancel();
  };

  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      commit("down");
    } else if (e.key === "Tab") {
      e.preventDefault();
      commit(e.shiftKey ? "left" : "right");
    }
  };

  if (col.editor === "attributes") return <AttributesEditor cell={cell} onCommit={onCommit} onCancel={onCancel} />;

  const base =
    "w-full rounded-xl border bg-white px-2 py-1.5 text-[13px] text-text-primary-light focus:outline-none focus:ring-2 dark:bg-panel-raised dark:text-text-primary-dark";
  const tone = error ? "border-red-400 focus:ring-red-500/30" : "border-blue-500 focus:ring-blue-500/30";

  return (
    <div className="absolute left-0 top-0 z-30 min-w-full" style={{ width: col.editor === "longtext" ? Math.max(col.width, 320) : undefined }} onKeyDown={onKey}>
      {col.editor === "select" ? (
        <select
          ref={(el) => {
            ref.current = el;
          }}
          value={parsed.ok && typeof parsed.value === "string" ? parsed.value : ""}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit("none")}
          aria-label={col.label}
          className={`${base} ${tone}`}
        >
          <option value="">—</option>
          {(col.requirement.validation.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : col.editor === "longtext" ? (
        <textarea
          ref={(el) => {
            ref.current = el;
          }}
          value={text}
          rows={3}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit("none")}
          aria-label={col.label}
          aria-invalid={!!error}
          className={`${base} ${tone} resize-none leading-snug`}
        />
      ) : (
        <input
          ref={(el) => {
            ref.current = el;
          }}
          type={col.editor === "date" ? "date" : "text"}
          inputMode={col.editor === "number" ? "decimal" : undefined}
          value={col.editor === "date" && parsed.ok && typeof parsed.value === "string" ? parsed.value : text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit("none")}
          aria-label={col.label}
          aria-invalid={!!error}
          className={`${base} ${tone}`}
        />
      )}
      <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-2 py-1 text-[11px] dark:border-panel-line dark:bg-panel-raised" aria-live="polite">
        <span className={error ? "text-red-600 dark:text-red-400" : "text-text-secondary-light dark:text-text-secondary-dark"}>{error ?? "Enter ↵ · Esc"}</span>
        {max ? (
          <span className={`tabular-nums ${text.trim().length > max ? "text-red-600 dark:text-red-400" : "text-text-secondary-light dark:text-text-secondary-dark"}`}>
            {T.drawer.counter(text.trim().length, max)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Rate each of the school's attributes; arrows move, Enter saves, Esc cancels. */
export function AttributesEditor({ cell, onCommit, onCancel, inline = false }: { cell: Cell; onCommit: (value: unknown, move: CommitMove) => void; onCancel: () => void; inline?: boolean }) {
  const names = attributesExpected(cell);
  const [value, setValue] = useState<Record<string, string>>(() => ({ ...((cell.value as Record<string, string> | null) ?? {}) }));
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!inline) first.current?.focus();
  }, [inline]);
  return (
    <div
      className={`${inline ? "" : "absolute left-0 top-0 z-30 w-[300px]"} rounded-2xl border border-blue-500 bg-white p-2 dark:bg-panel-raised`}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onCancel();
        if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") onCommit(value, "down");
      }}
    >
      <ul className="space-y-1.5">
        {names.map((n, i) => (
          <li key={n}>
            <span className="block text-[11px] font-medium text-text-secondary-light dark:text-text-secondary-dark">{n}</span>
            <span className="mt-0.5 flex gap-1" role="radiogroup" aria-label={n}>
              {ATTRIBUTE_RATINGS.map((r, j) => (
                <button
                  key={r}
                  ref={i === 0 && j === 0 ? first : undefined}
                  type="button"
                  role="radio"
                  aria-checked={value[n] === r}
                  onClick={() => setValue((v) => ({ ...v, [n]: v[n] === r ? "" : r }))}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    value[n] === r
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-gray-200 text-text-primary-light hover:bg-gray-50 dark:border-panel-line dark:text-text-primary-dark dark:hover:bg-white/5"
                  }`}
                >
                  {r}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-end gap-1.5">
        <button type="button" onClick={onCancel} className="rounded-full px-3 py-1 text-xs font-medium text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5">
          {T.fillIn.cancel}
        </button>
        <button type="button" onClick={() => onCommit(value, "down")} className="rounded-full bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700">
          {T.fillIn.save}
        </button>
      </div>
    </div>
  );
}
