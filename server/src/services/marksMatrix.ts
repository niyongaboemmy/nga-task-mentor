/**
 * Marks details: one subject's students against every assessment of the term
 * (recorded-marks assessments, quizzes, assignments), so a missing mark is a
 * visible empty cell. Pure: the route (integration/marksEntry.ts) loads the
 * rows, this lays them out and counts.
 *
 * A cell is `missing` only when the work is already due (closed) and the
 * student has nothing; before that it is `upcoming` and never counted.
 * Integrated assessment (IA) is shown but optional: its gaps aren't counted.
 */

export type MatrixKind = "manual" | "quiz" | "assignment";
export type CellState = "scored" | "absent" | "exempt" | "to_grade" | "missing" | "upcoming";

export interface MatrixAssessmentIn {
  kind: MatrixKind;
  id: number;
  title: string;
  /** Card category (effective), "IA", or null when it isn't on the card. */
  category: string | null;
  max_score: number;
  at: string | null;
  closed: boolean;
}

export interface MatrixMarkIn {
  kind: MatrixKind;
  assessment_id: number;
  /** MIS id of the student (the roster's id). */
  student_id: number;
  score: number | null;
  state: "scored" | "absent" | "exempt" | "to_grade";
}

export interface MatrixCell {
  state: CellState;
  score: number | null;
  /** On an approved or published report card: can't be typed or changed. */
  locked?: true;
}

export interface MatrixAssessment extends MatrixAssessmentIn {
  key: string;
  optional: boolean;
  /** Whether a mark can be typed here from the MIS, and why not. */
  editable: boolean;
  recorded: number;
  missing: number;
  to_grade: number;
}

export interface MatrixStudent {
  student_id: number;
  name: string;
  reg_number: string | null;
  cells: Record<string, MatrixCell>;
  missing: number;
  to_grade: number;
}

export interface MarksMatrix {
  assessments: MatrixAssessment[];
  students: MatrixStudent[];
  totals: { students: number; assessments: number; recorded: number; expected: number; missing: number; to_grade: number; students_with_gaps: number };
}

export const OPTIONAL_CATEGORIES = new Set(["IA"]);
const keyOf = (kind: string, id: number) => `${kind}:${id}`;

export function buildMatrix(input: {
  roster: Array<{ student_id: number; name: string; reg_number: string | null }>;
  assessments: MatrixAssessmentIn[];
  marks: MatrixMarkIn[];
  /** Category order of the school's card, for column order. */
  categoryOrder: string[];
  /** Which kinds the caller may type a mark into. */
  canEdit: Partial<Record<MatrixKind, boolean>>;
  /** "kind:id|student" of marks held by an approved or published card. */
  locked?: Set<string>;
}): MarksMatrix {
  const order = new Map(input.categoryOrder.map((c, i) => [c, i]));
  const rank = (c: string | null) => (c == null ? 1000 : OPTIONAL_CATEGORIES.has(c) ? 900 : (order.get(c) ?? 800));
  const cols = [...input.assessments].sort(
    (a, b) => rank(a.category) - rank(b.category) || String(a.at ?? "9999").localeCompare(String(b.at ?? "9999")) || a.kind.localeCompare(b.kind) || a.id - b.id,
  );

  // The best mark per student and assessment: a score beats "to grade".
  const best = new Map<string, MatrixMarkIn>();
  for (const m of input.marks) {
    const k = `${keyOf(m.kind, m.assessment_id)}|${m.student_id}`;
    const cur = best.get(k);
    if (!cur) best.set(k, m);
    else if (cur.state === "to_grade" && m.state !== "to_grade") best.set(k, m);
    else if (cur.state === "scored" && m.state === "scored" && Number(m.score) > Number(cur.score)) best.set(k, m);
  }

  const assessments: MatrixAssessment[] = cols.map((a) => ({
    ...a,
    key: keyOf(a.kind, a.id),
    optional: a.category != null && OPTIONAL_CATEGORIES.has(a.category),
    // A quiz is marked question by question: its total can't be typed.
    editable: a.kind !== "quiz" && !!input.canEdit[a.kind],
    recorded: 0,
    missing: 0,
    to_grade: 0,
  }));

  let recorded = 0;
  let expected = 0;
  const students: MatrixStudent[] = input.roster.map((s) => {
    const cells: Record<string, MatrixCell> = {};
    let missing = 0;
    let toGrade = 0;
    for (const a of assessments) {
      const m = best.get(`${a.key}|${s.student_id}`);
      let cell: MatrixCell;
      if (m) cell = { state: m.state, score: m.state === "scored" ? Number(m.score) : null };
      else cell = { state: a.closed ? "missing" : "upcoming", score: null };
      if (input.locked?.has(`${a.key}|${s.student_id}`)) cell.locked = true;
      cells[a.key] = cell;
      const counted = !a.optional;
      if (cell.state === "missing") {
        a.missing++;
        if (counted) missing++;
      } else if (cell.state === "to_grade") {
        a.to_grade++;
        if (counted) toGrade++;
      } else if (cell.state !== "upcoming") {
        a.recorded++;
        if (counted) recorded++;
      }
      if (counted && (a.closed || cell.state !== "upcoming")) expected++;
    }
    return { student_id: s.student_id, name: s.name, reg_number: s.reg_number, cells, missing, to_grade: toGrade };
  });

  return {
    assessments,
    students,
    totals: {
      students: students.length,
      assessments: assessments.length,
      recorded,
      expected,
      missing: students.reduce((n, s) => n + s.missing, 0),
      to_grade: students.reduce((n, s) => n + s.to_grade, 0),
      students_with_gaps: students.filter((s) => s.missing + s.to_grade > 0).length,
    },
  };
}
