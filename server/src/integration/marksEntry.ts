import { NextFunction, Request, Response, Router } from "express";
import { Op } from "sequelize";
import { ManualAssessment } from "../models/ManualAssessment.model";
import { ManualAssessmentScore } from "../models/ManualAssessmentScore.model";
import { SubjectAssessmentMapping } from "../models/SubjectAssessmentMapping.model";
import { authorizePermission } from "../middleware/auth";
import { validate } from "../middleware/validation.middleware";
import { createManualAssessmentSchema, upsertScoresSchema } from "../validations/manualAssessment.validation";
import { createManualAssessment, upsertScores } from "../controllers/manualAssessment.controller";
import { guard, withStudents } from "../services/approvalLock";
import { computeOverview, fetchAssignedSubjects, marksAttentionFor } from "../controllers/instructorOverview.controller";
import { loadTermAssessments, type MarksCoverage } from "../services/marksAttention";
import { effectiveCategory, builderStructure } from "../services/reportCardBuilders";
import { getReportCardScheme } from "../services/tenantSettings";
import { fetchEnrolledStudents, getCurrentTermId, getMisToken, resolveSelectedAcademicPeriodNames } from "../utils/misUtils";
import { tk } from "../tenancy/keys";
import { buildCompletion } from "../services/marksCompletion";

/**
 * /api/integration/marks/* -- record marks from the MIS ("Record marks"
 * shortcut and the "Marks this term" summary), relayed by the MIS backend with
 * the person's own MIS token (misBearerAuth, mounted by routes/integration.ts).
 *
 * The same rules as the Grades page, because the same code runs: the
 * MANUAL_ASSESSMENTS_* permissions, createManualAssessment (which maps an
 * end-of-term exam to CA/EOT), upsertScores, and the approval lock. On top:
 *
 *  - ASSIGNED SUBJECTS ONLY: whatever the person's role, the MIS shortcut works
 *    on the subjects the MIS assigns them this term (my-assigned-subjects). A
 *    school-wide admin records other subjects' marks in Task Mentor itself.
 *  - ROSTER ONLY: a score for a student who isn't enrolled in the subject this
 *    term is refused (400 NOT_ON_ROSTER), never stored.
 *  - THE PERIOD IS THE MIS'S: term and year come from the MIS token (the
 *    period the person works in there); a body can't pick another one.
 *
 * GET  /marks/summary                     the term at a glance, per subject
 * GET  /marks/completion                  recording completion per subject x card category
 *                                         (assigned subjects; every subject for school-wide staff)
 * GET  /marks/subjects/:id/assessments    a subject's recorded-marks assessments
 * GET  /marks/assessments/:id             one assessment: roster + marks
 * POST /marks/assessments                 new assessment (manual marks)
 * POST /marks/assessments/:id/scores      save marks (changed rows only)
 */

const router = Router();

type Req = Request & { __assigned?: Promise<Map<number, AssignedInfo> | null> };
interface AssignedInfo {
  id: number;
  class_groups: string[];
}

const ASSIGNED_TTL_MS = 60_000;
const assignedCache = new Map<string, { at: number; map: Map<number, AssignedInfo> }>();

/** Tests only. */
export const clearMarksEntryCache = () => assignedCache.clear();

/** The subjects the MIS assigns the caller in the current term (null = MIS unreachable). */
function assignedSubjects(req: Request): Promise<Map<number, AssignedInfo> | null> {
  const r = req as Req;
  if (!r.__assigned) {
    r.__assigned = (async () => {
      const termId = await getCurrentTermId(req).catch(() => null);
      const key = tk(`marks-entry-assigned:${(req as any).misUserId ?? req.user?.id}:${termId ?? ""}`);
      const hit = assignedCache.get(key);
      if (hit && Date.now() - hit.at < ASSIGNED_TTL_MS) return hit.map;
      const raw = await fetchAssignedSubjects(req, termId);
      if (!raw) return null;
      const map = new Map<number, AssignedInfo>();
      for (const s of raw) {
        const id = Number(s.subject_id ?? s.id);
        if (!Number.isFinite(id)) continue;
        const groups = (s.grades ?? []).map((g) => g.class_group_name || g.grade_name || "").filter(Boolean) as string[];
        map.set(id, { id, class_groups: [...new Set([...(map.get(id)?.class_groups ?? []), ...groups])] });
      }
      if (assignedCache.size > 1000) assignedCache.clear();
      assignedCache.set(key, { at: Date.now(), map });
      return map;
    })();
  }
  return r.__assigned;
}

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ success: false, code, message });

/** Every route needs a provisioned Task Mentor user and a working access check. */
function ready(req: Request, res: Response, next: NextFunction) {
  if (!(req as any).misProvisioned || !req.user) {
    return fail(res, 409, "NOT_PROVISIONED", "Open Task Mentor once to set up your account, then record marks here.");
  }
  if ((req as any).accessUnavailable) return fail(res, 503, "ACCESS_UNAVAILABLE", "Access check unavailable -- please try again shortly");
  // The period is the MIS's: no academicTermId / academic_term_id overrides.
  delete (req.query as any).academicTermId;
  delete (req.query as any).academicYearId;
  next();
}

/** Refuses a subject the MIS doesn't assign the caller (403 NOT_YOUR_SUBJECT). */
const assignedOnly = (subjectOf: (req: Request) => Promise<number | null> | number | null) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const subjectId = await subjectOf(req);
    if (subjectId == null || !Number.isFinite(subjectId)) return fail(res, 404, "NOT_FOUND", "Assessment not found");
    const assigned = await assignedSubjects(req);
    if (!assigned) return fail(res, 503, "MIS_UNAVAILABLE", "Your subjects couldn't be read from the MIS. Try again in a moment.");
    if (!assigned.has(subjectId)) return fail(res, 403, "NOT_YOUR_SUBJECT", "You can only record marks for the subjects you are assigned this term.");
    (req as any).__subjectId = subjectId;
    next();
  } catch (e) {
    next(e);
  }
};

const assessmentSubject = async (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const a = await ManualAssessment.findByPk(id, { attributes: ["id", "course_id", "term", "academic_year"] });
  if (!a) return null;
  (req as any).__assessment = a;
  return Number(a.course_id);
};

/** The subject's active roster this term, as { id, name, reg }. */
async function rosterOf(req: Request, subjectId: number) {
  const token = getMisToken(req, { quiet: true });
  const termId = await getCurrentTermId(req).catch(() => null);
  const raw = token ? await fetchEnrolledStudents(token, subjectId, termId) : [];
  const seen = new Set<number>();
  const out: Array<{ student_id: number; name: string; reg_number: string | null }> = [];
  for (const s of raw as any[]) {
    const id = Number(s.user_id ?? s.id);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      student_id: id,
      name: [s.first_name, s.last_name].filter(Boolean).join(" ").trim() || s.username || `Student #${id}`,
      reg_number: s.registration_number ?? s.reg_number ?? s.student_number ?? null,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const period = async (req: Request) => {
  const p = await resolveSelectedAcademicPeriodNames(req);
  return { term: p.term, academic_year: p.academicYear };
};

const categoryOfRow = (builder: "normal" | "tvet", raw: string | null | undefined) => (raw ? (raw === "IA" ? "IA" : effectiveCategory(builder, raw)) : null);

// ─── GET /marks/summary ──────────────────────────────────────────────────────

/**
 * The term at a glance for the caller's assigned subjects: assessments, marks
 * recorded out of expected, average, and the report card categories still
 * without marks (coverage, IA left out) -- what the MIS "Marks this term" card shows.
 */
router.get("/summary", ready, async (req: Request, res: Response) => {
  try {
    const [assigned, { term, academic_year }, scheme] = await Promise.all([assignedSubjects(req), period(req), getReportCardScheme().catch(() => null)]);
    if (!assigned) return fail(res, 503, "MIS_UNAVAILABLE", "Your subjects couldn't be read from the MIS. Try again in a moment.");
    const builder = scheme?.builder === "tvet" ? "tvet" : "normal";
    const empty = {
      provisioned: true,
      term,
      academic_year,
      builder,
      categories: builderStructure(builder, scheme?.category_weights).categories.filter((c) => c.key !== "IA").map((c) => ({ key: c.key, label: c.label, short: c.short })),
      subjects: [] as unknown[],
      totals: { subjects: 0, assessments: 0, recorded: 0, expected: 0, completion: null as number | null, average: null as number | null, unmapped: 0, missing_marks: 0, gaps: 0 },
      can_record: req.user!.permissions?.has("MANUAL_ASSESSMENTS_EDIT") ?? false,
    };
    if (!assigned.size) return res.status(200).json({ success: true, data: empty });

    // ?fresh=1 right after a save: the numbers include the marks just recorded.
    const fresh = req.query.fresh === "1";
    const result = await computeOverview(req, { fresh });
    const overviewBy = new Map(result.overview.subjects.map((s) => [s.subject_id, s]));
    const attention = await marksAttentionFor(req, { result, fresh }).catch(() => null);
    const ids = [...assigned.keys()];
    const { assessments } = await loadTermAssessments(ids, result.term_id, term, academic_year);
    const coverage: MarksCoverage | undefined = attention?.coverage;
    const coverageBy = new Map((coverage?.subjects ?? []).map((s) => [s.subject_id, s]));
    const attentionBy = new Map((attention?.subjects ?? []).map((s) => [s.subject_id, s]));

    const subjects = ids
      .map((id) => {
        const o = overviewBy.get(id);
        const students = o?.students ?? coverageBy.get(id)?.students ?? null;
        const mine = assessments.filter((a) => a.subject_id === id);
        const over = mine.filter((a) => a.closed);
        const recorded = over.reduce((n, a) => n + (students != null ? Math.min(a.recorded, students) : a.recorded), 0);
        const expected = students != null ? over.length * students : null;
        const cov = coverageBy.get(id);
        const att = attentionBy.get(id);
        return {
          subject_id: id,
          name: o?.subject_name ?? cov?.name ?? `Subject #${id}`,
          code: o?.subject_code ?? cov?.code ?? null,
          class_groups: assigned.get(id)?.class_groups.length ? assigned.get(id)!.class_groups : (o?.class_groups ?? []),
          students,
          assessments: mine.length,
          finished: over.length,
          recorded,
          expected,
          completion: expected ? Math.round((recorded / expected) * 100) : null,
          average: o?.avg_score ?? null,
          pass_rate: o?.pass_rate ?? null,
          unmapped: att?.unmapped ?? 0,
          incomplete: att?.incomplete ?? 0,
          categories: cov?.categories ?? [],
          gaps: cov?.gaps ?? 0,
        };
      })
      .sort((a, b) => b.gaps - a.gaps || (a.code || a.name).localeCompare(b.code || b.name));

    const recorded = subjects.reduce((n, s) => n + s.recorded, 0);
    const expected = subjects.reduce((n, s) => n + (s.expected ?? 0), 0);
    const averages = subjects.filter((s) => s.average != null);
    res.status(200).json({
      success: true,
      data: {
        ...empty,
        subjects,
        totals: {
          subjects: subjects.length,
          assessments: subjects.reduce((n, s) => n + s.assessments, 0),
          recorded,
          expected,
          completion: expected ? Math.round((recorded / expected) * 100) : null,
          average: averages.length ? Math.round((averages.reduce((n, s) => n + (s.average as number), 0) / averages.length) * 10) / 10 : null,
          unmapped: subjects.reduce((n, s) => n + s.unmapped, 0),
          missing_marks: (attention?.items ?? []).filter((i) => assigned.has(i.subject_id)).reduce((n, i) => n + i.missing, 0),
          gaps: subjects.reduce((n, s) => n + s.gaps, 0),
        },
      },
    });
  } catch (error) {
    console.error("marks summary error:", error);
    fail(res, 500, "SERVER_ERROR", "Server error");
  }
});

// ─── GET /marks/completion ───────────────────────────────────────────────────

/**
 * The marks recording completion dashboard (MIS Marks > Recording completion):
 * per subject and category of the school's card (IA left out), marks recorded
 * out of expected (services/marksCompletion.ts). School-wide staff (Task
 * Mentor subject scope "all": ASSIGNMENTS_MANAGE_ANY or USERS_EDIT) see every
 * subject with its teachers; everyone else the subjects the MIS assigns them.
 */
router.get("/completion", ready, async (req: Request, res: Response) => {
  try {
    const fresh = req.query.fresh === "1";
    const [{ term, academic_year }, scheme] = await Promise.all([period(req), getReportCardScheme().catch(() => null)]);
    const builder: "normal" | "tvet" = scheme?.builder === "tvet" ? "tvet" : "normal";
    const structure = builderStructure(builder, scheme?.category_weights);
    const result = await computeOverview(req, { fresh });
    const schoolWide = result.scope === "all";
    let subjects = result.overview.subjects;
    if (!schoolWide) {
      const assigned = await assignedSubjects(req);
      if (!assigned) return fail(res, 503, "MIS_UNAVAILABLE", "Your subjects couldn't be read from the MIS. Try again in a moment.");
      subjects = subjects.filter((s) => assigned.has(s.subject_id));
    }
    const ids = subjects.map((s) => s.subject_id);
    const { assessments, categories } = await loadTermAssessments(ids, result.term_id, term, academic_year);
    const categoryOf = new Map<string, string | null>([...categories].map(([k, c]) => [k, c === "IA" ? "IA" : effectiveCategory(builder, c)]));
    const data = buildCompletion({
      term,
      academic_year,
      builder,
      categories: structure.categories.map((c) => ({ key: c.key, label: c.label, short: c.short })),
      scope: schoolWide ? "all" : "assigned",
      subjects: subjects.map((s) => ({
        id: s.subject_id,
        name: s.subject_name,
        code: s.subject_code,
        students: s.students,
        class_groups: s.class_groups ?? [],
        teachers: s.teachers ?? [],
      })),
      assessments,
      categoryOf,
    });
    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("marks completion error:", error);
    fail(res, 500, "SERVER_ERROR", "Server error");
  }
});

// ─── GET /marks/subjects/:id/assessments ─────────────────────────────────────

router.get(
  "/subjects/:id/assessments",
  ready,
  authorizePermission("MANUAL_ASSESSMENTS_VIEW"),
  assignedOnly((req) => Number(req.params.id)),
  async (req: Request, res: Response) => {
    try {
      const subjectId = (req as any).__subjectId as number;
      const [{ term, academic_year }, scheme] = await Promise.all([period(req), getReportCardScheme().catch(() => null)]);
      const builder = scheme?.builder === "tvet" ? "tvet" : "normal";
      if (!term || !academic_year) return fail(res, 409, "NO_PERIOD", "No current term is set in the MIS.");
      const list = await ManualAssessment.findAll({
        where: { course_id: subjectId, term, academic_year },
        order: [["assessment_date", "DESC"], ["id", "DESC"]],
      });
      const ids = list.map((a) => a.id!);
      const [scores, mappings, roster] = await Promise.all([
        ids.length ? ManualAssessmentScore.findAll({ where: { manual_assessment_id: { [Op.in]: ids } }, attributes: ["manual_assessment_id", "student_id"], raw: true }) : [],
        ids.length
          ? SubjectAssessmentMapping.findAll({ where: { subject_id: subjectId, term, academic_year, assessment_type: "manual", assessment_id: { [Op.in]: ids } }, attributes: ["assessment_id", "category"], raw: true })
          : [],
        rosterOf(req, subjectId),
      ]);
      const onRoster = new Set(roster.map((s) => s.student_id));
      const recorded = new Map<number, number>();
      for (const s of scores as any[]) if (onRoster.has(Number(s.student_id))) recorded.set(s.manual_assessment_id, (recorded.get(s.manual_assessment_id) ?? 0) + 1);
      const cat = new Map((mappings as any[]).map((m) => [Number(m.assessment_id), categoryOfRow(builder, m.category)]));
      res.status(200).json({
        success: true,
        data: {
          term,
          academic_year,
          builder,
          students: roster.length,
          assessments: list.map((a) => ({
            id: a.id,
            title: a.title,
            assessment_type: a.assessment_type,
            assessment_number: a.assessment_number,
            assessment_date: a.assessment_date,
            max_score: Number(a.max_score),
            add_to_final_grade: a.add_to_final_grade !== false,
            recorded: recorded.get(a.id!) ?? 0,
            category: cat.get(a.id!) ?? null,
          })),
        },
      });
    } catch (error) {
      console.error("marks subject assessments error:", error);
      fail(res, 500, "SERVER_ERROR", "Server error");
    }
  },
);

// ─── GET /marks/assessments/:id ──────────────────────────────────────────────

router.get(
  "/assessments/:id",
  ready,
  authorizePermission("MANUAL_ASSESSMENTS_VIEW"),
  assignedOnly(assessmentSubject),
  async (req: Request, res: Response) => {
    try {
      const a = await ManualAssessment.findByPk(Number(req.params.id));
      if (!a) return fail(res, 404, "NOT_FOUND", "Assessment not found");
      const [roster, scores, mapping, scheme] = await Promise.all([
        rosterOf(req, Number(a.course_id)),
        ManualAssessmentScore.findAll({ where: { manual_assessment_id: a.id }, attributes: ["student_id", "score", "status"], raw: true }),
        SubjectAssessmentMapping.findOne({
          where: { subject_id: a.course_id, term: a.term, academic_year: a.academic_year, assessment_type: "manual", assessment_id: a.id },
          attributes: ["category"],
          raw: true,
        }),
        getReportCardScheme().catch(() => null),
      ]);
      const onRoster = new Set(roster.map((s) => s.student_id));
      res.status(200).json({
        success: true,
        data: {
          assessment: {
            id: a.id,
            course_id: Number(a.course_id),
            title: a.title,
            assessment_type: a.assessment_type,
            assessment_date: a.assessment_date,
            max_score: Number(a.max_score),
            term: a.term,
            academic_year: a.academic_year,
            category: categoryOfRow(scheme?.builder === "tvet" ? "tvet" : "normal", (mapping as any)?.category),
          },
          students: roster,
          // Marks of students no longer on the roster stay stored, but aren't shown or edited here.
          scores: (scores as any[])
            .filter((s) => onRoster.has(Number(s.student_id)))
            .map((s) => ({ student_id: Number(s.student_id), score: Number(s.score), status: s.status ?? "scored" })),
        },
      });
    } catch (error) {
      console.error("marks assessment error:", error);
      fail(res, 500, "SERVER_ERROR", "Server error");
    }
  },
);

// ─── POST /marks/assessments ─────────────────────────────────────────────────

/** Term and year are the current ones, never the body's. */
async function forcePeriod(req: Request, res: Response, next: NextFunction) {
  const { term, academic_year } = await period(req);
  if (!term || !academic_year) return fail(res, 409, "NO_PERIOD", "No current term is set in the MIS.");
  const b = req.body && typeof req.body === "object" ? req.body : {};
  req.body = {
    course_id: Number(b.course_id),
    title: b.title,
    assessment_type: b.assessment_type ?? null,
    assessment_number: b.assessment_number ?? null,
    assessment_date: b.assessment_date ?? null,
    add_to_final_grade: b.add_to_final_grade !== false,
    max_score: Number(b.max_score),
    term,
    academic_year,
  };
  next();
}

router.post(
  "/assessments",
  ready,
  authorizePermission("MANUAL_ASSESSMENTS_CREATE"),
  forcePeriod,
  assignedOnly((req) => Number(req.body?.course_id)),
  validate(createManualAssessmentSchema),
  createManualAssessment,
);

// ─── POST /marks/assessments/:id/scores ──────────────────────────────────────

/** Only students enrolled in the subject this term (400 NOT_ON_ROSTER otherwise). */
async function rosterOnly(req: Request, res: Response, next: NextFunction) {
  try {
    const scores: Array<{ student_id?: unknown }> = Array.isArray(req.body?.scores) ? req.body.scores : [];
    const roster = new Set((await rosterOf(req, (req as any).__subjectId as number)).map((s) => s.student_id));
    if (!roster.size) return fail(res, 409, "NO_ROSTER", "The class list couldn't be read from the MIS. Try again in a moment.");
    const off = scores.map((s) => Number(s?.student_id)).filter((id) => !roster.has(id));
    if (off.length) return fail(res, 400, "NOT_ON_ROSTER", `${off.length} of these students ${off.length === 1 ? "isn't" : "aren't"} enrolled in this subject this term.`);
    // Strip anything but the contract's fields before the shared validator.
    req.body = { scores: scores.map((s: any) => ({ student_id: Number(s.student_id), score: Number(s.score ?? 0), ...(s.status ? { status: s.status } : {}) })) };
    next();
  } catch (e) {
    next(e);
  }
}

router.post(
  "/assessments/:id/scores",
  ready,
  authorizePermission("MANUAL_ASSESSMENTS_EDIT"),
  assignedOnly(assessmentSubject),
  rosterOnly,
  validate(upsertScoresSchema),
  guard("mark", withStudents("manual", "id", (req) => ({ mis: (Array.isArray(req.body?.scores) ? req.body.scores : []).map((s: { student_id?: unknown }) => Number(s?.student_id)) }))),
  upsertScores,
);

export default router;
