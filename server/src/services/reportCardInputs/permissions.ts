import type { Request } from "express";
import type { ReportCard } from "../../models/ReportCard.model";
import type { Requirement } from "../../vendor/report-card-engine";
import { cardStudentTarget, scopedAllow, userPermissions } from "../../utils/reportCardAccess";
import type { CycleContext } from "./context";
import { WRITABLE_KINDS } from "./context";

/**
 * Who may enter a requirement (plan §11.4 "the requirement's role (or
 * approver)"):
 *  - approvers (REPORT_CARDS_REVIEW / APPROVE) may enter anything writable;
 *  - subject-teacher items: the teachers MIS assigns to that subject in this
 *    class (REPORT_CARDS_EDIT when the directory is unavailable);
 *  - class-teacher items: REPORT_CARDS_COMMENT over the learner (access v2),
 *    legacy REPORT_CARDS_COMMENT or REPORT_CARDS_EDIT;
 *  - head-teacher items: approvers only; admin items: approvers or template managers.
 */

export interface EditorProfile {
  userId: number;
  misId: number | null;
  perms: Set<string>;
  approver: boolean;
}

export function profileOf(req: Request): EditorProfile {
  const user = (req as any).user ?? {};
  const perms = userPermissions(req);
  return {
    userId: Number(user.id ?? 0),
    misId: user.mis_user_id != null ? Number(user.mis_user_id) : null,
    perms,
    approver: perms.has("REPORT_CARDS_APPROVE") || perms.has("REPORT_CARDS_REVIEW"),
  };
}

const enteredBy = (r: Requirement) => r.entered_by;

function teachesIn(p: EditorProfile, ctx: CycleContext, subjectId: number | null): boolean {
  if (!ctx.directory) return p.perms.has("REPORT_CARDS_EDIT") || p.perms.has("REPORT_CARDS_CREATE");
  if (p.misId == null) return false;
  if (subjectId != null) return (ctx.subjectTeachers.get(subjectId) ?? []).includes(p.misId);
  return [...ctx.subjectTeachers.values()].some((ids) => ids.includes(p.misId!));
}

/** Legacy answer (no per-learner scope): used for the grid's "editable" hints. */
export function mayEditSync(p: EditorProfile, ctx: CycleContext, r: Requirement, subjectId: number | null): boolean {
  if (!WRITABLE_KINDS.has(r.kind)) return false;
  if (p.approver) return true;
  switch (enteredBy(r)) {
    case "subject_teacher":
      return teachesIn(p, ctx, subjectId);
    case "class_teacher":
      return p.perms.has("REPORT_CARDS_COMMENT") || p.perms.has("REPORT_CARDS_EDIT");
    case "admin":
      return p.perms.has("REPORT_CARD_TEMPLATES_MANAGE");
    default:
      return false;
  }
}

/** Authoritative check for one write (class-teacher items scoped over the learner under access v2). */
export async function mayEdit(req: Request, p: EditorProfile, ctx: CycleContext, card: ReportCard, r: Requirement, subjectId: number | null): Promise<boolean> {
  if (!mayEditSync(p, ctx, r, subjectId)) return false;
  if (p.approver || enteredBy(r) !== "class_teacher") return true;
  return scopedAllow(req, {
    caps: "REPORT_CARDS_COMMENT",
    target: () => cardStudentTarget(req, card.student_id),
    legacy: p.perms.has("REPORT_CARDS_COMMENT") || p.perms.has("REPORT_CARDS_EDIT"),
  });
}
