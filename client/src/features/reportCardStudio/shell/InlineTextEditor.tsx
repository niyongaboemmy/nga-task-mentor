/* eslint-disable react-refresh/only-export-components -- the editor and its validation rule belong together */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAX_LABEL, MAX_TITLE, hasUnsafeText } from "../../../vendor/report-card-engine";
import StudioPortal from "../ui/StudioPortal";

export interface InlineEditTarget {
  path: string;
  original: string;
  rect: DOMRect;
  font: { size: number; weight: string; family: string; color: string; align: string };
}

/** Longest text allowed at an on-card path (V14): titles 80, the QR heading 60, labels 40. */
export function maxCharsFor(path: string): number {
  if (/^block:[^:]+:(termly|annual)$/.test(path)) return MAX_TITLE;
  if (/^block:[^:]+:text$/.test(path)) return 60;
  return MAX_LABEL;
}

export function checkInlineText(path: string, text: string): string | null {
  if (!text) return "Type some text, or press Esc to keep the old one.";
  const max = maxCharsFor(path);
  if (text.length > max) return `Keep it to ${max} characters (${text.length} now).`;
  if (hasUnsafeText(text)) return "Use plain text: no < > or control characters.";
  return null;
}

/**
 * Edits a text on the card in place: an input laid exactly over the printed
 * text (the card's DOM belongs to React, so it is never made contenteditable).
 * Enter saves, Esc cancels, leaving the field saves when the text is valid.
 */
export default function InlineTextEditor({ target, onSave, onCancel }: { target: InlineEditTarget; onSave: (text: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(target.original);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const error = checkInlineText(target.path, value.replace(/\s+/g, " ").trim());

  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  useEffect(() => {
    const away = () => {
      if (!done.current) finish(true);
    };
    window.addEventListener("resize", away);
    return () => window.removeEventListener("resize", away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = (save: boolean) => {
    if (done.current) return;
    const text = value.replace(/\s+/g, " ").trim();
    if (save && checkInlineText(target.path, text)) return;
    done.current = true;
    if (save && text !== target.original) onSave(text);
    else onCancel();
  };

  const r = target.rect;
  const width = Math.max(r.width + 48, 140);
  return (
    <StudioPortal>
      <div style={{ position: "fixed", left: Math.min(r.left - 6, window.innerWidth - width - 8), top: r.top - 4, zIndex: 85, width }}>
        <input
          ref={ref}
          type="text"
          value={value}
          aria-label="Edit text on the card"
          aria-invalid={!!error}
          aria-describedby={error ? "rcs-inline-err" : undefined}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              e.preventDefault();
              finish(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              done.current = true;
              onCancel();
            }
          }}
          onBlur={() => {
            if (error) {
              done.current = true;
              onCancel();
            } else finish(true);
          }}
          style={{
            width: "100%",
            fontSize: Math.max(11, target.font.size),
            fontWeight: target.font.weight as React.CSSProperties["fontWeight"],
            fontFamily: target.font.family,
            color: target.font.color,
            textAlign: target.font.align as React.CSSProperties["textAlign"],
            background: "#fff",
            colorScheme: "light",
            border: `2px solid ${error ? "#B91C1C" : "#2563EB"}`,
            borderRadius: 6,
            padding: "2px 6px",
            outline: "none",
          }}
        />
        {error ? (
          <div id="rcs-inline-err" role="alert" className="mt-1 rounded-xl bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-500/15 dark:text-red-300">
            {error}
          </div>
        ) : null}
      </div>
    </StudioPortal>
  );
}
