import { tk } from "../tenancy/keys";
import { loadWeightingForRequest, weightedSubjectMark } from "../services/marksWeighting";
import { fetchManualAssessments } from "../utils/manualAssessments";
import { componentOfManual } from "../utils/reportCardScores";
import { filterActiveMisRows } from "../utils/activeUsers";
import { Request, Response } from "express";
import { staffReportCardAlerts } from "../services/reportCardAlerts";
import { loadMarksAttention, marksAttentionAlerts, type MarksAttention } from "../services/marksAttention";
import { Op } from "sequelize";
import axios from "axios";
import { Assignment } from "../models/Assignment.model";
import { Submission } from "../models/Submission.model";
import { Quiz } from "../models/Quiz.model";
import { QuizSubmission } from "../models/QuizSubmission.model";
import { ProctoringSession } from "../models/ProctoringSession.model";
import { User } from "../models/User.model";
import { getScopedSubjects, type ScopedSubject, type SubjectScope } from "../utils/scopedSubjects";
import { loadSchoolDirectory, type SchoolDirectory } from "../services/schoolDirectory";
import { getMisToken, resolveAcademicTermId, resolveAcademicYearId, resolveSelectedAcademicPeriodNames } from "../utils/misUtils";
import { directoryWithout, subjectsOffFor } from "../services/reportCardSubjectTerms";
import { directoryWithoutStudents, studentsOffFor } from "../services/reportCardStudentsOff";
import { sendControllerError } from "../utils/controllerErrors";
import {
  buildInstructorOverview,
  InstructorOverview,
  OverviewSubject,
  RosterStudent,
  type ManualScoreRow,
  type ScoreItem,
} from "../services/instructorOverview.service";

/**
 * GET /api/dashboard/instructor/overview?subjectId=
 *
 * One decision board across every subject the teacher is assigned this term:
 * assignments AND quizzes (including co-teachers' ones on the same subject,
 * matching the Quizzes/Assignments pages), participation measured against the
 * class-group rosters, grading backlog, deadlines, students who need support
 * and live proctoring. Subjects come from getScopedSubjects, and every query is
 * bounded by that id list, so a forged `subjectId` returns 404.
 */

const ROSTER_TTL_MS = 5 * 60 * 1000;
const rosterCache = new Map<string, { at: number; students: RosterStudent[] }>();

// The top-bar notification bell polls this endpoint from every page, so a
// finished overview is reused briefly per (user, term, subject). `?fresh=1`
// (the dashboard's Refresh button) bypasses it.
const OVERVIEW_TTL_MS = 60 * 1000;
const OVERVIEW_CACHE_MAX = 500;
const overviewCache = new Map<string, { at: number; body: unknown }>();

/** Test hook: forget cached overviews. */
export function clearInstructorOverviewCache() {
  overviewCache.clear();
}

interface AssignedSubjectRaw {
  subject_id?: number;
  id?: number;
  grades?: Array<{ class_group_id?: number; class_group_name?: string; grade_name?: string; academic_year_id?: number }>;
}

export async function fetchAssignedSubjects(req: Request, termId: number | null): Promise<AssignedSubjectRaw[] | null> {
  const token = getMisToken(req, { quiet: true });
  if (!token) return null;
  try {
    const res = await axios.get(`${process.env.NGA_MIS_BASE_URL}/academics/my-assigned-subjects`, {
      headers: { Authorization: `Bearer ${token}` },
      params: termId ? { academic_term_id: termId } : {},
    });
    return res.data?.data ?? [];
  } catch (e: any) {
    console.warn("instructorOverview: my-assigned-subjects failed:", e.message);
    return null;
  }
}

async function fetchClassGroupRoster(
  req: Request,
  classGroupId: number,
  className: string,
  yearId: number | null,
): Promise<RosterStudent[] | null> {
  const key = `${classGroupId}:${yearId ?? ""}`;
  const hit = rosterCache.get(tk(key));
  if (hit && Date.now() - hit.at < ROSTER_TTL_MS) return hit.students;
  const token = getMisToken(req, { quiet: true });
  if (!token) return null;
  try {
    const res = await axios.get(
      `${process.env.NGA_MIS_BASE_URL}/academics/class-groups/${classGroupId}/students`,
      { headers: { Authorization: `Bearer ${token}` }, params: yearId ? { academic_year_id: yearId } : {} },
    );
    const students: RosterStudent[] = [];
    // Active students only: MIS row status and the local users.mis_status.
    for (const s of await filterActiveMisRows((res.data?.data ?? []) as any[])) {
      const id = Number(s.user_id);
      if (!Number.isFinite(id)) continue;
      students.push({
        mis_user_id: id,
        name: [s.first_name, s.last_name].filter(Boolean).join(" ") || s.username || `Student #${id}`,
        class_group_name: className,
        class_group_id: classGroupId,
      });
    }
    rosterCache.set(tk(key), { at: Date.now(), students });
    return students;
  } catch (e: any) {
    console.warn(`instructorOverview: roster for class group ${classGroupId} failed:`, e.message);
    return null;
  }
}

export interface OverviewResult {
  scope: SubjectScope;
  /** Every subject the caller may see (not narrowed by subjectId). */
  scoped: ScopedSubject[];
  overview: InstructorOverview;
  /** Loaded for school-wide callers only. */
  directory: SchoolDirectory | null;
  term_id: number | null;
  year_id: number | null;
  /** Subject id -> MIS ids of its enrolled students; null when the class lists couldn't be read. */
  roster_ids: Map<number, ReadonlySet<number>> | null;
  /** Subject id -> its enrolled students (active, getting a card this term); null like roster_ids. */
  rosters: Map<number, RosterStudent[]> | null;
}

export class SubjectOutOfScopeError extends Error {}

/**
 * Loads and builds the overview for the caller's subject scope. Shared by the
 * teacher dashboard (scope "assigned") and the admin dashboard, subjects and
 * students reports (scope "all"), so a number never differs between them.
 * Throws SubjectOutOfScopeError for a subjectId outside the caller's scope.
 */
export async function computeOverview(
  req: Request,
  opts: { subjectId?: number | null; fresh?: boolean; includeAllStudents?: boolean } = {},
): Promise<OverviewResult> {
  const termId = await resolveAcademicTermId(req);
  const { scope, subjects: everyScoped } = await getScopedSubjects(req);

  const subjectIdParam = opts.subjectId ?? null;
  // A subject switched off for the picked term (Report card settings) is in no
  // marks list or figure of that term. Asked for by id, it still opens.
  const period = await resolveSelectedAcademicPeriodNames(req).catch(() => ({ term: null, academicYear: null }));
  const off = await subjectsOffFor(period.term, period.academicYear);
  const scoped = off.size ? everyScoped.filter((s) => !off.has(s.id) || s.id === subjectIdParam) : everyScoped;
  if (subjectIdParam != null && !scoped.some((s) => s.id === subjectIdParam)) {
    throw new SubjectOutOfScopeError("Subject not found in your assigned subjects");
  }
  const cacheKey = [
    req.user?.id,
    termId ?? "",
    subjectIdParam ?? "",
    opts.includeAllStudents ? "all-students" : "",
    scoped.map((s) => s.id).join(","),
  ].join(":");
  const cached = overviewCache.get(tk(cacheKey));
  if (!opts.fresh && cached && Date.now() - cached.at < OVERVIEW_TTL_MS) return cached.body as OverviewResult;

  const inScope = subjectIdParam != null ? scoped.filter((s) => s.id === subjectIdParam) : scoped;
  const ids = inScope.map((s) => s.id);

  // Class groups (and so rosters) come from the teacher's own assignments, or,
  // for a school-wide viewer, from the MIS teacher-assignment list.
  const assignedRaw = scope === "assigned" ? await fetchAssignedSubjects(req, termId) : null;
  const groupsBySubject = new Map<number, Array<{ id: number; name: string }>>();
  let yearId: number | null = null;
  for (const raw of assignedRaw ?? []) {
    const sid = Number(raw.subject_id ?? raw.id);
    const list: Array<{ id: number; name: string }> = [];
    for (const g of raw.grades ?? []) {
      const cg = Number(g.class_group_id);
      if (!Number.isFinite(cg)) continue;
      yearId = yearId ?? (g.academic_year_id ? Number(g.academic_year_id) : null);
      if (!list.some((x) => x.id === cg)) list.push({ id: cg, name: g.class_group_name || g.grade_name || `Class ${cg}` });
    }
    groupsBySubject.set(sid, list);
  }

  let directory: SchoolDirectory | null = null;
  if (scope === "all") {
    yearId = await resolveAcademicYearId(req);
    directory = directoryWithout(await loadSchoolDirectory(req, yearId, { fresh: opts.fresh }), off);
    const groupName = new Map(directory.class_groups.map((g) => [g.id, g.name]));
    for (const id of ids) {
      groupsBySubject.set(
        id,
        (directory.subject_class_groups.get(id) ?? []).map((cg) => ({ id: cg, name: groupName.get(cg) ?? `Class ${cg}` })),
      );
    }
  }

  const subjects: OverviewSubject[] = inScope.map((s) => ({
    id: s.id,
    name: s.name,
    code: s.code,
    class_groups: (groupsBySubject.get(s.id) ?? []).map((g) => g.name),
    ...(directory ? { teachers: (directory.subject_teachers.get(s.id) ?? []).map((t) => t.name) } : {}),
  }));

  let rosters: Map<number, RosterStudent[]> | null = null;
  if (directory) {
    // A partial roster would understate participation, so all or nothing.
    if (directory.rosters_complete && directory.assignments_available) {
      const byMis = new Map(directory.students.map((st) => [st.mis_user_id, st]));
      const groupName = new Map(directory.class_groups.map((g) => [g.id, g.name]));
      rosters = new Map();
      for (const id of ids) {
        const byId = new Map<number, RosterStudent>();
        for (const g of groupsBySubject.get(id) ?? []) {
          for (const misId of directory.rosters.get(g.id) ?? []) {
            const st = byMis.get(misId);
            byId.set(misId, {
              mis_user_id: misId,
              name: st?.name ?? `Student #${misId}`,
              class_group_name: groupName.get(st?.class_group_id ?? g.id) ?? g.name,
              class_group_id: st?.class_group_id ?? g.id,
            });
          }
        }
        rosters.set(id, [...byId.values()]);
      }
    }
  } else if (assignedRaw && ids.some((id) => (groupsBySubject.get(id) ?? []).length > 0)) {
    yearId = yearId ?? (await resolveAcademicYearId(req));
    const uniqueGroups = new Map<number, string>();
    for (const id of ids) for (const g of groupsBySubject.get(id) ?? []) uniqueGroups.set(g.id, g.name);
    const loaded = new Map<number, RosterStudent[] | null>();
    await Promise.all(
      [...uniqueGroups].map(async ([cg, name]) => loaded.set(cg, await fetchClassGroupRoster(req, cg, name, yearId))),
    );
    // A partial roster would understate participation, so all or nothing.
    if ([...loaded.values()].every((r) => r != null)) {
      rosters = new Map();
      for (const id of ids) {
        const byId = new Map<number, RosterStudent>();
        for (const g of groupsBySubject.get(id) ?? []) for (const st of loaded.get(g.id) ?? []) byId.set(st.mis_user_id, st);
        rosters.set(id, [...byId.values()]);
      }
    }
  }
  // A student who gets no report card this term (Report card settings) is in
  // no class list of the term: not expected to have marks, not counted missing.
  const offStudents = await studentsOffFor(period.term, period.academicYear);
  if (rosters && offStudents.size) {
    for (const [id, list] of rosters) rosters.set(id, list.filter((st) => !offStudents.has(st.mis_user_id)));
  }
  // The school reports list students from the directory: the same people are out of it.
  if (directory && offStudents.size) directory = directoryWithoutStudents(directory, offStudents);

  const termWhere = termId ? { [Op.or]: [{ academic_term_id: termId }, { academic_term_id: null }] } : {};
  const [assignments, quizzes] = ids.length
    ? await Promise.all([
        Assignment.findAll({
          where: { course_id: { [Op.in]: ids }, status: { [Op.ne]: "removed" }, ...termWhere },
          attributes: ["id", "title", "course_id", "status", "due_date", "max_score", "created_at", "marks_scope"],
          raw: true,
        }),
        Quiz.findAll({
          where: { course_id: { [Op.in]: ids }, ...termWhere },
          attributes: ["id", "title", "course_id", "status", "type", "start_date", "end_date", "require_manual_grading", "created_at"],
          raw: true,
        }),
      ])
    : [[], []];

  const assignmentIds = assignments.map((a: any) => a.id);
  const quizIds = quizzes.map((q: any) => q.id);
  const [submissions, quizSubmissions, proctoring] = await Promise.all([
    assignmentIds.length
      ? Submission.findAll({
          where: { assignment_id: { [Op.in]: assignmentIds } },
          attributes: ["id", "assignment_id", "student_id", "status", "grade", "is_late", "submitted_at", "updated_at"],
          raw: true,
        })
      : [],
    quizIds.length
      ? QuizSubmission.findAll({
          where: { quiz_id: { [Op.in]: quizIds } },
          attributes: ["id", "quiz_id", "student_id", "status", "grade_status", "percentage", "completed_at", "graded_at", "updated_at"],
          raw: true,
        })
      : [],
    quizIds.length
      ? ProctoringSession.findAll({
          where: {
            quiz_id: { [Op.in]: quizIds },
            [Op.or]: [
              { status: { [Op.in]: ["active", "paused", "flagged"] } },
              { flags_count: { [Op.gt]: 0 } },
            ],
          },
          attributes: ["id", "quiz_id", "status", "is_connected", "last_connection_time", "flags_count"],
          raw: true,
        })
      : [],
  ]);

  const studentIds = [
    ...new Set([...submissions.map((s: any) => s.student_id), ...quizSubmissions.map((s: any) => s.student_id)]),
  ];
  const users = studentIds.length
    ? await User.findAll({
        where: { id: { [Op.in]: studentIds } },
        attributes: ["id", "first_name", "last_name", "mis_user_id", "mis_status"],
        raw: true,
      })
    : [];

  // Report-card weighting for student/subject averages (mapped work this term,
  // teacher-recorded marks included); subjects that map nothing keep the plain mean.
  const weighting = ids.length ? await loadWeightingForRequest(req, ids) : null;
  // Recorded marks only change a mapped subject's mark: not read when nothing is mapped.
  const manual = weighting?.mapping.size ? await fetchManualAssessments(req, ids, "all") : null;
  const manualScores: ManualScoreRow[] = [];
  for (const a of manual?.assessments ?? []) {
    const max = Number(a.max_score) || 0;
    if (!a.add_to_final_grade || max <= 0) continue;
    for (const [sid, score] of manual!.scoresByAssessment.get(a.id) ?? []) {
      const mis = Number(sid);
      if (!Number.isFinite(mis) || !Number.isFinite(score)) continue;
      manualScores.push({ subject_id: Number(a.course_id), assessment_id: a.id, component: componentOfManual(a.assessment_type), mis_user_id: mis, pct: (score / max) * 100 });
    }
  }
  const subjectMark =
    weighting && weighting.mapping.size
      ? (subjectId: number, items: ScoreItem[]) =>
          weightedSubjectMark(weighting, subjectId, items.map((i) => ({ type: i.type, id: i.id, component: i.component, raw: i.pct, max: 100 })))?.percentage ?? null
      : undefined;

  const overview = buildInstructorOverview({
    now: new Date(),
    manualScores,
    subjectMark,
    academic_term_id: termId,
    subjects,
    rosters,
    assignments: assignments as any[],
    quizzes: quizzes as any[],
    submissions: submissions as any[],
    quizSubmissions: quizSubmissions as any[],
    proctoring: proctoring as any[],
    users: users as any[],
    include_all_students: opts.includeAllStudents,
  });

  const rosterIds = rosters ? new Map([...rosters].map(([sid, list]) => [sid, new Set(list.map((st) => st.mis_user_id)) as ReadonlySet<number>])) : null;
  const result: OverviewResult = { scope, scoped, overview, directory, term_id: termId, year_id: yearId, roster_ids: rosterIds, rosters };
  if (overviewCache.size >= OVERVIEW_CACHE_MAX) {
    const oldest = overviewCache.keys().next().value;
    if (oldest !== undefined) overviewCache.delete(oldest);
  }
  overviewCache.set(tk(cacheKey), { at: Date.now(), body: result });
  return result;
}

// ─── Marks attention: unmapped marks and missing marks, per teacher ─────────

const attentionCache = new Map<string, { at: number; body: MarksAttention }>();
const ATTENTION_TTL_MS = 60_000;

/** The caller's marks attention for the current term (cached 60s, like the overview). */
export async function marksAttentionFor(req: Request, opts: { fresh?: boolean; result?: OverviewResult } = {}): Promise<MarksAttention> {
  const userId = (req as any).user?.id ?? 0;
  // Per term too: after the app-bar switch the other term's attention must not be served.
  const termKey = opts.result?.term_id ?? (await resolveAcademicTermId(req).catch(() => null));
  const key = tk(`marks-attention:${userId}:${termKey ?? ""}`);
  const hit = attentionCache.get(key);
  if (!opts.fresh && hit && Date.now() - hit.at < ATTENTION_TTL_MS) return hit.body;
  const r = opts.result ?? (await computeOverview(req, { fresh: opts.fresh }));
  const subjects = r.overview.subjects.map((s) => ({ id: s.subject_id, name: s.subject_name, code: s.subject_code, students: s.students }));
  const body = await loadMarksAttention(req, subjects, r.term_id, new Date(), r.roster_ids);
  if (attentionCache.size > 500) attentionCache.clear();
  attentionCache.set(key, { at: Date.now(), body });
  return body;
}

export function clearMarksAttentionCache() {
  attentionCache.clear();
}

/** GET /api/dashboard/instructor/marks-attention */
export const getMarksAttention = async (req: Request, res: Response) => {
  try {
    const data = await marksAttentionFor(req, { fresh: req.query.fresh === "1" });
    res.status(200).json({ success: true, data });
  } catch (error) {
    sendControllerError(res, error, "getMarksAttention");
  }
};

export const getInstructorOverview = async (req: Request, res: Response) => {
  try {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const result = await computeOverview(req, { subjectId, fresh: req.query.fresh === "1" });
    const { overview, scope } = result;
    const cardAlerts = subjectId ? [] : await staffReportCardAlerts(req);
    // Unmapped / missing marks: for teachers' own subjects (school-wide scope would flood the bell).
    if (!subjectId && scope !== "all") {
      const attention = await marksAttentionFor(req, { fresh: req.query.fresh === "1", result }).catch(() => null);
      if (attention) cardAlerts.push(...marksAttentionAlerts(attention));
    }
    // Most severe first, whatever produced it (stable within a severity).
    const rank: Record<string, number> = { critical: 0, warning: 1, info: 2, success: 3 };
    const alerts = [...cardAlerts, ...overview.alerts].sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9));
    return res.status(200).json({
      success: true,
      data: { ...overview, alerts, scope },
    });
  } catch (error) {
    if (error instanceof SubjectOutOfScopeError) {
      return res.status(404).json({ success: false, message: error.message });
    }
    return sendControllerError(res, error, "getInstructorOverview");
  }
};
