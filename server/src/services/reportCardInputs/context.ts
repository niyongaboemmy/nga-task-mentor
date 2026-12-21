import { subjectsOffFor } from "../reportCardSubjectTerms";
import { studentsOffFor } from "../reportCardStudentsOff";
import type { Request } from "express";
import { Op } from "sequelize";
import { ReportCard } from "../../models/ReportCard.model";
import { ReportCardAssessment } from "../../models/ReportCardAssessment.model";
import { ReportCycle } from "../../models/ReportCardWorkflow.model";
import { requirements, type CardKind, type Requirement, type TemplateDefinition } from "../../vendor/report-card-engine";
import { isFinalTerm, resolveSubjectNames } from "../reportCardDocument";
import { loadSchoolDirectory, type SchoolDirectory } from "../schoolDirectory";
import { resolveAcademicYearId } from "../../utils/misUtils";
import { resolveTemplate } from "../reportCardTemplates/resolve";
import { schemeDefinition } from "../reportCardTemplates/conversion";
import { StudioError, notFound } from "../reportCardTemplates/errors";
import { INPUT_MESSAGES } from "../reportCardTemplates/strings";

/**
 * Everything the data-entry endpoints need about one report cycle (class
 * group x term): its cards, the template that applies (resolveTemplate; the
 * converted school settings when nothing is bound), the requirement list
 * (engine.requirements) and the subjects each card prints.
 *
 * With a request the MIS directory adds subject names, teachers and
 * registration numbers; background jobs (reminders) pass null and use the
 * subjects mapped on the cards.
 */

export interface CycleContext {
  cycle: ReportCycle;
  cards: ReportCard[];
  definition: TemplateDefinition;
  template: { template_id: number; version_id: number; version: number; name: string } | null;
  cardKind: CardKind;
  requirements: Requirement[];
  /** Subjects each card prints (card id -> subject ids). */
  cardSubjects: Map<number, number[]>;
  subjectNames: Record<number, string>;
  /** Subject id -> MIS ids of its teachers in this class. */
  subjectTeachers: Map<number, number[]>;
  directory: SchoolDirectory | null;
  deadline: Date | null;
}

/** Requirement levels entered per learner (per card) rather than per school. */
export const LEARNER_LEVELS = new Set(["learner", "learner_term", "learner_year", "learner_subject", "learner_attribute", "class_term", "class_year"]);
/** Requirement keys whose values can be written through PATCH /inputs. */
export const WRITABLE_KINDS = new Set(["conduct", "subject_comment", "term_comment", "class_teacher_comment", "head_teacher_comment", "decision", "attributes", "custom_field"]);

export const cycleDeadline = (c: ReportCycle): Date | null => c.review_due_at ?? c.marks_due_at ?? null;

export async function loadCycle(cycleId: number): Promise<ReportCycle> {
  const cycle = Number.isInteger(cycleId) && cycleId > 0 ? await ReportCycle.findByPk(cycleId) : null;
  if (!cycle) throw notFound(INPUT_MESSAGES.cycleNotFound);
  return cycle;
}

export async function cycleOfCard(card: ReportCard): Promise<ReportCycle> {
  if (card.class_group_id == null) throw new StudioError(422, "VALIDATION", "This report card has no class, so it has no report cycle.");
  const [cycle] = await ReportCycle.findOrCreate({
    where: { class_group_id: card.class_group_id, term: card.term, academic_year: card.academic_year },
    defaults: { class_group_id: card.class_group_id, term: card.term, academic_year: card.academic_year, class_name: card.class_name ?? null } as any,
  });
  return cycle;
}

/** The definition a cycle's cards use and whether it prints the year. */
export async function cycleDefinition(req: Request | null, cycle: ReportCycle) {
  const final = isFinalTerm(cycle.term);
  const kind: CardKind = final ? "annual" : "termly";
  const resolved = await resolveTemplate({ class_group_id: cycle.class_group_id }, { req, cardKind: kind }).catch(() => null);
  const definition = resolved?.definition ?? (await schemeDefinition());
  // A final-term card is annual only when the template prints the year.
  const cardKind: CardKind = final && (definition.layout.table.annual?.length ?? 0) > 0 ? "annual" : "termly";
  return {
    definition,
    cardKind,
    template: resolved ? { template_id: resolved.template_id, version_id: resolved.version_id, version: resolved.version, name: resolved.template_name } : null,
  };
}

export async function loadCycleContext(req: Request | null, cycle: ReportCycle, opts: { cardIds?: number[]; rosterOnly?: boolean } = {}): Promise<CycleContext> {
  const where: any = { class_group_id: cycle.class_group_id, term: cycle.term, academic_year: cycle.academic_year };
  if (opts.cardIds?.length) where.id = { [Op.in]: opts.cardIds };
  // A student who gets no card this term has nothing to fill in.
  const noCard = await studentsOffFor(cycle.term, cycle.academic_year);
  let directory: SchoolDirectory | null = null;
  if (req) {
    try {
      directory = await loadSchoolDirectory(req, (await resolveAcademicYearId(req)) ?? null);
    } catch (e: any) {
      console.warn("[report-card-inputs] directory unavailable:", e?.message ?? e);
    }
  }
  // Nor has a card kept for a student who is no longer on the class list (moved out, or the account
  // switched off): the class is its listed students, as on the cards' positions. Only when the list is known,
  // and only for the class counts (rosterOnly): the card itself can still be opened and filled in.
  const roster = new Set(directory?.rosters.get(cycle.class_group_id) ?? []);
  const cards = (await ReportCard.findAll({ where, order: [["id", "ASC"]] })).filter(
    (c) => !noCard.has(Number(c.student_id)) && (!opts.rosterOnly || !roster.size || roster.has(Number(c.student_id))),
  );
  const { definition, cardKind, template } = await cycleDefinition(req, cycle);
  const comments = cards.map((c) => c.class_teacher_comment ?? "").filter(Boolean);
  const reqs = requirements(definition, cardKind, { commentTexts: comments });

  const mapped = cards.length
    ? await ReportCardAssessment.findAll({ where: { report_card_id: { [Op.in]: cards.map((c) => c.id!) } }, attributes: ["report_card_id", "subject_id"], raw: true })
    : [];
  // A subject switched off for the cycle's term has no row to fill in.
  const off = await subjectsOffFor(cycle.term, cycle.academic_year);
  const classSubjects = (directory?.class_group_subjects.get(cycle.class_group_id) ?? []).filter((id) => !off.has(id));
  const cardSubjects = new Map<number, number[]>();
  for (const c of cards) {
    const own = mapped.filter((m: any) => Number(m.report_card_id) === c.id).map((m: any) => Number(m.subject_id)).filter((id: number) => !off.has(id));
    cardSubjects.set(c.id!, [...new Set([...classSubjects, ...own])].sort((a, b) => a - b));
  }
  const allSubjects = [...new Set([...cardSubjects.values()].flat())];
  const subjectNames: Record<number, string> = req ? await resolveSubjectNames(req, allSubjects).catch(() => ({})) : {};
  for (const id of allSubjects) subjectNames[id] ??= `Subject #${id}`;
  const subjectTeachers = new Map<number, number[]>();
  for (const id of allSubjects) {
    const t = directory?.class_subject_teachers.get(`${cycle.class_group_id}:${id}`) ?? [];
    subjectTeachers.set(id, t.map((x) => x.mis_user_id));
  }
  return { cycle, cards, definition, template, cardKind, requirements: reqs, cardSubjects, subjectNames, subjectTeachers, directory, deadline: cycleDeadline(cycle) };
}
