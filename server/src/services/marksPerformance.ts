import type { Mark } from "../utils/overallRanking";
import { calculateSubjectGrade, type AssessmentCategory, type AssessmentScore } from "./reportCardGrader.service";
import { weightsFor } from "./componentWeights";
import type { WeightingContext } from "./marksWeighting";
import type { GradeBand, ModuleCategory } from "./tenantSettings";

/**
 * The marks performance dashboard (MIS Marks > Performance): each enrolled
 * student's total per subject, worked out the way the report card does it
 * (services/marksWeighting.ts): work counts in the category the subject maps
 * it to this term, kinds of work weigh what the school set, categories combine
 * by the builder's weights over the ones with marks. A subject where the
 * student has no mapped mark has no result (never a zero).
 *
 * The dashboard filters and adds these rows up itself, with the school's
 * rules sent alongside (pass mark, competence lines, grade scale, weights).
 */

export interface PerformanceSubjectIn {
  id: number;
  name: string;
  code: string | null;
  class_groups: string[];
  teachers: string[];
  module_category: ModuleCategory | null;
  /** Its weight in a student's overall average. */
  weight: number;
  roster: Array<{ mis_user_id: number; name: string; class_group_name: string | null; class_group_id?: number | null }>;
}

export interface PerformanceInput {
  term: string | null;
  academic_year: string | null;
  builder: "normal" | "tvet";
  scope: "all" | "assigned";
  categories: Array<{ key: string; label: string; short: string; weight: number }>;
  pass_mark: number;
  thresholds: Record<ModuleCategory, number>;
  show_competence: boolean;
  bands: readonly GradeBand[];
  rosters_available: boolean;
  subjects: PerformanceSubjectIn[];
  marks: Mark[];
  weighting: WeightingContext;
  /** student MIS id -> their report card of the term, when one exists. */
  cards: Map<number, { id: number; status: string }>;
  now?: Date;
}

export interface PerformanceResult {
  subject_id: number;
  /** The subject total, 0-100. */
  total: number;
  /** Category key -> its percentage (only the categories with marks). */
  categories: Record<string, number>;
  /** How many marks it is built from. */
  counted: number;
}

export interface PerformanceMark {
  subject_id: number;
  kind: "assignment" | "quiz" | "manual";
  id: number;
  title: string;
  category: string;
  pct: number;
  date: string | null;
}

export interface MarksPerformance {
  term: string | null;
  academic_year: string | null;
  builder: "normal" | "tvet";
  scope: "all" | "assigned";
  generated_at: string;
  rosters_available: boolean;
  rules: {
    pass_mark: number;
    thresholds: Record<ModuleCategory, number>;
    show_competence: boolean;
    bands: Array<{ min: number; letter: string; remark: string }>;
    categories: Array<{ key: string; label: string; short: string; weight: number }>;
  };
  subjects: Array<{
    subject_id: number;
    name: string;
    code: string | null;
    class_groups: string[];
    teachers: string[];
    module_category: ModuleCategory | null;
    /** The mark a student needs to be competent in it. */
    threshold: number;
    weight: number;
    students: number;
    /** False when none of its work is on the card this term (so no total can be worked out). */
    mapped: boolean;
  }>;
  students: Array<{
    student_id: number;
    name: string;
    class_group: string | null;
    class_group_id: number | null;
    /** How many of the listed subjects the student takes. */
    subjects: number;
    report_card: { id: number; status: string } | null;
    results: PerformanceResult[];
  }>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
/** A recorded mark's date comes as a Date (or a "YYYY-MM-DD" text), a submission's as ISO text. */
const isoDate = (d: unknown): string | null => {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(String(d));
  return isNaN(date.getTime()) ? null : date.toISOString();
};

export function buildPerformance(input: PerformanceInput): { data: MarksPerformance; marks: Map<number, PerformanceMark[]> } {
  const { weighting: ctx } = input;
  // "m<id>:<subject>" -> that student's marks in the subject.
  const byStudentSubject = new Map<string, Mark[]>();
  for (const m of input.marks) {
    const k = `${m.key}:${m.course_id}`;
    const list = byStudentSubject.get(k);
    if (list) list.push(m);
    else byStudentSubject.set(k, [m]);
  }
  const mappedSubjects = new Set<number>();
  for (const k of ctx.mapping.keys()) mappedSubjects.add(Number(k.split(":")[0]));

  const students = new Map<number, MarksPerformance["students"][number]>();
  const details = new Map<number, PerformanceMark[]>();
  for (const s of input.subjects) {
    for (const st of s.roster) {
      let row = students.get(st.mis_user_id);
      if (!row) {
        row = {
          student_id: st.mis_user_id,
          name: st.name,
          class_group: st.class_group_name ?? null,
          class_group_id: st.class_group_id ?? null,
          subjects: 0,
          report_card: input.cards.get(st.mis_user_id) ?? null,
          results: [],
        };
        students.set(st.mis_user_id, row);
      }
      row.subjects += 1;
      const scores: AssessmentScore[] = [];
      for (const m of byStudentSubject.get(`m${st.mis_user_id}:${s.id}`) ?? []) {
        if (!Number.isFinite(m.pct)) continue;
        const type = m.kind === "recorded" ? "manual" : m.kind;
        const category = ctx.mapping.get(`${s.id}:${type}:${m.item_id}`);
        if (!category) continue;
        scores.push({
          assessment_id: m.item_id,
          assessment_type: type,
          category,
          raw_score: m.pct,
          max_score: 100,
          component: m.kind === "recorded" ? m.component ?? "manual" : m.kind,
        });
        const list = details.get(st.mis_user_id) ?? [];
        list.push({ subject_id: s.id, kind: type, id: m.item_id, title: String(m.title ?? ""), category, pct: m.pct, date: isoDate(m.date) });
        details.set(st.mis_user_id, list);
      }
      if (!scores.length) continue;
      const g = calculateSubjectGrade(s.id, scores, ctx.grading.weights, weightsFor(ctx.config, s.id));
      if (!(g.weight_covered > 0)) continue;
      const categories: Record<string, number> = {};
      for (const [key, c] of Object.entries(g.categories) as Array<[AssessmentCategory, { avg_percentage: number }]>) categories[key] = round2(c.avg_percentage);
      row.results.push({ subject_id: s.id, total: g.total_score, categories, counted: scores.length });
    }
  }
  for (const list of details.values()) list.sort((a, b) => a.subject_id - b.subject_id || (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.title.localeCompare(b.title));

  const data: MarksPerformance = {
    term: input.term,
    academic_year: input.academic_year,
    builder: input.builder,
    scope: input.scope,
    generated_at: (input.now ?? new Date()).toISOString(),
    rosters_available: input.rosters_available,
    rules: {
      pass_mark: input.pass_mark,
      thresholds: input.thresholds,
      show_competence: input.show_competence,
      bands: [...input.bands].sort((a, b) => b.min - a.min).map((b) => ({ min: b.min, letter: b.letter, remark: b.remark })),
      categories: input.categories,
    },
    subjects: input.subjects
      .map((s) => ({
        subject_id: s.id,
        name: s.name,
        code: s.code,
        class_groups: s.class_groups,
        teachers: s.teachers,
        module_category: s.module_category,
        threshold: input.thresholds[s.module_category ?? "specific"] ?? input.pass_mark,
        weight: s.weight,
        students: s.roster.length,
        mapped: mappedSubjects.has(s.id),
      }))
      .sort((a, b) => String(a.code || a.name || "").localeCompare(String(b.code || b.name || ""))),
    students: [...students.values()].sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""))),
  };
  return { data, marks: details };
}
