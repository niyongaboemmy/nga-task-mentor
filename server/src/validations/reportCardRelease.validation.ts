import { z } from "zod";
import { MAX_SUBJECT_WEIGHT } from "../services/tenantSettings";

const term = z.string().trim().min(1, "term is required").max(50);
const year = z.string().trim().min(1, "academic_year is required").max(20);
const id = z.number().int().positive();
/** on, off, or null = inherit from the grade / the school. */
const tri = z.boolean().nullable().optional();
const reason = z.string().trim().max(500, "The reason is at most 500 characters").optional().nullable();

export const releaseSettingsSchema = z
  .object({
    // school = the default of every year; year / term = the whole school for that period only.
    scope: z.enum(["school", "year", "term", "grade", "class_group"] as const),
    scope_id: id.optional().nullable(),
    term,
    academic_year: year,
    settings: z
      .object({
        complete_marks_only: tri,
        audience_student: tri,
        audience_parent: tri,
        audience_teacher: tri,
        student_download: tri,
      })
      .strict()
      .refine((s) => Object.values(s).some((v) => v !== undefined), "Change at least one setting"),
    reason,
  })
  .superRefine((v, ctx) => {
    if ((v.scope === "grade" || v.scope === "class_group") && v.scope_id == null) {
      ctx.addIssue({ code: "custom", path: ["scope_id"], message: `Pick the ${v.scope === "grade" ? "grade" : "class"} these settings are for` });
    }
  });

export const holdsSchema = z
  .object({
    card_ids: z.array(id).min(1, "Pick at least one student").max(500, "At most 500 students at a time"),
    holds: z
      .object({
        view: z.boolean().optional(),
        download: z.boolean().optional(),
        print: z.boolean().optional(),
        approval: z.boolean().optional(),
      })
      .strict()
      .refine((h) => Object.values(h).some((v) => typeof v === "boolean"), "Say which hold to change"),
    reason,
  })
  .superRefine((v, ctx) => {
    // Leaving a student out of a round is a decision others must be able to read.
    if (v.holds.approval === true && (v.reason ?? "").trim().length < 3) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "Say why this student is left out (at least 3 characters)" });
    }
  });

/** PUT /report-cards/students-off: who gets (or does not get) a report card this term. */
export const studentsOffSchema = z
  .object({
    term,
    academic_year: year,
    class_group_id: id,
    student_ids: z.array(id).min(1, "Pick at least one student").max(500, "At most 500 students at a time"),
    on_card: z.boolean({ error: "Say whether the students get a report card" }),
    reason,
  })
  .strict();
export type StudentsOffPayload = z.infer<typeof studentsOffSchema>;

const weightNumber = z
  .number({ error: "The weight must be a number" })
  .finite("The weight must be a number")
  .gt(0, "The weight must be more than 0")
  .max(MAX_SUBJECT_WEIGHT, `The weight is at most ${MAX_SUBJECT_WEIGHT}`);

/** A subject's weight in the overall average, or a module's own Task Mentor weight; null removes it. */
export const subjectWeightSchema = z.object({ weight: weightNumber.nullable() }).strict();

/** A module's weight in MIS: a whole number from 1 to 1000; null removes it. */
export const moduleWeightSchema = z
  .object({ weight: weightNumber.refine((n) => Number.isInteger(n), "The module weight is a whole number from 1 to 1000").nullable() })
  .strict();

const pct = z.number().finite().min(0).max(100);

/** PUT /report-cards/scheme: every field optional (a partial body updates only what it carries), each of the right type. */
const schemeBody = z.object({
  builder: z.enum(["normal", "tvet"] as const).optional(),
  category_weights: z.object({ CW: pct.optional(), HW: pct.optional(), MD: pct.optional(), EOT: pct.optional() }).optional(),
  pass_mark: pct.optional(),
  attributes: z.array(z.string().trim().max(100, "Attribute names are at most 100 characters")).max(16, "Give between 1 and 16 attributes.").optional(),
  subject_groups: z
    .array(z.object({ name: z.string().trim().min(1, "Each subject group needs a name").max(60), subject_ids: z.array(id).max(300).optional() }))
    .max(10, "At most 10 subject groups")
    .optional(),
  show_position: z.boolean().optional(),
  show_subject_rank: z.boolean().optional(),
  show_class_average: z.boolean().optional(),
  show_subject_teacher: z.boolean().optional(),
  show_competence: z.boolean().optional(),
  competence_thresholds: z.object({ specific: pct.optional(), general: pct.optional(), complementary: pct.optional() }).optional(),
  head_title: z.string().max(200).optional(),
  require_distinct_approver: z.boolean().optional(),
  tvet: z.record(z.string(), z.unknown()).optional(),
  release: z
    .object({
      complete_marks_only: z.boolean().optional(),
      audience_student: z.boolean().optional(),
      audience_parent: z.boolean().optional(),
      audience_teacher: z.boolean().optional(),
      student_download: z.boolean().optional(),
    })
    .strict()
    .optional(),
  subject_weights: z.record(z.string().regex(/^\d+$/, "Subject weights are keyed by subject id"), weightNumber).optional(),
});

/** The page sends { scheme }; older callers send the scheme itself. */
export const schemeSaveSchema = z.union([z.object({ scheme: schemeBody }), schemeBody]);

const componentMap = z.record(z.string().max(40), z.number().finite().min(0).max(100));
/** PUT /report-cards/component-weights { weights: { CATEGORY: { kind: weight } } } */
export const defaultComponentWeightsSchema = z.object({ weights: z.record(z.string().max(10), componentMap) });
/** PUT /report-cards/component-weights/subjects/:id { category, weights | null } */
export const subjectComponentWeightsSchema = z.object({ category: z.string().trim().min(1).max(10), weights: componentMap.nullable().optional() });

/** PUT /report-cards/templates/school: text fields only (the controller keeps the known ones). */
export const schoolProfileSchema = z.record(z.string().max(60), z.union([z.string().max(300), z.null()]));

/** POST /report-cards/templates/map-formative */
export const mapFormativeSchema = z.object({ dry_run: z.boolean().optional() });

export type ReleaseSettingsPayload = z.infer<typeof releaseSettingsSchema>;
export type HoldsPayload = z.infer<typeof holdsSchema>;

/** Switch subjects on or off on the report card for one term. */
export const subjectTermsSchema = z
  .object({
    academic_year: year,
    term,
    subject_ids: z.array(id).min(1, "Pick at least one subject").max(300, "Change at most 300 subjects at once"),
    enabled: z.boolean(),
  })
  .strict();
export type SubjectTermsPayload = z.infer<typeof subjectTermsSchema>;
