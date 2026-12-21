import { z } from "zod";

const assessmentItemSchema = z.object({
  subject_id: z.number().int().positive("subject_id must be a positive integer"),
  assessment_type: z.enum(["quiz", "assignment", "manual"] as const),
  assessment_id: z.number().int().positive("assessment_id must be a positive integer"),
  category: z.enum(["CW", "HW", "MD", "EOT", "IA", "FA", "CA"] as const),
});

// assessments can be empty — allows initializing a report card record before
// any assessments are dragged in (instructor opens builder for the first time).
export const builderSaveSchema = z.object({
  student_id: z.number().int().positive("student_id must be a positive integer"),
  term: z.string().trim().min(1, "term is required").max(50),
  academic_year: z.string().trim().min(1, "academic_year is required").max(20),
  assessments: z.array(assessmentItemSchema).min(0),
});

// Subject-wide mapping: no student_id — one save applies to every student
// currently enrolled in the subject for this term/year (see
// reportCard.controller.ts::saveSubjectMapping).
const subjectMappingItemSchema = z.object({
  assessment_type: z.enum(["quiz", "assignment", "manual"] as const),
  assessment_id: z.number().int().positive("assessment_id must be a positive integer"),
  category: z.enum(["CW", "HW", "MD", "EOT", "IA", "FA", "CA"] as const),
});

export const subjectMappingSaveSchema = z.object({
  subject_id: z.number().int().positive("subject_id must be a positive integer"),
  term: z.string().trim().min(1, "term is required").max(50),
  academic_year: z.string().trim().min(1, "academic_year is required").max(20),
  assessments: z.array(subjectMappingItemSchema).min(0),
});

const attributeItemSchema = z.object({
  attribute_name: z.string().trim().min(1, "attribute_name is required").max(100),
  rating: z.enum(["Excellent", "Very good", "Good"] as const),
});

export const attributesSaveSchema = z.object({
  student_id: z.number().int().positive("student_id must be a positive integer"),
  term: z.string().trim().min(1, "term is required").max(50),
  academic_year: z.string().trim().min(1, "academic_year is required").max(20),
  class_teacher_comment: z.string().trim().max(2000).optional().nullable(),
  /** Written only by reviewers/approvers (ignored for anyone else). */
  head_teacher_comment: z.string().trim().max(2000).optional().nullable(),
  // Day counts for the term; omitted = unchanged.
  attendance_present: z.number().int().min(0, "attendance_present cannot be negative").max(400).optional(),
  attendance_absent: z.number().int().min(0, "attendance_absent cannot be negative").max(400).optional(),
  attendance_late: z.number().int().min(0, "attendance_late cannot be negative").max(400).optional(),
  attendance_excused: z.number().int().min(0, "attendance_excused cannot be negative").max(400).optional(),
  attendance_sick: z.number().int().min(0, "attendance_sick cannot be negative").max(400).optional(),
  attendance_source: z.enum(["manual", "imported"] as const).optional(),
  /** Behaviour out of 40 (RTB/CAMIS card); null clears it, omitted = unchanged. */
  behaviour_mark: z.number().min(0, "Behaviour can't be negative").max(40, "Behaviour is out of 40").nullable().optional(),
  /** Ratings are optional: an empty list saves the comment and attendance with none. */
  attributes: z.array(attributeItemSchema).max(16),
  /** How the comment was made, for the entry history: typed, or started from an AI draft. */
  comment_source: z.enum(["teacher", "ai_draft"] as const).optional(),
});

export const generatePdfSchema = z.object({
  report_card_id: z.number().int().positive("report_card_id must be a positive integer"),
});

// Legacy status change, mapped onto workflow actions in the controller
// ("saved" = the old "marked complete", now a review).
export const updateStatusSchema = z.object({
  status: z.enum(["draft", "saved", "reviewed", "approved", "published"] as const),
  reason: z.string().trim().max(500).optional(),
});

export type BuilderSavePayload = z.infer<typeof builderSaveSchema>;
export type SubjectMappingSavePayload = z.infer<typeof subjectMappingSaveSchema>;
export type AttributesSavePayload = z.infer<typeof attributesSaveSchema>;
export type GeneratePdfPayload = z.infer<typeof generatePdfSchema>;
export type UpdateStatusPayload = z.infer<typeof updateStatusSchema>;

/** POST /api/report-cards/ai-comment */
export const aiCommentSchema = z.object({
  term: z.string().trim().min(1).max(50),
  academic_year: z.string().trim().min(1).max(20),
  subjects: z.array(z.object({ name: z.string().trim().min(1).max(120), score: z.number().min(0).max(100).nullable() })).max(30).optional().default([]),
  overall: z.number().min(0).max(100).nullable().optional(),
  position: z.number().int().min(1).max(5000).nullable().optional(),
  position_of: z.number().int().min(1).max(5000).nullable().optional(),
  attributes: z.array(z.object({ attribute_name: z.string().trim().min(1).max(100), rating: z.enum(["Excellent", "Very good", "Good"] as const) })).max(20).optional().default([]),
  attendance: z.enum(["present", "absent", "late"] as const).nullable().optional(),
  tone: z.enum(["encouraging", "balanced", "concise"] as const).optional(),
  current: z.string().max(2000).nullable().optional(),
  provider: z.string().max(40).nullable().optional(),
});
