import { directoryWithout, subjectsOffFor } from "../services/reportCardSubjectTerms";
import { directoryWithoutStudents, flagNoCard, studentsOffFor } from "../services/reportCardStudentsOff";
import type { NextFunction, Request, Response } from "express";
import axios from "axios";
import multer from "multer";
import { Op } from "sequelize";
import { ReportCard } from "../models/ReportCard.model";
import { ReportCardAssessment } from "../models/ReportCardAssessment.model";
import { SubjectAssessmentMapping } from "../models/SubjectAssessmentMapping.model";
import {
  ReportCardSnapshot,
  ReportCardTransition,
  ReportCycle,
  ReportCycleSubjectSignoff,
  ReportCardScopeSetting,
} from "../models/ReportCardWorkflow.model";
import { Quiz } from "../models/Quiz.model";
import { Assignment } from "../models/Assignment.model";
import { ManualAssessment } from "../models/ManualAssessment.model";
import {
  ACTION_RULES,
  actionsFrom,
  checkTransition,
  isEditable,
  isFrozen,
  reviewBlockers,
  reviewWarnings,
  type ReadinessFacts,
  type WorkflowAction,
} from "../services/reportCardWorkflow";
import {
  buildCardDocuments,
  computeCardGrades,
  normalAverage,
  tvetCell,
  tvetTotals,
  resolveSubjectNames,
  resolveSubjectInfo,
  listSubjectInfo,
  forgetSubjectInfo,
  categoryFromCode,
  displayCode,
  type CardGrades,
  type ReportCardDocument,
} from "../services/reportCardDocument";
import { activeSnapshot, frozenDocument, supersedeSnapshots, verificationBase, writeSnapshot } from "../services/reportCardSnapshot.service";
import { renderClassReportCardsPdf } from "../services/reportCardDocumentPdf";
import { loadLetterhead } from "../services/documentLetterhead";
import { loadSchoolDirectory, type SchoolDirectory } from "../services/schoolDirectory";
import { getReportCardScheme, setReportCardScheme, getGradingBands, schemeEtag } from "../services/tenantSettings";
import { builderStructure, gradingOf } from "../services/reportCardBuilders";
import { SCHOOL_PROFILE_FIELDS, getSchoolProfile, saveModuleWeight, saveSchoolDocumentsLogo, saveSchoolProfile } from "../services/schoolProfile";
import { getCardLogo as readCardLogo, saveCardLogo } from "../services/cardLogo";
import { MAX_ASSET_BYTES, sniffImage } from "../services/reportCardTemplates/assets";
import { StudioError, sendStudioError } from "../services/reportCardTemplates/errors";
import { THEME_RANGES } from "../vendor/report-card-engine";
import { mapUnmappedToFormative } from "../services/formativeAutoMap";
import { getMisToken, resolveAcademicYearId, resolveAcademicTermIdByName, resolveCurrentAcademicPeriodNames, getCurrentTermId } from "../utils/misUtils";
import {
  actorName,
  cardStudentTarget,
  denyResponse,
  filterCardStudents,
  isCardAdmin,
  scopedAllow,
  userPermissions,
} from "../utils/reportCardAccess";
import { sendControllerError } from "../utils/controllerErrors";
import { notify } from "../services/reportCardTemplates/notifications";
import { localIdsForMis } from "../services/reportCardTemplates/people";
import { changedEntries, entryHistory, recordEntryChanges } from "../services/reportCardEntryAudit";
import { countsInClass, decideCardAccess, isCardManager, missingMarksOf, recordControlEvents, releaseResolver, scopeValuesOf } from "../services/reportCardRelease";
import { RELEASE_FIELDS } from "../services/tenantSettings";
import type {
  CycleSettingsPayload,
  SignoffPayload,
  TransitionPayload,
  AttendanceImportPayload,
  RemindMarksPayload,
} from "../validations/reportCardWorkflow.validation";

/**
 * Report card workflow (docs/REPORTS_AND_REPORT_CARD_REVIEW.md §6):
 *
 *   GET  /api/report-cycles                         classes x term with progress
 *   GET  /api/report-cycles/workbench               one class: students x subjects, blockers, actions
 *   PUT  /api/report-cycles/settings                deadlines, release date, next term
 *   GET  /api/report-cycles/signoff/preview         a subject's missing marks for one class
 *   POST /api/report-cycles/signoff                 submit / reopen a subject's marks for a class
 *   POST /api/report-cycles/attendance/import       term attendance from the attendance app
 *   POST /api/report-cards/transition               bulk review/return/approve/publish/unpublish/reopen
 *   GET  /api/report-cards/:id/history              transitions + versions
 *   GET  /api/report-cards/:id/diff                 live marks vs the approved snapshot
 *   GET|PUT /api/report-cards/scheme                the school's report card scheme
 */

const MAX_BULK = 200;

const perms = (req: Request) => userPermissions(req);
const legacyCan = (req: Request, capability: string) => capability.split("|").some((c) => perms(req).has(c));

// ─── Shared loaders ──────────────────────────────────────────────────────────

/** The school's directory; given a term, without the subjects switched off for it. */
async function directoryFor(req: Request, term?: string, year?: string): Promise<SchoolDirectory> {
  const yearId = await resolveAcademicYearId(req);
  const directory = await loadSchoolDirectory(req, yearId ?? null);
  // A term's lists leave out its switched-off subjects and the students who get no card that term.
  return term && year ? directoryWithoutStudents(directoryWithout(directory, await subjectsOffFor(term, year)), await studentsOffFor(term, year)) : directory;
}

const SUBJECT_OFF_MESSAGE = "This subject is switched off for this term, so it is not on the report cards. An administrator can switch it on in Report card settings.";

async function findOrCreateCycle(classGroupId: number, term: string, year: string, className?: string | null) {
  const [cycle] = await ReportCycle.findOrCreate({
    where: { class_group_id: classGroupId, term, academic_year: year },
    defaults: { class_group_id: classGroupId, term, academic_year: year, class_name: className ?? null } as any,
  });
  if (className && cycle.class_name !== className) await cycle.update({ class_name: className });
  return cycle;
}

/** Readiness of a card from its grades and its class's sign-offs. */
function readinessOf(
  card: ReportCard,
  g: CardGrades,
  submitted: Set<number>,
  classSubjects: number[],
  names: Record<number, string>,
  attributesExpected: number,
): ReadinessFacts {
  const nameOf = (id: number) => names[id] ?? `Subject #${id}`;
  const mapped = [...g.mappedSubjects];
  return {
    unsubmitted_subjects: mapped.filter((id) => !submitted.has(id)).map((id) => ({ subject_id: id, name: nameOf(id) })),
    empty_subjects: classSubjects.filter((id) => !g.mappedSubjects.has(id)).map((id) => ({ subject_id: id, name: nameOf(id) })),
    missing_marks: [...g.missingBySubject.values()].reduce((a, b) => a + b, 0),
    has_comment: !!card.class_teacher_comment?.trim(),
    attributes_rated: g.attributes.length,
    attributes_expected: attributesExpected,
    attendance_days:
      (card.attendance_present ?? 0) +
      (card.attendance_absent ?? 0) +
      (card.attendance_late ?? 0) +
      (card.attendance_excused ?? 0) +
      (card.attendance_sick ?? 0),
  };
}

async function recordTransition(
  card: ReportCard,
  action: WorkflowAction | "signoff" | "edit",
  from: string,
  to: string,
  req: Request,
  name: string | null,
  reason?: string | null,
) {
  await ReportCardTransition.create({
    report_card_id: card.id!,
    action,
    from_status: from,
    to_status: to,
    version: card.version ?? null,
    actor_id: (req as any).user?.id ?? null,
    actor_name: name,
    reason: reason?.trim() ? reason.trim().slice(0, 500) : null,
  } as any);
}

/** May the caller take `action` on this card (v2 scoped over its student)? */
async function mayAct(req: Request, card: ReportCard, action: WorkflowAction): Promise<boolean> {
  const rule = ACTION_RULES[action];
  const caps = rule.capability.split("|");
  return scopedAllow(req, {
    caps,
    target: () => cardStudentTarget(req, card.student_id),
    legacy: legacyCan(req, rule.capability),
  });
}

// ─── POST /api/report-cards/transition ───────────────────────────────────────

export interface TransitionResult {
  report_card_id: number;
  student_id: number | null;
  ok: boolean;
  status: string | null;
  code?: string;
  message?: string;
  blockers?: Array<{ code: string; message: string }>;
  scheduled_for?: string | null;
}

/** Run one workflow action over cards; every card gets its own result. */
export async function runTransition(req: Request, body: TransitionPayload): Promise<TransitionResult[]> {
    const { card_ids, action, reason, publish_at, reopen_subject_ids, audience } = body;
    const ids = [...new Set(card_ids)].slice(0, MAX_BULK);
    const cards = await ReportCard.findAll({ where: { id: { [Op.in]: ids } } });
    const byId = new Map(cards.map((c) => [c.id!, c]));
    const results: TransitionResult[] = [];
    const name = await actorName(req);
    const actorId = (req as any).user?.id ?? null;
    const scheme = await getReportCardScheme();
    const scheduleAt = publish_at ? new Date(publish_at) : null;
    const scheduled = action === "publish" && scheduleAt != null && scheduleAt.getTime() > Date.now() + 30_000;

    // Readiness for review needs the class's sign-offs and the card's grades.
    let directory: SchoolDirectory | null = null;
    const gradesOf = new Map<number, CardGrades>();
    if (action === "review" || action === "approve") {
      directory = await directoryFor(req).catch(() => null);
    }

    const candidates: ReportCard[] = [];
    for (const id of ids) {
      const card = byId.get(id);
      if (!card) {
        results.push({ report_card_id: id, student_id: null, ok: false, status: null, code: "NOT_FOUND", message: "Report card not found" });
        continue;
      }
      if (!(await mayAct(req, card, action))) {
        results.push({
          report_card_id: id,
          student_id: card.student_id,
          ok: false,
          status: card.status,
          code: "FORBIDDEN",
          message: `You can't ${ACTION_RULES[action].label.toLowerCase()} this student's report card`,
        });
        continue;
      }
      // No card is issued for this student this term (Report card settings > Student access).
      if ((action === "review" || action === "approve" || action === "publish") && (await studentsOffFor(card.term, card.academic_year)).has(Number(card.student_id))) {
        results.push({
          report_card_id: id,
          student_id: card.student_id,
          ok: false,
          status: card.status,
          code: "NO_CARD",
          message: "No report card is issued for this student this term. Switch them back on in Report card settings first.",
        });
        continue;
      }
      // Left out of this round on purpose: say why, and leave the card where it is.
      if (card.approval_hold && (action === "review" || action === "approve" || action === "publish")) {
        results.push({
          report_card_id: id,
          student_id: card.student_id,
          ok: false,
          status: card.status,
          code: "LEFT_OUT",
          message: card.approval_hold_reason ? `Left out: ${card.approval_hold_reason}` : "This student is left out of this round. Include them again first.",
        });
        continue;
      }
      let readiness: ReadinessFacts | null = null;
      // Marks can change between review and approval (a reviewed card is not locked the way an approved one is).
      if (action === "approve") {
        const g = await computeCardGrades(card, gradingOf(scheme));
        gradesOf.set(card.id!, g);
        const missing = missingMarksOf(g);
        if (missing > 0) {
          const message = `${missing} mark${missing === 1 ? " is" : "s are"} missing since the review. Return the card to draft, record ${missing === 1 ? "it" : "them"} (or mark absent / exempt), then review again.`;
          results.push({
            report_card_id: id,
            student_id: card.student_id,
            ok: false,
            status: card.status,
            code: "NOT_READY",
            message,
            blockers: [{ code: "MISSING_MARKS", message }],
          });
          continue;
        }
      }
      if (action === "review") {
        const g = await computeCardGrades(card, gradingOf(scheme));
        gradesOf.set(card.id!, g);
        const cg = card.class_group_id ?? directory?.students.find((s) => s.mis_user_id === card.student_id)?.class_group_id ?? null;
        const cycle = cg != null ? await ReportCycle.findOne({ where: { class_group_id: cg, term: card.term, academic_year: card.academic_year } }) : null;
        const signoffs = cycle ? await ReportCycleSubjectSignoff.findAll({ where: { cycle_id: cycle.id, status: "submitted" } }) : [];
        const names = await resolveSubjectNames(req, [...g.mappedSubjects]);
        const off = await subjectsOffFor(card.term, card.academic_year);
        const classSubjects = (cg != null ? (directory?.class_group_subjects.get(cg) ?? []) : []).filter((sid) => !off.has(sid));
        readiness = readinessOf(card, g, new Set(signoffs.map((s) => s.subject_id)), classSubjects, names, scheme.attributes.length);
      }
      const check = checkTransition(action, card.status, {
        reason,
        readiness,
        actorId,
        reviewedBy: card.reviewed_by,
        requireDistinctApprover: scheme.require_distinct_approver,
      });
      if (!check.ok) {
        results.push({
          report_card_id: id,
          student_id: card.student_id,
          ok: false,
          status: card.status,
          code: check.code,
          message: check.message,
          blockers: check.blockers,
        });
        continue;
      }
      candidates.push(card);
    }

    // Approval renders the cards (with their class cohorts) before freezing.
    let docs = new Map<number, ReportCardDocument>();
    if (action === "approve" && candidates.length) {
      const cohortKeys = new Set(candidates.map((c) => `${c.class_group_id}|${c.term}|${c.academic_year}`));
      const cohort: ReportCard[] = [];
      for (const k of cohortKeys) {
        const [cg, term, year] = k.split("|");
        if (cg === "null") continue;
        cohort.push(...(await ReportCard.findAll({ where: { class_group_id: Number(cg), term, academic_year: year } })));
      }
      docs = await buildCardDocuments(req, candidates, { directory, cohort, computed: gradesOf });
    }

    for (const card of candidates) {
      const from = card.status;
      try {
        if (action === "review") {
          await card.update({ status: "reviewed", reviewed_by: actorId, reviewed_at: new Date(), returned_reason: null });
        } else if (action === "return") {
          await card.update({ status: "draft", returned_reason: reason?.trim() ?? null });
          if (reopen_subject_ids?.length && card.class_group_id != null) {
            const cycle = await ReportCycle.findOne({
              where: { class_group_id: card.class_group_id, term: card.term, academic_year: card.academic_year },
            });
            if (cycle) {
              await ReportCycleSubjectSignoff.update(
                { status: "open", returned_reason: reason?.trim() ?? null },
                { where: { cycle_id: cycle.id, subject_id: { [Op.in]: reopen_subject_ids } } },
              );
            }
          }
        } else if (action === "approve") {
          const version = (card.version ?? 0) + 1;
          const approvedAt = new Date();
          await card.update({ status: "approved", version, approved_by: actorId, approved_at: approvedAt });
          const doc = docs.get(card.id!)!;
          doc.card.version = version;
          doc.card.status = "approved";
          doc.card.approved_at = approvedAt.toISOString();
          await writeSnapshot(card, doc, { actorId, req });
        } else if (action === "publish") {
          if (scheduled) {
            await card.update({ publish_at: scheduleAt });
          } else {
            await card.update({ status: "published", published_by: actorId, published_at: new Date(), publish_at: null });
          }
        } else if (action === "unpublish") {
          await card.update({ status: "approved", published_at: null, published_by: null, publish_at: null });
        } else if (action === "reopen") {
          await supersedeSnapshots(card.id!, reason ?? "Reopened");
          await card.update({
            status: "draft",
            returned_reason: reason?.trim() ?? null,
            reviewed_by: null,
            reviewed_at: null,
            publish_at: null,
          });
        }
        const to = card.status;
        await recordTransition(card, action, from, scheduled ? `${to}@scheduled` : to, req, name, reason);
        results.push({
          report_card_id: card.id!,
          student_id: card.student_id,
          ok: true,
          status: card.status,
          scheduled_for: scheduled ? scheduleAt!.toISOString() : null,
        });
      } catch (e: any) {
        console.error(`transitionCards: ${action} card ${card.id} failed:`, e);
        results.push({ report_card_id: card.id!, student_id: card.student_id, ok: false, status: from, code: "ERROR", message: "Could not update this card" });
      }
    }

    // Publishing can say who sees the cards: saved on each class of the cards that went through.
    if (action === "publish" && audience && results.some((r) => r.ok)) {
      const okIds = new Set(results.filter((r) => r.ok).map((r) => r.report_card_id));
      await applyPublishAudience(req, candidates.filter((c) => okIds.has(c.id!)), audience);
    }

    return results;
}

/** The audience chosen in the publish dialog, written as each class's own release settings. */
async function applyPublishAudience(req: Request, cards: ReportCard[], audience: NonNullable<TransitionPayload["audience"]>) {
  const patch: Record<string, boolean> = {};
  if (typeof audience.student === "boolean") patch.audience_student = audience.student;
  if (typeof audience.parent === "boolean") patch.audience_parent = audience.parent;
  if (typeof audience.teacher === "boolean") patch.audience_teacher = audience.teacher;
  if (!Object.keys(patch).length) return;
  const classes = new Map<string, { class_group_id: number; term: string; academic_year: string }>();
  for (const c of cards) {
    if (c.class_group_id == null) continue;
    classes.set(`${c.class_group_id}|${c.term}|${c.academic_year}`, { class_group_id: c.class_group_id, term: c.term, academic_year: c.academic_year });
  }
  for (const k of classes.values()) {
    const [row] = await ReportCardScopeSetting.findOrCreate({
      where: { scope: "class_group", scope_id: k.class_group_id, term: k.term, academic_year: k.academic_year },
      defaults: { scope: "class_group", scope_id: k.class_group_id, term: k.term, academic_year: k.academic_year } as any,
    });
    const before = scopeValuesOf(row);
    await row.update({ ...patch, updated_by: (req as any).user?.id ?? null });
    await recordControlEvents(
      req,
      Object.entries(patch).map(([field, value]) => ({
        scope: "class_group" as const,
        scope_id: k.class_group_id,
        class_group_id: k.class_group_id,
        term: k.term,
        academic_year: k.academic_year,
        field,
        old_value: (before as any)[field],
        new_value: value,
        reason: "Chosen when publishing",
      })),
    );
  }
}

export const transitionCards = async (req: Request, res: Response) => {
  try {
    const body = req.body as TransitionPayload;
    const { action, publish_at } = body;
    const results = await runTransition(req, body);
    const scheduled =
      action === "publish" && publish_at != null && new Date(publish_at).getTime() > Date.now() + 30_000;
    const ok = results.filter((r) => r.ok).length;
    const label = ACTION_RULES[action].label.toLowerCase();
    res.status(ok > 0 || results.length === 0 ? 200 : 409).json({
      success: ok > 0,
      message:
        results.length === ok
          ? `${ok} report card${ok === 1 ? "" : "s"} ${scheduled ? "scheduled for publishing" : `updated (${label})`}`
          : `${ok} of ${results.length} report cards updated; ${results.length - ok} could not ${label}`,
      data: { action, ok, failed: results.length - ok, results },
    });
  } catch (error) {
    sendControllerError(res, error, "transitionCards");
  }
};

// ─── Scheduled publishing ────────────────────────────────────────────────────

/** Publish every approved card whose publish_at has passed (one tenant). */
export async function publishDueCards(now = new Date()): Promise<number> {
  const due = await ReportCard.findAll({
    where: { status: "approved", publish_at: { [Op.lte]: now } },
    limit: 500,
  });
  await flagNoCard(due);
  for (const card of due) {
    // No card is issued for this student this term: it stays approved, unpublished.
    if ((card as any).no_card) continue;
    await card.update({ status: "published", published_at: now, publish_at: null });
    await ReportCardTransition.create({
      report_card_id: card.id!,
      action: "publish",
      from_status: "approved",
      to_status: "published",
      version: card.version,
      actor_id: card.published_by ?? null,
      actor_name: "Scheduled release",
      reason: null,
    } as any);
  }
  return due.length;
}

// ─── GET /api/report-cards/:id/history ───────────────────────────────────────

export const getCardHistory = async (req: Request, res: Response) => {
  try {
    const card = await ReportCard.findByPk(Number(req.params.id));
    if (!card) return res.status(404).json({ success: false, message: "Report card not found" });
    const ok = await scopedAllow(req, {
      caps: "REPORT_CARDS_VIEW_ALL",
      minDepth: "detail",
      target: () => cardStudentTarget(req, card.student_id),
      legacy: perms(req).has("REPORT_CARDS_VIEW_ALL"),
    });
    if (!ok) return denyResponse(req, res, "Not authorized to view this report card's history");
    const [transitions, versions, entries] = await Promise.all([
      ReportCardTransition.findAll({ where: { report_card_id: card.id }, order: [["created_at", "DESC"]], limit: 200 }),
      ReportCardSnapshot.findAll({
        where: { report_card_id: card.id },
        attributes: ["version", "approved_at", "approved_by", "pdf_sha256", "superseded_at", "superseded_reason", "backfilled"],
        order: [["version", "DESC"]],
      }),
      entryHistory([card.id!]).then((m) => m.get(card.id!) ?? []),
    ]);
    res.status(200).json({
      success: true,
      data: {
        report_card_id: card.id,
        // Who typed what: comments, attendance, behaviour and ratings, newest first.
        entries,
        status: card.status,
        version: card.version,
        returned_reason: card.returned_reason,
        publish_at: card.publish_at,
        transitions: transitions.map((t) => ({
          id: t.id,
          action: t.action,
          from_status: t.from_status,
          to_status: t.to_status,
          version: t.version,
          actor_name: t.actor_name,
          reason: t.reason,
          at: (t as any).created_at ?? (t as any).createdAt,
        })),
        versions: versions.map((v) => ({
          version: v.version,
          approved_at: v.approved_at,
          sha256: v.pdf_sha256,
          superseded_at: v.superseded_at,
          superseded_reason: v.superseded_reason,
          backfilled: v.backfilled,
        })),
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getCardHistory");
  }
};

// ─── GET /api/report-cards/:id/diff ──────────────────────────────────────────

/** Subject totals that changed since approval (live marks vs the snapshot). */
export function diffDocumentTotals(
  frozen: ReportCardDocument,
  live: CardGrades,
): Array<{ subject_id: number; name: string; approved: number | null; now: number | null }> {
  const liveBy = new Map(live.grades.map((g) => [g.subject_id, g.total_score]));
  const frozenSubjects = frozen.groups.flatMap((g) => g.subjects);
  const ids = new Set([...frozenSubjects.map((s) => s.subject_id), ...liveBy.keys()]);
  const out: Array<{ subject_id: number; name: string; approved: number | null; now: number | null }> = [];
  for (const id of ids) {
    const f = frozenSubjects.find((s) => s.subject_id === id);
    const approved = f?.total ?? null;
    const now = liveBy.get(id) ?? null;
    if ((approved == null) !== (now == null) || (approved != null && now != null && Math.abs(approved - now) >= 0.01)) {
      out.push({ subject_id: id, name: f?.name ?? `Subject #${id}`, approved, now });
    }
  }
  return out;
}

export const getCardDiff = async (req: Request, res: Response) => {
  try {
    const card = await ReportCard.findByPk(Number(req.params.id));
    if (!card) return res.status(404).json({ success: false, message: "Report card not found" });
    const ok = await scopedAllow(req, {
      caps: "REPORT_CARDS_VIEW_ALL",
      minDepth: "detail",
      target: () => cardStudentTarget(req, card.student_id),
      legacy: perms(req).has("REPORT_CARDS_VIEW_ALL"),
    });
    if (!ok) return denyResponse(req, res, "Not authorized to view this report card");
    const snap = isFrozen(card.status) ? await activeSnapshot(card.id!) : null;
    if (!snap) return res.status(200).json({ success: true, data: { frozen: false, changes: [] } });
    const live = await computeCardGrades(card);
    const frozen = snap.payload as ReportCardDocument;
    const changes = diffDocumentTotals(frozen, live);
    const names = await resolveSubjectNames(req, changes.map((c) => c.subject_id));
    res.status(200).json({
      success: true,
      data: {
        frozen: true,
        version: snap.version,
        approved_at: snap.approved_at,
        changes: changes.map((c) => ({ ...c, name: names[c.subject_id] ?? c.name })),
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getCardDiff");
  }
};

// ─── Scheme ──────────────────────────────────────────────────────────────────

export const getScheme = async (_req: Request, res: Response) => {
  try {
    const [scheme, bands] = await Promise.all([getReportCardScheme(), getGradingBands()]);
    res.set("ETag", schemeEtag(scheme));
    res.status(200).json({ success: true, data: { scheme, bands } });
  } catch (error) {
    sendControllerError(res, error, "getScheme");
  }
};

export const putScheme = async (req: Request, res: Response) => {
  try {
    const ifMatch = typeof req.headers["if-match"] === "string" ? (req.headers["if-match"] as string) : null;
    const scheme = await setReportCardScheme(req.body?.scheme ?? req.body, (req as any).user?.id ?? null, { ifMatch });
    res.set("ETag", schemeEtag(scheme));
    res.status(200).json({ success: true, data: { scheme } });
  } catch (error: any) {
    if (error?.status === 412) return res.status(412).json({ success: false, code: error.code, message: error.message });
    if (error instanceof Error && !(error as any).name?.startsWith?.("Sequelize")) {
      return res.status(400).json({ success: false, message: error.message });
    }
    sendControllerError(res, error, "putScheme");
  }
};

/** GET /report-cards/structure: the school's builder, its categories and the template options teachers see. */
export const getStructure = async (_req: Request, res: Response) => {
  try {
    const scheme = await getReportCardScheme();
    res.status(200).json({
      success: true,
      data: {
        builder: scheme.builder,
        structure: builderStructure(scheme.builder, scheme.category_weights),
        competence_thresholds: scheme.competence_thresholds,
        pass_mark: scheme.pass_mark,
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getStructure");
  }
};

/** GET /report-cards/templates/modules: every MIS module with its code, category and learning hours. */
export const getTemplateModules = async (req: Request, res: Response) => {
  try {
    const [modules, scheme] = await Promise.all([listSubjectInfo(req), getReportCardScheme()]);
    res.status(200).json({
      success: true,
      data: {
        modules: modules.map((m) => ({ ...m, override: scheme.tvet.module_weights[String(m.id)] ?? null })),
        default_module_weight: scheme.tvet.default_module_weight,
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getTemplateModules");
  }
};

/** GET /report-cards/templates/school: the school's identity block from MIS (this tenant's School). */
export const getTemplateSchool = async (req: Request, res: Response) => {
  try {
    const r = await getSchoolProfile(req, { fresh: req.query.fresh === "1" });
    res.status(200).json({ success: true, data: { profile: r.profile, can_edit: r.canEdit, source: r.source } });
  } catch (error) {
    sendControllerError(res, error, "getTemplateSchool");
  }
};

/** PUT /report-cards/templates/school: saves identity fields to MIS (MIS requires Manage schools). */
export const putTemplateSchool = async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, string | null> = {};
    for (const f of SCHOOL_PROFILE_FIELDS) if (f in body) patch[f] = body[f] == null ? null : String(body[f]);
    if (!Object.keys(patch).length) return res.status(400).json({ success: false, message: "Nothing to save." });
    const profile = await saveSchoolProfile(req, patch);
    res.status(200).json({ success: true, data: { profile } });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ success: false, message: error.message });
    sendControllerError(res, error, "putTemplateSchool");
  }
};

// ── The logo on the cards ─────────────────────────────────────────────────────

const mayEditLogo = (req: Request): boolean => !!(req as any).user?.permissions?.has?.("REPORT_CARD_TEMPLATES_MANAGE");

/** GET /report-cards/card-logo: the logo the cards print, its size and the school's own logo in MIS. */
export const getCardLogo = async (req: Request, res: Response) => {
  try {
    res.status(200).json({ success: true, data: await readCardLogo(req, mayEditLogo(req)) });
  } catch (error) {
    sendControllerError(res, error, "getCardLogo");
  }
};

const uploadedImage = (req: Request): Buffer | null => {
  const b = (req as any).file?.buffer as Buffer | undefined;
  return b?.length ? b : null;
};

/** PUT /report-cards/card-logo (multipart: file?, logo_height?, logo_max_width?, etag?). */
export const putCardLogo = async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Parameters<typeof saveCardLogo>[1] = { file: uploadedImage(req) };
    for (const k of ["logo_height", "logo_max_width"] as const) {
      if (body[k] === undefined || body[k] === "") continue;
      const v = Number(body[k]);
      const [lo, hi] = THEME_RANGES[k];
      if (!Number.isFinite(v) || v < lo || v > hi) throw new StudioError(400, "VALIDATION", `The logo ${k === "logo_height" ? "height" : "width"} must be between ${lo} and ${hi}.`);
      patch[k] = Math.round(v);
    }
    if (!patch.file && patch.logo_height === undefined && patch.logo_max_width === undefined) throw new StudioError(400, "VALIDATION", "Nothing to save.");
    const etag = typeof body.etag === "string" && body.etag ? body.etag : null;
    res.status(200).json({ success: true, data: await saveCardLogo(req, patch, etag) });
  } catch (error) {
    sendStudioError(res, error, "saving the card logo");
  }
};

const LOGO_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** PUT /report-cards/card-logo/school (multipart: file): the same picture as the school's Documents logo in MIS. */
export const putSchoolLogo = async (req: Request, res: Response) => {
  try {
    const buffer = uploadedImage(req);
    const mime = buffer ? sniffImage(buffer) : null;
    if (!buffer || !mime || !LOGO_EXT[mime]) return res.status(400).json({ success: false, message: "Choose a PNG, JPG or WebP image." });
    await saveSchoolDocumentsLogo(req, { buffer, mime, ext: LOGO_EXT[mime] });
    res.status(200).json({ success: true, data: await readCardLogo(req, mayEditLogo(req)) });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ success: false, message: error.message });
    sendControllerError(res, error, "putSchoolLogo");
  }
};

/** multer's refusals as a plain message, not a 500. */
const logoMulter = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ASSET_BYTES, files: 1, fields: 4 } });
export const logoUpload = (req: Request, res: Response, next: NextFunction) =>
  logoMulter.single("file")(req, res, (err: any) => {
    if (!err) return next();
    const large = err?.code === "LIMIT_FILE_SIZE";
    res.status(large ? 413 : 400).json({ success: false, message: large ? `The image is larger than ${MAX_ASSET_BYTES / 1024 / 1024} MB.` : "The upload could not be read." });
  });

/** PUT /report-cards/templates/modules/:id/weight: sets the module's weight on its MIS subject (MIS requires Manage academics). */
export const putModuleWeight = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const raw = (req.body ?? {}).weight;
    const weight = raw == null || raw === "" ? null : Number(raw);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Unknown module." });
    if (weight != null && (!Number.isInteger(weight) || weight < 1 || weight > 1000)) {
      return res.status(400).json({ success: false, message: "The module weight is a whole number from 1 to 1000." });
    }
    await saveModuleWeight(req, id, weight);
    forgetSubjectInfo();
    res.status(200).json({ success: true, data: { id, weight } });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ success: false, message: error.message });
    sendControllerError(res, error, "putModuleWeight");
  }
};

/**
 * POST /report-cards/templates/map-formative { dry_run? }: maps every unmapped
 * assessment of the caller's current term to FA (TVET schools only).
 */
export const postMapFormative = async (req: Request, res: Response) => {
  try {
    const scheme = await getReportCardScheme();
    if (scheme.builder !== "tvet") {
      return res.status(409).json({ success: false, message: "The school uses the Normal builder: switch to TVET first." });
    }
    const names = await resolveCurrentAcademicPeriodNames(req);
    if (!names.term || !names.academicYear) return res.status(400).json({ success: false, message: "There's no current term to map against." });
    const termId = await getCurrentTermId(req).catch(() => null);
    const result = await mapUnmappedToFormative({
      term: names.term,
      academicYear: names.academicYear,
      termId: termId != null ? Number(termId) : null,
      dryRun: req.body?.dry_run === true,
      by: (req as any).user?.id ?? null,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    sendControllerError(res, error, "postMapFormative");
  }
};

// ─── Workbench ───────────────────────────────────────────────────────────────

/** Which workflow actions the caller holds at all (UI hints; each card is re-checked). */
const callerActions = (req: Request) => ({
  review: legacyCan(req, "REPORT_CARDS_REVIEW") || accessV2Enforced(),
  approve: legacyCan(req, "REPORT_CARDS_APPROVE") || accessV2Enforced(),
  publish: legacyCan(req, "REPORT_CARDS_PUBLISH") || accessV2Enforced(),
  edit_settings: legacyCan(req, "REPORT_CARDS_APPROVE|REPORT_CARDS_REVIEW") || accessV2Enforced(),
  comment: legacyCan(req, "REPORT_CARDS_COMMENT|REPORT_CARDS_EDIT") || accessV2Enforced(),
  /** Release settings, audiences and the view / download / print holds. */
  manage_release: legacyCan(req, "REPORT_CARDS_PUBLISH") || accessV2Enforced(),
  /** Leave a student out of a round (and include them again). */
  leave_out: legacyCan(req, "REPORT_CARDS_REVIEW|REPORT_CARDS_APPROVE|REPORT_CARDS_PUBLISH") || accessV2Enforced(),
  export_pdf: legacyCan(req, "REPORT_CARDS_EXPORT_PDF") || accessV2Enforced() || isCardAdmin(req),
  /** Admin or super admin: views, downloads and prints any card, holds or not. */
  full_access: isCardAdmin(req),
});
const accessV2Enforced = () => (process.env.ACCESS_V2_MODE ?? "off").toLowerCase() === "enforce";

/**
 * One class x term: every student's card (draft shells are created for
 * active roster students who have none), per-subject totals, sign-offs,
 * blockers and what the caller can do. Cards get their class group stamped
 * here so cohort maths (class average, position) can find them.
 */
export const getWorkbench = async (req: Request, res: Response) => {
  try {
    const classGroupId = Number(req.query.class_group_id);
    const term = String(req.query.term ?? "").trim();
    const year = String(req.query.academic_year ?? "").trim();
    if (!Number.isInteger(classGroupId) || classGroupId <= 0 || !term || !year) {
      return res.status(400).json({ success: false, message: "class_group_id, term and academic_year are required" });
    }
    const directory = await directoryFor(req, term, year);
    const group = directory.class_groups.find((g) => g.id === classGroupId);
    const roster = directory.rosters.get(classGroupId) ?? [];
    const visible = new Set(
      await filterCardStudents(req, roster, ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT"], {
        minDepth: "detail",
      }),
    );
    const studentIds = roster.filter((id) => visible.has(id));
    const scheme = await getReportCardScheme();
    const cycle = await findOrCreateCycle(classGroupId, term, year, group?.name ?? null);
    const gradeId = group?.grade_id ?? null;

    // Cards for every visible roster student (create draft shells), stamped with the class.
    const existing = await ReportCard.findAll({ where: { student_id: { [Op.in]: studentIds.length ? studentIds : [-1] }, term, academic_year: year } });
    const byStudent = new Map(existing.map((c) => [c.student_id, c]));
    const studentsById = new Map(directory.students.map((s) => [s.mis_user_id, s]));
    for (const sid of studentIds) {
      let card = byStudent.get(sid);
      if (!card) {
        [card] = await ReportCard.findOrCreate({
          where: { student_id: sid, term, academic_year: year },
          defaults: {
            student_id: sid,
            term,
            academic_year: year,
            status: "draft",
            attendance_present: 0,
            attendance_absent: 0,
            attendance_late: 0,
            class_group_id: classGroupId,
            class_name: group?.name ?? null,
            grade_id: gradeId,
          } as any,
        });
        byStudent.set(sid, card);
      }
      if (card.class_group_id !== classGroupId || (group?.name && card.class_name !== group.name) || (gradeId != null && card.grade_id !== gradeId)) {
        await card.update({ class_group_id: classGroupId, class_name: group?.name ?? card.class_name, grade_id: gradeId ?? card.grade_id ?? null });
      }
    }
    const cards = studentIds.map((id) => byStudent.get(id)!).filter(Boolean);

    const classSubjects = directory.class_group_subjects.get(classGroupId) ?? [];
    await syncSubjectMappings(cards, classSubjects, term, year);
    const computed = new Map<number, CardGrades>();
    for (const c of cards) computed.set(c.id!, await computeCardGrades(c, gradingOf(scheme)));
    const subjectIds = new Set<number>(classSubjects);
    for (const g of computed.values()) g.mappedSubjects.forEach((id) => subjectIds.add(id));
    const subjectInfo = await resolveSubjectInfo(req, [...subjectIds]);
    const names: Record<number, string> = Object.fromEntries(Object.entries(subjectInfo).map(([id, v]) => [Number(id), v.name]));
    const schemeGroupOf = (sid: number) => scheme.subject_groups.find((g) => g.subject_ids.includes(sid))?.name?.toLowerCase() ?? "";
    const categoryOf = (sid: number) => {
      const n = schemeGroupOf(sid);
      if (n.includes("complementary")) return "complementary" as const;
      if (n.includes("general")) return "general" as const;
      if (n.includes("specific") || n.includes("core")) return "specific" as const;
      return categoryFromCode(subjectInfo[sid]?.code);
    };
    const thresholdOf = (sid: number) => scheme.competence_thresholds[categoryOf(sid) ?? "specific"] ?? scheme.pass_mark;
    const structure = builderStructure(scheme.builder, scheme.category_weights);
    // The class's release settings (its own, else its grade's, else the school's) and the card's own average rule.
    const release = (await releaseResolver([{ term, academic_year: year }]))({ class_group_id: classGroupId, grade_id: gradeId, term, academic_year: year });
    const moduleWeight = (sid: number) => {
      const own = scheme.tvet.module_weights[String(sid)];
      if (own != null && own > 0) return own;
      const mis = subjectInfo[sid]?.learning_hours;
      return mis != null && mis > 0 ? mis : scheme.tvet.default_module_weight;
    };
    const averageOf = (g: CardGrades) =>
      structure.key === "tvet" ? tvetTotals(g.grades.map((x) => tvetCell(x, moduleWeight(x.subject_id)))).pct : normalAverage(g.grades, scheme.subject_weights);

    const signoffs = await ReportCycleSubjectSignoff.findAll({ where: { cycle_id: cycle.id } });
    const signoffBy = new Map(signoffs.map((s) => [s.subject_id, s]));
    const submitted = new Set(signoffs.filter((s) => s.status === "submitted").map((s) => s.subject_id));

    // Frozen cards: totals that moved since approval.
    const snaps = await ReportCardSnapshot.findAll({
      where: { report_card_id: { [Op.in]: cards.filter((c) => isFrozen(c.status)).map((c) => c.id!).concat(-1) }, superseded_at: { [Op.is]: null } as any },
    });
    const snapBy = new Map<number, ReportCardSnapshot>();
    for (const s of snaps) {
      const prev = snapBy.get(s.report_card_id);
      if (!prev || prev.version < s.version) snapBy.set(s.report_card_id, s);
    }

    // Which assessments the missing marks are, so teachers know what to record.
    const missingKeys: Array<{ type: string; id: number }> = [];
    for (const g of computed.values()) for (const list of g.missingItems.values()) for (const m of list) missingKeys.push({ type: m.assessment_type, id: m.assessment_id });
    const missingTitles = missingKeys.length ? await assessmentTitles(missingKeys) : new Map<string, { title: string; href: string | null }>();

    const myId = (req as any).user?.mis_user_id != null ? Number((req as any).user.mis_user_id) : null;
    const subjects = [...subjectIds]
      .map((sid) => {
        const s = signoffBy.get(sid);
        const teachers = directory.class_subject_teachers.get(`${classGroupId}:${sid}`) ?? [];
        let missing = 0;
        let mapped = 0;
        for (const g of computed.values()) {
          missing += g.missingBySubject.get(sid) ?? 0;
          if (g.mappedSubjects.has(sid)) mapped++;
        }
        return {
          subject_id: sid,
          name: names[sid] ?? `Subject #${sid}`,
          code: displayCode(subjectInfo[sid]?.code),
          category: categoryOf(sid),
          threshold: thresholdOf(sid),
          teachers: teachers.map((t) => t.name),
          i_teach: myId != null && teachers.some((t) => t.mis_user_id === myId),
          mapped_cards: mapped,
          total_cards: cards.length,
          missing_marks: missing,
          signoff: {
            status: s?.status ?? "open",
            submitted_by: s?.submitted_by_name ?? null,
            submitted_at: s?.submitted_at ?? null,
            returned_reason: s?.returned_reason ?? null,
          },
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const students = cards.map((card) => {
      const g = computed.get(card.id!)!;
      const info = studentsById.get(card.student_id);
      const facts = readinessOf(card, g, submitted, classSubjects, names, scheme.attributes.length);
      const totals: Record<
        number,
        {
          total: number | null;
          missing: number;
          covered: number | null;
          points: number | null;
          categories: Record<string, number | null> | null;
          competent: boolean | null;
          missing_items: Array<{ assessment_type: string; assessment_id: number; category: string; title: string; href: string | null }>;
        }
      > = {};
      for (const sid of subjectIds) {
        const grade = g.grades.find((x) => x.subject_id === sid);
        totals[sid] = {
          total: grade ? grade.total_score : null,
          missing: g.missingBySubject.get(sid) ?? 0,
          // Share of the term assessed: Normal = weight of the categories with marks; TVET = FA and CA (IA is Term 3's extra).
          covered: grade ? (structure.key === "tvet" ? Math.min(100, Math.round(grade.weight_covered / 2)) : grade.weight_covered) : null,
          points: grade ? Math.round(grade.points * 100) / 100 : null,
          categories: grade
            ? Object.fromEntries(structure.categories.map((c) => [c.key, grade.categories[c.key]?.scaled_score ?? null]))
            : null,
          competent: grade ? grade.total_score >= thresholdOf(sid) : null,
          missing_items: (g.missingItems.get(sid) ?? []).map((m) => {
            const t = missingTitles.get(`${m.assessment_type}:${m.assessment_id}`);
            return { ...m, title: t?.title ?? `${m.assessment_type} #${m.assessment_id}`, href: t?.href ?? null };
          }),
        };
      }
      // The same average the card prints (weighted by module on TVET, by subject weight when the school set any).
      const avg = averageOf(g);
      const missingMarks = missingMarksOf(g);
      const snap = snapBy.get(card.id!);
      const changed = snap ? diffDocumentTotals(snap.payload as ReportCardDocument, g).length : 0;
      return {
        student_id: card.student_id,
        name: info?.name ?? `Student #${card.student_id}`,
        registration_number: info?.registration_number ?? null,
        gender: info?.gender ?? null,
        card: {
          id: card.id,
          uuid: card.uuid,
          status: card.status,
          version: card.version,
          reviewed_at: card.reviewed_at,
          approved_at: card.approved_at,
          published_at: card.published_at,
          publish_at: card.publish_at,
          returned_reason: card.returned_reason,
          editable: isEditable(card.status),
          holds: {
            view: !!card.view_hold,
            download: !!card.download_hold,
            print: !!card.print_hold,
            approval: !!card.approval_hold,
            reason: card.hold_reason ?? null,
            approval_reason: card.approval_hold_reason ?? null,
            at: card.hold_at ?? null,
          },
        },
        subjects: totals,
        missing_marks: missingMarks,
        /** false = left out of the class average and positions (complete marks only). */
        counted: countsInClass(release.settings, g),
        average: avg,
        has_comment: facts.has_comment,
        attributes_rated: facts.attributes_rated,
        attendance_days: facts.attendance_days,
        attendance_source: card.attendance_source,
        blockers: isEditable(card.status) ? reviewBlockers(facts) : [],
        warnings: isEditable(card.status) ? reviewWarnings(facts) : [],
        changed_since_approval: changed,
        actions: actionsFrom(card.status),
      };
    });

    const counts = { draft: 0, reviewed: 0, approved: 0, published: 0, scheduled: 0, ready: 0, left_out: 0, incomplete: 0, print_held: 0, view_held: 0, download_held: 0 };
    for (const s of students) {
      counts[s.card.status as "draft" | "reviewed" | "approved" | "published"] += 1;
      if (s.card.publish_at && s.card.status === "approved") counts.scheduled += 1;
      if (s.card.status === "draft" && s.blockers.length === 0 && !s.card.holds.approval) counts.ready += 1;
      if (s.card.holds.approval) counts.left_out += 1;
      if (s.missing_marks > 0) counts.incomplete += 1;
      if (s.card.holds.print) counts.print_held += 1;
      if (s.card.holds.view) counts.view_held += 1;
      if (s.card.holds.download) counts.download_held += 1;
    }
    // Class-level blockers: grouped by code with how many students each affects.
    const blockerSummary = new Map<string, { code: string; students: number; example: string }>();
    for (const s of students) {
      for (const b of [...s.blockers, ...s.warnings]) {
        const e = blockerSummary.get(b.code) ?? { code: b.code, students: 0, example: b.message };
        e.students += 1;
        blockerSummary.set(b.code, e);
      }
    }

    res.status(200).json({
      success: true,
      data: {
        class_group: {
          id: classGroupId,
          name: group?.name ?? cycle.class_name ?? `Class ${classGroupId}`,
          grade_id: gradeId,
          grade_name: group?.grade_name ?? null,
          program_name: group?.program_name ?? null,
        },
        term,
        academic_year: year,
        cycle: {
          id: cycle.id,
          marks_due_at: cycle.marks_due_at,
          review_due_at: cycle.review_due_at,
          publish_at: cycle.publish_at,
          next_term_begins_on: cycle.next_term_begins_on,
        },
        scheme: {
          attributes: scheme.attributes,
          pass_mark: scheme.pass_mark,
          require_distinct_approver: scheme.require_distinct_approver,
          category_weights: scheme.category_weights,
          competence_thresholds: scheme.competence_thresholds,
          builder: scheme.builder,
          structure: builderStructure(scheme.builder, scheme.category_weights),
        },
        release: { settings: release.settings, sources: release.sources, fields: RELEASE_FIELDS },
        subjects,
        students,
        counts,
        blockers: [...blockerSummary.values()].sort((a, b) => b.students - a.students),
        can: callerActions(req),
        roster_complete: directory.rosters_complete,
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getWorkbench");
  }
};

/**
 * A subject's saved mapping reaches a card only through the fan-out at save
 * time, which covers the students MIS listed as enrolled then. Cards created
 * later (the workbench makes a draft for every roster student) or students
 * MIS didn't list would never get it. Copy each class subject's canonical
 * mapping onto the class's DRAFT cards that have no rows for that subject.
 */
export async function syncSubjectMappings(cards: ReportCard[], subjectIds: number[], term: string, year: string): Promise<number> {
  const drafts = cards.filter((c) => isEditable(c.status));
  if (drafts.length === 0 || subjectIds.length === 0) return 0;
  const canonical = await SubjectAssessmentMapping.findAll({
    where: { subject_id: { [Op.in]: subjectIds }, term, academic_year: year },
    attributes: ["subject_id", "assessment_type", "assessment_id", "category"],
  });
  if (canonical.length === 0) return 0;
  const bySubject = new Map<number, SubjectAssessmentMapping[]>();
  for (const m of canonical) bySubject.set(m.subject_id, [...(bySubject.get(m.subject_id) ?? []), m]);
  const existing = await ReportCardAssessment.findAll({
    where: { report_card_id: { [Op.in]: drafts.map((c) => c.id!) }, subject_id: { [Op.in]: [...bySubject.keys()] } },
    attributes: ["report_card_id", "subject_id"],
  });
  const has = new Set(existing.map((e) => `${e.report_card_id}:${e.subject_id}`));
  const rows: Array<Record<string, unknown>> = [];
  for (const card of drafts) {
    for (const [sid, list] of bySubject) {
      if (has.has(`${card.id}:${sid}`)) continue;
      for (const m of list) {
        rows.push({
          report_card_id: card.id!,
          subject_id: sid,
          assessment_type: m.assessment_type,
          assessment_id: m.assessment_id,
          category: m.category,
        });
      }
    }
  }
  if (rows.length) await ReportCardAssessment.bulkCreate(rows as any);
  return rows.length;
}

// ─── GET /api/report-cycles ──────────────────────────────────────────────────

/** Every class group the caller can see, with this term's card progress. */
export const listCycles = async (req: Request, res: Response) => {
  try {
    const term = String(req.query.term ?? "").trim();
    const year = String(req.query.academic_year ?? "").trim();
    if (!term || !year) return res.status(400).json({ success: false, message: "term and academic_year are required" });
    const directory = await directoryFor(req, term, year);
    const allStudents = [...new Set([...directory.rosters.values()].flat())];
    const visible = new Set(
      await filterCardStudents(req, allStudents, ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT"], {
        minDepth: "summary",
      }),
    );
    const cards = await ReportCard.findAll({
      where: { term, academic_year: year, student_id: { [Op.in]: allStudents.length ? allStudents : [-1] } },
      attributes: ["id", "student_id", "status", "publish_at", "class_teacher_comment"],
    });
    const cardBy = new Map(cards.map((c) => [c.student_id, c]));
    const cycles = await ReportCycle.findAll({ where: { term, academic_year: year } });
    const cycleBy = new Map(cycles.map((c) => [c.class_group_id, c]));
    const signoffs = cycles.length
      ? await ReportCycleSubjectSignoff.findAll({ where: { cycle_id: { [Op.in]: cycles.map((c) => c.id) }, status: "submitted" } })
      : [];
    const myId = (req as any).user?.mis_user_id != null ? Number((req as any).user.mis_user_id) : null;
    const submittedKeys = new Set(signoffs.map((s) => `${s.cycle_id}:${s.subject_id}`));
    // Names for the subjects a class is still waiting for (a failed lookup leaves "Subject <id>").
    const allSubjectIds = [...new Set([...directory.class_group_subjects.values()].flat())];
    const subjectInfo = await resolveSubjectInfo(req, allSubjectIds).catch(() => ({}) as Awaited<ReturnType<typeof resolveSubjectInfo>>);
    const subjectsOff = (await subjectsOffFor(term, year)).size;

    const rows = directory.class_groups
      .map((g) => {
        const roster = (directory.rosters.get(g.id) ?? []).filter((id) => visible.has(id));
        const counts = { draft: 0, reviewed: 0, approved: 0, published: 0, not_started: 0 };
        for (const sid of roster) {
          const c = cardBy.get(sid);
          if (!c) counts.not_started += 1;
          else counts[c.status as keyof typeof counts] += 1;
        }
        // Class teacher comments written so far (a card not started has none).
        const commentsWritten = roster.filter((sid) => !!cardBy.get(sid)?.class_teacher_comment?.trim()).length;
        const cycle = cycleBy.get(g.id);
        const subjects = directory.class_group_subjects.get(g.id) ?? [];
        const submitted = cycle ? signoffs.filter((s) => s.cycle_id === cycle.id && subjects.includes(s.subject_id)).length : 0;
        const waiting = subjects
          .filter((sid) => !cycle || !submittedKeys.has(`${cycle.id}:${sid}`))
          .map((sid) => ({
            subject_id: sid,
            name: subjectInfo[sid]?.name ?? `Subject ${sid}`,
            teachers: (directory.class_subject_teachers.get(`${g.id}:${sid}`) ?? []).map((t) => t.name),
            mine: myId != null && (directory.class_subject_teachers.get(`${g.id}:${sid}`) ?? []).some((t) => t.mis_user_id === myId),
          }))
          .sort((x, y) => Number(y.mine) - Number(x.mine) || x.name.localeCompare(y.name));
        const teachesHere =
          myId != null && subjects.some((sid) => (directory.class_subject_teachers.get(`${g.id}:${sid}`) ?? []).some((t) => t.mis_user_id === myId));
        return {
          class_group_id: g.id,
          name: g.name,
          grade_name: g.grade_name,
          program_name: g.program_name,
          students: roster.length,
          counts,
          subjects_total: subjects.length,
          subjects_submitted: submitted,
          waiting_subjects: waiting,
          comments_written: commentsWritten,
          i_teach: teachesHere,
          cycle: cycle
            ? { id: cycle.id, marks_due_at: cycle.marks_due_at, review_due_at: cycle.review_due_at, publish_at: cycle.publish_at, next_term_begins_on: cycle.next_term_begins_on }
            : null,
        };
      })
      .filter((r) => r.students > 0);
    res.status(200).json({ success: true, data: { term, academic_year: year, classes: rows, subjects_off: subjectsOff, can: callerActions(req) } });
  } catch (error) {
    sendControllerError(res, error, "listCycles");
  }
};

// ─── PUT /api/report-cycles/settings ─────────────────────────────────────────

export const putCycleSettings = async (req: Request, res: Response) => {
  try {
    const body = req.body as CycleSettingsPayload;
    const ok = await scopedAllow(req, {
      caps: ["REPORT_CARDS_APPROVE", "REPORT_CARDS_REVIEW"],
      target: {},
      legacy: legacyCan(req, "REPORT_CARDS_APPROVE|REPORT_CARDS_REVIEW"),
    });
    if (!ok) return denyResponse(req, res, "Not authorized to change report card deadlines");
    const ids = [...new Set(body.class_group_ids)];
    // Only classes of this school that the caller can see: an unknown id would create a stray cycle.
    const directory = await directoryFor(req);
    const known = new Set(directory.class_groups.map((g) => g.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) {
      return res.status(404).json({ success: false, code: "UNKNOWN_CLASS", message: `${unknown.length === 1 ? "A class" : `${unknown.length} classes`} in this request ${unknown.length === 1 ? "is" : "are"} not in your school's list. Reload the page and try again.` });
    }
    const patch: Record<string, unknown> = { updated_by: (req as any).user?.id ?? null };
    for (const k of ["marks_due_at", "review_due_at", "publish_at", "next_term_begins_on"] as const) {
      if (k in body) patch[k] = (body as any)[k] ?? null;
    }
    const order: Array<["marks_due_at" | "review_due_at" | "publish_at", string]> = [
      ["marks_due_at", "Marks due"],
      ["review_due_at", "Review due"],
      ["publish_at", "Release"],
    ];
    for (const cg of ids) {
      const cycle = await findOrCreateCycle(cg, body.term, body.academic_year, directory.class_groups.find((g) => g.id === cg)?.name ?? null);
      // The dates run in order: marks, then review, then release (checked against what the class already has).
      const dates = order.map(([k, label]) => ({ label, at: k in patch ? (patch[k] ? new Date(patch[k] as string) : null) : (cycle[k] ?? null) })).filter((d) => d.at != null);
      for (let i = 1; i < dates.length; i++) {
        if ((dates[i].at as Date).getTime() < (dates[i - 1].at as Date).getTime()) {
          return res.status(400).json({ success: false, code: "DATES_OUT_OF_ORDER", message: `"${dates[i].label}" can't be before "${dates[i - 1].label}".` });
        }
      }
      await cycle.update(patch);
    }
    res.status(200).json({ success: true, message: `Settings saved for ${ids.length} class${ids.length === 1 ? "" : "es"}`, data: { updated: ids.length } });
  } catch (error) {
    sendControllerError(res, error, "putCycleSettings");
  }
};

// ─── Sign-off ────────────────────────────────────────────────────────────────

interface MissingItem {
  student_id: number;
  name: string;
  report_card_id: number;
  assessment_type: string;
  assessment_id: number;
  title: string;
  category: string;
}

/** Titles (and where to record the mark) of quiz / assignment / manual assessments. */
async function assessmentTitles(keys: Array<{ type: string; id: number }>): Promise<Map<string, { title: string; href: string | null }>> {
  const idsOf = (t: string) => [...new Set(keys.filter((k) => k.type === t).map((k) => k.id))];
  const [quizzes, assignments, manuals] = await Promise.all([
    idsOf("quiz").length ? Quiz.findAll({ where: { id: { [Op.in]: idsOf("quiz") } }, attributes: ["id", "title"], raw: true }) : [],
    idsOf("assignment").length ? Assignment.findAll({ where: { id: { [Op.in]: idsOf("assignment") } }, attributes: ["id", "title"], raw: true }) : [],
    idsOf("manual").length
      ? ManualAssessment.findAll({ where: { id: { [Op.in]: idsOf("manual") } }, attributes: ["id", "title", "course_id"], raw: true })
      : [],
  ]);
  const out = new Map<string, { title: string; href: string | null }>();
  for (const q of quizzes as any[]) out.set(`quiz:${q.id}`, { title: q.title, href: `/quizzes/${q.id}/submissions` });
  for (const a of assignments as any[]) out.set(`assignment:${a.id}`, { title: a.title, href: `/assignments/${a.id}` });
  for (const m of manuals as any[]) out.set(`manual:${m.id}`, { title: m.title, href: m.course_id ? `/courses/${m.course_id}/grades` : null });
  return out;
}

/** Marks of `subjectId` not recorded and not resolved, for the class's draft cards. */
async function missingMarksFor(
  req: Request,
  classGroupId: number,
  subjectId: number,
  term: string,
  year: string,
): Promise<{ items: MissingItem[]; cards: ReportCard[]; directory: SchoolDirectory }> {
  const directory = await directoryFor(req, term, year);
  const roster = directory.rosters.get(classGroupId) ?? [];
  const cards = await ReportCard.findAll({
    where: { student_id: { [Op.in]: roster.length ? roster : [-1] }, term, academic_year: year },
  });
  const names = new Map(directory.students.map((s) => [s.mis_user_id, s.name]));
  const items: MissingItem[] = [];
  const keys: Array<{ type: string; id: number }> = [];
  for (const card of cards.filter((c) => isEditable(c.status))) {
    const g = await computeCardGrades(card);
    if (!(g.missingBySubject.get(subjectId) ?? 0)) continue;
    const { loadStudentMarks, resolveCardStudent, resolveMark } = await import("../utils/reportCardScores");
    const rows = g.rawMappings.filter((m) => m.subject_id === subjectId);
    const marks = await loadStudentMarks(await resolveCardStudent(card.student_id), rows);
    for (const m of rows) {
      const key = `${m.assessment_type}:${m.assessment_id}` as const;
      if (!marks.valid.has(key as any)) continue;
      if (resolveMark(key as any, marks, m.mark_status)) continue;
      if (m.mark_status === "exempt" || marks.statuses.get(key as any) === "exempt") continue;
      items.push({
        student_id: card.student_id,
        name: names.get(card.student_id) ?? `Student #${card.student_id}`,
        report_card_id: card.id!,
        assessment_type: m.assessment_type,
        assessment_id: m.assessment_id,
        title: "",
        category: m.category,
      });
      keys.push({ type: m.assessment_type, id: m.assessment_id });
    }
  }
  const titles = await assessmentTitles(keys);
  for (const i of items) i.title = titles.get(`${i.assessment_type}:${i.assessment_id}`)?.title ?? `${i.assessment_type} #${i.assessment_id}`;
  items.sort((a, b) => a.name.localeCompare(b.name) || a.title.localeCompare(b.title));
  return { items, cards, directory };
}

async function maySignoff(req: Request, subjectId: number, classGroupId: number) {
  return scopedAllow(req, {
    caps: ["REPORT_CARDS_EDIT", "REPORT_CARDS_CREATE"],
    target: { subjectId, classGroupId } as any,
    legacy: legacyCan(req, "REPORT_CARDS_EDIT|REPORT_CARDS_CREATE"),
  });
}

export const previewSignoff = async (req: Request, res: Response) => {
  try {
    const classGroupId = Number(req.query.class_group_id);
    const subjectId = Number(req.query.subject_id);
    const term = String(req.query.term ?? "").trim();
    const year = String(req.query.academic_year ?? "").trim();
    if (!(classGroupId > 0) || !(subjectId > 0) || !term || !year) {
      return res.status(400).json({ success: false, message: "class_group_id, subject_id, term and academic_year are required" });
    }
    if (!(await maySignoff(req, subjectId, classGroupId))) return denyResponse(req, res, "Not authorized to submit marks for this subject and class");
    if ((await subjectsOffFor(term, year)).has(subjectId)) return res.status(409).json({ success: false, code: "SUBJECT_OFF", message: SUBJECT_OFF_MESSAGE });
    const { items, cards } = await missingMarksFor(req, classGroupId, subjectId, term, year);
    const cycle = await ReportCycle.findOne({ where: { class_group_id: classGroupId, term, academic_year: year } });
    const signoff = cycle ? await ReportCycleSubjectSignoff.findOne({ where: { cycle_id: cycle.id, subject_id: subjectId } }) : null;
    res.status(200).json({
      success: true,
      data: {
        status: signoff?.status ?? "open",
        returned_reason: signoff?.returned_reason ?? null,
        locked_cards: cards.filter((c) => !isEditable(c.status)).length,
        missing: items,
      },
    });
  } catch (error) {
    sendControllerError(res, error, "previewSignoff");
  }
};

export const signoffSubject = async (req: Request, res: Response) => {
  try {
    const { class_group_id, subject_id, term, academic_year, action, resolutions, reason } = req.body as SignoffPayload;
    const isOwnTeacher = await maySignoff(req, subject_id, class_group_id);
    const reviewer = legacyCan(req, "REPORT_CARDS_REVIEW|REPORT_CARDS_APPROVE");
    if (!isOwnTeacher && !(action === "reopen" && reviewer)) {
      return denyResponse(req, res, "Not authorized to change the sign-off of this subject and class");
    }
    if (action !== "reopen" && (await subjectsOffFor(term, academic_year)).has(subject_id)) {
      return res.status(409).json({ success: false, code: "SUBJECT_OFF", message: SUBJECT_OFF_MESSAGE });
    }
    const cycle = await findOrCreateCycle(class_group_id, term, academic_year);
    const [signoff] = await ReportCycleSubjectSignoff.findOrCreate({
      where: { cycle_id: cycle.id, subject_id },
      defaults: { cycle_id: cycle.id, subject_id, status: "open" } as any,
    });
    const name = await actorName(req);

    if (action === "reopen") {
      await signoff.update({ status: "open", returned_reason: reason?.trim() || signoff.returned_reason });
      return res.status(200).json({ success: true, message: "Subject reopened for marks", data: { status: "open" } });
    }

    // Apply absent/exempt resolutions to draft cards only, then require nothing missing.
    if (resolutions?.length) {
      const cardIds = [...new Set(resolutions.map((r) => r.report_card_id))];
      const cards = await ReportCard.findAll({ where: { id: { [Op.in]: cardIds }, term, academic_year } });
      // Only this class's cards of this term: a card id from elsewhere is ignored, never changed.
      const roster = new Set((await directoryFor(req)).rosters.get(class_group_id) ?? []);
      const draftIds = new Set(cards.filter((c) => isEditable(c.status) && (c.class_group_id === class_group_id || roster.has(c.student_id))).map((c) => c.id!));
      for (const r of resolutions) {
        if (!draftIds.has(r.report_card_id)) continue;
        await ReportCardAssessment.update(
          { mark_status: r.status },
          {
            where: {
              report_card_id: r.report_card_id,
              subject_id,
              assessment_type: r.assessment_type,
              assessment_id: r.assessment_id,
            },
          },
        );
      }
    }
    const { items } = await missingMarksFor(req, class_group_id, subject_id, term, academic_year);
    if (items.length) {
      return res.status(409).json({
        success: false,
        code: "MISSING_MARKS",
        message: `${items.length} mark${items.length === 1 ? " is" : "s are"} still missing. Record ${items.length === 1 ? "it" : "them"}, or mark absent/exempt.`,
        data: { missing: items },
      });
    }
    await signoff.update({
      status: "submitted",
      submitted_by: (req as any).user?.id ?? null,
      submitted_by_name: name,
      submitted_at: new Date(),
      returned_reason: null,
    });
    res.status(200).json({ success: true, message: "Marks submitted for review", data: { status: "submitted" } });
  } catch (error) {
    sendControllerError(res, error, "signoffSubject");
  }
};

// ─── My marks to submit (teacher shortcut) ──────────────────────────────────

export type MySubmissionStatus = "submitted" | "ready" | "missing" | "not_ready";

export interface MySubmissionRow {
  class_group_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  subject_code: string | null;
  students: number;
  /** Marks on the class's cards for this subject still missing (0 when ready). */
  missing: number;
  /** submitted: done. ready: every mark is in, one press submits. missing: marks to record first. not_ready: no card or nothing on the cards yet. */
  status: MySubmissionStatus;
  note: string | null;
  submitted_at: string | null;
  returned_reason: string | null;
  /** The class's report cards page (Task Mentor path). */
  url: string;
}

/** The subject x class pairs the caller teaches this term, each with where its marks stand. */
async function mySubmissionRows(req: Request, term: string, year: string): Promise<MySubmissionRow[]> {
  const myId = (req as any).user?.mis_user_id != null ? Number((req as any).user.mis_user_id) : null;
  if (myId == null) return [];
  const directory = await directoryFor(req, term, year);
  const pairs: Array<{ g: SchoolDirectory["class_groups"][number]; sid: number }> = [];
  for (const g of directory.class_groups) {
    for (const sid of directory.class_group_subjects.get(g.id) ?? []) {
      if (!(directory.class_subject_teachers.get(`${g.id}:${sid}`) ?? []).some((t) => t.mis_user_id === myId)) continue;
      if (await maySignoff(req, sid, g.id)) pairs.push({ g, sid });
    }
  }
  if (!pairs.length) return [];
  const classIds = [...new Set(pairs.map((x) => x.g.id))];
  const students = [...new Set(classIds.flatMap((id) => directory.rosters.get(id) ?? []))];
  const [cards, cycles, info] = await Promise.all([
    ReportCard.findAll({ where: { term, academic_year: year, student_id: { [Op.in]: students.length ? students : [-1] } } }),
    ReportCycle.findAll({ where: { term, academic_year: year, class_group_id: { [Op.in]: classIds } } }),
    resolveSubjectInfo(req, [...new Set(pairs.map((x) => x.sid))]).catch(() => ({}) as Awaited<ReturnType<typeof resolveSubjectInfo>>),
  ]);
  const signoffs = cycles.length ? await ReportCycleSubjectSignoff.findAll({ where: { cycle_id: { [Op.in]: cycles.map((c) => c.id) } } }) : [];
  const cycleOf = new Map(cycles.map((c) => [c.class_group_id, c]));
  const cardOf = new Map(cards.map((c) => [c.student_id, c]));
  // Each card is worked out once, whatever the number of subjects asked about.
  const gradesOf = new Map<number, Awaited<ReturnType<typeof computeCardGrades>>>();
  for (const c of cards) if (isEditable(c.status)) gradesOf.set(c.id!, await computeCardGrades(c));

  const rows = pairs.map(({ g, sid }): MySubmissionRow => {
    const roster = directory.rosters.get(g.id) ?? [];
    const mine = roster.map((id) => cardOf.get(id)).filter((c): c is ReportCard => !!c);
    const cycle = cycleOf.get(g.id);
    const signoff = cycle ? signoffs.find((x) => x.cycle_id === cycle.id && x.subject_id === sid) : undefined;
    let missing = 0;
    let mapped = false;
    for (const c of mine) {
      const grades = gradesOf.get(c.id!);
      if (!grades) continue;
      missing += grades.missingBySubject.get(sid) ?? 0;
      if (grades.mappedSubjects.has(sid)) mapped = true;
    }
    const submitted = signoff?.status === "submitted";
    const status: MySubmissionStatus = submitted ? "submitted" : !mine.length || !mapped ? "not_ready" : missing > 0 ? "missing" : "ready";
    return {
      class_group_id: g.id,
      class_name: g.name,
      subject_id: sid,
      subject_name: info[sid]?.name ?? `Subject ${sid}`,
      subject_code: displayCode(info[sid]?.code),
      students: roster.length,
      missing: submitted ? 0 : missing,
      status,
      note: status !== "not_ready" ? null : !mine.length ? "The class's report cards are not prepared yet." : "None of this subject's marks are on the report cards yet.",
      submitted_at: submitted && signoff?.submitted_at ? new Date(signoff.submitted_at).toISOString() : null,
      returned_reason: !submitted ? (signoff?.returned_reason ?? null) : null,
      url: `/report-cards/${g.id}?${new URLSearchParams({ term, year, lens: "mine" }).toString()}`,
    };
  });
  const order: Record<MySubmissionStatus, number> = { ready: 0, missing: 1, not_ready: 2, submitted: 3 };
  return rows.sort((a, b) => order[a.status] - order[b.status] || a.subject_name.localeCompare(b.subject_name) || a.class_name.localeCompare(b.class_name));
}

const submissionsBody = (term: string, year: string, rows: MySubmissionRow[]) => {
  const count = (st: MySubmissionStatus) => rows.filter((r) => r.status === st).length;
  return {
    term,
    academic_year: year,
    rows,
    totals: { all: rows.length, ready: count("ready"), submitted: count("submitted"), missing: count("missing"), not_ready: count("not_ready") },
  };
};

async function submissionPeriod(req: Request): Promise<{ term: string; year: string } | null> {
  const src = { ...(req.query as any), ...(req.body ?? {}) };
  let term = String(src.term ?? "").trim();
  let year = String(src.academic_year ?? "").trim();
  if (!term || !year) {
    const names = await resolveCurrentAcademicPeriodNames(req).catch(() => null);
    term = names?.term ?? "";
    year = names?.academicYear ?? "";
  }
  return term && year ? { term, year } : null;
}

/** GET /api/report-cycles/my-submissions: where the caller's own marks stand, per subject and class. */
export const myMarkSubmissions = async (req: Request, res: Response) => {
  try {
    const period = await submissionPeriod(req);
    if (!period) return res.status(409).json({ success: false, code: "NO_PERIOD", message: "No current term is set." });
    res.set("Cache-Control", "private, no-store");
    res.status(200).json({ success: true, data: submissionsBody(period.term, period.year, await mySubmissionRows(req, period.term, period.year)) });
  } catch (error) {
    sendControllerError(res, error, "myMarkSubmissions");
  }
};

/**
 * POST /api/report-cycles/my-submissions/submit { items?: [{ class_group_id, subject_id }] }
 * Submits the caller's ready subjects (all of them without `items`). Each one
 * is checked again here: only a subject the caller teaches, with every mark
 * in, is submitted; anything else is left as it is and reported back.
 */
export const submitMyMarks = async (req: Request, res: Response) => {
  try {
    const period = await submissionPeriod(req);
    if (!period) return res.status(409).json({ success: false, code: "NO_PERIOD", message: "No current term is set." });
    const { term, year } = period;
    const asked: Array<{ class_group_id: number; subject_id: number }> | null = Array.isArray(req.body?.items) ? req.body.items : null;
    const wanted = asked ? new Set(asked.map((i) => `${Number(i.class_group_id)}:${Number(i.subject_id)}`)) : null;
    const rows = await mySubmissionRows(req, term, year);
    const targets = rows.filter((r) => r.status === "ready" && (!wanted || wanted.has(`${r.class_group_id}:${r.subject_id}`)));
    const name = await actorName(req);
    const done: Array<{ class_group_id: number; subject_id: number }> = [];
    for (const r of targets) {
      const cycle = await findOrCreateCycle(r.class_group_id, term, year, r.class_name);
      const [signoff] = await ReportCycleSubjectSignoff.findOrCreate({
        where: { cycle_id: cycle.id, subject_id: r.subject_id },
        defaults: { cycle_id: cycle.id, subject_id: r.subject_id, status: "open" } as any,
      });
      await signoff.update({ status: "submitted", submitted_by: (req as any).user?.id ?? null, submitted_by_name: name, submitted_at: new Date(), returned_reason: null });
      done.push({ class_group_id: r.class_group_id, subject_id: r.subject_id });
    }
    const skipped = wanted ? wanted.size - done.length : 0;
    const after = submissionsBody(term, year, await mySubmissionRows(req, term, year));
    if (!done.length) {
      return res.status(409).json({ success: false, code: "NOTHING_READY", message: "Nothing could be submitted: no subject has every mark in.", data: after });
    }
    res.status(200).json({
      success: true,
      message: `Marks submitted for ${done.length} subject${done.length === 1 ? "" : "s"}.${skipped > 0 ? ` ${skipped} not submitted: marks are still missing.` : ""}`,
      data: { ...after, submitted: done },
    });
  } catch (error) {
    sendControllerError(res, error, "submitMyMarks");
  }
};

// ─── Attendance import ───────────────────────────────────────────────────────

export const attendanceAppUrl = () =>
  (process.env.ATTENDANCE_APP_URL || process.env.HOME_APP_ATTENDANCE_URL || "").replace(/\/$/, "");

/**
 * Term attendance per student from the attendance app (nga-discipline-attendance
 * GET /api/integration/attendance/class/:id/term), written onto the class's
 * draft cards. Sick days stay as entered: the attendance app has no such status.
 */
export const importAttendance = async (req: Request, res: Response) => {
  try {
    const { class_group_id, term, academic_year } = req.body as AttendanceImportPayload;
    const ok = await scopedAllow(req, {
      caps: "REPORT_CARDS_COMMENT",
      target: { classGroupId: class_group_id } as any,
      legacy: legacyCan(req, "REPORT_CARDS_EDIT|REPORT_CARDS_COMMENT|REPORT_CARDS_REVIEW"),
    });
    if (!ok) return denyResponse(req, res, "Not authorized to import attendance for this class");
    const base = attendanceAppUrl();
    const token = getMisToken(req, { quiet: true });
    if (!base || !token) {
      return res.status(503).json({ success: false, code: "ATTENDANCE_APP_UNAVAILABLE", message: "The attendance app isn't connected. Enter attendance by hand." });
    }
    const termId = await resolveAcademicTermIdByName(req, term, academic_year);
    let rows: any[] = [];
    try {
      const r = await axios.get(`${base}/api/integration/attendance/class/${class_group_id}/term`, {
        headers: { Authorization: `Bearer ${token}` },
        params: termId ? { academic_term_id: termId } : {},
        timeout: 15_000,
      });
      rows = r.data?.data?.students ?? [];
    } catch (e: any) {
      const status = e?.response?.status;
      console.warn("importAttendance: attendance app call failed:", status, e?.message);
      return res.status(502).json({
        success: false,
        code: "ATTENDANCE_APP_ERROR",
        message: status === 404 ? "The attendance app has no register for this class and term." : "The attendance app didn't answer. Try again, or enter attendance by hand.",
      });
    }
    const cards = await ReportCard.findAll({
      where: { student_id: { [Op.in]: rows.map((r) => Number(r.studentId ?? r.student_id)).filter(Number.isFinite).concat(-1) }, term, academic_year },
    });
    const cardBy = new Map(cards.map((c) => [c.student_id, c]));
    let updated = 0;
    let locked = 0;
    for (const r of rows) {
      const card = cardBy.get(Number(r.studentId ?? r.student_id));
      if (!card) continue;
      if (!isEditable(card.status)) {
        locked++;
        continue;
      }
      const days = {
        attendance_present: Math.max(0, Number(r.present) || 0),
        attendance_absent: Math.max(0, Number(r.absent) || 0),
        attendance_late: Math.max(0, Number(r.late) || 0),
        attendance_excused: Math.max(0, Number(r.excused) || 0),
      };
      const was = { attendance_present: card.attendance_present, attendance_absent: card.attendance_absent, attendance_late: card.attendance_late, attendance_excused: card.attendance_excused };
      await card.update({ ...days, attendance_source: "imported" });
      await recordEntryChanges(req, card.id!, changedEntries(was, days), "import");
      updated++;
    }
    res.status(200).json({
      success: true,
      message: `Attendance imported for ${updated} student${updated === 1 ? "" : "s"}${locked ? ` (${locked} past draft left unchanged)` : ""}`,
      data: { updated, locked, received: rows.length },
    });
  } catch (error) {
    sendControllerError(res, error, "importAttendance");
  }
};


// ─── GET /api/report-cycles/class-pdf ────────────────────────────────────────
// Every visible card of a class for a term in one PDF, in ranking order: a
// ranking cover, then one card per page. Approved/published cards print their
// frozen snapshot; the rest render live with the PROVISIONAL watermark.

export const getClassPdf = async (req: Request, res: Response) => {
  try {
    const classGroupId = Number(req.query.class_group_id);
    const term = String(req.query.term ?? "").trim();
    const year = String(req.query.academic_year ?? "").trim();
    if (!Number.isInteger(classGroupId) || classGroupId <= 0 || !term || !year) {
      return res.status(400).json({ success: false, message: "class_group_id, term and academic_year are required" });
    }
    // Printing a class is an export like any other PDF.
    if (!accessV2Enforced() && !legacyCan(req, "REPORT_CARDS_EXPORT_PDF")) {
      return res.status(403).json({ success: false, code: "EXPORT_NOT_ALLOWED", message: "Your role can't export report card PDFs. Ask an administrator." });
    }
    const only = String(req.query.card_ids ?? "")
      .split(",")
      .map((x) => Number(x))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (only.length > 500) return res.status(400).json({ success: false, message: "Pick at most 500 cards to print." });
    // A look at the cards as they stand: drafts with marks missing come too (each is watermarked PROVISIONAL).
    const includeIncomplete = ["1", "true"].includes(String(req.query.include_incomplete ?? "").toLowerCase());
    const directory = await directoryFor(req);
    const group = directory.class_groups.find((g) => g.id === classGroupId);
    const roster = directory.rosters.get(classGroupId) ?? [];
    const visible = await filterCardStudents(req, roster, ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT"], {
      minDepth: "detail",
    });
    const found = visible.length ? await ReportCard.findAll({ where: { student_id: { [Op.in]: visible }, term, academic_year: year } }) : [];
    const wanted = only.length ? found.filter((c) => only.includes(c.id!)) : found;
    if (!wanted.length) {
      return res.status(404).json({ success: false, message: only.length ? "None of the chosen report cards are in this class and term." : "No report cards for this class and term yet. Open the class to create them." });
    }
    // Positions are within the whole class, whoever can see which card.
    const cohort = await ReportCard.findAll({ where: { class_group_id: classGroupId, term, academic_year: year } });
    await flagNoCard(wanted);
    // Release rules: a print hold keeps a card out for everyone; teachers follow their audience switch;
    // when the class counts complete cards only, a card with marks missing isn't printed.
    const release = (await releaseResolver([{ term, academic_year: year }]))({ class_group_id: classGroupId, grade_id: group?.grade_id ?? found[0]?.grade_id ?? null, term, academic_year: year });
    const skipped = { print_held: 0, not_released: 0, incomplete: 0 };
    const cards: ReportCard[] = [];
    const scheme = await getReportCardScheme();
    const computed = new Map<number, CardGrades>();
    for (const c of wanted) {
      // Admins and super admins print any card: no hold or switch keeps one out.
      const audience = isCardAdmin(req) ? "admin" : (await isCardManager(req, c.student_id)) ? "manager" : "teacher";
      const d = decideCardAccess("print", audience, c, release.settings);
      if (!d.allowed) {
        if (d.code === "PRINT_HELD") skipped.print_held += 1;
        else skipped.not_released += 1;
        continue;
      }
      if (release.settings.complete_marks_only && !isFrozen(c.status) && !includeIncomplete) {
        const g = await computeCardGrades(c, gradingOf(scheme));
        computed.set(c.id!, g);
        if (!countsInClass(release.settings, g)) {
          skipped.incomplete += 1;
          continue;
        }
      }
      cards.push(c);
    }
    if (!cards.length) {
      const why = skipped.print_held
        ? `${skipped.print_held === 1 ? "This card is" : `All ${skipped.print_held} cards are`} on a print hold.`
        : skipped.incomplete
          ? "Every card here still has marks missing, and this class prints complete cards only."
          : "These published cards are not open to teachers for this class.";
      return res.status(409).json({ success: false, code: "NOTHING_TO_PRINT", message: `Nothing to print. ${why}`, data: { skipped } });
    }
    const live = cards.filter((c) => !isFrozen(c.status));
    const docsLive = live.length ? await buildCardDocuments(req, live, { directory, cohort: cohort.length ? cohort : cards, computed }) : new Map<number, ReportCardDocument>();
    const docs: ReportCardDocument[] = [];
    for (const c of cards) {
      const d = isFrozen(c.status) ? await frozenDocument(req, c) : docsLive.get(c.id!);
      if (d) docs.push(d);
    }
    const className = group?.name ?? cards.find((c) => c.class_name)?.class_name ?? `Class #${classGroupId}`;
    const pdf = await renderClassReportCardsPdf(docs, { class_name: className, term, academic_year: year }, { verificationBaseUrl: verificationBase(), letterhead: await loadLetterhead(req, { header: false }) });
    const safe = (v: string) => v.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "class";
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="ReportCards-${safe(className)}-${safe(term)}-${safe(year)}.pdf"`,
      "Content-Length": pdf.length,
      "Cache-Control": "no-store",
      // What was left out and why (the client says so next to the preview).
      "X-Card-Count": String(docs.length),
      "X-Cards-Print-Held": String(skipped.print_held),
      "X-Cards-Incomplete": String(skipped.incomplete),
      "X-Cards-Not-Released": String(skipped.not_released),
    });
    res.status(200).send(pdf);
  } catch (error) {
    sendControllerError(res, error, "getClassPdf");
  }
};

/**
 * POST /report-cycles/remind-marks: nudge the teachers whose subjects still
 * hold the class back (marks missing, nothing mapped, or not submitted). One
 * bell notice per teacher per school day, naming their own subjects; sending
 * it again the same day updates that notice instead of adding another.
 */
export const remindMarks = async (req: Request, res: Response) => {
  try {
    const body = req.body as RemindMarksPayload;
    const directory = await directoryFor(req, body.term, body.academic_year);
    const group = directory.class_groups.find((g) => g.id === body.class_group_id);
    const roster = directory.rosters.get(body.class_group_id) ?? [];
    const visible = roster.length
      ? await filterCardStudents(req, roster, ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"], { minDepth: "detail" })
      : [];
    if (!visible.length) return res.status(404).json({ success: false, message: "No report cards for this class and term yet. Open the class to create them." });
    const cards = await ReportCard.findAll({ where: { student_id: { [Op.in]: visible }, term: body.term, academic_year: body.academic_year } });
    if (!cards.length) return res.status(404).json({ success: false, message: "No report cards for this class and term yet. Open the class to create them." });
    const cycle = await findOrCreateCycle(body.class_group_id, body.term, body.academic_year, group?.name ?? null);
    const scheme = await getReportCardScheme();
    const missing = new Map<number, number>();
    const mapped = new Set<number>();
    for (const c of cards) {
      const g = await computeCardGrades(c, gradingOf(scheme));
      g.mappedSubjects.forEach((id) => mapped.add(id));
      for (const [sid, n] of g.missingBySubject) missing.set(sid, (missing.get(sid) ?? 0) + n);
    }
    const submitted = new Set(
      (await ReportCycleSubjectSignoff.findAll({ where: { cycle_id: cycle.id, status: "submitted" } })).map((s) => s.subject_id),
    );
    const wanted = body.subject_ids?.length ? new Set(body.subject_ids) : null;
    const subjectIds = [...new Set<number>([...(directory.class_group_subjects.get(body.class_group_id) ?? []), ...mapped])].filter(
      (sid) => !submitted.has(sid) && (!wanted || wanted.has(sid)),
    );
    const info = await resolveSubjectInfo(req, subjectIds);
    // Teacher (MIS id) -> what they still owe in this class.
    const owed = new Map<number, Array<{ name: string; missing: number; unmapped: boolean }>>();
    for (const sid of subjectIds) {
      const row = { name: info[sid]?.name ?? `Subject #${sid}`, missing: missing.get(sid) ?? 0, unmapped: !mapped.has(sid) };
      for (const t of directory.class_subject_teachers.get(`${body.class_group_id}:${sid}`) ?? []) {
        if (!owed.has(t.mis_user_id)) owed.set(t.mis_user_id, []);
        owed.get(t.mis_user_id)!.push(row);
      }
    }
    const local = await localIdsForMis([...owed.keys()]);
    const cls = group?.name ?? cards.find((c) => c.class_name)?.class_name ?? `Class #${body.class_group_id}`;
    const link = `/report-cards/${body.class_group_id}?term=${encodeURIComponent(body.term)}&year=${encodeURIComponent(body.academic_year)}`;
    const sender = [(req as any).user?.first_name, (req as any).user?.last_name].filter(Boolean).join(" ").trim();
    let teachers = 0;
    for (const [misId, rows] of owed) {
      const userId = local.get(misId);
      if (!userId) continue;
      const marks = rows.reduce((a, r) => a + r.missing, 0);
      const parts = rows.map((r) => (r.unmapped ? `${r.name} (assessments not mapped)` : r.missing ? `${r.name} (${r.missing} missing)` : `${r.name} (ready to submit)`));
      const sent = await notify([userId], {
        kind: "marks_reminder",
        scope: `cycle:${cycle.id}`,
        title: `${cls}: your marks are needed for the report cards`,
        message: `${marks ? `${marks} mark${marks === 1 ? "" : "s"} still to enter. ` : ""}${parts.join(", ")}.${sender ? ` Asked by ${sender}.` : ""}`,
        link,
        severity: "warning",
        data: { cycle_id: cycle.id, missing: marks, subjects: rows.length },
      });
      if (sent) teachers += 1;
    }
    const unreachable = owed.size - teachers;
    res.json({
      success: true,
      message: teachers
        ? `Reminder sent to ${teachers} teacher${teachers === 1 ? "" : "s"}.${unreachable > 0 ? ` ${unreachable} could not be reached (no Task Mentor account yet).` : ""}`
        : owed.size
          ? "No reminder was sent: these teachers have no Task Mentor account yet."
          : "No reminder was sent: no teacher is assigned to the open subjects in MIS.",
      data: { teachers, unreachable: Math.max(0, unreachable), subjects: subjectIds.length },
    });
  } catch (error) {
    sendControllerError(res, error, "remindMarks");
  }
};
