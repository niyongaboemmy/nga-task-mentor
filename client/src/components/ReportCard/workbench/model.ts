import type { WorkbenchData, WorkbenchStudent, WorkbenchSubject } from "../../../services/reportCardWorkflowApi";

/**
 * What the class page shows, worked out from the workbench answer: each
 * subject's state and the assessments its missing marks belong to, the same
 * seen per teacher and per student, and one teacher's own share.
 */

export type SubjectState = "submitted" | "missing" | "ready" | "unmapped";

export interface GapStudent {
  student_id: number;
  name: string;
}

/** One assessment that still lacks marks, and for whom. */
export interface AssessmentGap {
  key: string;
  title: string;
  category: string;
  href: string | null;
  missing: GapStudent[];
}

export interface SubjectRow {
  subject: WorkbenchSubject;
  state: SubjectState;
  /** Mapped for only part of the class. */
  partial: boolean;
  missing: number;
  /** Cards in the class. */
  total: number;
  /** One line, as the sign-off shows it. */
  status: string;
  gaps: AssessmentGap[];
}

export interface TeacherRow {
  name: string;
  subjects: SubjectRow[];
  missing: number;
  /** Subjects not submitted yet. */
  open: number;
  /** Subjects with nothing mapped. */
  unmapped: number;
}

export interface StudentRow {
  student: WorkbenchStudent;
  missing: number;
  /** Missing marks per subject id; null = the subject isn't on this card. */
  cells: Array<number | null>;
}

/** A step is done once every one of its items is. */
export const stepDone = (s: { done: number; total: number; open?: boolean }) => !s.open && s.total > 0 && s.done >= s.total;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const ORDER: Record<SubjectState, number> = { missing: 0, ready: 1, unmapped: 2, submitted: 3 };

export function subjectRows(data: WorkbenchData): SubjectRow[] {
  const rows = data.subjects.map((subject): SubjectRow => {
    const total = subject.total_cards ?? data.students.length;
    const submitted = subject.signoff.status === "submitted";
    const unmapped = subject.mapped_cards === 0;
    const partial = !unmapped && subject.mapped_cards < total;
    const state: SubjectState = submitted ? "submitted" : unmapped ? "unmapped" : subject.missing_marks > 0 ? "missing" : "ready";
    const status = submitted
      ? `Submitted${subject.signoff.submitted_by ? ` by ${subject.signoff.submitted_by}` : ""}`
      : unmapped
        ? "No assessments mapped"
        : partial
          ? `Mapped for ${subject.mapped_cards} of ${total}`
          : subject.missing_marks
            ? `${plural(subject.missing_marks, "mark")} missing`
            : "Ready to submit";
    const gaps = new Map<string, AssessmentGap>();
    for (const st of data.students) {
      for (const item of st.subjects[subject.subject_id]?.missing_items ?? []) {
        const key = `${item.assessment_type}:${item.assessment_id}`;
        if (!gaps.has(key)) gaps.set(key, { key, title: item.title, category: item.category, href: item.href, missing: [] });
        gaps.get(key)!.missing.push({ student_id: st.student_id, name: st.name });
      }
    }
    return {
      subject,
      state,
      partial,
      missing: submitted ? 0 : subject.missing_marks,
      total,
      status,
      gaps: [...gaps.values()].sort((a, b) => b.missing.length - a.missing.length || a.title.localeCompare(b.title)),
    };
  });
  return rows.sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.missing - a.missing || a.subject.name.localeCompare(b.subject.name));
}

export const NO_TEACHER = "No teacher assigned";

/** One row per teacher, heaviest first; a subject shared by two teachers counts for both. */
export function teacherRows(rows: SubjectRow[]): TeacherRow[] {
  const by = new Map<string, SubjectRow[]>();
  for (const r of rows) {
    const names = r.subject.teachers.length ? r.subject.teachers : [NO_TEACHER];
    for (const n of names) {
      if (!by.has(n)) by.set(n, []);
      by.get(n)!.push(r);
    }
  }
  return [...by.entries()]
    .map(([name, subjects]) => ({
      name,
      subjects,
      missing: subjects.reduce((a, r) => a + r.missing, 0),
      open: subjects.filter((r) => r.state !== "submitted").length,
      unmapped: subjects.filter((r) => r.state === "unmapped").length,
    }))
    .sort((a, b) => b.missing - a.missing || b.open - a.open || a.name.localeCompare(b.name));
}

export function studentRows(data: WorkbenchData, rows: SubjectRow[]): StudentRow[] {
  return data.students.map((student) => {
    const cells = rows.map((r) => {
      const cell = student.subjects[r.subject.subject_id];
      if (!cell || r.state === "unmapped") return null;
      return r.state === "submitted" ? 0 : cell.missing;
    });
    return { student, cells, missing: cells.reduce<number>((a, n) => a + (n ?? 0), 0) };
  });
}

export interface MyShare {
  rows: SubjectRow[];
  missing: number;
  /** Student x subject pairs with every mark in, out of those mapped. */
  complete: number;
  pairs: number;
  pct: number;
  /** Where to start: the assessment missing the most marks. */
  first: { row: SubjectRow; gap: AssessmentGap } | null;
  /** Students who still owe this teacher marks, most first. */
  owing: Array<{ student: WorkbenchStudent; missing: number }>;
  toSubmit: SubjectRow[];
  unmapped: SubjectRow[];
}

/** The signed-in teacher's own subjects in this class. */
export function myShare(data: WorkbenchData, all: SubjectRow[]): MyShare {
  const rows = all.filter((r) => r.subject.i_teach);
  let complete = 0;
  let pairs = 0;
  const owing: MyShare["owing"] = [];
  for (const student of data.students) {
    let n = 0;
    for (const r of rows) {
      const cell = student.subjects[r.subject.subject_id];
      if (!cell || r.state === "unmapped") continue;
      pairs += 1;
      const miss = r.state === "submitted" ? 0 : cell.missing;
      if (miss === 0) complete += 1;
      n += miss;
    }
    if (n > 0) owing.push({ student, missing: n });
  }
  owing.sort((a, b) => b.missing - a.missing || a.student.name.localeCompare(b.student.name));
  let first: MyShare["first"] = null;
  for (const row of rows) {
    if (row.state !== "missing") continue;
    for (const gap of row.gaps) if (!first || gap.missing.length > first.gap.missing.length) first = { row, gap };
  }
  return {
    rows,
    missing: rows.reduce((a, r) => a + r.missing, 0),
    complete,
    pairs,
    pct: pairs ? Math.round((complete / pairs) * 100) : 0,
    first,
    owing,
    toSubmit: rows.filter((r) => r.state === "ready"),
    unmapped: rows.filter((r) => r.state === "unmapped"),
  };
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
