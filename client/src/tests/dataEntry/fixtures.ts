/**
 * A small requirement matrix for data-entry tests: three invented learners
 * (Amani Keza, Teta Ineza, Gisa Mugabo), two subjects, a per-subject comment
 * (subject teacher), conduct (select), a class-teacher comment, a custom
 * number field, a yes/no decision and the synced marks column.
 */
import type { Requirement } from "../../vendor/report-card-engine";
import type { Cell, CellState, LearnerRow, RequirementsMatrix } from "../../features/reportCardDataEntry/api/types";
import { recount, totalsOf } from "../../features/reportCardDataEntry/model/values";

const req = (r: Partial<Requirement> & Pick<Requirement, "key" | "kind" | "label" | "level">): Requirement => ({
  entered_by: "class_teacher",
  source: "input" as Requirement["source"],
  required: true,
  storage: "input",
  validation: { type: "text" },
  help: "",
  ...r,
});

export const REQS: Requirement[] = [
  req({ key: "subject_comment", kind: "subject_comment", label: "Comment per subject", level: "learner_subject", entered_by: "subject_teacher", validation: { type: "text", minChars: 3, maxChars: 200 } }),
  req({ key: "class_teacher_comment", kind: "class_teacher_comment", label: "Class teacher comment", level: "learner_term", validation: { type: "text", maxChars: 300 } }),
  req({ key: "conduct", kind: "conduct", label: "Conduct", level: "learner_term", validation: { type: "select", options: ["Excellent", "Very good", "Good", "Fair"] } }),
  req({ key: "field:clubs", kind: "custom_field", label: "Club hours", level: "learner_term", required: false, validation: { type: "number", min: 0, max: 40, step: 1 } }),
  req({ key: "decision", kind: "decision", label: "Promoted", level: "learner_year", entered_by: "head_teacher", validation: { type: "boolean" } }),
  req({ key: "marks", kind: "marks", label: "Marks", level: "learner_subject_component", entered_by: "sync", validation: { type: "marks" } }),
  req({ key: "logo", kind: "logo" as Requirement["kind"], label: "School logo", level: "school", entered_by: "admin", validation: { type: "asset" } }),
];

export const SUBJECTS = [
  { subject_id: 11, name: "Mathematics", teacher_mis_ids: [5] },
  { subject_id: 12, name: "English", teacher_mis_ids: [6] },
];

const cell = (key: string, requirement: string, value: unknown, state: CellState, over: Partial<Cell> = {}): Cell => ({
  key,
  requirement,
  subject_id: key.includes(":") && requirement === "subject_comment" ? Number(key.split(":")[1]) : null,
  value,
  state,
  required: REQS.find((r) => r.key === requirement)?.required ?? true,
  editable: true,
  ...over,
});

function learner(id: number, name: string, reg: string, values: Partial<Record<string, unknown>>, over: Partial<LearnerRow> = {}, cellOver: Record<string, Partial<Cell>> = {}): LearnerRow {
  const v = (k: string) => values[k] ?? null;
  const st = (k: string, req = true) => (v(k) == null || v(k) === "" ? (req ? "missing" : "optional") : "complete") as CellState;
  const cells: Record<string, Cell> = {
    "subject_comment:11": cell("subject_comment:11", "subject_comment", v("subject_comment:11"), st("subject_comment:11"), cellOver["subject_comment:11"]),
    "subject_comment:12": cell("subject_comment:12", "subject_comment", v("subject_comment:12"), st("subject_comment:12"), { editable: false, ...cellOver["subject_comment:12"] }),
    class_teacher_comment: cell("class_teacher_comment", "class_teacher_comment", v("class_teacher_comment"), st("class_teacher_comment"), cellOver.class_teacher_comment),
    conduct: cell("conduct", "conduct", v("conduct"), st("conduct"), cellOver.conduct),
    "field:clubs": cell("field:clubs", "field:clubs", v("field:clubs"), st("field:clubs", false), cellOver["field:clubs"]),
    decision: cell("decision", "decision", v("decision"), st("decision"), cellOver.decision),
    marks: cell("marks", "marks", 0, "synced", { editable: false, ...cellOver.marks }),
  };
  return recount(
    { report_card_id: id, student_id: id + 1000, status: "draft", etag: `e${id}`, cells, required: 0, complete: 0, missing: 0, name, registration_number: reg, ...over },
    REQS,
  );
}

export function makeLearners(): LearnerRow[] {
  return [
    learner(101, "Amani Keza", "HA-001", { "subject_comment:11": "Works hard in class.", conduct: "Good", class_teacher_comment: "A kind classmate.", decision: true }),
    learner(102, "Teta Ineza", "HA-002", { conduct: "Very good" }),
    learner(103, "Gisa Mugabo", "HA-003", { "subject_comment:11": "Reads widely.", "field:clubs": 4 }),
  ];
}

export function makeMatrix(over: Partial<RequirementsMatrix> = {}): RequirementsMatrix {
  const learners = over.learners ?? makeLearners();
  return {
    cycle: { id: 5, class_group_id: 9, class_name: "P4 Blue", term: "Term 1", academic_year: "2026", deadline: null, hours_left: null, severity: "none" },
    template: { template_id: 7, version_id: 70, version: 2, name: "Hillside Academy termly card" },
    card_kind: "termly",
    requirements: REQS,
    subjects: SUBJECTS,
    learners,
    totals: totalsOf(learners),
    me: { user_id: 5, approver: true },
    ...over,
  };
}
