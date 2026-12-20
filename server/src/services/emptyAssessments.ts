import type { Request } from "express";
import { Op } from "sequelize";
import { sequelize } from "../config/database";
import { AppSetting } from "../models";
import { Assignment } from "../models/Assignment.model";
import { Quiz } from "../models/Quiz.model";
import { ManualAssessment } from "../models/ManualAssessment.model";
import { ManualAssessmentScore } from "../models/ManualAssessmentScore.model";
import { Submission } from "../models/Submission.model";
import { QuizSubmission } from "../models/QuizSubmission.model";
import { SubjectAssessmentMapping } from "../models/SubjectAssessmentMapping.model";
import { ReportCardAssessment } from "../models/ReportCardAssessment.model";
import { ReportCard } from "../models/ReportCard.model";
import { User } from "../models/User.model";
import { computeOverview } from "../controllers/instructorOverview.controller";
import { resolveSelectedAcademicPeriodNames } from "../utils/misUtils";
import { loadTermAssessments, type MarkKind } from "./marksAttention";
import { cancelAssignment, cancelQuiz } from "./reminderSync";
import { tk } from "../tenancy/keys";

/**
 * Assessments nobody has a mark on (created by mistake, or never used), and
 * taking them out of every count in one go.
 *
 * "Empty" = an assessment of the selected term with no mark for any student,
 * enrolled or not: a published, counted one, or a draft / removed one that
 * is still mapped to a report card category or sits on the term's cards. Such an assessment still asks for a mark from
 * every student, so it drags the completion figures down and shows as
 * "marks missing" on dashboards, reminders and report cards.
 *
 * Removing one switches it to the state the rest of the app already leaves
 * out, so no other reader has to learn a new rule:
 *   assignment -> status "removed"
 *   quiz       -> soft-deleted (status "deleted" + deleted_at)
 *   manual     -> add_to_final_grade = false
 * Its report card category and its lines on draft cards go too. What was
 * there before is kept in a log (app_settings), so it can be put back.
 * An assessment that sits on an approved or published card is locked.
 */

export const CLEANUP_LOG_KEY = "marks.cleanup_log";
const MAX_LOG = 300;

export interface EmptyAssessment {
  kind: MarkKind;
  id: number;
  title: string;
  subject_id: number;
  subject_name: string;
  subject_code: string | null;
  class_groups: string[];
  teachers: string[];
  created_by: string | null;
  created_at: string | null;
  /** Due / close / assessment date. */
  at: string | null;
  /** Over: its marks are already expected. */
  closed: boolean;
  /** The report card category it is mapped to, if any. */
  category: string | null;
  /** Marks it asks for (the subject's enrolled students). */
  expected: number | null;
  /** Work handed in but not marked: look before removing. */
  submissions: number;
  /** On an approved or published card: can't be removed. */
  locked: boolean;
  /**
   * live: published and counted. draft / removed: not published (any more),
   * yet still mapped to a report card category or sitting on the term's
   * cards, where it keeps asking for marks.
   */
  state: "live" | "draft" | "removed";
  url: string;
}

export interface RemovedAssessment {
  kind: MarkKind;
  id: number;
  title: string;
  subject_id: number;
  subject_name: string;
  term: string | null;
  academic_year: string | null;
  /** What to put back: the status before (assignment, quiz). */
  prev_status: string | null;
  mappings: Array<{ subject_id: number; term: string; academic_year: string; category: string; created_by: number | null }>;
  removed_by: number | null;
  removed_by_name: string | null;
  removed_at: string;
}

const keyOf = (x: { kind: string; id: number }) => `${x.kind}:${x.id}`;
const urlOf = (a: { kind: MarkKind; id: number; subject_id: number }) =>
  a.kind === "quiz" ? `/quizzes/${a.id}/submissions` : a.kind === "assignment" ? `/assignments/${a.id}` : `/grades/subjects/${a.subject_id}`;
const nameOf = (u: { first_name?: string | null; last_name?: string | null } | undefined) => (u ? [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || null : null);

async function readLog(): Promise<RemovedAssessment[]> {
  try {
    const row: any = await AppSetting.findByPk(CLEANUP_LOG_KEY);
    const list = row?.value ? JSON.parse(row.value) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeLog(list: RemovedAssessment[], by: number | null): Promise<void> {
  await AppSetting.upsert({ key: CLEANUP_LOG_KEY, value: JSON.stringify(list.slice(0, MAX_LOG)), updated_by: by, updated_at: new Date() } as any);
}

const COUNT_TTL_MS = 60_000;
const countCache = new Map<string, { at: number; n: number }>();

/** Forget the cached counts (after a removal or a restore, and in tests). */
export function clearEmptyAssessmentsCount() {
  countCache.clear();
}

/**
 * How many empty assessments the selected term has: the same list the
 * clean-up page shows, so a shortcut that carries the number never disagrees
 * with it. Kept for a minute per school and term (the MIS completion page
 * polls); `fresh` recounts.
 */
export async function countEmptyAssessments(req: Request, fresh = false): Promise<number> {
  const period = await resolveSelectedAcademicPeriodNames(req).catch(() => ({ term: null, academicYear: null }) as { term: string | null; academicYear: string | null });
  const key = tk(`empty-assessments:${period.academicYear ?? ""}|${period.term ?? ""}`);
  const hit = countCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < COUNT_TTL_MS) return hit.n;
  const n = (await listEmptyAssessments(req)).totals.empty;
  countCache.set(key, { at: Date.now(), n });
  return n;
}

/** The empty assessments of the selected term across every subject the caller sees, and what was removed in that term. */
export async function listEmptyAssessments(req: Request): Promise<{
  term: string | null;
  academic_year: string | null;
  items: EmptyAssessment[];
  removed: RemovedAssessment[];
  totals: { empty: number; marks_expected: number; subjects: number; locked: number; with_submissions: number };
}> {
  const period = await resolveSelectedAcademicPeriodNames(req).catch(() => ({ term: null, academicYear: null }) as { term: string | null; academicYear: string | null });
  const term = period.term ?? null;
  const year = period.academicYear ?? null;
  const result = await computeOverview(req, { fresh: true });
  const subjects = new Map(result.overview.subjects.map((s) => [s.subject_id, s]));
  // No roster filter: a mark of a student who has left still makes the assessment a used one.
  const { assessments, categories } = await loadTermAssessments([...subjects.keys()], result.term_id, term, year, new Date(), null);
  const live = assessments.filter((a) => a.recorded === 0 && subjects.has(a.subject_id));
  const stateOf = new Map<string, EmptyAssessment["state"]>(live.map((a) => [keyOf(a), "live"]));
  const categoryOf = new Map<string, string>(categories);

  // Drafts and removed ones that are still on the report card: mapped to a
  // category of this term, or a line on this term's cards. They are in no
  // published list, but the cards go on asking every student for their mark.
  const extras: typeof live = [];
  if (term && year) {
    const known = new Set(assessments.map(keyOf));
    const subjectIds = [...subjects.keys()];
    const cards = (await ReportCard.findAll({ where: { term, academic_year: year }, attributes: ["id"], raw: true })) as any[];
    const [maps, cardRows] = await Promise.all([
      SubjectAssessmentMapping.findAll({ where: { subject_id: { [Op.in]: subjectIds }, term, academic_year: year }, attributes: ["assessment_type", "assessment_id", "category"], raw: true }),
      cards.length
        ? ReportCardAssessment.findAll({
            where: { report_card_id: { [Op.in]: cards.map((c) => c.id) }, subject_id: { [Op.in]: subjectIds } },
            attributes: ["assessment_type", "assessment_id", "category"],
            group: ["assessment_type", "assessment_id", "category"],
            raw: true,
          })
        : [],
    ]);
    const wanted = new Map<string, { kind: MarkKind; id: number }>();
    for (const r of [...(maps as any[]), ...(cardRows as any[])]) {
      const kind = String(r.assessment_type) as MarkKind;
      if (kind !== "assignment" && kind !== "quiz" && kind !== "manual") continue;
      const k = `${kind}:${r.assessment_id}`;
      if (known.has(k)) continue;
      wanted.set(k, { kind, id: Number(r.assessment_id) });
      if (r.category && !categoryOf.has(k)) categoryOf.set(k, String(r.category));
    }
    const want = (k: MarkKind) => [...wanted.values()].filter((w) => w.kind === k).map((w) => w.id);
    const [xa, xq, xm, xs, xqs, xms] = await Promise.all([
      want("assignment").length ? Assignment.findAll({ where: { id: { [Op.in]: want("assignment") } }, attributes: ["id", "title", "course_id", "due_date", "status", "marks_scope"], raw: true }) : [],
      want("quiz").length ? Quiz.unscoped().findAll({ where: { id: { [Op.in]: want("quiz") } }, attributes: ["id", "title", "course_id", "end_date", "status"], raw: true }) : [],
      want("manual").length ? ManualAssessment.findAll({ where: { id: { [Op.in]: want("manual") } }, attributes: ["id", "title", "course_id", "assessment_date"], raw: true }) : [],
      want("assignment").length ? Submission.findAll({ where: { assignment_id: { [Op.in]: want("assignment") }, grade: { [Op.ne]: null } } as any, attributes: ["assignment_id"], raw: true }) : [],
      want("quiz").length ? QuizSubmission.findAll({ where: { quiz_id: { [Op.in]: want("quiz") }, status: "completed", grade_status: { [Op.ne]: "pending" } } as any, attributes: ["quiz_id"], raw: true }) : [],
      want("manual").length ? ManualAssessmentScore.findAll({ where: { manual_assessment_id: { [Op.in]: want("manual") } }, attributes: ["manual_assessment_id"], raw: true }) : [],
    ]);
    const marked = new Set<string>([
      ...(xs as any[]).map((r) => `assignment:${r.assignment_id}`),
      ...(xqs as any[]).map((r) => `quiz:${r.quiz_id}`),
      ...(xms as any[]).map((r) => `manual:${r.manual_assessment_id}`),
    ]);
    const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
    const add = (kind: MarkKind, id: number, title: string, subjectId: number, at: string | null, state: EmptyAssessment["state"]) => {
      const k = `${kind}:${id}`;
      if (marked.has(k) || !subjects.has(subjectId)) return;
      extras.push({ kind, id, title, subject_id: subjectId, at, closed: true, recorded: 0 });
      stateOf.set(k, state);
    };
    // A "part of" assignment's marks count inside another assessment: never listed.
    for (const r of xa as any[]) if (r.marks_scope !== "part_of") add("assignment", r.id, r.title, Number(r.course_id), iso(r.due_date), r.status === "draft" ? "draft" : r.status === "removed" ? "removed" : "live");
    for (const r of xq as any[]) add("quiz", r.id, r.title, Number(r.course_id), iso(r.end_date), r.status === "draft" ? "draft" : r.status === "deleted" ? "removed" : "live");
    for (const r of xm as any[]) add("manual", r.id, r.title, Number(r.course_id), iso(r.assessment_date), "removed");
  }
  const empty = [...live, ...extras];

  const ids = (k: MarkKind) => empty.filter((a) => a.kind === k).map((a) => a.id);
  const [aRows, qRows, mRows, subs, qsubs, lines] = await Promise.all([
    ids("assignment").length ? Assignment.findAll({ where: { id: { [Op.in]: ids("assignment") } }, attributes: ["id", "created_by", "created_at"], raw: true }) : [],
    ids("quiz").length ? Quiz.unscoped().findAll({ where: { id: { [Op.in]: ids("quiz") } }, attributes: ["id", "created_by", "created_at"], raw: true }) : [],
    ids("manual").length ? ManualAssessment.findAll({ where: { id: { [Op.in]: ids("manual") } }, attributes: ["id", "created_by", "created_at"], raw: true }) : [],
    ids("assignment").length
      ? Submission.findAll({ where: { assignment_id: { [Op.in]: ids("assignment") }, status: { [Op.ne]: "draft" } }, attributes: ["assignment_id", "student_id"], raw: true })
      : [],
    ids("quiz").length ? QuizSubmission.findAll({ where: { quiz_id: { [Op.in]: ids("quiz") } }, attributes: ["quiz_id", "student_id"], raw: true }) : [],
    empty.length
      ? ReportCardAssessment.findAll({
          where: { [Op.or]: (["assignment", "quiz", "manual"] as MarkKind[]).filter((k) => ids(k).length).map((k) => ({ assessment_type: k, assessment_id: { [Op.in]: ids(k) } })) } as any,
          attributes: ["assessment_type", "assessment_id", "report_card_id"],
          raw: true,
        })
      : [],
  ]);
  const meta = new Map<string, { created_by: number | null; created_at: string | null }>();
  const put = (kind: MarkKind, rows: any[]) => {
    for (const r of rows) meta.set(`${kind}:${r.id}`, { created_by: r.created_by ?? null, created_at: r.created_at ? new Date(r.created_at).toISOString() : null });
  };
  put("assignment", aRows as any[]);
  put("quiz", qRows as any[]);
  put("manual", mRows as any[]);
  const creatorIds = [...new Set([...meta.values()].map((m) => m.created_by).filter((v): v is number => v != null))];
  const creators = creatorIds.length ? await User.findAll({ where: { id: { [Op.in]: creatorIds } }, attributes: ["id", "first_name", "last_name"], raw: true }) : [];
  const creatorName = new Map((creators as any[]).map((u) => [Number(u.id), nameOf(u)]));

  const handedIn = new Map<string, Set<number>>();
  const count = (key: string, student: unknown) => {
    if (!handedIn.has(key)) handedIn.set(key, new Set());
    handedIn.get(key)!.add(Number(student));
  };
  for (const s of subs as any[]) count(`assignment:${s.assignment_id}`, s.student_id);
  for (const s of qsubs as any[]) count(`quiz:${s.quiz_id}`, s.student_id);

  const cardIds = [...new Set((lines as any[]).map((l) => Number(l.report_card_id)))];
  const frozen = cardIds.length
    ? new Set(((await ReportCard.findAll({ where: { id: { [Op.in]: cardIds }, status: { [Op.in]: ["approved", "published"] } }, attributes: ["id"], raw: true })) as any[]).map((c) => Number(c.id)))
    : new Set<number>();
  const locked = new Set((lines as any[]).filter((l) => frozen.has(Number(l.report_card_id))).map((l) => `${l.assessment_type}:${l.assessment_id}`));

  const items: EmptyAssessment[] = empty
    .map((a) => {
      const s = subjects.get(a.subject_id)!;
      const m = meta.get(keyOf(a));
      return {
        kind: a.kind,
        id: a.id,
        title: a.title,
        subject_id: a.subject_id,
        subject_name: s.subject_name,
        subject_code: s.subject_code,
        class_groups: s.class_groups ?? [],
        teachers: s.teachers ?? [],
        created_by: m?.created_by != null ? (creatorName.get(m.created_by) ?? null) : null,
        created_at: m?.created_at ?? null,
        at: a.at,
        closed: a.closed,
        category: categoryOf.get(keyOf(a)) ?? null,
        expected: a.closed ? s.students : 0,
        submissions: handedIn.get(keyOf(a))?.size ?? 0,
        locked: locked.has(keyOf(a)),
        state: stateOf.get(keyOf(a)) ?? "live",
        url: urlOf(a),
      };
    })
    // The ones costing the most marks first, then by subject and title.
    .sort((x, y) => (y.expected ?? 0) - (x.expected ?? 0) || x.subject_name.localeCompare(y.subject_name) || x.title.localeCompare(y.title));

  const removed = (await readLog()).filter((r) => r.term === term && r.academic_year === year);
  return {
    term,
    academic_year: year,
    items,
    removed,
    totals: {
      empty: items.length,
      marks_expected: items.reduce((n, i) => n + (i.expected ?? 0), 0),
      subjects: new Set(items.map((i) => i.subject_id)).size,
      locked: items.filter((i) => i.locked).length,
      with_submissions: items.filter((i) => i.submissions > 0).length,
    },
  };
}

export interface CleanupOutcome {
  done: Array<{ kind: MarkKind; id: number; title: string }>;
  refused: Array<{ kind: MarkKind; id: number; title: string | null; reason: string }>;
}

/**
 * Takes the picked assessments out of every count. Each is checked again
 * against the live list first: one that got a mark meanwhile, or that sits on
 * an approved card, is refused and the rest go through.
 */
export async function removeEmptyAssessments(req: Request, picked: Array<{ kind: MarkKind; id: number }>): Promise<CleanupOutcome> {
  const by = (req as any).user?.id != null ? Number((req as any).user.id) : null;
  const user = by != null ? ((await User.findByPk(by, { attributes: ["first_name", "last_name"], raw: true })) as any) : null;
  const live = await listEmptyAssessments(req);
  const byKey = new Map(live.items.map((i) => [keyOf(i), i]));
  const out: CleanupOutcome = { done: [], refused: [] };
  const entries: RemovedAssessment[] = [];

  for (const p of picked) {
    const item = byKey.get(keyOf(p));
    if (!item) {
      out.refused.push({ ...p, title: null, reason: "It has marks now, or is no longer in this term's list." });
      continue;
    }
    if (item.locked) {
      out.refused.push({ kind: item.kind, id: item.id, title: item.title, reason: "It is on an approved or published report card. Return the card first." });
      continue;
    }
    try {
      const entry = await sequelize.transaction(async (transaction) => {
        let prev: string | null = null;
        if (item.kind === "assignment") {
          const row = await Assignment.findByPk(item.id, { transaction });
          if (!row) throw new Error("gone");
          prev = row.status;
          if (row.status !== "removed") await row.update({ status: "removed" }, { transaction });
        } else if (item.kind === "quiz") {
          // unscoped: a quiz already deleted can still sit on the cards.
          const row = await Quiz.unscoped().findByPk(item.id, { transaction });
          if (!row) throw new Error("gone");
          prev = row.status;
          if (row.status !== "deleted") await row.update({ status: "deleted", deleted_at: new Date(), deleted_by: by }, { transaction });
        } else {
          const row = await ManualAssessment.findByPk(item.id, { transaction });
          if (!row) throw new Error("gone");
          await row.update({ add_to_final_grade: false }, { transaction });
        }
        const where = { assessment_type: item.kind, assessment_id: item.id };
        const maps = (await SubjectAssessmentMapping.findAll({ where, raw: true, transaction })) as any[];
        await SubjectAssessmentMapping.destroy({ where, transaction });
        const cardLines = await ReportCardAssessment.findAll({ where, attributes: ["id", "report_card_id"], transaction });
        if (cardLines.length) {
          const drafts = await ReportCard.findAll({ where: { id: { [Op.in]: [...new Set(cardLines.map((l) => l.report_card_id))] }, status: "draft" }, attributes: ["id"], transaction });
          const draftIds = new Set(drafts.map((c) => c.id!));
          const drop = cardLines.filter((l) => draftIds.has(l.report_card_id)).map((l) => l.id!);
          if (drop.length) await ReportCardAssessment.destroy({ where: { id: { [Op.in]: drop } }, transaction });
        }
        const e: RemovedAssessment = {
          kind: item.kind,
          id: item.id,
          title: item.title,
          subject_id: item.subject_id,
          subject_name: item.subject_name,
          term: live.term,
          academic_year: live.academic_year,
          prev_status: prev,
          mappings: maps.map((m) => ({ subject_id: Number(m.subject_id), term: String(m.term), academic_year: String(m.academic_year), category: String(m.category), created_by: m.created_by ?? null })),
          removed_by: by,
          removed_by_name: nameOf(user ?? undefined),
          removed_at: new Date().toISOString(),
        };
        return e;
      });
      entries.push(entry);
      out.done.push({ kind: item.kind, id: item.id, title: item.title });
      if (item.kind === "assignment") void cancelAssignment(item.id);
      if (item.kind === "quiz") void cancelQuiz(item.id);
    } catch {
      out.refused.push({ kind: item.kind, id: item.id, title: item.title, reason: "It couldn't be removed. Nothing about it was changed." });
    }
  }
  if (entries.length) {
    const fresh = new Set(entries.map(keyOf));
    await writeLog([...entries, ...(await readLog()).filter((r) => !fresh.has(keyOf(r)))], by);
  }
  return out;
}

/** Puts removed assessments back as they were: status, counting and report card category. */
export async function restoreAssessments(req: Request, picked: Array<{ kind: MarkKind; id: number }>): Promise<CleanupOutcome> {
  const by = (req as any).user?.id != null ? Number((req as any).user.id) : null;
  const log = await readLog();
  const byKey = new Map(log.map((r) => [keyOf(r), r]));
  const out: CleanupOutcome = { done: [], refused: [] };
  const restored = new Set<string>();

  for (const p of picked) {
    const entry = byKey.get(keyOf(p));
    if (!entry) {
      out.refused.push({ ...p, title: null, reason: "It isn't in the list of removed assessments." });
      continue;
    }
    try {
      await sequelize.transaction(async (transaction) => {
        if (entry.kind === "assignment") {
          const row = await Assignment.findByPk(entry.id, { transaction });
          if (!row) throw new Error("gone");
          // Left as it is when someone changed its status meanwhile.
          if (row.status === "removed" && entry.prev_status !== "removed") await row.update({ status: (entry.prev_status as any) || "published" }, { transaction });
        } else if (entry.kind === "quiz") {
          const row = await Quiz.unscoped().findByPk(entry.id, { transaction });
          if (!row) throw new Error("gone");
          if (row.status === "deleted" && entry.prev_status !== "deleted") await row.update({ status: (entry.prev_status as any) || "published", deleted_at: null, deleted_by: null }, { transaction });
        } else {
          const row = await ManualAssessment.findByPk(entry.id, { transaction });
          if (!row) throw new Error("gone");
          await row.update({ add_to_final_grade: true }, { transaction });
        }
        for (const m of entry.mappings) {
          const where = { subject_id: m.subject_id, term: m.term, academic_year: m.academic_year, assessment_type: entry.kind, assessment_id: entry.id };
          const existing = await SubjectAssessmentMapping.findOne({ where, transaction });
          if (!existing) await SubjectAssessmentMapping.create({ ...where, category: m.category, created_by: m.created_by } as any, { transaction });
        }
      });
      restored.add(keyOf(entry));
      out.done.push({ kind: entry.kind, id: entry.id, title: entry.title });
    } catch (e: any) {
      out.refused.push({ kind: entry.kind, id: entry.id, title: entry.title, reason: e?.message === "gone" ? "It was deleted since, so it can't be put back." : "It couldn't be put back. Nothing about it was changed." });
    }
  }
  if (restored.size) await writeLog(log.filter((r) => !restored.has(keyOf(r))), by);
  return out;
}
