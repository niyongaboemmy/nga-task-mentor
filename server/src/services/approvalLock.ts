import type { NextFunction, Request, Response } from "express";
import { Op } from "sequelize";
import { ReportCard } from "../models/ReportCard.model";
import { ReportCardAssessment } from "../models/ReportCardAssessment.model";
import { User } from "../models/User.model";
import { Submission } from "../models/Submission.model";
import { QuizSubmission } from "../models/QuizSubmission.model";
import { QuizQuestion } from "../models/QuizQuestion.model";

/**
 * Approved marks stay approved. Once a report card is approved (or
 * published), nothing that feeds its marks may change behind it:
 *
 *  - the assessment itself (quiz + its questions, assignment, manual
 *    assessment): no edit, delete, marks-scope or status change while ANY
 *    approved/published card maps it;
 *  - the subject's mapping: an assessment on such a card is neither removed
 *    nor moved to another category (mappingRefusal);
 *  - a student's mark on it (grading, practical grading, project hand-in, regrading, resets, deleted
 *    submissions, manual/paper scores, late submissions or attempts): no
 *    change while THAT student's card is approved/published.
 *
 * Returning the card to draft (reopen) lifts the lock. Refusals are 423 with
 * code MARKS_APPROVED and say how many cards hold the marks. Screens ask first
 * (GET /report-cards/marks-lock, locksOf) and show the marks read-only.
 */

export type AssessmentKind = "quiz" | "assignment" | "manual";
const FROZEN = ["approved", "published"];
export const MARKS_APPROVED = "MARKS_APPROVED";

export interface Lock {
  cards: number;
  /** How many of them are published (the student and parents already have them). */
  published: number;
  periods: string[];
}
const NONE: Lock = { cards: 0, published: 0, periods: [] };

/** Approved/published cards that map this assessment, optionally only for these card keys. */
export async function frozenCardsFor(kind: AssessmentKind, assessmentId: number, cardStudentKeys?: number[]): Promise<Lock> {
  if (!(assessmentId > 0)) return NONE;
  if (cardStudentKeys && cardStudentKeys.length === 0) return NONE;
  const lines = await ReportCardAssessment.findAll({
    where: { assessment_type: kind, assessment_id: assessmentId },
    attributes: ["report_card_id"],
    raw: true,
  });
  const ids = [...new Set(lines.map((r: any) => Number(r.report_card_id)))];
  if (!ids.length) return NONE;
  const cards = await ReportCard.findAll({
    where: {
      id: { [Op.in]: ids },
      status: { [Op.in]: FROZEN },
      ...(cardStudentKeys ? { student_id: { [Op.in]: cardStudentKeys } } : {}),
    },
    attributes: ["id", "status", "term", "academic_year"],
    raw: true,
  });
  return lockOf(cards as any[]);
}

const lockOf = (cards: Array<{ status: string; term: string; academic_year: string }>): Lock => ({
  cards: cards.length,
  published: cards.filter((c) => c.status === "published").length,
  periods: [...new Set(cards.map((c) => `${c.term} ${c.academic_year}`))],
});

/** Drops local account ids that are another learner's MIS id: a card under that number is theirs. */
async function unclaimed(localIds: number[]): Promise<number[]> {
  if (!localIds.length) return [];
  const taken = await User.findAll({ where: { mis_user_id: { [Op.in]: localIds } }, attributes: ["id", "mis_user_id"], raw: true });
  const others = new Set((taken as any[]).filter((u) => Number(u.id) !== Number(u.mis_user_id)).map((u) => Number(u.mis_user_id)));
  return localIds.filter((id) => !others.has(id));
}

/** Card keys (MIS id first, local id for legacy cards) of local user ids. */
export async function cardKeysOfLocalUsers(localIds: number[]): Promise<number[]> {
  const ids = [...new Set(localIds.filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return [];
  const users = await User.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id", "mis_user_id"], raw: true });
  const keys = new Set<number>(await unclaimed(ids));
  for (const u of users as any[]) if (u.mis_user_id != null) keys.add(Number(u.mis_user_id));
  return [...keys];
}

/** Card keys of MIS ids (manual scores are keyed on them): the id plus linked local ids. */
export async function cardKeysOfMisIds(misIds: number[]): Promise<number[]> {
  const ids = [...new Set(misIds.filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return [];
  const users = await User.findAll({ where: { mis_user_id: { [Op.in]: ids } }, attributes: ["id"], raw: true });
  return [...new Set([...ids, ...(await unclaimed(users.map((u: any) => Number(u.id))))])];
}

const NOUN: Record<AssessmentKind, string> = { quiz: "quiz", assignment: "assignment", manual: "assessment" };
/** assessment: the work itself; mark: one or more students' marks; own: the signed-in student's work. */
export type LockScope = "assessment" | "mark" | "own";

export function lockMessage(kind: AssessmentKind, lock: Lock, scope: LockScope): string {
  const n = lock.cards;
  const state = lock.published > 0 ? "published" : "approved";
  const period = lock.periods.length ? ` (${lock.periods.join(", ")})` : "";
  if (scope === "own") return `Your report card${period} is already ${state}, so this work can't be changed or handed in any more.`;
  return scope === "assessment"
    ? `This ${NOUN[kind]}'s marks are on ${n} ${state} report card${n === 1 ? "" : "s"}${period}, so it can't be changed. Return ${n === 1 ? "that card" : "those cards"} to draft first.`
    : `${n === 1 ? "This student's" : `${n} students'`} report card${n === 1 ? " is" : "s are"} ${state}${period}, so ${n === 1 ? "this mark" : "these marks"} can't be changed. Return the card${n === 1 ? "" : "s"} to draft first.`;
}

const refuse = (res: Response, kind: AssessmentKind, lock: Lock, scope: LockScope) =>
  res.status(423).json({ success: false, code: MARKS_APPROVED, message: lockMessage(kind, lock, scope) });

/** The refusal for a change to these local students' marks, or null when it may go on (controllers, TMCode). */
export async function markRefusal(kind: AssessmentKind, assessmentId: number, localStudentIds: number[], scope: "mark" | "own" = "mark"): Promise<string | null> {
  const lock = await frozenCardsFor(kind, assessmentId, await cardKeysOfLocalUsers(localStudentIds));
  return lock.cards > 0 ? lockMessage(kind, lock, scope) : null;
}

/** What a screen needs to show the lock before anyone types: per assessment, which students' marks are closed. */
export interface AssessmentLock extends Lock {
  kind: AssessmentKind;
  id: number;
  /** MIS ids and Task Mentor account ids of the students whose card holds this mark. */
  mis_ids: number[];
  local_ids: number[];
}

export async function locksOf(items: Array<{ kind: AssessmentKind; id: number }>): Promise<AssessmentLock[]> {
  if (!items.length) return [];
  const byKind = new Map<AssessmentKind, number[]>();
  for (const i of items) byKind.set(i.kind, [...(byKind.get(i.kind) ?? []), i.id]);
  const lines = (await ReportCardAssessment.findAll({
    where: { [Op.or]: [...byKind].map(([kind, ids]) => ({ assessment_type: kind, assessment_id: { [Op.in]: ids } })) } as any,
    attributes: ["report_card_id", "assessment_type", "assessment_id"],
    raw: true,
  })) as any[];
  if (!lines.length) return [];
  const cards = (await ReportCard.findAll({
    where: { id: { [Op.in]: [...new Set(lines.map((l) => Number(l.report_card_id)))] }, status: { [Op.in]: FROZEN } },
    attributes: ["id", "student_id", "status", "term", "academic_year"],
    raw: true,
  })) as any[];
  if (!cards.length) return [];
  const keys = [...new Set(cards.map((c) => Number(c.student_id)))];
  const [byMis, byLocal] = await Promise.all([
    User.findAll({ where: { mis_user_id: { [Op.in]: keys } }, attributes: ["id", "mis_user_id"], raw: true }),
    User.findAll({ where: { id: { [Op.in]: keys } }, attributes: ["id", "mis_user_id"], raw: true }),
  ]);
  /** A number that is somebody's MIS id names that learner; otherwise it is a local account (old cards). */
  const people = (key: number): { mis: number[]; local: number[] } => {
    const linked = (byMis as any[]).filter((u) => Number(u.mis_user_id) === key).map((u) => Number(u.id));
    if (linked.length) return { mis: [key], local: linked };
    const self = (byLocal as any[]).find((u) => Number(u.id) === key);
    return self ? { mis: [self.mis_user_id != null ? Number(self.mis_user_id) : key], local: [key] } : { mis: [key], local: [] };
  };
  const card = new Map(cards.map((c) => [Number(c.id), c]));
  return items
    .map(({ kind, id }) => {
      const held = [...new Set(lines.filter((l) => l.assessment_type === kind && Number(l.assessment_id) === id).map((l) => Number(l.report_card_id)))].map((c) => card.get(c)).filter(Boolean) as any[];
      const who = held.map((c) => people(Number(c.student_id)));
      return { kind, id, ...lockOf(held), mis_ids: [...new Set(who.flatMap((w) => w.mis))], local_ids: [...new Set(who.flatMap((w) => w.local))] };
    })
    .filter((l) => l.cards > 0);
}

/**
 * What a new mapping of a subject would take from approved/published cards of
 * the term: assessments on them that it removes or moves to another category.
 * Adding assessments is fine (those cards keep their own list).
 */
export async function mappingRefusal(
  subjectId: number,
  term: string,
  academicYear: string,
  current: Array<{ assessment_type: string; assessment_id: number; category: string }>,
  next: Array<{ assessment_type: string; assessment_id: number; category: string }>,
): Promise<string | null> {
  const key = (a: { assessment_type: string; assessment_id: number }) => `${a.assessment_type}:${a.assessment_id}`;
  const after = new Map(next.map((a) => [key(a), a.category]));
  const touched = new Set(current.filter((a) => after.get(key(a)) !== a.category).map(key));
  if (!touched.size) return null;
  const cards = (await ReportCard.findAll({ where: { term, academic_year: academicYear, status: { [Op.in]: FROZEN } }, attributes: ["id", "status", "term", "academic_year"], raw: true })) as any[];
  if (!cards.length) return null;
  const lines = (await ReportCardAssessment.findAll({
    where: { report_card_id: { [Op.in]: cards.map((c) => c.id) }, subject_id: subjectId },
    attributes: ["report_card_id", "assessment_type", "assessment_id"],
    raw: true,
  })) as any[];
  const hit = lines.filter((l) => touched.has(key(l)));
  if (!hit.length) return null;
  const holding = new Set(hit.map((l) => Number(l.report_card_id)));
  const lock = lockOf(cards.filter((c) => holding.has(Number(c.id))));
  const n = new Set(hit.map(key)).size;
  return `${n === 1 ? "One assessment is" : `${n} assessments are`} on ${lock.cards} ${lock.published ? "published" : "approved"} report card${lock.cards === 1 ? "" : "s"} (${lock.periods.join(", ")}), so ${n === 1 ? "it" : "they"} can't be removed or moved to another category. Return ${lock.cards === 1 ? "that card" : "those cards"} to draft first.`;
}

type Resolver = (req: Request) => Promise<{ kind: AssessmentKind; id: number; cardKeys?: number[] } | null>;

/** Route guard: resolve what the request changes, refuse when approved cards hold it. */
export const guard =
  (scope: LockScope, resolve: Resolver) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const target = await resolve(req);
      if (!target) return next();
      const lock = await frozenCardsFor(target.kind, target.id, scope === "assessment" ? undefined : (target.cardKeys ?? []));
      if (lock.cards > 0) return refuse(res, target.kind, lock, scope);
      next();
    } catch (e) {
      next(e);
    }
  };

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

// ── Resolvers for each route shape ─────────────────────────────────────────

/** The assessment named by a route param. */
export const byParam = (kind: AssessmentKind, param: string): Resolver => async (req) => {
  const id = num(req.params[param]);
  return id ? { kind, id } : null;
};

/** A quiz question → its quiz. */
export const quizOfQuestion: Resolver = async (req) => {
  const q = await QuizQuestion.findByPk(num(req.params.id), { attributes: ["quiz_id"], raw: true });
  return q ? { kind: "quiz", id: Number((q as any).quiz_id) } : null;
};

/** An assignment submission → its assignment and student. */
export const assignmentSubmission =
  (param = "id"): Resolver =>
  async (req) => {
    const s = await Submission.findByPk(num(req.params[param]), { attributes: ["assignment_id", "student_id"], raw: true });
    if (!s) return null;
    return { kind: "assignment", id: Number((s as any).assignment_id), cardKeys: await cardKeysOfLocalUsers([Number((s as any).student_id)]) };
  };

/** A quiz submission → its quiz and student. */
export const quizSubmission =
  (param: string): Resolver =>
  async (req) => {
    const s = await QuizSubmission.findByPk(num(req.params[param]), { attributes: ["quiz_id", "student_id"], raw: true });
    if (!s) return null;
    return { kind: "quiz", id: Number((s as any).quiz_id), cardKeys: await cardKeysOfLocalUsers([Number((s as any).student_id)]) };
  };

/** The caller's own submission/attempt on an assessment named by a param or body field. */
export const ownWork =
  (kind: AssessmentKind, from: { param?: string; body?: string }): Resolver =>
  async (req) => {
    const id = num(from.param ? req.params[from.param] : (req.body ?? {})[from.body!]);
    const me = num((req as any).user?.id);
    return id && me ? { kind, id, cardKeys: await cardKeysOfLocalUsers([me]) } : null;
  };

/** An assessment param + students listed in the body or params. */
export const withStudents =
  (kind: AssessmentKind, param: string, students: (req: Request) => { local?: number[]; mis?: number[] }): Resolver =>
  async (req) => {
    const id = num(req.params[param]);
    if (!id) return null;
    const s = students(req);
    const keys = [...(await cardKeysOfLocalUsers(s.local ?? [])), ...(await cardKeysOfMisIds(s.mis ?? []))];
    return { kind, id, cardKeys: [...new Set(keys)] };
  };
