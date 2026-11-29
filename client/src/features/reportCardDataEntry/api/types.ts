/**
 * Shapes of the data-entry API (server: routes/reportCardInputs.ts,
 * services/reportCardInputs/*). These follow the server exactly; the older
 * placeholders in features/reportCardStudio/api/types.ts predate it.
 */
import type { CardKind, Requirement } from "../../../vendor/report-card-engine";

export type CellState = "complete" | "missing" | "optional" | "waived" | "draft" | "invalid" | "synced" | "external";

export interface Waiver {
  id: number;
  reason: string;
  by: number;
  at: string;
}

export interface Cell {
  /** The requirement key, or `subject_comment:<subjectId>` for per-subject items. */
  key: string;
  requirement: string;
  subject_id: number | null;
  value: unknown;
  state: CellState;
  required: boolean;
  editable: boolean;
  source?: string | null;
  error?: string | null;
  warnings?: string[];
  waiver?: Waiver | null;
  meta?: Record<string, unknown>;
}

export interface CardCells {
  report_card_id: number;
  student_id: number;
  status: string;
  etag: string;
  cells: Record<string, Cell>;
  required: number;
  complete: number;
  missing: number;
}

export interface LearnerRow extends CardCells {
  name: string | null;
  registration_number: string | null;
}

export type DeadlineSeverity = "none" | "amber" | "red" | "overdue";

export interface CycleInfo {
  id: number;
  class_group_id: number;
  class_name: string | null;
  term: string;
  academic_year: string;
  next_term_begins_on?: string | null;
  deadline: string | null;
  hours_left: number | null;
  severity: DeadlineSeverity;
}

export interface TemplateRef {
  template_id: number;
  version_id: number;
  version: number;
  name: string;
}

export interface SubjectInfo {
  subject_id: number;
  name: string;
  teacher_mis_ids: number[];
}

export interface Totals {
  learners: number;
  required: number;
  complete: number;
  missing: number;
  ready: number;
  pct: number;
}

export interface RequirementsMatrix {
  cycle: CycleInfo;
  /** null: the converted school settings apply. */
  template: TemplateRef | null;
  card_kind: CardKind;
  requirements: Requirement[];
  subjects: SubjectInfo[];
  learners: LearnerRow[];
  totals: Totals;
  me: { user_id: number; approver: boolean };
}

export interface CellChange {
  key: string;
  subject_id?: number | null;
  value: unknown;
  approve?: boolean;
}

export type CellErrorCode = "NOT_REQUIRED" | "FORBIDDEN" | "INVALID" | "READ_ONLY";

export interface CellError {
  key: string;
  subject_id: number | null;
  code: CellErrorCode;
  message: string;
}

export interface PatchResult {
  report_card_id: number;
  etag: string;
  saved: Array<{ key: string; subject_id: number | null; previous: unknown }>;
  errors: CellError[];
  cells: Record<string, Cell>;
  complete: number;
  required: number;
  missing: number;
}

export interface ImportRow {
  row: number;
  report_card_id: number | null;
  student_id: number | null;
  name: string | null;
  matched_by: "registration" | "name" | null;
  changes: Array<{ key: string; subject_id: number | null; from: unknown; to: unknown }>;
  errors: Array<{ key: string; message: string }>;
}

export interface ImportResult {
  dry_run: boolean;
  counts: { rows: number; matched: number; changes: number; errors: number; saved?: number; failed?: number };
  rows: ImportRow[];
}

export interface CompletenessResult {
  cycle: CycleInfo;
  template: TemplateRef | null;
  totals: Totals;
  learners: Array<{ report_card_id: number; student_id: number; status: string; required: number; complete: number; missing: number }>;
  requirements: Array<{ key: string; label: string; required: boolean; entered_by: string; missing: number; optional_missing: number; waived: number; total: number }>;
  people: Array<{ user_id: number; role: string; missing: number }>;
}

export type CommentTone = "encouraging" | "balanced" | "concise";

export interface AiDraftResult {
  drafted: Array<{ key: string; subject_id: number | null; text: string; provider: string }>;
  skipped: Array<{ key: string; reason: string }>;
  failed: Array<{ key: string; reason: string }>;
  etag?: string;
  cells?: Record<string, Cell>;
}

export interface OverrideResult {
  id: number;
  report_card_id: number;
  requirement_key: string;
  reason: string;
  created_by: number;
  created_at: string;
}

/** One card refused by the V23 gate (422 MISSING_REQUIRED_DATA, details.cards). */
export interface GateFailure {
  report_card_id: number;
  student_id: number;
  missing: Array<{ key: string; requirement: string; subject_id: number | null; state: CellState }>;
}

export interface StudioFlags {
  studio_enabled: boolean;
  engine_v2?: "off" | "shadow" | "on";
  can_view?: boolean;
  can_manage?: boolean;
}
