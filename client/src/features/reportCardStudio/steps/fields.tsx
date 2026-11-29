/* eslint-disable react-refresh/only-export-components -- small form helpers and their validation rules belong together */
/**
 * Form helpers shared by the steps and the properties panels: fields that
 * validate as you type and commit only valid values (Enter or leaving the
 * field), inline errors mapped from engine issue paths, and group headings
 * with an info icon.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { hasUnsafeText } from "../../../vendor/report-card-engine";
import type { ValidationIssue } from "../../../vendor/report-card-engine";
import InfoTip from "../ui/InfoTip";

export const FIELD_STRINGS = {
  number: (min: number, max: number) => `Use a number from ${min} to ${max}.`,
  required: "This can't be empty.",
  tooLong: (max: number, n: number) => `Keep it to ${max} characters (${n} now).`,
  unsafe: "Use plain text: no < > or control characters.",
};

/** Issues at `path` or below it (path.x, path[i]). */
export function issuesAt(issues: ValidationIssue[], path: string): ValidationIssue[] {
  return issues.filter((i) => i.path === path || i.path.startsWith(`${path}.`) || i.path.startsWith(`${path}[`));
}

export function textError(text: string, max: number, required = true): string | null {
  const t = text.trim();
  if (!t) return required ? FIELD_STRINGS.required : null;
  if (t.length > max) return FIELD_STRINGS.tooLong(max, t.length);
  if (hasUnsafeText(t)) return FIELD_STRINGS.unsafe;
  return null;
}

export function numberError(raw: string, min: number, max: number): string | null {
  if (raw.trim() === "") return FIELD_STRINGS.number(min, max);
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return FIELD_STRINGS.number(min, max);
  return null;
}

/** The first blocker (or warning) of a list, as an inline message. */
export function IssueText({ issues, id }: { issues: ValidationIssue[]; id?: string }) {
  const first = issues.find((i) => i.severity === "blocker") || issues[0];
  if (!first) return null;
  return (
    <p id={id} className={first.severity === "blocker" ? "rcs6-err" : "rcs6-warn"} role={first.severity === "blocker" ? "alert" : undefined}>
      {first.message}
    </p>
  );
}

export function GroupTitle({ children, term, aside }: { children: ReactNode; term?: string; aside?: ReactNode }) {
  return (
    <h3>
      <span className="inline-flex items-center gap-1">
        {children}
        {term ? <InfoTip term={term} /> : null}
      </span>
      {aside}
    </h3>
  );
}

/** A number input: shows its error inline and commits only a valid value. */
export function NumberField({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  onCommit,
  suffix,
  disabled,
  issue,
  className = "",
}: {
  label: ReactNode;
  value: number | null | undefined;
  min?: number;
  max?: number;
  step?: number;
  onCommit: (n: number) => void;
  suffix?: string;
  disabled?: boolean;
  /** An engine issue for this value (server or client validation). */
  issue?: ValidationIssue[];
  className?: string;
}) {
  const id = useId();
  const [raw, setRaw] = useState(value == null ? "" : String(value));
  useEffect(() => setRaw(value == null ? "" : String(value)), [value]);
  const err = numberError(raw, min, max);
  const commit = () => {
    if (err) return;
    const n = Number(raw);
    if (n !== value) onCommit(n);
  };
  const errId = `${id}-err`;
  return (
    <div className={`grid gap-0.5 ${className}`}>
      <div className="rcs-row">
        <label className="grow" htmlFor={id}>
          {label}
        </label>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          className="rcs6-num"
          value={raw}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-invalid={!!err || !!issue?.some((i) => i.severity === "blocker")}
          aria-describedby={err || issue?.length ? errId : undefined}
          onChange={(e) => setRaw(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setRaw(value == null ? "" : String(value));
            }
          }}
        />
        {suffix ? <span className="rcs-hint">{suffix}</span> : null}
      </div>
      {err ? (
        <p id={errId} className="rcs6-err" role="alert">
          {err}
        </p>
      ) : issue?.length ? (
        <IssueText issues={issue} id={errId} />
      ) : null}
    </div>
  );
}

/** A text input that commits on Enter or blur when valid (V14); Esc puts the old text back. */
export function TextField({
  label,
  value,
  max,
  onCommit,
  placeholder,
  required = true,
  hideLabel,
  issue,
}: {
  label: string;
  value: string;
  max: number;
  onCommit: (text: string) => void;
  placeholder?: string;
  required?: boolean;
  hideLabel?: boolean;
  issue?: ValidationIssue[];
}) {
  const id = useId();
  const [raw, setRaw] = useState(value);
  useEffect(() => setRaw(value), [value]);
  const err = textError(raw, max, required);
  const commit = () => {
    const t = raw.replace(/\s+/g, " ").trim();
    if (err || t === value) return;
    onCommit(t);
  };
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "rcs-hint"}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={raw}
        placeholder={placeholder}
        maxLength={max + 40}
        aria-invalid={!!err || !!issue?.some((i) => i.severity === "blocker")}
        aria-describedby={`${id}-err`}
        onChange={(e) => setRaw(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            e.stopPropagation();
            setRaw(value);
          }
        }}
      />
      {err ? (
        <p id={`${id}-err`} className="rcs6-err" role="alert">
          {err}
        </p>
      ) : issue?.length ? (
        <IssueText issues={issue} id={`${id}-err`} />
      ) : null}
    </div>
  );
}
