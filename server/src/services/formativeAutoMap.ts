import type { Request } from "express";
import { Op } from "sequelize";
import { Quiz } from "../models/Quiz.model";
import { Assignment, COUNTED_MARKS } from "../models/Assignment.model";
import { ManualAssessment } from "../models/ManualAssessment.model";
import { SubjectAssessmentMapping } from "../models/SubjectAssessmentMapping.model";
import { ReportCard } from "../models/ReportCard.model";
import { ReportCardAssessment } from "../models/ReportCardAssessment.model";
import { getReportCardScheme } from "./tenantSettings";
import { getCurrentTermId, resolveCurrentAcademicPeriodNames } from "../utils/misUtils";

/**
 * TVET schools map their work into FA (formative) by default, so a teacher
 * doesn't have to map every quiz, assignment and recorded mark by hand: the
 * comprehensive (CA) and integrated (IA) assessments are the few they move.
 *
 *  - autoMapNew: a quiz, assignment or manual assessment created while the
 *    school uses the TVET builder is mapped to FA for its term -- except an
 *    END-OF-TERM EXAM, which goes straight to the comprehensive assessment
 *    (CA; EOT on a Normal card, where nothing else is auto-mapped). An exam is
 *    a manual assessment of type ca_end_of_term, or work whose title says so
 *    ("End of term exam", "End-term test", "EOT", "Comprehensive assessment").
 *  - mapUnmappedToFormative: every unmapped assessment of a term gets FA, or
 *    CA for an exam (the Templates page button, the switch to TVET, and the
 *    CLI backfill). It also moves typed end-of-term exams an earlier version
 *    put in FA to CA, unless an approved card already holds them.
 *
 * A mapping is added, never changed: work already mapped (to anything) keeps
 * its category. The subject's saved mapping gets the row, and so do the draft
 * report cards that already hold that subject's mapping (cards without it
 * receive the whole set when the class workbench next syncs). Assignments
 * whose marks are part of another assessment and deleted quizzes are skipped.
 */

export type MappableKind = "quiz" | "assignment" | "manual";
export interface MappableItem {
  kind: MappableKind;
  id: number;
  subject_id: number;
  title?: string;
  /** Manual assessments: their type (ca_end_of_term = the end-of-term exam). */
  assessment_type?: string | null;
}

const EXAM_TITLE = /\b(end[\s-]*(of[\s-]*)?term|EOT|comprehensive\s+assessment)\b/i;

/** The end-of-term exam: a typed manual assessment, or work whose title names it. */
export function isEndOfTermExam(item: { kind: MappableKind; title?: string | null; assessment_type?: string | null }): boolean {
  if (item.kind === "manual" && item.assessment_type) return item.assessment_type === "ca_end_of_term";
  return EXAM_TITLE.test(item.title ?? "");
}

/** Where a new assessment goes on this builder's card, null = left for the teacher. */
export function autoCategoryFor(builder: string, item: { kind: MappableKind; title?: string | null; assessment_type?: string | null }): "FA" | "CA" | "EOT" | null {
  const exam = isEndOfTermExam(item);
  if (builder === "tvet") return exam ? "CA" : "FA";
  return exam ? "EOT" : null;
}

/** Adds FA mappings for items not mapped in their subject this term; returns how many were added. */
export async function addFormativeMappings(items: MappableItem[], term: string, academicYear: string, by: number | null = null): Promise<{ added: MappableItem[]; cardsUpdated: number }> {
  return addMappings(items, term, academicYear, by, "FA");
}

/** Adds `category` mappings for items not mapped in their subject this term (never changes one). */
export async function addMappings(
  items: MappableItem[],
  term: string,
  academicYear: string,
  by: number | null,
  category: "FA" | "CA" | "EOT",
): Promise<{ added: MappableItem[]; cardsUpdated: number }> {
  if (!items.length || !term || !academicYear) return { added: [], cardsUpdated: 0 };
  const subjectIds = [...new Set(items.map((i) => i.subject_id))];
  const existing = await SubjectAssessmentMapping.findAll({
    where: { subject_id: { [Op.in]: subjectIds }, term, academic_year: academicYear },
    attributes: ["subject_id", "assessment_type", "assessment_id"],
  });
  const mapped = new Set(existing.map((m) => `${m.subject_id}:${m.assessment_type}:${m.assessment_id}`));
  const seen = new Set<string>();
  const added = items.filter((i) => {
    const k = `${i.subject_id}:${i.kind}:${i.id}`;
    if (mapped.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!added.length) return { added, cardsUpdated: 0 };
  await SubjectAssessmentMapping.bulkCreate(
    added.map((i) => ({ subject_id: i.subject_id, term, academic_year: academicYear, assessment_type: i.kind, assessment_id: i.id, category, created_by: by })) as any,
  );

  // Draft cards that already carry these subjects' mapping get the new rows too.
  const drafts = await ReportCard.findAll({ where: { term, academic_year: academicYear, status: "draft" }, attributes: ["id"] });
  let cardsUpdated = 0;
  if (drafts.length) {
    const rows = await ReportCardAssessment.findAll({
      where: { report_card_id: { [Op.in]: drafts.map((c) => c.id!) }, subject_id: { [Op.in]: [...new Set(added.map((i) => i.subject_id))] } },
      attributes: ["report_card_id", "subject_id", "assessment_type", "assessment_id"],
    });
    const has = new Set(rows.map((r) => `${r.report_card_id}:${r.subject_id}:${r.assessment_type}:${r.assessment_id}`));
    const cardsBySubject = new Map<number, Set<number>>();
    for (const r of rows) cardsBySubject.set(r.subject_id, (cardsBySubject.get(r.subject_id) ?? new Set()).add(r.report_card_id));
    const create: Array<Record<string, unknown>> = [];
    const touched = new Set<number>();
    for (const i of added) {
      for (const cardId of cardsBySubject.get(i.subject_id) ?? []) {
        if (has.has(`${cardId}:${i.subject_id}:${i.kind}:${i.id}`)) continue;
        create.push({ report_card_id: cardId, subject_id: i.subject_id, assessment_type: i.kind, assessment_id: i.id, category, mark_status: "auto" });
        touched.add(cardId);
      }
    }
    if (create.length) await ReportCardAssessment.bulkCreate(create as any);
    cardsUpdated = touched.size;
  }
  return { added, cardsUpdated };
}

/** The promise's value, or `fallback` when it takes longer than `secs` (it keeps running). */
export function withinSeconds<T = boolean>(p: Promise<T>, secs: number, fallback: T = false as unknown as T): Promise<T> {
  return Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), secs * 1000).unref?.())]);
}

type NewItem = MappableItem & { term?: string | null; academic_year?: string | null; academic_term_id?: number | null; part_of?: boolean };

/** Boolean form of autoMapNew (kept for callers that only need "was it mapped"). */
export async function autoMapNewToFormative(req: Request, item: NewItem): Promise<boolean> {
  return (await autoMapNew(req, item)) !== null;
}

/**
 * After a create: put the new assessment in its report card category -- FA on
 * a TVET card, CA for the end-of-term exam (EOT on a Normal card). Returns the
 * category it got, or null. Never throws (creating the assessment already
 * succeeded); logs instead.
 */
export async function autoMapNew(req: Request, item: NewItem): Promise<"FA" | "CA" | "EOT" | null> {
  try {
    if (item.part_of) return null;
    const category = autoCategoryFor((await getReportCardScheme()).builder, item);
    if (!category) return null;
    let term = item.term ?? null;
    let year = item.academic_year ?? null;
    if (!term || !year) {
      // Quizzes and assignments carry a MIS term id: map them when it's the term in use (or unset).
      if (item.academic_term_id != null) {
        const current = await getCurrentTermId(req).catch(() => null);
        if (current != null && Number(current) !== Number(item.academic_term_id)) return null;
      }
      const names = await resolveCurrentAcademicPeriodNames(req);
      term = names.term;
      year = names.academicYear;
    }
    if (!term || !year) return null;
    const { added } = await addMappings([item], term, year, (req as any).user?.id ?? null, category);
    return added.length > 0 ? category : null;
  } catch (e: any) {
    console.error("autoMapNew:", e?.message ?? e);
    return null;
  }
}

/** Every assessment that counts for a term (what the Grades page lists against it). */
export async function termAssessments(term: string, academicYear: string, termId: number | null): Promise<MappableItem[]> {
  const termScope = termId != null ? { [Op.or]: [{ academic_term_id: termId }, { academic_term_id: null }] } : { academic_term_id: null };
  const [quizzes, assignments, manuals] = await Promise.all([
    Quiz.findAll({ where: { ...termScope, status: { [Op.ne]: "deleted" } } as any, attributes: ["id", "course_id", "title"] }),
    // A removed assignment is never mapped (again): it was taken out of every count.
    Assignment.findAll({ where: { ...termScope, ...COUNTED_MARKS, status: { [Op.ne]: "removed" } } as any, attributes: ["id", "course_id", "title"] }),
    ManualAssessment.findAll({ where: { term, academic_year: academicYear }, attributes: ["id", "course_id", "title", "add_to_final_grade", "assessment_type"] }),
  ]);
  return [
    ...quizzes.filter((q: any) => q.course_id != null).map((q: any) => ({ kind: "quiz" as const, id: q.id, subject_id: Number(q.course_id), title: q.title })),
    ...assignments.filter((a: any) => a.course_id != null).map((a: any) => ({ kind: "assignment" as const, id: a.id, subject_id: Number(a.course_id), title: a.title })),
    ...manuals.filter((m: any) => m.add_to_final_grade !== false).map((m: any) => ({ kind: "manual" as const, id: m.id, subject_id: Number(m.course_id), title: m.title, assessment_type: m.assessment_type ?? null })),
  ];
}

export interface FormativeBackfillResult {
  term: string;
  academic_year: string;
  scanned: number;
  already_mapped: number;
  mapped: number;
  by_kind: Record<MappableKind, number>;
  subjects: number;
  cards_updated: number;
  /** End-of-term exams among `mapped` that went to CA instead of FA. */
  exams_to_ca: number;
  /** Typed end-of-term exams moved from FA to CA (an earlier version mapped them to FA). */
  moved_to_ca: number;
  dry_run: boolean;
}

/** Maps every unmapped assessment of a term to FA (dryRun counts without writing). */
export async function mapUnmappedToFormative(opts: { term: string; academicYear: string; termId: number | null; dryRun?: boolean; by?: number | null }): Promise<FormativeBackfillResult> {
  const items = await termAssessments(opts.term, opts.academicYear, opts.termId);
  const existing = await SubjectAssessmentMapping.findAll({
    where: { term: opts.term, academic_year: opts.academicYear },
    attributes: ["subject_id", "assessment_type", "assessment_id"],
  });
  const mapped = new Set(existing.map((m) => `${m.subject_id}:${m.assessment_type}:${m.assessment_id}`));
  const todo = items.filter((i) => !mapped.has(`${i.subject_id}:${i.kind}:${i.id}`));
  const byKind: Record<MappableKind, number> = { quiz: 0, assignment: 0, manual: 0 };
  todo.forEach((i) => byKind[i.kind]++);
  const exams = todo.filter((i) => isEndOfTermExam(i));
  const formative = todo.filter((i) => !isEndOfTermExam(i));
  let cardsUpdated = 0;
  let added = todo.length;
  let examsToCa = exams.length;
  if (!opts.dryRun && todo.length) {
    const f = await addMappings(formative, opts.term, opts.academicYear, opts.by ?? null, "FA");
    const c = await addMappings(exams, opts.term, opts.academicYear, opts.by ?? null, "CA");
    added = f.added.length + c.added.length;
    examsToCa = c.added.length;
    cardsUpdated = f.cardsUpdated + c.cardsUpdated;
  }
  const moved = await moveExamsToComprehensive(items, existing as any[], opts.term, opts.academicYear, !!opts.dryRun);
  return {
    term: opts.term,
    academic_year: opts.academicYear,
    scanned: items.length,
    already_mapped: items.length - todo.length,
    mapped: added,
    by_kind: byKind,
    subjects: new Set(todo.map((i) => i.subject_id)).size,
    cards_updated: cardsUpdated,
    exams_to_ca: examsToCa,
    moved_to_ca: moved,
    dry_run: !!opts.dryRun,
  };
}

/**
 * Typed end-of-term exams (manual, ca_end_of_term) mapped to FA become CA, in
 * the subject mapping and the draft cards. Skipped while a reviewed, approved
 * or published card holds the exam (its marks are frozen there).
 */
async function moveExamsToComprehensive(
  items: MappableItem[],
  existing: Array<{ subject_id: number; assessment_type: string; assessment_id: number; category?: string }>,
  term: string,
  academicYear: string,
  dryRun: boolean,
): Promise<number> {
  const examIds = new Set(items.filter((i) => i.kind === "manual" && i.assessment_type === "ca_end_of_term").map((i) => `${i.subject_id}:${i.id}`));
  if (!examIds.size) return 0;
  const rows = await SubjectAssessmentMapping.findAll({
    where: { term, academic_year: academicYear, assessment_type: "manual", category: "FA" },
  });
  const candidates = rows.filter((r) => examIds.has(`${r.subject_id}:${r.assessment_id}`));
  if (!candidates.length) return 0;
  const frozen = await ReportCardAssessment.findAll({
    where: { assessment_type: "manual", assessment_id: { [Op.in]: candidates.map((r) => r.assessment_id) } },
    include: [{ model: ReportCard, attributes: ["id", "status"], where: { status: { [Op.ne]: "draft" } }, required: true }],
    attributes: ["assessment_id"],
  }).catch(() => [] as ReportCardAssessment[]);
  const locked = new Set(frozen.map((r) => r.assessment_id));
  const todo = candidates.filter((r) => !locked.has(r.assessment_id));
  if (dryRun || !todo.length) return todo.length;
  const drafts = await ReportCard.findAll({ where: { term, academic_year: academicYear, status: "draft" }, attributes: ["id"] });
  for (const r of todo) {
    await r.update({ category: "CA" } as any);
    if (drafts.length) {
      await ReportCardAssessment.update({ category: "CA" } as any, {
        where: {
          report_card_id: { [Op.in]: drafts.map((c) => c.id!) },
          subject_id: r.subject_id,
          assessment_type: "manual",
          assessment_id: r.assessment_id,
          category: "FA",
        },
      });
    }
  }
  return todo.length;
}
