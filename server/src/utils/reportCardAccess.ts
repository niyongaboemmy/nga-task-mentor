import { Request, Response } from "express";
import { Op } from "sequelize";
import type { Target } from "../vendor/nga-access";
import { denyResponse, once, scopedAllow, scopedFilter } from "../access/policy";
import { allowedStudentIds, reportCardStudentMisIds, studentTarget } from "../access/targets";
import { ReportCard } from "../models/ReportCard.model";
import { isEditable } from "../services/reportCardWorkflow";
import { User } from "../models/User.model";

/**
 * Report-card access, shared by the card and workflow controllers. With
 * ACCESS_V2_MODE=off these return the legacy answer; shadow logs where v2
 * disagrees; enforce lets v2 decide over the student's class group /
 * (subject, class) pair.
 */

/** v2 target for a report card's student (student_id may be local or MIS). */
export const cardStudentTarget = async (req: Request, studentId: number, extra: Target = {}): Promise<Target> => {
  const misId = (await reportCardStudentMisIds([studentId])).get(studentId) ?? studentId;
  return studentTarget(req, misId, extra);
};

/** Keep only the report-card student ids v2 lets the caller see with `caps`. */
export const filterCardStudents = (
  req: Request,
  ids: number[],
  caps: string[],
  opts: { minDepth?: "summary" | "detail"; subjectId?: number | null } = {},
) =>
  scopedFilter(req, ids, caps.join("|"), async (snap) => {
    const misOf = await reportCardStudentMisIds(ids);
    const allowed = new Set(await allowedStudentIds(req, snap, caps, [...new Set(misOf.values())], opts));
    return ids.filter((id) => allowed.has(misOf.get(id) ?? id));
  });

export const userPermissions = (req: Request): Set<string> => (req as any).user?.permissions ?? new Set();

/**
 * The school's admins and super admins: they view, download and print any
 * report card, whatever its status, holds or release settings. Recognised the
 * way the rest of the app does (the admin role, or its school-wide rights).
 */
export const isCardAdmin = (req: Request): boolean => {
  const user = (req as any).user;
  if (!user) return false;
  const perms = userPermissions(req);
  return user.role === "admin" || perms.has("ASSIGNMENTS_MANAGE_ANY") || perms.has("USERS_EDIT");
};

/**
 * May the caller read this student's cards at all, and at which level?
 * Legacy: REPORT_CARDS_VIEW_ALL anywhere -> every card of every student;
 * otherwise their own published cards. v2: VIEW_ALL @detail over the
 * student, else VIEW_OWN over the student (SELF / mentees / children).
 */
export const reportCardReadAccess = async (
  req: Request,
  studentId: number,
): Promise<{ allowed: boolean; canViewAll: boolean }> => {
  if (isCardAdmin(req)) return { allowed: true, canViewAll: true };
  const perms = userPermissions(req);
  const target = once(() => cardStudentTarget(req, studentId));
  const canViewAll = await scopedAllow(req, {
    caps: "REPORT_CARDS_VIEW_ALL",
    minDepth: "detail",
    target,
    legacy: perms.has("REPORT_CARDS_VIEW_ALL"),
  });
  if (canViewAll) return { allowed: true, canViewAll: true };
  const own = await scopedAllow(req, { caps: "REPORT_CARDS_VIEW_OWN", target, legacy: await isOwnStudent(req, studentId) });
  return { allowed: own, canViewAll: false };
};

/**
 * The ids a signed-in user's own cards may be keyed on. A card's student_id is
 * a MIS id (the usual case) or, on old cards, a local account id, and the two
 * number ranges overlap: local account 29 and MIS learner 29 are often two
 * different people. A number that is somebody's MIS id always names that
 * learner (the same rule as utils/reportCardScores.resolveCardStudent), so the
 * caller's local id counts only when no other account carries it as a MIS id.
 */
export async function ownCardStudentIds(user: { id?: unknown; mis_user_id?: unknown } | null | undefined): Promise<number[]> {
  if (!user) return [];
  const local = Number(user.id);
  const mis = user.mis_user_id != null ? Number(user.mis_user_id) : null;
  const ids: number[] = [];
  if (mis != null && Number.isInteger(mis) && mis > 0) ids.push(mis);
  if (Number.isInteger(local) && local > 0 && local !== mis) {
    const taken = await User.count({ where: { mis_user_id: local, id: { [Op.ne]: local } } });
    if (taken === 0) ids.push(local);
  }
  return ids;
}

/** Legacy "own": the caller is this student (their MIS id, or their local id when it names nobody else). */
export async function isOwnStudent(req: Request, studentId: number): Promise<boolean> {
  return (await ownCardStudentIds((req as any).user)).includes(studentId);
}

/**
 * Every id a student's cards may be keyed on: the id itself, plus the linked
 * local account ids (old cards), except a local id that is another learner's
 * MIS id: a card under that number is the other learner's.
 */
export async function cardStudentIds(studentId: number): Promise<number[]> {
  const users = await User.findAll({
    where: { mis_user_id: studentId },
    attributes: ["id"],
    raw: true,
  });
  const linked = users.map((u: any) => Number(u.id)).filter((id) => id !== studentId);
  if (users.length > 0) {
    const others = linked.length
      ? await User.findAll({ where: { mis_user_id: { [Op.in]: linked } }, attributes: ["mis_user_id"], raw: true })
      : [];
    const taken = new Set(others.map((u: any) => Number(u.mis_user_id)));
    return [studentId, ...linked.filter((id) => !taken.has(id))];
  }
  const self = await User.findByPk(studentId, { attributes: ["id", "mis_user_id"], raw: true });
  const ids = new Set<number>([studentId]);
  if (self && (self as any).mis_user_id != null) ids.add(Number((self as any).mis_user_id));
  return [...ids];
}

export const CARD_LOCKED = "CARD_LOCKED";

/** 409 when any of the cards is past draft; returns true when the response was sent. */
export function rejectLocked(res: Response, cards: Array<ReportCard | null | undefined>): boolean {
  const locked = cards.filter((c): c is ReportCard => !!c && !isEditable(c.status));
  if (locked.length === 0) return false;
  const c = locked[0];
  res.status(409).json({
    success: false,
    code: CARD_LOCKED,
    message:
      locked.length === 1
        ? `This report card is ${c.status} and can't be changed. Reopen it to draft first.`
        : `${locked.length} report cards are past draft and can't be changed. Reopen them to draft first.`,
    data: { locked: locked.map((l) => ({ report_card_id: l.id, student_id: l.student_id, status: l.status })) },
  });
  return true;
}

export { denyResponse, once, scopedAllow };

/** "First Last" of the signed-in user, for the audit trail. */
export async function actorName(req: Request): Promise<string | null> {
  const id = (req as any).user?.id;
  if (!id) return null;
  const u: any = await User.findByPk(id, { attributes: ["first_name", "last_name"], raw: true });
  return u ? `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() || null : null;
}
