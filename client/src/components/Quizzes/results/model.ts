/**
 * The quiz results page as one class list: every attempt, plus the students
 * of the quiz's subject who have no attempt at all ("no mark").
 */

export type RowState = "marked" | "to_grade" | "in_progress" | "expired" | "no_mark";
export type RowFilter = "all" | RowState;
export type RowSort = "name" | "high" | "low" | "latest";
export type Band = "A" | "B" | "C" | "D" | "F";

export interface SubmissionIn {
  student_id: number;
  student_name?: string;
  student_email?: string;
  completed_at: string | null;
  time_taken: number;
  total_score: number | string;
  max_score: number | string;
  percentage: number | string;
  status: "completed" | "in_progress" | "expired";
  grade_status: "graded" | "pending" | "auto_graded";
  attempt_number: number;
  submission_id: number;
}

export interface RosterStudent {
  id: number;
  name: string;
  email: string;
}

export interface ResultRow {
  key: string;
  student_id: number;
  name: string;
  email: string;
  state: RowState;
  /** 0-100; null until there is a mark. */
  pct: number | null;
  score: number | null;
  max: number | null;
  band: Band | null;
  auto: boolean;
  attempt: number | null;
  completed_at: string | null;
  time_taken: number | null;
  submission_id: number | null;
  /** Set on a "no mark" row: who to record marks for. */
  student: RosterStudent | null;
}

export const BANDS: Band[] = ["A", "B", "C", "D", "F"];
export const bandOf = (pct: number): Band => (pct >= 90 ? "A" : pct >= 80 ? "B" : pct >= 70 ? "C" : pct >= 60 ? "D" : "F");
export const BAND_RANGE: Record<Band, string> = { A: "90–100%", B: "80–89%", C: "70–79%", D: "60–69%", F: "Below 60%" };

const num = (v: number | string | null | undefined) => {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

const stateOf = (s: SubmissionIn): RowState => {
  if (s.status === "in_progress") return "in_progress";
  if (s.grade_status === "pending") return s.status === "expired" ? "expired" : "to_grade";
  return "marked";
};

/** Every attempt, then the class's students with no attempt. */
export function buildRows(submissions: SubmissionIn[], roster: RosterStudent[] | null): ResultRow[] {
  const rows: ResultRow[] = submissions.map((s) => {
    const state = stateOf(s);
    const has = state === "marked";
    const pct = has ? Math.round(num(s.percentage) * 10) / 10 : null;
    return {
      key: `s${s.submission_id}`,
      student_id: Number(s.student_id),
      name: s.student_name || "Unknown student",
      email: s.student_email || "",
      state,
      pct,
      score: has ? num(s.total_score) : null,
      max: num(s.max_score) || null,
      band: pct == null ? null : bandOf(pct),
      auto: s.grade_status === "auto_graded",
      attempt: s.attempt_number ?? null,
      completed_at: s.completed_at,
      time_taken: s.time_taken ?? null,
      submission_id: s.submission_id,
      student: null,
    };
  });
  const seen = new Set(submissions.map((s) => Number(s.student_id)));
  for (const st of roster ?? []) {
    if (seen.has(Number(st.id))) continue;
    rows.push({
      key: `r${st.id}`,
      student_id: Number(st.id),
      name: st.name,
      email: st.email,
      state: "no_mark",
      pct: null,
      score: null,
      max: null,
      band: null,
      auto: false,
      attempt: null,
      completed_at: null,
      time_taken: null,
      submission_id: null,
      student: st,
    });
  }
  return rows;
}

export interface ResultStats {
  /** Students expected to have a mark; null when the class list could not be read. */
  class_size: number | null;
  marked: number;
  to_grade: number;
  in_progress: number;
  expired: number;
  no_mark: number;
  average: number | null;
  best: number | null;
  lowest: number | null;
  bands: Record<Band, number>;
  /** Share of the class with a mark, 0-100; null without a class list. */
  rate: number | null;
}

export function buildStats(rows: ResultRow[], roster: RosterStudent[] | null): ResultStats {
  const count = (s: RowState) => rows.filter((r) => r.state === s).length;
  const marks = rows.filter((r) => r.pct != null).map((r) => r.pct as number);
  const bands: Record<Band, number> = { A: 0, B: 0, C: 0, D: 0, F: 0 };
  for (const r of rows) if (r.band) bands[r.band] += 1;
  const classSize = roster && roster.length ? roster.length : null;
  // Students of the class with a mark (an attempt of someone outside the class does not fill a place).
  const inClass = classSize ? new Set((roster ?? []).map((s) => Number(s.id))) : null;
  const markedInClass = inClass ? new Set(rows.filter((r) => r.state === "marked" && inClass.has(r.student_id)).map((r) => r.student_id)).size : 0;
  return {
    class_size: classSize,
    marked: count("marked"),
    to_grade: count("to_grade"),
    in_progress: count("in_progress"),
    expired: count("expired"),
    no_mark: count("no_mark"),
    average: marks.length ? Math.round(marks.reduce((a, b) => a + b, 0) / marks.length) : null,
    best: marks.length ? Math.round(Math.max(...marks)) : null,
    lowest: marks.length ? Math.round(Math.min(...marks)) : null,
    bands,
    rate: classSize ? Math.min(100, Math.round((markedInClass / classSize) * 100)) : null,
  };
}

export function filterRows(rows: ResultRow[], filter: RowFilter, band: Band | null, query: string): ResultRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (filter === "all" || r.state === filter) && (!band || r.band === band) && (!q || `${r.name} ${r.email}`.toLowerCase().includes(q)));
}

export function sortRows(rows: ResultRow[], sort: RowSort): ResultRow[] {
  const byName = (a: ResultRow, b: ResultRow) => a.name.localeCompare(b.name);
  const out = [...rows];
  if (sort === "name") return out.sort(byName);
  if (sort === "latest") return out.sort((a, b) => (b.completed_at ? Date.parse(b.completed_at) : 0) - (a.completed_at ? Date.parse(a.completed_at) : 0) || byName(a, b));
  // By mark: rows with no mark always last.
  const dir = sort === "high" ? -1 : 1;
  return out.sort((a, b) => (a.pct == null ? 1 : 0) - (b.pct == null ? 1 : 0) || dir * ((a.pct ?? 0) - (b.pct ?? 0)) || byName(a, b));
}

export const formatDuration = (seconds: number | null) => {
  if (!seconds || seconds <= 0) return "–";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m}m ${s}s` : `${s}s`;
};

export const formatWhen = (iso: string | null) => {
  if (!iso) return "–";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
