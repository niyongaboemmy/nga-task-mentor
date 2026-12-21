import axios from "../utils/axiosConfig";
import type { CardHolds, CardStatus, ReleaseField, ReleaseSettings, ReleaseSource } from "./reportCardWorkflowApi";
import type { ReportCardBuilderKind } from "./reportCardApi";

/**
 * Report card controls API (server: controllers/reportCardRelease.controller.ts,
 * rules in services/reportCardRelease.ts):
 *
 *   release settings  who sees a published card and who counts in class figures:
 *                     the school's default, the whole school for one year or
 *                     one term, then a grade's and a class's own
 *                     (null = inherit: class -> grade -> term -> year -> school)
 *   holds             per student: view, download (the student and parents),
 *                     print (everyone), approval (left out of a round)
 *   subject weights   a subject's weight, edited on the sample card
 */

/** school = every year; year / term = the whole school for that period only. */
export type ReleaseScope = "school" | "year" | "term" | "grade" | "class_group";
export type PeriodScope = "year" | "term";
export interface ReleasePeriodLevel {
  own: ScopeValues;
  effective: ReleaseSettings;
  sources: Record<ReleaseField, ReleaseSource>;
}
/** A scope's own values: true / false, or null = inherited. */
export type ScopeValues = Record<ReleaseField, boolean | null>;

export interface ReleaseClass {
  class_group_id: number;
  name: string;
  grade_id: number | null;
  grade_name: string | null;
  program_name: string | null;
  own: ScopeValues;
  effective: ReleaseSettings;
  sources: Record<ReleaseField, ReleaseSource>;
  counts: { students: number; cards: number; published: number; approved: number; view_held: number; download_held: number; print_held: number; left_out: number; no_card?: number };
}

export interface ReleaseGrade {
  grade_id: number;
  name: string;
  own: ScopeValues;
  effective: ReleaseSettings;
  sources: Record<ReleaseField, ReleaseSource>;
  class_group_ids: number[];
  /** Published cards across the grade's classes (audiences can be chosen once there is one). */
  published: number;
}

export interface ReleaseOverview {
  term: string;
  academic_year: string;
  fields: ReleaseField[];
  school: ReleaseSettings;
  /** The whole school's own values for this year, and for this term. */
  period?: Record<PeriodScope, ReleasePeriodLevel>;
  grades: ReleaseGrade[];
  classes: ReleaseClass[];
  /** Which settings the caller may change. */
  can: Record<ReleaseField, boolean>;
  /** May the caller set view / download / print holds? */
  can_hold: boolean;
}

export interface AccessStudent {
  student_id: number;
  name: string;
  registration_number: string | null;
  /** false = no report card for this student this term: in no list, count or class figure. */
  on_card?: boolean;
  /** null = no card yet for this term (open the class once to create them). */
  card: { id: number; status: CardStatus; version: number; published_at: string | null; holds: CardHolds } | null;
}

export interface ClassAccess {
  class_group: { id: number; name: string; grade_id: number | null; grade_name: string | null };
  term: string;
  academic_year: string;
  students: AccessStudent[];
  /** Students of this class who get no report card this term. */
  no_card?: number;
  can_hold: boolean;
}

export interface StudentsOffResult {
  success: boolean;
  message: string;
  code?: string;
  data: { changed: number[]; refused: Array<{ student_id: number; code: string; message: string }>; students: Array<{ student_id: number; on_card: boolean }> };
}

export type HoldKind = "view" | "download" | "print" | "approval";

export interface HoldResult {
  report_card_id: number;
  student_id: number | null;
  ok: boolean;
  code?: string;
  message?: string;
  holds?: CardHolds;
}

export interface ControlEvent {
  id: number;
  scope: "school" | "year" | "term" | "grade" | "class_group" | "card";
  scope_id: number | null;
  class_group_id: number | null;
  report_card_id: number | null;
  student_id: number | null;
  student_name: string | null;
  /** A release field, or view_hold / download_hold / print_hold / approval_hold. */
  field: string;
  /** "on" | "off" | "inherited" */
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  actor_name: string | null;
  at: string;
}

export interface WeightSubject {
  subject_id: number;
  name: string;
  code: string | null;
  category: "specific" | "general" | "complementary" | null;
  /** The weight the school's card uses. */
  weight: number;
  /** school = set in Task Mentor; mis = the module's weight in MIS; default = none set. */
  source: "school" | "mis" | "default";
  mis_weight: number | null;
  override: number | null;
}

/** A subject on the report card settings page, with the terms it is switched off for. */
export interface TermSubject {
  subject_id: number;
  name: string;
  code: string | null;
  category: "specific" | "general" | "complementary" | null;
  /** How many classes take it this year. */
  classes: number;
  weight: number;
  weight_source: "school" | "mis" | "default";
  /** Names of the terms it is off for. */
  off_terms: string[];
  /** Term name -> assessments mapped to it (what stops counting while it is off). */
  mapped: Record<string, number>;
}

export interface SubjectTerms {
  academic_year: string;
  builder: ReportCardBuilderKind;
  terms: Array<{ term: string; off: number; frozen_cards: number }>;
  subjects: TermSubject[];
}

export interface SubjectWeights {
  builder: ReportCardBuilderKind;
  class_group_id: number | null;
  class_name: string | null;
  default_weight: number;
  limits: { min: number; max: number; step: number };
  subjects: WeightSubject[];
}

/** What a refusal means, in words for the person reading it. */
export const ACCESS_CODE_LABEL: Record<string, string> = {
  NO_CARD: "No report card this term",
  NOT_PUBLISHED: "Not published yet",
  AUDIENCE_OFF: "Not released yet",
  VIEW_HELD: "On hold",
  DOWNLOAD_OFF: "Download not available",
  DOWNLOAD_HELD: "Download on hold",
  PRINT_HELD: "Printing on hold",
};

/** The labels and help text of each release setting (one source for the page, the workbench and tooltips). */
export const RELEASE_COPY: Record<ReleaseField, { label: string; hint: string; tip: string }> = {
  complete_marks_only: {
    label: "Count only students with all marks",
    hint: "A student with a mark still missing is left out of the class average and positions.",
    tip: "On: only students whose every mapped mark is recorded (or marked absent or exempt) count in the class average, the positions and \"out of N\". A student with a mark missing still gets their report card like everyone else (reviewed, published, printed), only without a position. Off: every student with at least one mark counts and gets a position.",
  },
  audience_student: {
    label: "Students can see their card",
    hint: "Students open their published card from their dashboard.",
    tip: "Approving and publishing make a card official. This switch decides whether students can open it. Off: the card stays published, but students see \"Not released yet\", and so do their parents.",
  },
  audience_parent: {
    label: "Parents can see their child's card",
    hint: "Parents and guardians open the published card of their child. Needs \"Students can see their card\" on.",
    tip: "Decides whether a parent or guardian linked to the student can open the published card. Parents never see more than the student: when students cannot see the card, parents cannot either, whatever this switch says.",
  },
  audience_teacher: {
    label: "Teachers can see published cards",
    hint: "Teachers who don't review, approve or publish can open the final card.",
    tip: "Teachers always work on marks and comments. This switch decides whether a teacher who is not a reviewer, approver or publisher can open and download the final published card.",
  },
  student_download: {
    label: "Students and parents can download the PDF",
    hint: "Off: they read the card on screen only.",
    tip: "On: a student or parent who can open the card can also download its PDF. Off: the card is readable on screen, with no download. Staff exports are not affected.",
  },
};

export const ON_CARD_COPY = {
  label: "Gets a card",
  off: "No report card",
  tip: "Off: no report card for this student this term. They leave the class list, the missing marks, every dashboard and the class average and positions. Their marks stay saved.",
};

export const HOLD_COPY: Record<HoldKind, { label: string; on: string; tip: string }> = {
  view: {
    label: "Can view",
    on: "Viewing on hold",
    tip: "Off: this student and their parents can't open the card, even though it is published. They read that access is restricted until outstanding fees are cleared. Classmates are not affected.",
  },
  download: {
    label: "Can download",
    on: "Download on hold",
    tip: "Off: this student (and their parents) can read the card on screen but can't download the PDF.",
  },
  print: {
    label: "Can be printed",
    on: "Printing on hold",
    tip: "Off: nobody but the school's admins can print this card or get its PDF, and the class PDF skips it for everyone else. The card can still be read on screen.",
  },
  approval: {
    label: "In this round",
    on: "Left out",
    tip: "Left out: Review, Approve and Publish skip this student until you include them again. The reason is shown to everyone working on the class.",
  },
};

type ApiError = { response?: { status?: number; data?: { message?: string; code?: string; data?: unknown } } };

/** The server's own message for a failed call, or a fallback. */
export const controlsError = (e: unknown, fallback: string): string => (e as ApiError)?.response?.data?.message ?? (e instanceof Error && e.message ? e.message : fallback);

export const ReportCardControlsApi = {
  /** The school's default, every grade and every class with its own and effective settings. */
  async overview(params: { term: string; academic_year: string }): Promise<ReleaseOverview> {
    return (await axios.get("/report-cycles/release-settings", { params })).data.data;
  },
  /**
   * Change settings of a scope. null resets a grade's or a class's value to
   * inherited. Audience switches of a grade or class answer 409
   * NOTHING_PUBLISHED until a card there is published.
   */
  async saveRelease(body: {
    scope: ReleaseScope;
    scope_id?: number | null;
    term: string;
    academic_year: string;
    settings: Partial<Record<ReleaseField, boolean | null>>;
    reason?: string | null;
  }): Promise<{ scope: ReleaseScope; scope_id?: number; own?: ScopeValues; effective: ReleaseSettings; sources?: Record<ReleaseField, ReleaseSource> }> {
    return (await axios.put("/report-cycles/release-settings", body)).data.data;
  },
  /** One class's students with their card status and holds. */
  async classAccess(params: { class_group_id: number; term: string; academic_year: string }): Promise<ClassAccess> {
    return (await axios.get("/report-cycles/access", { params })).data.data;
  },
  /**
   * Put cards on hold or lift the hold. `true` = on hold. An approval hold
   * (leave out) needs a reason. A refused batch (409) still carries each card's result.
   */
  /**
   * Leave students off this term's report cards, or put them back. Off: the
   * student is in no class list, missing-marks count, dashboard or class figure
   * of the term and no card is issued; their marks stay saved.
   */
  async setStudentsOnCard(body: { term: string; academic_year: string; class_group_id: number; student_ids: number[]; on_card: boolean; reason?: string | null }): Promise<StudentsOffResult> {
    try {
      return (await axios.put("/report-cards/students-off", body)).data;
    } catch (e: unknown) {
      // A refused change (403 / 409) still says which students and why.
      const r = (e as ApiError).response;
      if (r?.data?.data && Array.isArray((r.data.data as { refused?: unknown }).refused)) return r.data as unknown as StudentsOffResult;
      throw e;
    }
  },

  async setHolds(body: { card_ids: number[]; holds: Partial<Record<HoldKind, boolean>>; reason?: string | null }): Promise<{
    success: boolean;
    message: string;
    data: { ok: number; failed: number; changed: number; results: HoldResult[] };
  }> {
    try {
      return (await axios.put("/report-cards/holds", body)).data;
    } catch (e: unknown) {
      const r = (e as ApiError).response;
      if (r?.status === 409 && (r.data?.data as { results?: unknown } | undefined)?.results) return r.data as never;
      throw e;
    }
  },
  /** Who changed which switch or hold, when and why (newest first). */
  async events(params: { term: string; academic_year: string; class_group_id?: number | null; limit?: number }): Promise<ControlEvent[]> {
    const { class_group_id, ...rest } = params;
    return (await axios.get("/report-cycles/control-events", { params: { ...rest, ...(class_group_id ? { class_group_id } : {}) } })).data.data.events;
  },
  /** The subjects a sample card lists (a class's own, else every subject) with the weight the card uses. */
  /** Every subject taught this year and the terms it is switched off for. */
  async subjectTerms(params: { academic_year: string; terms: string[] }): Promise<SubjectTerms> {
    return (await axios.get("/report-cards/subject-terms", { params: { academic_year: params.academic_year, terms: params.terms.join(",") } })).data.data;
  },
  /** Switch subjects on or off on the report card for one term. */
  async saveSubjectTerms(body: { academic_year: string; term: string; subject_ids: number[]; enabled: boolean }): Promise<{ message: string; changed: number[]; off: number[]; frozen_cards: number }> {
    const res = (await axios.put("/report-cards/subject-terms", body)).data;
    return { message: res.message, ...res.data };
  },
  async subjectWeights(classGroupId?: number | null): Promise<SubjectWeights> {
    return (await axios.get("/report-cards/subject-weights", { params: classGroupId ? { class_group_id: classGroupId } : {} })).data.data;
  },
  /** Normal card: a subject's weight in the overall average (null = back to 1). */
  async saveSubjectWeight(subjectId: number, weight: number | null): Promise<{ subject_id: number; weight: number }> {
    return (await axios.put(`/report-cards/subject-weights/${subjectId}`, { weight })).data.data;
  },
  /**
   * TVET card: the module's weight (a whole number 1-1000, kept in MIS; null
   * removes it). Any Task Mentor override of the module is removed with it, so
   * the saved value is the one the card uses.
   */
  async saveModuleWeight(subjectId: number, weight: number | null): Promise<{ id: number; weight: number; source: "mis" | "default"; override_removed: number | null }> {
    return (await axios.put(`/report-cards/subject-weights/${subjectId}/module`, { weight })).data.data;
  },
};
