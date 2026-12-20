import type { Request, Response } from "express";
import { Op } from "sequelize";
import { ReportCard } from "../models/ReportCard.model";
import { ReportCardControlEvent, ReportCardScopeSetting } from "../models/ReportCardWorkflow.model";
import { loadSchoolDirectory, type SchoolDirectory } from "../services/schoolDirectory";
import { resolveAcademicYearId } from "../utils/misUtils";
import { cardStudentTarget, denyResponse, filterCardStudents, scopedAllow, userPermissions } from "../utils/reportCardAccess";
import { sendControllerError } from "../utils/controllerErrors";
import {
  RELEASE_FIELDS,
  getReportCardScheme,
  setReportCardScheme,
  setSchemeMapEntry,
  type ReleaseField,
  type ReleaseSettings,
} from "../services/tenantSettings";
import { recordControlEvents, resolveRelease, scopeValuesOf, type ScopeValues } from "../services/reportCardRelease";
import { listSubjectInfo, forgetSubjectInfo } from "../services/reportCardDocument";
import { saveModuleWeight } from "../services/schoolProfile";
import type { HoldsPayload, ReleaseSettingsPayload, StudentsOffPayload } from "../validations/reportCardRelease.validation";
import { setStudentsForTerm, studentsOffFor } from "../services/reportCardStudentsOff";
import { periodReleaseFor, setPeriodRelease } from "../services/reportCardPeriodRelease";
import { clearInstructorOverviewCache, clearMarksAttentionCache } from "./instructorOverview.controller";
import { clearReportAnalyticsCache } from "./reportAnalytics.controller";
import { clearAdminReportsCache } from "./adminReports.controller";
import { clearEmptyAssessmentsCount } from "../services/emptyAssessments";

/**
 * Report card controls (REPORT_CARD_CONTROLS_PLAN.md):
 *
 *   GET  /api/report-cycles/release-settings     the school's default and every grade's / class's own settings
 *   PUT  /api/report-cycles/release-settings     set (or reset to inherited) the settings of a scope
 *   GET  /api/report-cycles/access               a class's students with their holds
 *   GET  /api/report-cycles/control-events       who changed what, when and why
 *   PUT  /api/report-cards/holds                 view / download / print / approval holds over cards
 *   PUT  /api/report-cards/students-off          who gets no report card this term (services/reportCardStudentsOff.ts)
 *   GET  /api/report-cards/subject-weights       a class's subjects with their weights (the sample card)
 *
 * The rules themselves live in services/reportCardRelease.ts.
 */

const perms = (req: Request) => userPermissions(req);
const legacyCan = (req: Request, caps: string[]) => caps.some((c) => perms(req).has(c));
const v2Enforced = () => (process.env.ACCESS_V2_MODE ?? "off").toLowerCase() === "enforce";

/** Who sets what: counting rules belong to approvers too; who sees a card belongs to publishers. */
const FIELD_CAPS: Record<ReleaseField, string[]> = {
  complete_marks_only: ["REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"],
  audience_student: ["REPORT_CARDS_PUBLISH"],
  audience_parent: ["REPORT_CARDS_PUBLISH"],
  audience_teacher: ["REPORT_CARDS_PUBLISH"],
  student_download: ["REPORT_CARDS_PUBLISH"],
};
const AUDIENCE_FIELDS: ReleaseField[] = ["audience_student", "audience_parent", "audience_teacher"];

async function directoryFor(req: Request): Promise<SchoolDirectory> {
  const yearId = await resolveAcademicYearId(req);
  return loadSchoolDirectory(req, yearId ?? null);
}

const mayManage = (req: Request, caps: string[]) => scopedAllow(req, { caps, target: {}, legacy: legacyCan(req, caps) });

const period = (req: Request) => ({
  term: String(req.query.term ?? "").trim(),
  year: String(req.query.academic_year ?? "").trim(),
});

// ─── GET /api/report-cycles/release-settings ─────────────────────────────────

/**
 * The whole picture for the settings page: the school's default, then every
 * grade with its classes, each with its own values (null = inherited), what
 * applies and where it comes from, and how many cards are published or held.
 */
export const getReleaseSettings = async (req: Request, res: Response) => {
  try {
    const { term, year } = period(req);
    if (!term || !year) return res.status(400).json({ success: false, message: "term and academic_year are required" });
    const [directory, scheme] = await Promise.all([directoryFor(req), getReportCardScheme()]);
    const allStudents = [...new Set([...directory.rosters.values()].flat())];
    const visible = new Set(
      await filterCardStudents(req, allStudents, ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT"], { minDepth: "summary" }),
    );
    const noCard = await studentsOffFor(term, year);
    const periodOwn = await periodReleaseFor(term, year);
    const [rows, cards] = await Promise.all([
      ReportCardScopeSetting.findAll({ where: { term, academic_year: year } }),
      ReportCard.findAll({
        where: { term, academic_year: year, student_id: { [Op.in]: allStudents.length ? allStudents : [-1] } },
        attributes: ["id", "student_id", "status", "view_hold", "download_hold", "print_hold", "approval_hold"],
      }),
    ]);
    const rowOf = (scope: string, id: number | null | undefined) => (id == null ? null : (rows.find((r) => r.scope === scope && r.scope_id === id) ?? null));
    const cardBy = new Map(cards.map((c) => [c.student_id, c]));

    const classes = directory.class_groups
      .map((g) => {
        const roster = (directory.rosters.get(g.id) ?? []).filter((id) => visible.has(id));
        const counts = { students: roster.length, cards: 0, published: 0, approved: 0, view_held: 0, download_held: 0, print_held: 0, left_out: 0, no_card: 0 };
        for (const sid of roster) {
          if (noCard.has(sid)) counts.no_card += 1;
          const c = cardBy.get(sid);
          if (!c) continue;
          counts.cards += 1;
          if (c.status === "published") counts.published += 1;
          if (c.status === "approved") counts.approved += 1;
          if (c.view_hold) counts.view_held += 1;
          if (c.download_hold) counts.download_held += 1;
          if (c.print_hold) counts.print_held += 1;
          if (c.approval_hold) counts.left_out += 1;
        }
        const own = scopeValuesOf(rowOf("class_group", g.id));
        const gradeOwn = scopeValuesOf(rowOf("grade", g.grade_id ?? null));
        const r = resolveRelease(scheme.release, gradeOwn, own, periodOwn);
        return {
          class_group_id: g.id,
          name: g.name,
          grade_id: g.grade_id ?? null,
          grade_name: g.grade_name,
          program_name: g.program_name,
          own,
          effective: r.settings,
          sources: r.sources,
          counts,
        };
      })
      .filter((c) => c.counts.students > 0)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const gradeIds = [...new Set(classes.map((c) => c.grade_id).filter((x): x is number => x != null))];
    const grades = gradeIds
      .map((gid) => {
        const mine = classes.filter((c) => c.grade_id === gid);
        const own = scopeValuesOf(rowOf("grade", gid));
        const r = resolveRelease(scheme.release, own, null, periodOwn);
        return {
          grade_id: gid,
          name: mine[0]?.grade_name ?? `Grade ${gid}`,
          own,
          effective: r.settings,
          sources: r.sources,
          class_group_ids: mine.map((c) => c.class_group_id),
          published: mine.reduce((a, c) => a + c.counts.published, 0),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const can = Object.fromEntries(
      await Promise.all(RELEASE_FIELDS.map(async (f) => [f, v2Enforced() ? await mayManage(req, FIELD_CAPS[f]) : legacyCan(req, FIELD_CAPS[f])] as const)),
    ) as Record<ReleaseField, boolean>;

    res.status(200).json({
      success: true,
      data: {
        term,
        academic_year: year,
        fields: RELEASE_FIELDS,
        school: scheme.release,
        // The whole school for this year, and for this term (each inherits from the one before).
        period: (() => {
          const y = resolveRelease(scheme.release, null, null, { year: periodOwn.year });
          const t = resolveRelease(scheme.release, null, null, periodOwn);
          return {
            year: { own: periodOwn.year, effective: y.settings, sources: y.sources },
            term: { own: periodOwn.term, effective: t.settings, sources: t.sources },
          };
        })(),
        grades,
        classes,
        can,
        can_hold: v2Enforced() ? await mayManage(req, ["REPORT_CARDS_PUBLISH"]) : legacyCan(req, ["REPORT_CARDS_PUBLISH"]),
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getReleaseSettings");
  }
};

// ─── PUT /api/report-cycles/release-settings ─────────────────────────────────

export const putReleaseSettings = async (req: Request, res: Response) => {
  try {
    const body = req.body as ReleaseSettingsPayload;
    const fields = Object.keys(body.settings) as ReleaseField[];
    for (const f of fields) {
      if (!(await mayManage(req, FIELD_CAPS[f]))) {
        return denyResponse(req, res, AUDIENCE_FIELDS.includes(f) || f === "student_download" ? "Only people who publish report cards can change who sees them" : "Not authorized to change this report card setting");
      }
    }
    const actorId = (req as any).user?.id ?? null;

    // The school's default: plain on / off, kept in the scheme.
    if (body.scope === "school") {
      const patch: Partial<ReleaseSettings> = {};
      for (const f of fields) {
        const v = body.settings[f];
        if (typeof v !== "boolean") return res.status(400).json({ success: false, code: "SCHOOL_NEEDS_VALUE", message: "The school's default is either on or off: it has nothing to inherit from." });
        patch[f] = v;
      }
      const before = (await getReportCardScheme()).release;
      const scheme = await setReportCardScheme({ release: patch }, actorId);
      await recordControlEvents(
        req,
        fields.map((f) => ({ scope: "school" as const, term: body.term, academic_year: body.academic_year, field: f, old_value: before[f], new_value: scheme.release[f], reason: body.reason })),
      );
      return res.status(200).json({ success: true, message: "School default saved", data: { scope: "school", effective: scheme.release } });
    }

    // The whole school, for this year or this term only (null = follow the level above).
    if (body.scope === "year" || body.scope === "term") {
      const patch: Record<string, boolean | null> = {};
      for (const f of fields) patch[f] = body.settings[f] ?? null;
      const { before, after } = await setPeriodRelease(body.scope, body.term, body.academic_year, patch, actorId);
      await recordControlEvents(
        req,
        fields.map((f) => ({
          scope: body.scope as "year" | "term",
          term: body.term,
          academic_year: body.academic_year,
          field: f,
          old_value: before[f] ?? "inherited",
          new_value: after[f] ?? "inherited",
          reason: body.reason,
        })),
      );
      const school = (await getReportCardScheme()).release;
      const own = await periodReleaseFor(body.term, body.academic_year);
      const r = body.scope === "year" ? resolveRelease(school, null, null, { year: own.year }) : resolveRelease(school, null, null, own);
      return res.status(200).json({ success: true, message: "Settings saved", data: { scope: body.scope, own: own[body.scope], effective: r.settings, sources: r.sources } });
    }

    // A grade or a class of this school, for this term.
    const directory = await directoryFor(req);
    const scopeId = body.scope_id as number;
    const classIds =
      body.scope === "class_group"
        ? directory.class_groups.filter((g) => g.id === scopeId).map((g) => g.id)
        : directory.class_groups.filter((g) => g.grade_id === scopeId).map((g) => g.id);
    if (!classIds.length) {
      return res.status(404).json({ success: false, code: "UNKNOWN_SCOPE", message: body.scope === "grade" ? "This grade has no class in your school's list." : "This class is not in your school's list." });
    }

    // Who sees a card can only be chosen once there is a published card to see.
    const turningAudience = fields.filter((f) => (AUDIENCE_FIELDS.includes(f) || f === "student_download") && typeof body.settings[f] === "boolean");
    if (turningAudience.length) {
      const students = [...new Set(classIds.flatMap((id) => directory.rosters.get(id) ?? []))];
      const published = students.length
        ? await ReportCard.count({ where: { term: body.term, academic_year: body.academic_year, status: "published", student_id: { [Op.in]: students } } })
        : 0;
      if (published === 0) {
        return res.status(409).json({
          success: false,
          code: "NOTHING_PUBLISHED",
          message: `No report card of this ${body.scope === "grade" ? "grade" : "class"} is published yet. Approve and publish the cards first; then choose who sees them.`,
        });
      }
    }

    const where = { scope: body.scope, scope_id: scopeId, term: body.term, academic_year: body.academic_year };
    const [row] = await ReportCardScopeSetting.findOrCreate({ where, defaults: where as any });
    const before = scopeValuesOf(row);
    const patch: Record<string, boolean | null | number> = { updated_by: actorId };
    for (const f of fields) patch[f] = body.settings[f] ?? null;
    await row.update(patch);
    // Cards of these classes resolve their grade without asking MIS again.
    if (body.scope === "grade") {
      await ReportCard.update({ grade_id: scopeId }, { where: { class_group_id: { [Op.in]: classIds }, term: body.term, academic_year: body.academic_year } });
    }
    await recordControlEvents(
      req,
      fields.map((f) => ({
        scope: body.scope as "grade" | "class_group",
        scope_id: scopeId,
        class_group_id: body.scope === "class_group" ? scopeId : null,
        term: body.term,
        academic_year: body.academic_year,
        field: f,
        old_value: before[f] ?? "inherited",
        new_value: body.settings[f] ?? "inherited",
        reason: body.reason,
      })),
    );

    const scheme = await getReportCardScheme();
    const own = scopeValuesOf(row);
    let gradeOwn: ScopeValues | null = null;
    if (body.scope === "class_group") {
      const gradeId = directory.class_groups.find((g) => g.id === scopeId)?.grade_id ?? null;
      const gradeRow = gradeId != null ? await ReportCardScopeSetting.findOne({ where: { scope: "grade", scope_id: gradeId, term: body.term, academic_year: body.academic_year } }) : null;
      gradeOwn = scopeValuesOf(gradeRow);
    }
    const periodOwn = await periodReleaseFor(body.term, body.academic_year);
    const r = body.scope === "grade" ? resolveRelease(scheme.release, own, null, periodOwn) : resolveRelease(scheme.release, gradeOwn, own, periodOwn);
    res.status(200).json({ success: true, message: "Settings saved", data: { scope: body.scope, scope_id: scopeId, own, effective: r.settings, sources: r.sources } });
  } catch (error: any) {
    if (error instanceof Error && !(error as any).name?.startsWith?.("Sequelize") && !(error as any).status) {
      return res.status(400).json({ success: false, message: error.message });
    }
    sendControllerError(res, error, "putReleaseSettings");
  }
};

// ─── GET /api/report-cycles/access ───────────────────────────────────────────

/** One class's students with their card status and holds (the settings page's student grid). */
export const getClassAccess = async (req: Request, res: Response) => {
  try {
    const classGroupId = Number(req.query.class_group_id);
    const { term, year } = period(req);
    if (!Number.isInteger(classGroupId) || classGroupId <= 0 || !term || !year) {
      return res.status(400).json({ success: false, message: "class_group_id, term and academic_year are required" });
    }
    const directory = await directoryFor(req);
    const group = directory.class_groups.find((g) => g.id === classGroupId);
    if (!group) return res.status(404).json({ success: false, code: "UNKNOWN_SCOPE", message: "This class is not in your school's list." });
    const roster = directory.rosters.get(classGroupId) ?? [];
    const visible = new Set(
      await filterCardStudents(req, roster, ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT"], { minDepth: "detail" }),
    );
    const ids = roster.filter((id) => visible.has(id));
    const cards = ids.length ? await ReportCard.findAll({ where: { student_id: { [Op.in]: ids }, term, academic_year: year } }) : [];
    const cardBy = new Map(cards.map((c) => [c.student_id, c]));
    const info = new Map(directory.students.map((s) => [s.mis_user_id, s]));
    const noCard = await studentsOffFor(term, year);
    const students = ids
      .map((sid) => {
        const c = cardBy.get(sid);
        const s = info.get(sid);
        return {
          student_id: sid,
          name: s?.name ?? `Student #${sid}`,
          registration_number: s?.registration_number ?? null,
          /** false = no report card for this student this term: in no list, count or class figure. */
          on_card: !noCard.has(sid),
          card: c
            ? {
                id: c.id!,
                status: c.status,
                version: c.version,
                published_at: c.published_at,
                holds: {
                  view: !!c.view_hold,
                  download: !!c.download_hold,
                  print: !!c.print_hold,
                  approval: !!c.approval_hold,
                  reason: c.hold_reason ?? null,
                  approval_reason: c.approval_hold_reason ?? null,
                  at: c.hold_at ?? null,
                },
              }
            : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    res.status(200).json({
      success: true,
      data: {
        class_group: { id: classGroupId, name: group.name, grade_id: group.grade_id ?? null, grade_name: group.grade_name },
        term,
        academic_year: year,
        students,
        no_card: students.filter((s) => !s.on_card).length,
        can_hold: v2Enforced() ? await mayManage(req, ["REPORT_CARDS_PUBLISH"]) : legacyCan(req, ["REPORT_CARDS_PUBLISH"]),
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getClassAccess");
  }
};

// ─── PUT /api/report-cards/holds ─────────────────────────────────────────────

const HOLD_COLUMN = { view: "view_hold", download: "download_hold", print: "print_hold", approval: "approval_hold" } as const;
type HoldKind = keyof typeof HOLD_COLUMN;
const ACCESS_HOLD_CAPS = ["REPORT_CARDS_PUBLISH"];
const APPROVAL_HOLD_CAPS = ["REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"];

export interface HoldResult {
  report_card_id: number;
  student_id: number | null;
  ok: boolean;
  code?: string;
  message?: string;
  holds?: { view: boolean; download: boolean; print: boolean; approval: boolean; reason: string | null; approval_reason: string | null };
}

/**
 * Put cards on hold, or lift the hold: view / download (the student and
 * parents), print (everyone), approval (left out of review, approve and
 * publish rounds). Each card gets its own result.
 */
export const putHolds = async (req: Request, res: Response) => {
  try {
    const { card_ids, holds, reason } = req.body as HoldsPayload;
    const kinds = (Object.keys(holds) as HoldKind[]).filter((k) => typeof holds[k] === "boolean");
    const ids = [...new Set(card_ids)];
    const cards = await ReportCard.findAll({ where: { id: { [Op.in]: ids } } });
    const byId = new Map(cards.map((c) => [c.id!, c]));
    const actorId = (req as any).user?.id ?? null;
    const results: HoldResult[] = [];
    const events: Parameters<typeof recordControlEvents>[1] = [];
    const wantsAccess = kinds.some((k) => k !== "approval");
    const wantsApproval = kinds.includes("approval");

    for (const id of ids) {
      const card = byId.get(id);
      if (!card) {
        results.push({ report_card_id: id, student_id: null, ok: false, code: "NOT_FOUND", message: "Report card not found" });
        continue;
      }
      const target = () => cardStudentTarget(req, card.student_id);
      const okAccess = !wantsAccess || (await scopedAllow(req, { caps: ACCESS_HOLD_CAPS, target, legacy: legacyCan(req, ACCESS_HOLD_CAPS) }));
      const okApproval = !wantsApproval || (await scopedAllow(req, { caps: APPROVAL_HOLD_CAPS, target, legacy: legacyCan(req, APPROVAL_HOLD_CAPS) }));
      if (!okAccess || !okApproval) {
        results.push({
          report_card_id: id,
          student_id: card.student_id,
          ok: false,
          code: "FORBIDDEN",
          message: !okAccess ? "Only people who publish report cards can hold or release a student's card" : "You can't leave this student out of a round",
        });
        continue;
      }
      const patch: Record<string, unknown> = {};
      for (const k of kinds) {
        const col = HOLD_COLUMN[k];
        const next = holds[k] as boolean;
        if (!!card[col] === next) continue;
        patch[col] = next;
        events.push({
          report_card_id: card.id!,
          student_id: card.student_id,
          scope: "card",
          class_group_id: card.class_group_id ?? null,
          term: card.term,
          academic_year: card.academic_year,
          field: col,
          old_value: !!card[col],
          new_value: next,
          reason,
        });
      }
      if (Object.keys(patch).length) {
        const after = { view: !!card.view_hold, download: !!card.download_hold, print: !!card.print_hold, approval: !!card.approval_hold, ...Object.fromEntries(kinds.map((k) => [k, holds[k] as boolean])) };
        // The reason stays while a hold of its kind is on, and goes when the last one is lifted.
        if (wantsApproval) patch.approval_hold_reason = after.approval ? (reason?.trim() || card.approval_hold_reason || null) : null;
        if (wantsAccess) patch.hold_reason = after.view || after.download || after.print ? (reason?.trim() || card.hold_reason || null) : null;
        patch.hold_by = actorId;
        patch.hold_at = new Date();
        await card.update(patch);
      }
      results.push({
        report_card_id: card.id!,
        student_id: card.student_id,
        ok: true,
        holds: {
          view: !!card.view_hold,
          download: !!card.download_hold,
          print: !!card.print_hold,
          approval: !!card.approval_hold,
          reason: card.hold_reason ?? null,
          approval_reason: card.approval_hold_reason ?? null,
        },
      });
    }
    await recordControlEvents(req, events);
    const ok = results.filter((r) => r.ok).length;
    res.status(ok > 0 ? 200 : 409).json({
      success: ok > 0,
      message: ok === results.length ? `${ok} report card${ok === 1 ? "" : "s"} updated` : `${ok} of ${results.length} report cards updated`,
      data: { ok, failed: results.length - ok, changed: events.length, results },
    });
  } catch (error) {
    sendControllerError(res, error, "putHolds");
  }
};

// ─── GET /api/report-cycles/control-events ───────────────────────────────────

export const getControlEvents = async (req: Request, res: Response) => {
  try {
    const { term, year } = period(req);
    if (!term || !year) return res.status(400).json({ success: false, message: "term and academic_year are required" });
    const classGroupId = Number(req.query.class_group_id);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const where: Record<string, unknown> = { term, academic_year: year };
    if (Number.isInteger(classGroupId) && classGroupId > 0) {
      // A class's history also has what its grade and the school changed: those settings reach it too.
      const group = (await directoryFor(req).catch(() => null))?.class_groups.find((g) => g.id === classGroupId);
      (where as any)[Op.or] = [
        { class_group_id: classGroupId },
        { scope: { [Op.in]: ["school", "year", "term"] } },
        ...(group?.grade_id != null ? [{ scope: "grade", scope_id: group.grade_id }] : []),
      ];
    }
    const rows = await ReportCardControlEvent.findAll({ where, order: [["created_at", "DESC"], ["id", "DESC"]], limit });
    // Per-student lines only for students the caller can see.
    const studentIds = [...new Set(rows.map((r) => r.student_id).filter((x): x is number => x != null))];
    const visible = new Set(
      studentIds.length
        ? await filterCardStudents(req, studentIds, ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"], { minDepth: "detail" })
        : [],
    );
    const directory = studentIds.length ? await directoryFor(req).catch(() => null) : null;
    const nameOf = new Map((directory?.students ?? []).map((s) => [s.mis_user_id, s.name]));
    res.status(200).json({
      success: true,
      data: {
        events: rows
          .filter((r) => r.student_id == null || visible.has(r.student_id))
          .map((r) => ({
            id: r.id,
            scope: r.scope,
            scope_id: r.scope_id,
            class_group_id: r.class_group_id,
            report_card_id: r.report_card_id,
            student_id: r.student_id,
            student_name: r.student_id != null ? (nameOf.get(r.student_id) ?? `Student #${r.student_id}`) : null,
            field: r.field,
            old_value: r.old_value,
            new_value: r.new_value,
            reason: r.reason,
            actor_name: r.actor_name,
            at: (r as any).created_at ?? (r as any).createdAt,
          })),
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getControlEvents");
  }
};

// ─── Subject weights on the sample card ──────────────────────────────────────

/**
 * GET /api/report-cards/subject-weights[?class_group_id=]: the subjects the
 * sample card lists (a class's own, else every subject), each with the weight
 * the school's card uses and where that weight comes from.
 */
export const getSubjectWeights = async (req: Request, res: Response) => {
  try {
    const classGroupId = Number(req.query.class_group_id);
    const [modules, scheme] = await Promise.all([listSubjectInfo(req), getReportCardScheme()]);
    let wanted: Set<number> | null = null;
    let className: string | null = null;
    if (Number.isInteger(classGroupId) && classGroupId > 0) {
      const directory = await directoryFor(req);
      const group = directory.class_groups.find((g) => g.id === classGroupId);
      if (!group) return res.status(404).json({ success: false, code: "UNKNOWN_SCOPE", message: "This class is not in your school's list." });
      wanted = new Set(directory.class_group_subjects.get(classGroupId) ?? []);
      className = group.name;
    }
    const tvet = scheme.builder === "tvet";
    const subjects = modules
      .filter((m) => !wanted || wanted.has(m.id))
      .map((m) => {
        const override = scheme.tvet.module_weights[String(m.id)] ?? null;
        const mis = m.learning_hours ?? null;
        const own = scheme.subject_weights[String(m.id)] ?? null;
        const weight = tvet ? (override ?? mis ?? scheme.tvet.default_module_weight) : (own ?? 1);
        const source: "school" | "mis" | "default" = tvet ? (override != null ? "school" : mis != null ? "mis" : "default") : own != null ? "school" : "default";
        return { subject_id: m.id, name: m.name, code: m.code, category: m.category, weight, source, mis_weight: tvet ? mis : null, override: tvet ? override : own };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    res.status(200).json({
      success: true,
      data: {
        builder: scheme.builder,
        class_group_id: wanted ? classGroupId : null,
        class_name: className,
        default_weight: tvet ? scheme.tvet.default_module_weight : 1,
        /** TVET weights are whole numbers kept in MIS; Normal weights allow two decimals. */
        limits: tvet ? { min: 1, max: 1000, step: 1 } : { min: 0.01, max: 1000, step: 0.5 },
        subjects,
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getSubjectWeights");
  }
};

/**
 * PUT /api/report-cards/templates/modules/:id/weight-override { weight | null }:
 * one module's own Task Mentor weight (TVET), without resending the whole map.
 * null removes it, so the MIS weight (or the default) applies again.
 */
export const putModuleWeightOverride = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Unknown module." });
    const { weight } = req.body as { weight: number | null };
    const scheme = await setSchemeMapEntry("tvet.module_weights", id, weight == null ? null : Math.round(weight * 100) / 100, (req as any).user?.id ?? null);
    res.status(200).json({ success: true, data: { id, override: scheme.tvet.module_weights[String(id)] ?? null } });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ success: false, message: error.message });
    sendControllerError(res, error, "putModuleWeightOverride");
  }
};

/**
 * PUT /api/report-cards/subject-weights/:id/module { weight | null } (TVET):
 * the module's weight in MIS, and any Task Mentor override of it removed so
 * the new value is the one the card uses. One call for the sample card's cell.
 */
export const putSampleModuleWeight = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Unknown module." });
    const { weight } = req.body as { weight: number | null };
    await saveModuleWeight(req, id, weight);
    forgetSubjectInfo();
    const before = (await getReportCardScheme()).tvet.module_weights[String(id)] ?? null;
    if (before != null) await setSchemeMapEntry("tvet.module_weights", id, null, (req as any).user?.id ?? null);
    const scheme = await getReportCardScheme();
    res.status(200).json({
      success: true,
      data: { id, weight: weight ?? scheme.tvet.default_module_weight, source: weight != null ? "mis" : "default", override_removed: before },
    });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ success: false, message: error.message });
    sendControllerError(res, error, "putSampleModuleWeight");
  }
};

// ─── PUT /api/report-cards/students-off ──────────────────────────────────────

/**
 * Switch students off (or back on) the term's report cards. A student who is
 * off is in nothing built for the term: class lists, missing marks, the
 * dashboards, class figures; and no card is issued for them. Marks stay saved.
 */
export const putStudentsOff = async (req: Request, res: Response) => {
  try {
    const body = req.body as StudentsOffPayload;
    const directory = await directoryFor(req);
    const group = directory.class_groups.find((g) => g.id === body.class_group_id);
    if (!group) return res.status(404).json({ success: false, code: "UNKNOWN_SCOPE", message: "This class is not in your school's list." });
    const roster = new Set(directory.rosters.get(body.class_group_id) ?? []);
    const wanted = [...new Set(body.student_ids)];
    const allowed: number[] = [];
    const refused: Array<{ student_id: number; code: string; message: string }> = [];
    for (const sid of wanted) {
      if (!roster.has(sid)) {
        refused.push({ student_id: sid, code: "NOT_IN_CLASS", message: "This student is not in this class." });
        continue;
      }
      const ok = await scopedAllow(req, { caps: ACCESS_HOLD_CAPS, target: () => cardStudentTarget(req, sid), legacy: legacyCan(req, ACCESS_HOLD_CAPS) });
      if (!ok) {
        refused.push({ student_id: sid, code: "FORBIDDEN", message: "Only people who publish report cards can choose who gets one" });
        continue;
      }
      allowed.push(sid);
    }
    // A published card is taken back first: a family may already hold it.
    if (!body.on_card && allowed.length) {
      const published = await ReportCard.findAll({
        where: { student_id: { [Op.in]: allowed }, term: body.term, academic_year: body.academic_year, status: "published" },
        attributes: ["student_id"],
      });
      for (const c of published) {
        allowed.splice(allowed.indexOf(c.student_id), 1);
        refused.push({ student_id: c.student_id, code: "PUBLISHED", message: "This student's report card is published. Unpublish it first." });
      }
    }
    const actorId = (req as any).user?.id ?? null;
    const { changed, off } = allowed.length ? await setStudentsForTerm(allowed, body.term, body.academic_year, body.on_card, actorId) : { changed: [] as number[], off: [...(await studentsOffFor(body.term, body.academic_year))] };
    if (changed.length) {
      await recordControlEvents(
        req,
        changed.map((sid) => ({
          student_id: sid,
          scope: "card" as const,
          class_group_id: body.class_group_id,
          term: body.term,
          academic_year: body.academic_year,
          field: "on_card",
          old_value: !body.on_card,
          new_value: body.on_card,
          reason: body.reason,
        })),
      );
      // Every list and count of the term changes with it.
      clearInstructorOverviewCache();
      clearMarksAttentionCache();
      clearReportAnalyticsCache();
      clearAdminReportsCache();
      clearEmptyAssessmentsCount();
    }
    const offSet = new Set(off);
    const n = changed.length;
    const message = !n
      ? (refused[0]?.message ?? "Nothing to change")
      : body.on_card
        ? `${n} student${n === 1 ? "" : "s"} back on this term's report cards`
        : `${n} student${n === 1 ? "" : "s"} left off this term's report cards`;
    res.status(n || !refused.length ? 200 : refused.every((r) => r.code === "FORBIDDEN") ? 403 : 409).json({
      success: n > 0 || !refused.length,
      message,
      code: n ? undefined : refused[0]?.code,
      data: {
        changed,
        refused,
        students: wanted.filter((sid) => roster.has(sid)).map((sid) => ({ student_id: sid, on_card: !offSet.has(sid) })),
      },
    });
  } catch (error) {
    sendControllerError(res, error, "putStudentsOff");
  }
};
