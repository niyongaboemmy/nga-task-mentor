/**
 * Grid columns from the requirement list (plan 11.2): rows are learners,
 * columns are requirements, grouped Comments · Conduct · Decision · Custom,
 * then the synced / read-only ones. Per-subject items get one column per
 * subject. School-level items (signatures, logo, ...) are not per learner
 * and stay out of the grid.
 */
import type { Requirement, RequirementKind } from "../../../vendor/report-card-engine";
import type { LearnerRow, RequirementsMatrix } from "../api/types";

export type ColumnGroup = "comments" | "conduct" | "decision" | "custom" | "synced";
export type EditorKind = "longtext" | "text" | "number" | "select" | "date" | "boolean" | "attributes" | "readonly";

export interface GridColumn {
  /** The cell key: requirement key, or `subject_comment:<subjectId>`. */
  id: string;
  requirement: Requirement;
  subjectId: number | null;
  subjectName: string | null;
  group: ColumnGroup;
  label: string;
  /** Header text (subject name for per-subject comments). */
  short: string;
  editor: EditorKind;
  width: number;
}

export const GROUP_ORDER: ColumnGroup[] = ["comments", "conduct", "decision", "custom", "synced"];

const LEARNER_LEVELS = new Set(["learner_subject", "learner_term", "learner", "learner_attribute", "learner_year", "class_term", "class_year", "learner_subject_component"]);
const COMMENT_KINDS = new Set<RequirementKind>(["subject_comment", "term_comment", "class_teacher_comment", "head_teacher_comment"]);
const READ_ONLY_KINDS = new Set<RequirementKind>(["marks", "attendance", "registration", "preferred_name"]);

export const isCommentKind = (k: RequirementKind) => COMMENT_KINDS.has(k);

function groupOf(r: Requirement): ColumnGroup {
  if (READ_ONLY_KINDS.has(r.kind)) return "synced";
  if (COMMENT_KINDS.has(r.kind)) return "comments";
  if (r.kind === "conduct" || r.kind === "attributes") return "conduct";
  if (r.kind === "decision") return "decision";
  return "custom";
}

function editorOf(r: Requirement): EditorKind {
  if (READ_ONLY_KINDS.has(r.kind)) return "readonly";
  if (COMMENT_KINDS.has(r.kind)) return "longtext";
  if (r.kind === "attributes") return "attributes";
  switch (r.validation.type) {
    case "number":
      return "number";
    case "select":
      return "select";
    case "date":
      return "date";
    case "boolean":
      return "boolean";
    case "text":
      return "text";
    default:
      return "readonly";
  }
}

const WIDTH: Record<EditorKind, number> = { longtext: 240, text: 180, number: 104, select: 148, date: 140, boolean: 96, attributes: 150, readonly: 120 };

export function buildColumns(matrix: RequirementsMatrix): GridColumn[] {
  const present = new Set<string>();
  for (const l of matrix.learners) for (const k of Object.keys(l.cells)) present.add(k);
  const subjectName = new Map(matrix.subjects.map((s) => [s.subject_id, s.name]));
  const cols: GridColumn[] = [];
  for (const r of matrix.requirements) {
    if (!LEARNER_LEVELS.has(r.level)) continue;
    const group = groupOf(r);
    const editor = editorOf(r);
    if (r.level === "learner_subject") {
      const ids = [...present].filter((k) => k.startsWith(`${r.key}:`)).map((k) => Number(k.slice(r.key.length + 1)));
      const ordered = matrix.subjects.map((s) => s.subject_id).filter((id) => ids.includes(id));
      for (const id of ids) if (!ordered.includes(id)) ordered.push(id);
      for (const sid of ordered) {
        const name = subjectName.get(sid) ?? `Subject ${sid}`;
        cols.push({ id: `${r.key}:${sid}`, requirement: r, subjectId: sid, subjectName: name, group, label: `${r.label}: ${name}`, short: name, editor, width: WIDTH[editor] });
      }
      continue;
    }
    if (!present.has(r.key)) continue;
    cols.push({ id: r.key, requirement: r, subjectId: null, subjectName: null, group, label: r.label, short: r.label, editor, width: WIDTH[editor] });
  }
  return cols.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
}

/** School-level requirements (brand kit, MIS profile): reported, never per learner. */
export function schoolRequirements(matrix: RequirementsMatrix): Requirement[] {
  return matrix.requirements.filter((r) => !LEARNER_LEVELS.has(r.level));
}

export const isEditableColumn = (c: GridColumn) => c.editor !== "readonly";

/** May the current user change this learner's cell? (server's `editable` flag plus the card status). */
export function canEdit(row: LearnerRow, col: GridColumn): boolean {
  if (!isEditableColumn(col)) return false;
  const cell = row.cells[col.id];
  return !!cell?.editable;
}

/** Columns the user can edit in at least one row ("my columns"). */
export function myColumns(cols: GridColumn[], rows: LearnerRow[]): GridColumn[] {
  return cols.filter((c) => rows.some((r) => canEdit(r, c)));
}

export function groupSpans(cols: GridColumn[]): Array<{ group: ColumnGroup; span: number }> {
  const out: Array<{ group: ColumnGroup; span: number }> = [];
  for (const c of cols) {
    const last = out[out.length - 1];
    if (last && last.group === c.group) last.span++;
    else out.push({ group: c.group, span: 1 });
  }
  return out;
}
