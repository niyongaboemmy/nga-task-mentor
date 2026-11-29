/**
 * Cell values on the client: parsing typed text, display text, V22 checks
 * (mirroring the server, which stays the authority), the cell state after
 * an optimistic edit, and the per-learner counts the server computes.
 */
import { checkRequirementValue, unknownTokens, type Requirement, type RequirementKind } from "../../../vendor/report-card-engine";
import type { Cell, CellState, LearnerRow, RequirementsMatrix } from "../api/types";
import type { GridColumn } from "./columns";
import { DE_STRINGS as T } from "../strings";

/** The school's attribute rating scale (server: services/reportCardInputs/service.ts). */
export const ATTRIBUTE_RATINGS = ["Excellent", "Very good", "Good"] as const;

/** Kinds counted towards a learner's completeness (server: LEARNER_KINDS). */
const LEARNER_KINDS = new Set<RequirementKind>([
  "marks",
  "conduct",
  "subject_comment",
  "term_comment",
  "class_teacher_comment",
  "head_teacher_comment",
  "decision",
  "attributes",
  "registration",
  "custom_field",
]);
/** States that count as missing for completeness and the V23 gate. */
export const MISSING_STATES = new Set<CellState>(["missing", "invalid", "draft"]);

export const isEmpty = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

export function sameValue(a: unknown, b: unknown): boolean {
  if (isEmpty(a) && isEmpty(b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a == null || b == null) return a === b;
  return JSON.stringify(a) === JSON.stringify(b);
}

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

/** Turn typed or pasted text into the value the API expects. Empty clears. */
export function parseInput(col: GridColumn, raw: string): ParseResult {
  const text = raw.replace(/\r/g, "");
  if (text.trim() === "") return { ok: true, value: null };
  const v = col.requirement.validation;
  switch (col.editor) {
    case "number": {
      const n = Number(text.trim().replace(/\s/g, "").replace(",", "."));
      return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: "Enter a number." };
    }
    case "boolean": {
      const t = text.trim().toLowerCase();
      if (["yes", "y", "true", "1", "oui"].includes(t)) return { ok: true, value: true };
      if (["no", "n", "false", "0", "non"].includes(t)) return { ok: true, value: false };
      return { ok: false, error: "Yes or no." };
    }
    case "date": {
      const t = text.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return { ok: true, value: t };
      const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
      if (m) return { ok: true, value: `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` };
      return { ok: false, error: "Enter a date (YYYY-MM-DD)." };
    }
    case "select": {
      const options = v.options ?? [];
      const hit = options.find((o) => o.toLowerCase() === text.trim().toLowerCase());
      return hit ? { ok: true, value: hit } : { ok: false, error: T.rules.select(options) };
    }
    case "attributes": {
      // Pasted text "Excellent; Good; ..." is not supported; attributes are picked.
      return { ok: false, error: "Rate attributes in the editor." };
    }
    case "readonly":
      return { ok: false, error: T.grid.readOnly };
    default:
      return { ok: true, value: text.trim() };
  }
}

/** V22 for one value (null when valid). Empty values are allowed: they clear the cell. */
export function checkValue(col: GridColumn, value: unknown, cell?: Cell): string | null {
  if (isEmpty(value)) return null;
  if (col.editor === "attributes") {
    if (typeof value !== "object" || Array.isArray(value)) return `Rate each attribute ${ATTRIBUTE_RATINGS.join(", ")}.`;
    const bad = Object.values(value as Record<string, unknown>).some((r) => !isEmpty(r) && !(ATTRIBUTE_RATINGS as readonly string[]).includes(String(r)));
    return bad ? `Rate each attribute ${ATTRIBUTE_RATINGS.join(", ")}.` : null;
  }
  void cell;
  return checkRequirementValue({ ...col.requirement, required: false }, value);
}

/** Non-blocking notes for a value: unknown tokens (a typo prints empty). */
export function valueWarnings(col: GridColumn, value: unknown): string[] {
  if (col.editor !== "longtext" && col.editor !== "text") return [];
  if (typeof value !== "string") return [];
  return unknownTokens(value).map((t) => T.drawer.unknownToken(t));
}

export function attributesExpected(cell: Cell | undefined): string[] {
  const e = cell?.meta?.expected;
  return Array.isArray(e) ? e.map(String) : [];
}

/** The state a cell has after an optimistic local edit, as the server will compute it. */
export function stateAfterEdit(col: GridColumn, cell: Cell, value: unknown): CellState {
  const r = col.requirement;
  let state: CellState;
  if (col.editor === "attributes") {
    const rated = (value ?? {}) as Record<string, unknown>;
    const done = attributesExpected(cell).every((n) => !isEmpty(rated[n]));
    state = done ? "complete" : r.required ? "missing" : "optional";
  } else if (isEmpty(value)) state = r.required ? "missing" : "optional";
  else state = checkRequirementValue(r, value) ? "invalid" : "complete";
  if (MISSING_STATES.has(state) && cell.waiver) state = "waived";
  return state;
}

/** Recount a learner the way the server does (required / complete / missing). */
export function recount(row: LearnerRow, requirements: Requirement[]): LearnerRow {
  const kindOf = (key: string) => requirements.find((r) => r.key === key)?.kind;
  const counted = Object.values(row.cells).filter((c) => {
    const k = kindOf(c.requirement);
    return c.required && c.state !== "external" && !!k && LEARNER_KINDS.has(k);
  });
  const complete = counted.filter((c) => c.state === "complete" || c.state === "synced" || c.state === "waived").length;
  return { ...row, required: counted.length, complete, missing: counted.length - complete };
}

export function totalsOf(rows: LearnerRow[]): RequirementsMatrix["totals"] {
  const required = rows.reduce((a, r) => a + r.required, 0);
  const complete = rows.reduce((a, r) => a + r.complete, 0);
  return {
    learners: rows.length,
    required,
    complete,
    missing: required - complete,
    ready: rows.filter((r) => r.missing === 0).length,
    pct: required ? Math.round((complete / required) * 100) : 100,
  };
}

/** Text shown in a grid cell. */
export function displayValue(col: GridColumn, cell: Cell | undefined): string {
  if (!cell) return "";
  const v = cell.value;
  switch (col.requirement.kind) {
    case "marks":
      return cell.state === "external" ? T.grid.marksExternal : T.grid.marksMissing(Number(v ?? 0));
    case "attendance": {
      const a = (v ?? {}) as Record<string, unknown>;
      return cell.state === "missing" || cell.state === "optional" ? "" : T.grid.attendance(a.present, a.absent);
    }
    case "attributes": {
      const rated = Object.values((v ?? {}) as Record<string, unknown>).filter((x) => !isEmpty(x)).length;
      return T.grid.attributes(rated, attributesExpected(cell).length);
    }
    default:
      break;
  }
  if (isEmpty(v)) return "";
  if (typeof v === "boolean") return v ? T.grid.yes : T.grid.no;
  if (col.editor === "date" && typeof v === "string") {
    const d = new Date(`${v}T00:00:00`);
    return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString();
  }
  return String(v);
}

/** Text a cell contributes to a copied TSV range. */
export function copyText(col: GridColumn, cell: Cell | undefined): string {
  if (!cell || isEmpty(cell.value)) return "";
  if (typeof cell.value === "object") return displayValue(col, cell);
  if (typeof cell.value === "boolean") return cell.value ? "Yes" : "No";
  return String(cell.value);
}

/** The editor's starting text for a value. */
export function editText(cell: Cell | undefined): string {
  const v = cell?.value;
  if (isEmpty(v)) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "object") return "";
  return String(v);
}

/** V24: subject comments with the same text for two learners (client view, updated as you type). */
export function duplicateCommentKeys(rows: LearnerRow[], cols: GridColumn[]): Set<string> {
  const out = new Set<string>();
  for (const c of cols) {
    if (c.requirement.kind !== "subject_comment") continue;
    const seen = new Map<string, number[]>();
    for (const r of rows) {
      const v = r.cells[c.id]?.value;
      if (typeof v !== "string" || !v.trim()) continue;
      const norm = v.replace(/\s+/g, " ").trim().toLowerCase();
      seen.set(norm, [...(seen.get(norm) ?? []), r.report_card_id]);
    }
    for (const ids of seen.values()) if (ids.length > 1) for (const id of ids) out.add(`${id}|${c.id}`);
  }
  return out;
}

/** The validation rule of a requirement, in words (column info icons). */
export function ruleText(r: Requirement): string | null {
  const v = r.validation;
  switch (v.type) {
    case "number":
      return T.rules.number(v.min, v.max, v.step);
    case "text":
      return T.rules.text(v.minChars, v.maxChars);
    case "select":
      return r.kind === "attributes" ? T.rules.select([...ATTRIBUTE_RATINGS]) : T.rules.select(v.options ?? []);
    case "date":
      return T.rules.date;
    case "boolean":
      return T.rules.boolean;
    default:
      return null;
  }
}

export const firstName = (name: string | null | undefined) => String(name ?? "").trim().split(/\s+/)[0] ?? "";
