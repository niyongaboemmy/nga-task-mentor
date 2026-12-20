import { User } from "../models/User.model";
import type { Request } from "express";
import { Op } from "sequelize";
import { Assignment, COUNTED_MARKS } from "../models/Assignment.model";
import { Quiz } from "../models/Quiz.model";
import { Submission } from "../models/Submission.model";
import { QuizSubmission } from "../models/QuizSubmission.model";
import { ManualAssessment } from "../models/ManualAssessment.model";
import { ManualAssessmentScore } from "../models/ManualAssessmentScore.model";
import { SubjectAssessmentMapping } from "../models/SubjectAssessmentMapping.model";
import { ReportCard } from "../models/ReportCard.model";
import { ReportCardAssessment } from "../models/ReportCardAssessment.model";
import { resolveSelectedAcademicPeriodNames } from "../utils/misUtils";
import type { DashboardAlert } from "./instructorOverview.service";
import { builderStructure, effectiveCategory, type ReportCardBuilderKind } from "./reportCardBuilders";
import { getReportCardScheme } from "./tenantSettings";

/**
 * Marks that need the teacher before they can count on report cards:
 *
 *  - NOT MAPPED: a counted assessment of this term already has marks but sits
 *    in no report-card category (CW/HW/MD/EOT), so those marks count nowhere;
 *  - MISSING MARKS: an assessment that is over (due/closed/dated) has marks
 *    for fewer students than the subject's roster;
 *  - COVERAGE: per subject, each category of the school's report card
 *    (Normal: CW/HW/MD/EOT; TVET: FA/CA) with no assessment yet, or with
 *    missing marks. The integrated assessment (IA) is left out of both
 *    "missing" and coverage: it is given once, in whichever term the school
 *    holds it, so its absence in a term is not a gap.
 *
 * One pure builder (buildMarksAttention) decides; the loader feeds it the
 * teacher's subjects for the current term. The result drives the Grades page
 * attention bar, the top-bar notification bell and the MIS Home to-dos.
 */

export type MarkKind = "quiz" | "assignment" | "manual";

export interface AttentionSubjectIn {
  id: number;
  name: string;
  code: string | null;
  /** Roster size; null when MIS rosters couldn't be read (no "missing" then). */
  students: number | null;
}

export interface AttentionAssessmentIn {
  kind: MarkKind;
  id: number;
  title: string;
  subject_id: number;
  /** Due / close / assessment date (ISO); null = no date. */
  at: string | null;
  /** Over: due date passed, quiz closed, manual assessment dated today or earlier (or undated). */
  closed: boolean;
  /** Students with a mark (graded, or resolved absent/exempt for manual). */
  recorded: number;
}

export interface AttentionItem {
  kind: MarkKind;
  id: number;
  title: string;
  subject_id: number;
  at: string | null;
  recorded: number;
  expected: number | null;
  missing: number;
  unmapped: boolean;
  /** The report card category it counts under (school's builder), null = not mapped. */
  category: string | null;
  url: string;
}

export interface AttentionSubject {
  subject_id: number;
  name: string;
  code: string | null;
  unmapped: number;
  incomplete: number;
}

export type CoverageStatus = "none" | "waiting" | "incomplete" | "complete";

export interface CategoryCoverage {
  category: string;
  /** Mapped assessments counting under this category. */
  assessments: number;
  /** Of those, the ones with at least one mark. */
  with_marks: number;
  /** Marks not recorded on the finished ones. */
  missing_marks: number;
  /**
   * none: no assessment in this category yet; waiting: assessments exist but
   * none is over and none has marks; incomplete: missing marks on a finished
   * one; complete: everything finished has every mark.
   */
  status: CoverageStatus;
}

export interface SubjectCoverage {
  subject_id: number;
  name: string;
  code: string | null;
  students: number | null;
  categories: CategoryCoverage[];
  /** Categories with status none or incomplete. */
  gaps: number;
}

export interface MarksCoverage {
  builder: ReportCardBuilderKind;
  /** The categories reviewed, in card order (IA never). */
  categories: Array<{ key: string; label: string; short: string }>;
  /** Categories the review leaves out, and why (shown on screen). */
  excluded: Array<{ key: string; label: string }>;
  subjects: SubjectCoverage[];
  totals: { subjects: number; subjects_with_gaps: number; empty: number; incomplete: number; complete: number };
}

export interface MarksAttention {
  term: string | null;
  academic_year: string | null;
  totals: { unmapped: number; incomplete: number; missing_marks: number };
  subjects: AttentionSubject[];
  /** Assessments needing attention, most urgent first. */
  items: AttentionItem[];
  /** Report card categories per subject (absent when the structure is unknown). */
  coverage?: MarksCoverage;
}

export interface CoverageStructureIn {
  builder: ReportCardBuilderKind;
  categories: Array<{ key: string; label: string; short: string }>;
}

/** Never reviewed for gaps: given once, in any term. */
export const COVERAGE_EXCLUDED = new Set(["IA"]);

const urlOf = (a: { kind: MarkKind; id: number; subject_id: number }) =>
  a.kind === "quiz" ? `/quizzes/${a.id}/submissions` : a.kind === "assignment" ? `/assignments/${a.id}` : `/grades/subjects/${a.subject_id}`;

export function buildMarksAttention(input: {
  term: string | null;
  academic_year: string | null;
  subjects: AttentionSubjectIn[];
  assessments: AttentionAssessmentIn[];
  /** "kind:id" of every mapped assessment. */
  mapped: Set<string>;
  /** "kind:id" -> the category it counts under on this school's card (effective). */
  categoryOf?: Map<string, string | null>;
  /** The school's card structure: enables the per-category coverage. */
  structure?: CoverageStructureIn | null;
}): MarksAttention {
  const subj = new Map(input.subjects.map((s) => [s.id, s]));
  const items: AttentionItem[] = [];
  const categoryOf = (a: { kind: MarkKind; id: number }) => input.categoryOf?.get(`${a.kind}:${a.id}`) ?? null;
  const missingOf = (a: AttentionAssessmentIn) => {
    const expected = subj.get(a.subject_id)?.students ?? null;
    return a.closed && expected != null && expected > 0 ? Math.max(0, expected - a.recorded) : 0;
  };
  for (const a of input.assessments) {
    const s = subj.get(a.subject_id);
    if (!s) continue;
    const category = categoryOf(a);
    const unmapped = a.recorded > 0 && !input.mapped.has(`${a.kind}:${a.id}`);
    // IA is reviewed nowhere: given once a year, its empty rows aren't missing marks.
    const missing = category && COVERAGE_EXCLUDED.has(category) ? 0 : missingOf(a);
    if (!unmapped && !missing) continue;
    items.push({ kind: a.kind, id: a.id, title: a.title, subject_id: a.subject_id, at: a.at, recorded: a.recorded, expected: s.students, missing, unmapped, category, url: urlOf(a) });
  }
  // Unmapped first (their marks count nowhere), then most missing, then oldest.
  items.sort(
    (x, y) =>
      Number(y.unmapped) - Number(x.unmapped) || y.missing - x.missing || (x.at ?? "9999").localeCompare(y.at ?? "9999") || x.title.localeCompare(y.title),
  );
  const subjects: AttentionSubject[] = input.subjects
    .map((s) => ({
      subject_id: s.id,
      name: s.name,
      code: s.code,
      unmapped: items.filter((i) => i.subject_id === s.id && i.unmapped).length,
      incomplete: items.filter((i) => i.subject_id === s.id && i.missing > 0).length,
    }))
    .filter((s) => s.unmapped || s.incomplete);
  return {
    term: input.term,
    academic_year: input.academic_year,
    totals: {
      unmapped: items.filter((i) => i.unmapped).length,
      incomplete: items.filter((i) => i.missing > 0).length,
      missing_marks: items.reduce((a, i) => a + i.missing, 0),
    },
    subjects,
    items,
    ...(input.structure ? { coverage: buildCoverage(input.subjects, input.assessments, categoryOf, missingOf, input.structure) } : {}),
  };
}

/** Per subject x reviewed category of the card: is there an assessment, and are its marks complete? */
export function buildCoverage(
  subjects: AttentionSubjectIn[],
  assessments: AttentionAssessmentIn[],
  categoryOf: (a: { kind: MarkKind; id: number }) => string | null,
  missingOf: (a: AttentionAssessmentIn) => number,
  structure: CoverageStructureIn,
): MarksCoverage {
  const cats = structure.categories.filter((c) => !COVERAGE_EXCLUDED.has(c.key));
  const excluded = structure.categories.filter((c) => COVERAGE_EXCLUDED.has(c.key)).map((c) => ({ key: c.key, label: c.label }));
  const bySubject = new Map<number, AttentionAssessmentIn[]>();
  for (const a of assessments) bySubject.set(a.subject_id, [...(bySubject.get(a.subject_id) ?? []), a]);
  const out: SubjectCoverage[] = subjects.map((s) => {
    const list = bySubject.get(s.id) ?? [];
    const categories: CategoryCoverage[] = cats.map((c) => {
      const inCat = list.filter((a) => categoryOf(a) === c.key);
      const with_marks = inCat.filter((a) => a.recorded > 0).length;
      const missing_marks = inCat.reduce((n, a) => n + missingOf(a), 0);
      const status: CoverageStatus = !inCat.length
        ? "none"
        : missing_marks > 0
          ? "incomplete"
          : !with_marks && !inCat.some((a) => a.closed)
            ? "waiting"
            : "complete";
      return { category: c.key, assessments: inCat.length, with_marks, missing_marks, status };
    });
    return {
      subject_id: s.id,
      name: s.name,
      code: s.code,
      students: s.students,
      categories,
      gaps: categories.filter((c) => c.status === "none" || c.status === "incomplete").length,
    };
  });
  // Most gaps first, then by name.
  out.sort((x, y) => y.gaps - x.gaps || (x.code || x.name).localeCompare(y.code || y.name));
  const all = out.flatMap((s) => s.categories);
  return {
    builder: structure.builder,
    categories: cats.map((c) => ({ key: c.key, label: c.label, short: c.short })),
    excluded,
    subjects: out,
    totals: {
      subjects: out.length,
      subjects_with_gaps: out.filter((s) => s.gaps > 0).length,
      empty: all.filter((c) => c.status === "none").length,
      incomplete: all.filter((c) => c.status === "incomplete").length,
      complete: all.filter((c) => c.status === "complete").length,
    },
  };
}

const plural = (n: number, w: string, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;
/** "CW, HW, MD or EOT" / "FA, CA or IA": the categories of the school's card. */
const categoryList = (m: MarksAttention) => {
  const keys = m.coverage ? [...m.coverage.categories.map((c) => c.short), ...m.coverage.excluded.map((c) => c.key)] : ["CW", "HW", "MD", "EOT"];
  return keys.length > 1 ? `${keys.slice(0, -1).join(", ")} or ${keys[keys.length - 1]}` : keys.join("");
};
const label = (s: AttentionSubject) => s.code || s.name;

/** Bell / dashboard alerts for the attention (ids carry the counts, so getting worse notifies again). */
export function marksAttentionAlerts(m: MarksAttention): DashboardAlert[] {
  const out: DashboardAlert[] = [];
  if (m.totals.unmapped) {
    const where = m.subjects
      .filter((s) => s.unmapped)
      .slice(0, 3)
      .map((s) => `${label(s)} (${s.unmapped})`)
      .join(", ");
    out.push({
      id: `marks-unmapped-${m.term}-${m.totals.unmapped}`,
      severity: "warning",
      title: `${plural(m.totals.unmapped, "assessment")} with marks not mapped`,
      message: `${where}. Unmapped marks don't count on report cards: put each in ${categoryList(m)}.`,
      subject_id: m.subjects.length === 1 ? m.subjects[0].subject_id : null,
      action: { label: "Map marks", url: "/grades?attention=unmapped" },
    });
  }
  const cov = m.coverage;
  if (cov && cov.totals.empty) {
    const short = new Map(cov.categories.map((c) => [c.key, c.short]));
    const empties = cov.subjects
      .map((s) => ({ s, cats: s.categories.filter((c) => c.status === "none").map((c) => short.get(c.category) ?? c.category) }))
      .filter((x) => x.cats.length);
    const where = empties
      .slice(0, 3)
      .map((x) => `${x.s.code || x.s.name}: no ${x.cats.join(", ")}`)
      .join(" · ");
    out.push({
      id: `marks-coverage-${m.term}-${cov.totals.empty}`,
      severity: "warning",
      title: `${plural(empties.length, "subject")} without marks in a report card category`,
      message: `${where}${empties.length > 3 ? ` and ${empties.length - 3} more` : ""}. Each category of the report card needs at least one assessment with marks.`,
      subject_id: empties.length === 1 ? empties[0].s.subject_id : null,
      action: { label: "Record marks", url: "/grades?attention=coverage" },
    });
  }
  if (m.totals.incomplete) {
    const worst = m.items.find((i) => i.missing > 0)!;
    out.push({
      id: `marks-missing-${m.term}-${m.totals.incomplete}-${m.totals.missing_marks}`,
      severity: "warning",
      title: `${plural(m.totals.incomplete, "assessment")} with missing marks`,
      message: `${plural(m.totals.missing_marks, "mark")} not recorded, e.g. "${worst.title}" (${worst.recorded}/${worst.expected}). Record them, or mark students absent/exempt.`,
      subject_id: null,
      action: { label: "Complete marks", url: "/grades?attention=missing" },
    });
  }
  return out;
}

// ─── Loader ──────────────────────────────────────────────────────────────────

const endOfToday = () => {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
};

export interface CardResolution {
  kind: MarkKind;
  assessment_id: number;
  /** MIS id of the student. */
  student_id: number;
  status: "absent" | "exempt";
}

/**
 * Marks settled on the report cards themselves: when a teacher submits a
 * subject, a student without a mark can be resolved as absent or exempt on
 * the card (no score is written). The card treats that mark as dealt with,
 * so recording completion must too, or it keeps asking for a mark the
 * school has already settled.
 */
export async function loadCardResolutions(subjectIds: number[], term: string | null, year: string | null): Promise<CardResolution[]> {
  if (!subjectIds.length || !term || !year) return [];
  const rows = await ReportCardAssessment.findAll({
    where: { subject_id: { [Op.in]: subjectIds }, mark_status: { [Op.in]: ["absent", "exempt"] } } as any,
    attributes: ["assessment_type", "assessment_id", "mark_status"],
    include: [{ model: ReportCard, as: "reportCard", attributes: ["student_id"], where: { term, academic_year: year }, required: true }],
  });
  return (rows as any[]).map((r) => ({
    kind: r.assessment_type as MarkKind,
    assessment_id: Number(r.assessment_id),
    student_id: Number(r.reportCard?.student_id),
    status: r.mark_status as "absent" | "exempt",
  }));
}

/**
 * The counted assessments of a term for these subjects, with how many
 * students have a mark on each, plus the "kind:id" of every mapped one.
 * Quizzes/assignments are the term's (or undated-term) published ones, never
 * "part of" assignments; manual assessments are matched by term/year names,
 * as report cards are.
 */
export async function loadTermAssessments(
  subjectIds: number[],
  termId: number | null,
  term: string | null,
  year: string | null,
  now = new Date(),
  /**
   * Subject id -> MIS ids of its enrolled students. When given, only their
   * marks count as recorded: a mark kept for a student who left the class or
   * was deactivated must not stand in for a current student's missing mark.
   */
  rosters: Map<number, ReadonlySet<number>> | null = null,
): Promise<{ assessments: AttentionAssessmentIn[]; mapped: Set<string>; categories: Map<string, string> }> {
  const ids = subjectIds;
  if (!ids.length) return { assessments: [], mapped: new Set(), categories: new Map() };

  const termWhere = termId ? { [Op.or]: [{ academic_term_id: termId }, { academic_term_id: null }] } : {};
  const [assignments, quizzes, manuals, mappings] = await Promise.all([
    Assignment.findAll({
      // "completed" is still a live assignment (the teacher closed it): its marks count too.
      where: { course_id: { [Op.in]: ids }, status: { [Op.in]: ["published", "completed"] }, ...COUNTED_MARKS, ...termWhere } as any,
      attributes: ["id", "title", "course_id", "due_date", "status"],
      raw: true,
    }),
    Quiz.findAll({
      where: { course_id: { [Op.in]: ids }, status: { [Op.in]: ["published", "completed"] }, ...termWhere } as any,
      attributes: ["id", "title", "course_id", "status", "end_date"],
      raw: true,
    }),
    term && year
      ? ManualAssessment.findAll({
          where: { course_id: { [Op.in]: ids }, term, academic_year: year, add_to_final_grade: { [Op.ne]: false } } as any,
          attributes: ["id", "title", "course_id", "assessment_date"],
          raw: true,
        })
      : Promise.resolve([] as any[]),
    term && year
      ? SubjectAssessmentMapping.findAll({ where: { subject_id: { [Op.in]: ids }, term, academic_year: year }, attributes: ["assessment_type", "assessment_id", "category"], raw: true })
      : Promise.resolve([] as any[]),
  ]);

  const aIds = (assignments as any[]).map((a) => a.id);
  const qIds = (quizzes as any[]).map((q) => q.id);
  const mIds = (manuals as any[]).map((m) => m.id);
  const [subs, qsubs, scores, resolutions] = await Promise.all([
    aIds.length ? Submission.findAll({ where: { assignment_id: { [Op.in]: aIds } }, attributes: ["assignment_id", "student_id", "grade"], raw: true }) : [],
    qIds.length
      ? QuizSubmission.findAll({ where: { quiz_id: { [Op.in]: qIds }, status: "completed" }, attributes: ["quiz_id", "student_id", "grade_status"], raw: true })
      : [],
    mIds.length ? ManualAssessmentScore.findAll({ where: { manual_assessment_id: { [Op.in]: mIds } }, attributes: ["manual_assessment_id", "student_id"], raw: true }) : [],
    loadCardResolutions(ids, term, year),
  ]);
  // Submissions carry the local account id, recorded marks the MIS id: rosters are MIS ids.
  let misOfLocal: Map<number, number> | null = null;
  if (rosters) {
    const localIds = [...new Set([...(subs as any[]), ...(qsubs as any[])].map((r) => Number(r.student_id)))];
    const accounts = localIds.length ? await User.findAll({ where: { id: { [Op.in]: localIds } }, attributes: ["id", "mis_user_id"], raw: true }) : [];
    misOfLocal = new Map((accounts as any[]).filter((u) => u.mis_user_id != null).map((u) => [Number(u.id), Number(u.mis_user_id)]));
  }
  const subjectOf = new Map<string, number>([
    ...(assignments as any[]).map((a) => [`assignment_id:${a.id}`, Number(a.course_id)] as [string, number]),
    ...(quizzes as any[]).map((q) => [`quiz_id:${q.id}`, Number(q.course_id)] as [string, number]),
    ...(manuals as any[]).map((m) => [`manual_assessment_id:${m.id}`, Number(m.course_id)] as [string, number]),
  ]);
  // "kind:id" -> students (MIS ids) whose mark was settled as absent/exempt on their card.
  const settled = new Map<string, number[]>();
  for (const r of resolutions) settled.set(`${r.kind}:${r.assessment_id}`, [...(settled.get(`${r.kind}:${r.assessment_id}`) ?? []), r.student_id]);
  const KIND: Record<string, MarkKind> = { assignment_id: "assignment", quiz_id: "quiz", manual_assessment_id: "manual" };
  const distinct = (rows: any[], key: string, ok: (r: any) => boolean = () => true, local = true) => {
    const m = new Map<number, Set<number>>();
    // With rosters every student is an MIS id, so a settled mark and a recorded one never count twice.
    // (Without rosters only recorded marks are keyed by MIS id, so only those take settled marks.)
    if (rosters || !local) {
      for (const [k, students] of settled) {
        const [kind, rawId] = k.split(":");
        if (kind !== KIND[key]) continue;
        const id = Number(rawId);
        const roster = rosters?.get(subjectOf.get(`${key}:${id}`) ?? -1);
        for (const st of students) {
          if (roster && !roster.has(st)) continue;
          if (!m.has(id)) m.set(id, new Set());
          m.get(id)!.add(st);
        }
      }
    }
    for (const r of rows) {
      if (!ok(r)) continue;
      const id = Number(r[key]);
      const roster = rosters?.get(subjectOf.get(`${key}:${id}`) ?? -1);
      let student = Number(r.student_id);
      if (roster) {
        const mis = local ? misOfLocal?.get(student) : student;
        if (mis == null || !roster.has(mis)) continue;
        student = mis;
      }
      if (!m.has(id)) m.set(id, new Set());
      m.get(id)!.add(student);
    }
    return (id: number) => m.get(id)?.size ?? 0;
  };
  const graded = distinct(subs as any[], "assignment_id", (r) => r.grade !== null && r.grade !== undefined && r.grade !== "");
  const quizDone = distinct(qsubs as any[], "quiz_id", (r) => r.grade_status !== "pending");
  const manualDone = distinct(scores as any[], "manual_assessment_id", () => true, false);
  const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
  const today = endOfToday();

  const assessments: AttentionAssessmentIn[] = [
    ...(assignments as any[]).map((a) => ({
      kind: "assignment" as const,
      id: a.id,
      title: a.title,
      subject_id: a.course_id,
      at: iso(a.due_date),
      closed: a.status === "completed" || (!!a.due_date && new Date(a.due_date) < now),
      recorded: graded(a.id),
    })),
    ...(quizzes as any[]).map((q) => ({
      kind: "quiz" as const,
      id: q.id,
      title: q.title,
      subject_id: q.course_id,
      at: iso(q.end_date),
      closed: q.status === "completed" || (!!q.end_date && new Date(q.end_date) < now),
      recorded: quizDone(q.id),
    })),
    ...(manuals as any[]).map((m) => ({
      kind: "manual" as const,
      id: m.id,
      title: m.title,
      subject_id: m.course_id,
      at: m.assessment_date ? iso(m.assessment_date) : null,
      closed: !m.assessment_date || new Date(m.assessment_date) <= today,
      recorded: manualDone(m.id),
    })),
  ];
  const mapped = new Set((mappings as any[]).map((m) => `${m.assessment_type}:${m.assessment_id}`));
  const categories = new Map((mappings as any[]).map((m) => [`${m.assessment_type}:${m.assessment_id}`, String(m.category)]));
  return { assessments, mapped, categories };
}

/** The attention for these subjects in the selected term (app bar), the current one by default. */
export async function loadMarksAttention(
  req: Request,
  subjects: AttentionSubjectIn[],
  termId: number | null,
  now = new Date(),
  rosters: Map<number, ReadonlySet<number>> | null = null,
): Promise<MarksAttention> {
  const period = await resolveSelectedAcademicPeriodNames(req).catch(() => ({ term: null, academicYear: null }) as { term: string | null; academicYear: string | null });
  const term = period.term ?? null;
  const year = period.academicYear ?? null;
  const [{ assessments, mapped, categories }, scheme] = await Promise.all([
    loadTermAssessments(
      subjects.map((s) => s.id),
      termId,
      term,
      year,
      now,
      rosters,
    ),
    getReportCardScheme().catch(() => null),
  ]);
  const builder: ReportCardBuilderKind = scheme?.builder === "tvet" ? "tvet" : "normal";
  // Mappings made under the other builder count where this school's card reads them.
  const categoryOf = new Map<string, string | null>([...categories].map(([k, c]) => [k, c === "IA" ? "IA" : effectiveCategory(builder, c)]));
  const structure = scheme ? builderStructure(builder, scheme.category_weights) : null;
  return buildMarksAttention({
    term,
    academic_year: year,
    subjects,
    assessments,
    mapped,
    categoryOf,
    structure: structure ? { builder, categories: structure.categories.map((c) => ({ key: c.key, label: c.label, short: c.short })) } : null,
  });
}

// ─── One report card: marks that are recorded but not on it ─────────────────

export interface UnmappedMark {
  kind: MarkKind;
  id: number;
  title: string;
  subject_id: number;
  at: string | null;
  /** Students with a mark on it. */
  recorded: number;
  /** This student's own mark, when recorded. */
  student_mark: { raw: number; max: number } | null;
  /** The assessment's own page. */
  url: string;
  /** Where the subject's marks are mapped. */
  map_url: string;
}

/**
 * Per subject of a card: counted assessments of the card's term (never "part
 * of" another one) that already have marks but are neither on the card nor
 * in the subject's mapping, so those marks count nowhere. Pure.
 */
export function pickUnmapped(
  assessments: AttentionAssessmentIn[],
  mappedKeys: Set<string>,
  studentScores: Map<string, { raw_score: number; max_score: number }>,
): Record<number, UnmappedMark[]> {
  const out: Record<number, UnmappedMark[]> = {};
  for (const a of assessments) {
    const key = `${a.kind}:${a.id}`;
    if (mappedKeys.has(key)) continue;
    const own = studentScores.get(key);
    if (a.recorded <= 0 && !own) continue;
    (out[a.subject_id] ??= []).push({
      kind: a.kind,
      id: a.id,
      title: a.title,
      subject_id: a.subject_id,
      at: a.at,
      recorded: a.recorded,
      student_mark: own ? { raw: own.raw_score, max: own.max_score } : null,
      url: urlOf(a),
      map_url: `/grades/subjects/${a.subject_id}`,
    });
  }
  for (const list of Object.values(out)) list.sort((x, y) => (x.at ?? "9999").localeCompare(y.at ?? "9999") || x.title.localeCompare(y.title));
  return out;
}
