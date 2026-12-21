import axios from "../utils/axiosConfig";
import type { AiAnswer } from "./myAiApi";

/** CW/HW/MD are formative (FA), EOT the comprehensive assessment (CA), IA the Term 3 integrated assessment. */
/** Category -> kind of work -> weight, e.g. { FA: { class_work: 30, homework: 20 } }. */
export type ComponentWeights = Partial<Record<string, Record<string, number>>>;
export interface ComponentWeightsResponse {
  components: Array<{ key: string; label: string }>;
  default: ComponentWeights;
  subject: ComponentWeights | null;
  effective: ComponentWeights;
}

/** Normal builder: CW/HW/MD/EOT. TVET builder: FA/CA/IA. */
export type AssessmentCategory = "CW" | "HW" | "MD" | "EOT" | "IA" | "FA" | "CA";

/** The report card builder a school chose (server services/reportCardBuilders.ts). */
export type ReportCardBuilderKind = "normal" | "tvet";
export interface BuilderCategory {
  key: AssessmentCategory;
  label: string;
  short: string;
  weight: number;
  hint: string;
}
export interface BuilderStructure {
  key: ReportCardBuilderKind;
  label: string;
  description: string;
  categories: BuilderCategory[];
}
export type AssessmentType = "quiz" | "assignment" | "manual";
export type AttributeRating = "Excellent" | "Very good" | "Good";
/** draft -> reviewed -> approved -> published; only a draft can be edited. */
export type ReportCardStatus = "draft" | "reviewed" | "approved" | "published";

export interface AssessmentItem {
  subject_id: number;
  assessment_type: AssessmentType;
  assessment_id: number;
  category: AssessmentCategory;
}

export interface AttributeItem {
  attribute_name: string;
  rating: AttributeRating;
}

export interface BuilderSavePayload {
  student_id: number;
  term: string;
  academic_year: string;
  assessments: AssessmentItem[];
}

export interface AttributesSavePayload {
  student_id: number;
  term: string;
  academic_year: string;
  class_teacher_comment?: string | null;
  /** Saved only for reviewers/approvers. */
  head_teacher_comment?: string | null;
  attendance_present?: number;
  attendance_absent?: number;
  attendance_late?: number;
  attendance_excused?: number;
  attendance_sick?: number;
  /** Behaviour out of 40; null clears it. */
  behaviour_mark?: number | null;
  attendance_source?: "manual" | "imported";
  attributes: AttributeItem[];
  /** How the comment was made, for the entry history. */
  comment_source?: "teacher" | "ai_draft";
}

export type EntrySource = "teacher" | "ai_draft" | "import" | "sync";
/** One save on a card's comment, attendance, behaviour or ratings: who, when, what changed. */
export interface EntryEvent {
  id: number;
  at: string;
  actor_name: string | null;
  source: EntrySource;
  /** `after` is missing on saves recorded before the new value was kept. */
  changes: Array<{ key: string; label: string; before: unknown; after?: unknown; source: EntrySource }>;
}

export interface BuilderSaveResponse {
  success: boolean;
  message: string;
  data: {
    report_card_id: number;
    status: ReportCardStatus;
    is_new: boolean;
    subject_mappings_saved: number;
    total_subjects_mapped: number;
    total_assessments_mapped: number;
  };
}

// ─── Subject-wide mapping (report-card builder v2) ────────────────────────────
// No student_id: one mapping applies automatically to every student enrolled
// in the subject for that term/year.

export interface SubjectMappingItem {
  assessment_type: AssessmentType;
  assessment_id: number;
  category: AssessmentCategory;
}

export interface SubjectMappingSavePayload {
  subject_id: number;
  term: string;
  academic_year: string;
  assessments: SubjectMappingItem[];
}

export interface SubjectMappingSaveResponse {
  success: boolean;
  message: string;
  data: {
    subject_id: number;
    term: string;
    academic_year: string;
    total_assessments_mapped: number;
    students_updated: number;
  };
}

export interface SubjectMappingResponse {
  success: boolean;
  data: {
    subject_id: number;
    term: string;
    academic_year: string;
    assessments: SubjectMappingItem[];
  };
}

export interface AttributesSaveResponse {
  success: boolean;
  message: string;
  data: {
    report_card_id: number;
    status: ReportCardStatus;
    class_teacher_comment: string | null;
    head_teacher_comment?: string | null;
    attendance: { present: number; absent: number; late: number; excused?: number; sick?: number; source?: string };
    attributes: AttributeItem[];
  };
}

// ─── Overview (per course, batch of students) ─────────────────────────────────

export interface StudentReportCardStatus {
  student_id: number;
  report_card_id: number | null;
  status: ReportCardStatus | null;
  version?: number;
  publish_at?: string | null;
  subjects_mapped: number;
  has_attributes: boolean;
  updated_at: string | null;
}

export interface CourseOverviewResponse {
  success: boolean;
  data: StudentReportCardStatus[];
}

// ─── Subject overview (Grades → Subject dashboard) ────────────────────────────

export interface StudentSubjectScore {
  student_id: number;
  report_card_id: number | null;
  status: ReportCardStatus | null;
  total_score: number | null;
}

export interface SubjectOverviewData {
  subject_id: number;
  term: string;
  academic_year: string;
  class_average: number | null;
  category_averages: Partial<Record<AssessmentCategory, number | null>>;
  students: StudentSubjectScore[];
}

export interface SubjectOverviewResponse {
  success: boolean;
  data: SubjectOverviewData;
}

// ─── Read-side types (GET /report-cards/student/:studentId) ──────────────────

export interface CategoryResult {
  scaled_score: number;
  weight: number;
  avg_percentage: number;
  assessments: Array<{
    assessment_id: number;
    assessment_type: string;
    raw_score: number;
    max_score: number;
    percentage: number;
  }>;
}

export interface SubjectGrade {
  subject_id: number;
  categories: Partial<Record<AssessmentCategory, CategoryResult>>;
  total_score: number;
}

export interface ReportCardMeta {
  id: number;
  uuid: string;
  student_id: number;
  term: string;
  academic_year: string;
  status: ReportCardStatus;
  version?: number;
  editable?: boolean;
  reviewed_at?: string | null;
  approved_at?: string | null;
  published_at?: string | null;
  publish_at?: string | null;
  returned_reason?: string | null;
  class_teacher_comment: string | null;
  head_teacher_comment?: string | null;
  /** Behaviour out of 40 (null = not given). */
  behaviour_mark?: number | null;
  attendance: {
    present: number;
    absent: number;
    late: number;
    excused?: number;
    sick?: number;
    total_days: number;
    source?: "manual" | "imported";
  };
}

/**
 * The rendered card (server services/reportCardDocument.ts): a snapshot for
 * approved/published cards, a live render for drafts.
 */
/** One module in one term on the TVET card, in marks out of the module weight. */
export interface TvetTermCell {
  fa: number | null;
  ia: number | null;
  ca: number | null;
  to: number | null;
  max: number | null;
  pct: number | null;
}

export interface TvetTotals {
  fa: number | null;
  ia: number | null;
  ca: number | null;
  to: number | null;
  max: number | null;
  pct: number | null;
}

export interface DocumentSubject {
  subject_id: number;
  name: string;
  group: string | null;
  teacher: string | null;
  categories: Partial<Record<AssessmentCategory, number | null>>;
  total: number | null;
  grade: string | null;
  remark: string | null;
  passed: boolean | null;
  class_average: number | null;
  missing_marks: number;
  /** RTB module code (e.g. SPEWI302). */
  code?: string | null;
  category?: ModuleCategory | null;
  /** Points earned out of `weight_covered` assessed points (total = points / weight_covered x 100). */
  points?: number | null;
  weight_covered?: number | null;
  /** Mark needed to be Competent; competent = total >= threshold (null without marks). */
  threshold?: number | null;
  competent?: boolean | null;
  /** Rank in the class for this module, of rank_of students with a mark. */
  rank?: number | null;
  rank_of?: number | null;
  /** False when the card maps no assessment for it yet. */
  mapped?: boolean;
  /** Module weight = learning hours (credits x 10). */
  weight?: number | null;
  rqf_level?: string | null;
  /** TVET builder: the module in CAMIS columns, aligned with ReportCardDocument.tvet.terms. */
  tvet?: {
    weight: number;
    weight_source: "school" | "mis" | "default";
    terms: Array<TvetTermCell | null>;
    annual: { at: number | null; max: number | null; pct: number | null; competent: boolean | null } | null;
  };
}

/** RTB module categories. */
export type ModuleCategory = "specific" | "general" | "complementary";

export interface ReportCardDocument {
  schema: number;
  card: {
    id: number;
    uuid: string;
    version: number;
    status: ReportCardStatus;
    term: string;
    academic_year: string;
    approved_at: string | null;
    published_at: string | null;
  };
  school: {
    name: string;
    address_line: string;
    contact_line?: string;
    /** A built-in logo's key. */
    logo?: string | null;
    /** The school's own card logo: a signed address, and its size in the brand kit. */
    logo_url?: string | null;
    logo_height?: number;
    logo_max_width?: number;
  };
  student: {
    id: number;
    name: string;
    registration_number: string | null;
    gender: string | null;
    class_group_id: number | null;
    class_name: string | null;
    grade_name: string | null;
    program_name: string | null;
  };
  scheme: {
    category_weights: Partial<Record<AssessmentCategory, number>>;
    pass_mark: number;
    bands: GradeBand[];
    show_position: boolean;
    show_class_average: boolean;
    show_subject_teacher: boolean;
    head_title: string;
    show_subject_rank?: boolean;
    show_competence?: boolean;
    competence_thresholds?: Record<ModuleCategory, number>;
  };
  groups: Array<{ name: string | null; subjects: DocumentSubject[] }>;
  summary: {
    average: number | null;
    grade: string | null;
    remark: string | null;
    total_marks: number;
    subjects_counted: number;
    subjects_passed: number;
    subjects_failed: number;
    position: number | null;
    position_of: number | null;
    class_average: number | null;
    modules_competent?: number;
    modules_nyc?: number;
  };
  attendance: { present: number; absent: number; excused: number; late: number; sick: number; total: number; source: "manual" | "imported" };
  attributes: AttributeItem[];
  comments: { class_teacher: string | null; head_teacher: string | null };
  next_term_begins_on: string | null;
  grades: SubjectGrade[];
  /** Behaviour (conduct) out of 40 (outside every total). */
  behaviour?: { mark: number | null; max: number };
  /** The builder (template) the card was made with; absent on old snapshots = normal. */
  builder?: ReportCardBuilderKind;
  /**
   * Marks still missing on the card. `counted` false: the school counts only
   * complete cards and a mark is missing, so the card has no position.
   */
  completeness?: { complete_marks_only: boolean; missing_marks: number; counted: boolean };
  /**
   * Report Card Studio: present when the class uses a published template. The
   * server's StudioDocPayload (template_version_id, result sliced to this
   * learner, brand, school, verification); read through studioPayloadOf().
   */
  studio?: unknown;
  qualification?: { rqf_level: string | null; trade: string | null; title: string | null; sector: string | null };
  /** TVET builder: the CAMIS layout's terms, year, school block and deliberation. */
  tvet?: {
    final: boolean;
    terms: Array<{
      term: string;
      current: boolean;
      totals: TvetTotals;
      position: number | null;
      position_of: number | null;
      conduct: number | null;
      comment: string | null;
    }>;
    annual: { total: number | null; max: number | null; pct: number | null; position: number | null; position_of: number | null; conduct: number | null } | null;
    school: { district: string; email: string; phone: string; headmaster: string };
    conditions: string[];
    decision: string | null;
    show_attendance: boolean;
    show_attributes: boolean;
  };
}

/** A counted assessment with marks that isn't mapped to the card (so it counts nowhere). */
export interface UnmappedMark {
  kind: "quiz" | "assignment" | "manual";
  id: number;
  title: string;
  subject_id: number;
  at: string | null;
  recorded: number;
  student_mark: { raw: number; max: number } | null;
  url: string;
  map_url: string;
}

export interface ReportCardData {
  report_card: ReportCardMeta;
  grades: SubjectGrade[];
  attributes: AttributeItem[];
  // Maps subject_id -> display name, resolved server-side from MIS.
  subject_names?: Record<number, string>;
  // Raw assessment mappings — used by the builder to pre-populate its state
  raw_assessments: AssessmentItem[];
  /** The full rendered card (absent on the provisional preview). */
  document?: ReportCardDocument;
  /** Staff only, draft cards: per subject id, marked assessments that aren't mapped. */
  unmapped?: Record<number, UnmappedMark[]>;
  /** What the caller may do with this card (absent on older servers = everything allowed). */
  access?: ReportCardAccess;
}

export interface ReportCardResponse {
  success: boolean;
  data: ReportCardData;
}

// ─── Provisional preview (GET /report-cards/preview/:studentId) ─────────────
// Mirrors server/src/services/reportCardPreview.service.ts.

export type PreviewSource = "report_card" | "subject_mapping" | "suggested" | "none";

export interface PreviewSubject {
  subject_id: number;
  name: string;
  source: PreviewSource;
  expected: number;
  recorded: number;
  completeness: number | null;
  weight_covered: number;
  total_so_far: number | null;
  running_percentage: number | null;
  categories: Partial<Record<AssessmentCategory, { expected: number; recorded: number; weight: number }>>;
  pending: Array<{ title: string; kind: AssessmentType; category: AssessmentCategory }>;
  pending_total: number;
}

export interface ReportCardPreviewMeta {
  is_provisional: true;
  card_exists: boolean;
  overall: {
    subjects: number;
    subjects_with_marks: number;
    expected: number;
    recorded: number;
    completeness: number | null;
    average_so_far: number | null;
    running_average: number | null;
  };
  subjects: PreviewSubject[];
}

export interface ReportCardPreviewData extends Omit<ReportCardData, "report_card"> {
  report_card: Omit<ReportCardMeta, "id" | "uuid" | "status"> & {
    id: number | null;
    uuid: string | null;
    status: ReportCardStatus | null;
  };
  preview: ReportCardPreviewMeta;
}

// ─── Helper: letter grade from total score ───────────────────────────────────

export interface GradeBand {
  min: number;
  letter: string;
  remark: string;
}

/** The scale NGA has always used; a school can set its own (GET /api/settings/grading). */
export const DEFAULT_GRADING_BANDS: GradeBand[] = [
  { min: 90, letter: "A", remark: "Distinction" },
  { min: 75, letter: "B", remark: "Merit" },
  { min: 60, letter: "C", remark: "Credit" },
  { min: 45, letter: "D", remark: "Pass" },
  { min: 0, letter: "F", remark: "Fail" },
];

let gradingBands: GradeBand[] = DEFAULT_GRADING_BANDS;
let bandsLoad: Promise<GradeBand[]> | null = null;

/** Load this school's scale once per page (the default stays on any failure). */
export function loadGradingBands(): Promise<GradeBand[]> {
  if (!bandsLoad) {
    bandsLoad = axios
      .get("/settings/grading")
      .then((res) => {
        const bands = res.data?.bands;
        if (Array.isArray(bands) && bands.length) {
          gradingBands = [...bands].sort((a: GradeBand, b: GradeBand) => b.min - a.min);
        }
        return gradingBands;
      })
      .catch(() => gradingBands);
  }
  return bandsLoad;
}

/** Tests only. */
export function setGradingBandsForTests(bands: GradeBand[] | null) {
  gradingBands = bands ?? DEFAULT_GRADING_BANDS;
  bandsLoad = bands ? Promise.resolve(gradingBands) : null;
}

export function scoreToLetterGrade(score: number, bands: GradeBand[] = gradingBands): { letter: string; remark: string } {
  for (const b of bands) if (score >= b.min) return { letter: b.letter, remark: b.remark };
  const last = bands[bands.length - 1] ?? DEFAULT_GRADING_BANDS[DEFAULT_GRADING_BANDS.length - 1];
  return { letter: last.letter, remark: last.remark };
}

// ─── Status display helpers ──────────────────────────────────────────────────

export const STATUS_META: Record<
  ReportCardStatus,
  { label: string; color: string; bg: string; border: string; dot: string; hint: string }
> = {
  draft: {
    label: "Draft",
    color: "text-amber-800 dark:text-amber-300",
    bg: "bg-amber-50 dark:bg-amber-900/20",
    border: "border-amber-200 dark:border-amber-700/50",
    dot: "bg-amber-500",
    hint: "Being prepared — marks, comment and attendance can change",
  },
  reviewed: {
    label: "Reviewed",
    color: "text-blue-800 dark:text-blue-200",
    bg: "bg-blue-50 dark:bg-blue-900/20",
    border: "border-blue-200 dark:border-blue-700/50",
    dot: "bg-blue-500",
    hint: "Checked by the class teacher — locked, waiting for approval",
  },
  approved: {
    label: "Approved",
    color: "text-blue-900 dark:text-blue-100",
    bg: "bg-blue-100 dark:bg-blue-800/30",
    border: "border-blue-300 dark:border-blue-600/60",
    dot: "bg-blue-700",
    hint: "Approved and frozen — not yet visible to the student",
  },
  published: {
    label: "Published",
    color: "text-emerald-800 dark:text-emerald-200",
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    border: "border-emerald-200 dark:border-emerald-700/50",
    dot: "bg-emerald-600",
    hint: "Visible to the student and parents",
  },
};

/** Status meta for any value (an old "saved" reads as draft). */
export const statusMeta = (s: string | null | undefined) =>
  STATUS_META[(s as ReportCardStatus) in STATUS_META ? (s as ReportCardStatus) : "draft"];

// ─── Annual (combined-terms) summary ──────────────────────────────────────────
// Read-only, computed on demand from the term report cards that already
// exist — there is no stored "annual" record.

export interface AnnualTermContribution {
  term: string;
  total_score: number;
}

export interface AnnualSubjectGrade {
  subject_id: number;
  annual_score: number;
  contributing_terms: AnnualTermContribution[];
}

export interface AnnualPerTerm {
  term: string;
  status: ReportCardStatus;
  attendance: { present: number; absent: number; late: number; excused?: number; sick?: number };
  attributes: AttributeItem[];
  grades: SubjectGrade[];
}

export interface AnnualReportCardData {
  student_id: number;
  academic_year: string;
  annual_grades: AnnualSubjectGrade[];
  subject_names?: Record<number, string>;
  per_term: AnnualPerTerm[];
  missing_terms: string[];
}

export interface AnnualReportCardResponse {
  success: boolean;
  data: AnnualReportCardData;
}

// ─── Admin cross-course reporting ─────────────────────────────────────────────

export interface AdminReportCardStudent {
  report_card_id: number;
  student_id: number;
  uuid: string;
  status: ReportCardStatus;
  version?: number;
  class_name?: string | null;
  name: string;
}

export interface AdminReportCardStudentsResponse {
  success: boolean;
  data: AdminReportCardStudent[];
  term: string;
  academic_year: string;
}

export interface AdminReportCardSummary {
  term: string;
  academic_year: string;
  total_report_cards: number;
  truncated: boolean;
  status_counts: { draft: number; reviewed: number; approved: number; published: number };
  overall_average: number | null;
  category_averages: Record<AssessmentCategory, number | null>;
  subject_averages: Array<{
    subject_id: number;
    subject_name: string;
    average_score: number;
    student_count: number;
  }>;
}

export interface AdminReportCardSummaryResponse {
  success: boolean;
  data: AdminReportCardSummary;
}

// ─── API service ──────────────────────────────────────────────────────────────

export class ReportCardApiService {
  static async saveBuilder(payload: BuilderSavePayload): Promise<BuilderSaveResponse> {
    const response = await axios.post("/report-cards/builder/save", payload);
    return response.data;
  }

  // Subject-wide mapping — no student_id; applies to every enrolled student.
  static async getSubjectMapping(params: {
    subject_id: number;
    term: string;
    academic_year: string;
  }): Promise<SubjectMappingResponse> {
    const response = await axios.get("/report-cards/subject-mapping", { params });
    return response.data;
  }

  /** Kinds of work inside each category: the school's weights, the subject's own, and what applies. */
  static async getComponentWeights(subjectId?: number): Promise<{ success: boolean; data: ComponentWeightsResponse }> {
    const response = await axios.get("/report-cards/component-weights", { params: subjectId ? { subject_id: subjectId } : {} });
    return response.data;
  }

  /** The school's default weights for every category (approvers). */
  static async saveDefaultComponentWeights(weights: ComponentWeights): Promise<{ success: boolean; data: { default: ComponentWeights } }> {
    const response = await axios.put("/report-cards/component-weights", { weights });
    return response.data;
  }

  /** A subject's own weights for one category; null goes back to the school's. */
  static async saveSubjectComponentWeights(
    subjectId: number,
    category: AssessmentCategory,
    weights: Record<string, number> | null,
  ): Promise<{ success: boolean; data: { subject: ComponentWeights | null; effective: ComponentWeights } }> {
    const response = await axios.put(`/report-cards/component-weights/subjects/${subjectId}`, { category, weights });
    return response.data;
  }

  static async saveSubjectMapping(
    payload: SubjectMappingSavePayload,
  ): Promise<SubjectMappingSaveResponse> {
    const response = await axios.post("/report-cards/subject-mapping/save", payload);
    return response.data;
  }

  /** Who typed what on a student's card for the term, newest first. */
  static async getEntryHistory(studentId: number, params: { term: string; academic_year: string }): Promise<{ success: boolean; data: { report_card_id: number | null; entries: EntryEvent[] } }> {
    const response = await axios.get(`/report-cards/student/${studentId}/entries`, { params });
    return response.data;
  }

  static async saveAttributes(payload: AttributesSavePayload): Promise<AttributesSaveResponse> {
    const response = await axios.post("/report-cards/attributes/save", payload);
    return response.data;
  }

  // Batch status overview for a list of student IDs in a given term/year.
  static async getCourseOverview(params: {
    term: string;
    academic_year: string;
    student_ids: number[];
  }): Promise<CourseOverviewResponse> {
    await loadGradingBands(); // letters below use the school's own scale
    const response = await axios.get("/report-cards/overview", {
      params: {
        term: params.term,
        academic_year: params.academic_year,
        student_ids: params.student_ids.join(","),
      },
    });
    return response.data;
  }

  // Subject-scoped batch: status + this-subject grade for a list of student IDs.
  static async getSubjectOverview(params: {
    subject_id: number;
    term: string;
    academic_year: string;
    student_ids: number[];
  }): Promise<SubjectOverviewResponse> {
    await loadGradingBands(); // letters below use the school's own scale
    const response = await axios.get("/report-cards/subject-overview", {
      params: {
        subject_id: params.subject_id,
        term: params.term,
        academic_year: params.academic_year,
        student_ids: params.student_ids.join(","),
      },
    });
    return response.data;
  }

  /** AI draft of the class-teacher comment ([NAME] in place of the name; nothing stored). */
  static async draftComment(body: {
    term: string;
    academic_year: string;
    subjects: Array<{ name: string; score: number | null }>;
    /** The overall percentage and position printed on the card (null = none yet). */
    overall?: number | null;
    position?: number | null;
    position_of?: number | null;
    attributes: Array<{ attribute_name: string; rating: AttributeRating }>;
    attendance?: "present" | "absent" | "late" | null;
    tone?: "encouraging" | "balanced" | "concise";
    current?: string | null;
    /** My AI: a one-off choice from AiSourceControl ("" = the person's default). */
    aiRoute?: string;
    /** "Open in my AI" / "Paste the answer" (prompt mode answers { success, handoff }). */
    aiHandoff?: import("./aiHandoffApi").AiHandoffRequest;
  }): Promise<{
    success: boolean;
    data: { comment: string; provider_used: string; ai?: AiAnswer | null };
    ai?: AiAnswer | null;
    handoff?: import("./aiHandoffApi").HandoffPayload;
  }> {
    const response = await axios.post(`/report-cards/ai-comment`, body);
    return response.data;
  }

  static async updateStatus(
    reportCardId: number,
    status: ReportCardStatus,
  ): Promise<{ success: boolean; data: { report_card_id: number; status: ReportCardStatus } }> {
    const response = await axios.patch(`/report-cards/${reportCardId}/status`, { status });
    return response.data;
  }

  static async getStudentReportCard(
    studentId: number,
    params?: { term?: string; academic_year?: string; /** "1": include the staff mapping guidance (unmapped marks). */ guide?: "1" },
  ): Promise<ReportCardResponse> {
    await loadGradingBands(); // letters below use the school's own scale
    const response = await axios.get(`/report-cards/student/${studentId}`, { params });
    return response.data;
  }

  /** Staff-only provisional card: works before the card exists or every mark is in. */
  static async getReportCardPreview(
    studentId: number,
    params?: { term?: string; academic_year?: string },
  ): Promise<{ success: boolean; data: ReportCardPreviewData }> {
    await loadGradingBands(); // letters below use the school's own scale
    const response = await axios.get(`/report-cards/preview/${studentId}`, { params });
    return response.data;
  }

  static async generatePdf(reportCardId: number): Promise<Blob> {
    const response = await axios.post(
      "/report-cards/generate-pdf",
      { report_card_id: reportCardId },
      { responseType: "blob" },
    );
    return response.data;
  }

  static async getAnnualReportCard(
    studentId: number,
    params: { academic_year: string; academic_year_id?: number },
  ): Promise<AnnualReportCardResponse> {
    await loadGradingBands(); // letters below use the school's own scale
    const response = await axios.get(`/report-cards/annual/${studentId}`, { params });
    return response.data;
  }

  static async generateAnnualPdf(params: {
    student_id: number;
    academic_year: string;
    academic_year_id?: number;
  }): Promise<Blob> {
    const response = await axios.post("/report-cards/annual/generate-pdf", params, {
      responseType: "blob",
    });
    return response.data;
  }

  // Admin: every report card for a term/year, sourced from the local DB.
  static async listAdminStudents(params: {
    term: string;
    academic_year: string;
  }): Promise<AdminReportCardStudentsResponse> {
    const response = await axios.get("/report-cards/admin/students", { params });
    return response.data;
  }

  // Admin: status counts + per-category + per-subject averages for a term/year.
  static async getAdminSummary(params: {
    term: string;
    academic_year: string;
  }): Promise<AdminReportCardSummaryResponse> {
    const response = await axios.get("/report-cards/admin/summary", { params });
    return response.data;
  }
}

// ─── Release rules and holds: what the caller may do with a card ─────────────
// Server: services/reportCardRelease.ts (decideCardAccess).

/** Why the server refused to show, download or print a card. */
export type ReportCardAccessCode = "NO_CARD" | "NOT_PUBLISHED" | "AUDIENCE_OFF" | "VIEW_HELD" | "DOWNLOAD_OFF" | "DOWNLOAD_HELD" | "PRINT_HELD";

/** Who is looking at the card (manager = reviews, approves or publishes it). */
export type ReportCardAudience = "student" | "parent" | "teacher" | "manager" | "admin";

export interface ReportCardAccess {
  audience: ReportCardAudience;
  can_download: boolean;
  download_code: ReportCardAccessCode | null;
  download_message: string | null;
}

const ACCESS_CODES: ReportCardAccessCode[] = ["NO_CARD", "NOT_PUBLISHED", "AUDIENCE_OFF", "VIEW_HELD", "DOWNLOAD_OFF", "DOWNLOAD_HELD", "PRINT_HELD"];

export const isReportCardAccessCode = (v: unknown): v is ReportCardAccessCode => ACCESS_CODES.includes(v as ReportCardAccessCode);

/** May the caller download or print? An answer without `access` (older server) allows it. */
export const canDownloadCard = (access: ReportCardAccess | null | undefined): boolean => access?.can_download !== false;

/** True when the card has no position because a mark is missing. */
export const isNotRanked = (doc: Pick<ReportCardDocument, "completeness"> | null | undefined): boolean => doc?.completeness?.counted === false;

export const NOT_RANKED_TEXT = "Not ranked: a mark is missing";

export interface ReportCardApiError {
  status: number | null;
  code: string | null;
  message: string | null;
}

/**
 * What the server said when a report card call failed. A PDF call asks for a
 * blob, so its error body arrives as a Blob holding the JSON: read it back.
 */
export async function readReportCardError(e: unknown): Promise<ReportCardApiError> {
  const response = (e as { response?: { status?: number; data?: unknown } } | null)?.response;
  let body: unknown = response?.data;
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    try {
      body = JSON.parse(await body.text());
    } catch {
      body = null;
    }
  }
  const b = body && typeof body === "object" ? (body as { code?: unknown; message?: unknown }) : null;
  return {
    status: typeof response?.status === "number" ? response.status : null,
    code: typeof b?.code === "string" ? b.code : null,
    message: typeof b?.message === "string" && b.message.trim() ? b.message : null,
  };
}

/**
 * Save a PDF the server returned. Anything that is not a PDF (a JSON error
 * that slipped through as a blob) is thrown in the same shape as a failed
 * call, so it is never written to a ".pdf" file.
 */
export async function savePdfBlob(blob: Blob, filename: string): Promise<void> {
  const type = (blob?.type ?? "").toLowerCase();
  if (!(blob instanceof Blob) || type.includes("json") || type.startsWith("text/")) {
    const refused = new Error("The server did not return a PDF") as Error & { response?: { data: unknown } };
    refused.response = { data: blob };
    throw refused;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
