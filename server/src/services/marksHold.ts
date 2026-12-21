import type { Request, Response } from "express";
import { Op } from "sequelize";
import { ReportCard } from "../models";
import { ownCardStudentIds } from "../utils/reportCardAccess";
import { viewHeldMessage } from "./reportCardRelease";

/**
 * "Can view" off (report_cards.view_hold) closes the student's marks too, not
 * only the card: results, grades, averages and positions stay hidden from the
 * student until the school switches it back on. Work itself (tasks, due
 * dates, taking a quiz, handing in) goes on as usual, and staff see everything.
 *
 * The hold counts for the whole of the student's latest school year with a
 * card: a mark of another term must not be a way around it.
 */

/** Permissions only staff hold; a person with one is never treated as a held student. */
const STAFF = ["SUBMISSIONS_VIEW_ALL", "SUBMISSIONS_GRADE", "COURSES_VIEW_GRADES", "QUIZZES_VIEW_RESULTS_ALL", "RANKINGS_VIEW_ALL", "REPORT_CARDS_VIEW_ALL"];

/** Are the marks held on any of these card ids (one student)? */
export async function marksHeldFor(cardIds: number[]): Promise<boolean> {
  if (!cardIds.length) return false;
  const rows: any[] = await ReportCard.findAll({ where: { student_id: { [Op.in]: cardIds } }, attributes: ["academic_year", "view_hold"], raw: true });
  const latest = rows.reduce((y, r) => (String(r.academic_year) > y ? String(r.academic_year) : y), "");
  return rows.some((r) => String(r.academic_year) === latest && !!r.view_hold);
}

/** Of these students (MIS ids), those whose marks are held. */
export async function heldAmong(misIds: number[]): Promise<Set<number>> {
  const out = new Set<number>();
  if (!misIds.length) return out;
  const rows: any[] = await ReportCard.findAll({ where: { student_id: { [Op.in]: misIds } }, attributes: ["student_id", "academic_year", "view_hold"], raw: true });
  const latest = new Map<number, string>();
  for (const r of rows) if (String(r.academic_year) > (latest.get(Number(r.student_id)) ?? "")) latest.set(Number(r.student_id), String(r.academic_year));
  for (const r of rows) if (r.view_hold && String(r.academic_year) === latest.get(Number(r.student_id))) out.add(Number(r.student_id));
  return out;
}

export async function marksHeld(user: { id: number; mis_user_id?: number | null; permissions?: Set<string> } | null | undefined): Promise<boolean> {
  if (!user || STAFF.some((p) => user.permissions?.has(p))) return false;
  return marksHeldFor(await ownCardStudentIds({ id: Number(user.id), mis_user_id: user.mis_user_id ?? null }));
}

// ─── Taking the marks out of an answer ───────────────────────────────────────

/** The marks of a task are not the student's mark: "out of 20" and the pass mark stay. */
const NOT_A_MARK = /^(max|passing|pass)_?|max_score|max_points|passing_score|grading_settings|show_grades|show_score/i;
const MARK_KEY =
  /^(grade|my_grade|grade_display|my_grade_display|passed|is_correct|rank|rubric_scores|points_earned|pointsEarned|highest_score|lowest_score|correct_answers_count)$|(^|_)(score|percentage|average|avg)(_|$)|[a-z](Score|Percentage|Average)$|^(total|my)?_?(points_earned|pointsEarned)$|points_earned|pointsEarned/;
/** Reminders and updates that say how a piece of work went. */
const SAYS_A_RESULT = /^(result|results|retake)-|:S-07:/;

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";

/** A copy of an answer without the reader's marks (each becomes null, so a screen shows "no mark"). */
export function withoutMarks<T>(body: T): T {
  const walk = (v: any): any => {
    if (Array.isArray(v)) return v.filter((x) => !(isPlain(x) && typeof x.id === "string" && SAYS_A_RESULT.test(x.id))).map(walk);
    if (!isPlain(v)) return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      out[k] = MARK_KEY.test(k) && !NOT_A_MARK.test(k) ? null : walk(x);
    }
    // Home updates put the mark in their text.
    if (out.kind === "result_released") out.body = null;
    return out;
  };
  // Through JSON first: model instances and dates become what is sent anyway.
  return walk(JSON.parse(JSON.stringify(body ?? null)));
}

/** Only answers that can carry marks; running code in a quiz keeps its own pass / fail. */
const CARRIES_MARKS = /^\/api\/(dashboard|submissions|assignments|courses|quizzes|users|rankings|integration\/(home-summary|student-standing)|tmcode\/(assignments|projects|sessions))(\/|\?|$)/;
const RUNS_CODE = /\/(run|run-code|test|validate)(\/|\?|$)/;
/** Pages that are nothing but marks: closed, with the reason. */
const ONLY_MARKS = /^\/api\/(rankings(\/|\?|$)|courses\/grades(\?|$)|courses\/[^/?]+\/grades(\?|$))/;
/** A quiz result, or the answer to handing one in: "held back" is a state the screens already know. */
const QUIZ_RESULT = /^\/api\/quizzes\/((\d+|attempts\/\d+)\/results|\d+\/submit|attempts\/\d+\/submit-all)(\?|$)/;

/**
 * Called once the signed-in person is known. Returns true when it has already
 * answered (a marks-only page of a held student).
 */
export async function guardMarks(req: Request, res: Response): Promise<boolean> {
  const url = req.originalUrl || req.url || "";
  if (!CARRIES_MARKS.test(url) || RUNS_CODE.test(url) || (res as any).__marksGuarded) return false;
  if (!(await marksHeld((req as any).user))) return false;
  (res as any).__marksGuarded = true;
  const message = viewHeldMessage("student");
  if (ONLY_MARKS.test(url)) {
    res.status(403).json({ success: false, code: "VIEW_HELD", message });
    return true;
  }
  const isResult = QUIZ_RESULT.test(url);
  const send = res.json.bind(res);
  res.json = ((body: any) => {
    // A held student's answer is never kept by a browser or a proxy.
    res.set("Cache-Control", "private, no-store");
    if (isResult && res.statusCode < 400 && body?.data) {
      const { results: _r, answers: _a, questions: _q, ...rest } = withoutMarks(body.data);
      return send({ ...body, message, data: { ...rest, results_available: false, message } });
    }
    return send(withoutMarks(body));
  }) as typeof res.json;
  return false;
}
