// DO NOT EDIT - synced from shared/report-card-engine/src/requirements.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:9dba01217011cf2eb1698ee7546d4372716525594696a155ba0916d9a937af5e
/**
 * What has to be entered before a card can be approved (plan 11.1), derived
 * from the template: teachers are never asked for something the card does
 * not print, and everything it prints is computed, synced or asked for in
 * one place. The workbench grid, completeness checks and reminders all read
 * this one list.
 */

import { tokensIn } from "./format";
import { ROLE_LABELS } from "./registry";
import type { Block, CardKind, Requirement, TemplateDefinition } from "./types";

export interface RequirementsContext {
  /** Comment texts the card may print (bank, AI drafts); enables the preferred-name requirement. */
  commentTexts?: string[];
}

const visible = (def: TemplateDefinition, type: Block["type"]) => def.layout.blocks.filter((b) => b.type === type && !b.hidden);

/**
 * What a card needs. Of what is entered per learner, only the comments (and a
 * manual decision, or a field the school marked as required) must be there:
 * conduct, ratings and the registration number print when known and never hold
 * a class back. Marks and attendance are asked for, but the gates skip them.
 */
export function requirements(def: TemplateDefinition, cardKind: CardKind, ctx: RequirementsContext = {}): Requirement[] {
  const out: Requirement[] = [];
  const tb = def.layout.table;
  const annual = cardKind === "annual";
  const sumScaled = def.calculation.term_total.op === "sum_scaled";

  // Marks per component (existing marks entry + mapping).
  for (const c of def.structure.components) {
    out.push({
      key: `marks:${c.code}`,
      kind: "marks",
      label: `${c.label} (${c.code}) marks`,
      level: "learner_subject_component",
      entered_by: "subject_teacher",
      source: "marks",
      required: true,
      storage: "marks",
      validation: { type: "marks", min: 0 },
      help: `Assessments mapped to ${(c.reads && c.reads.length ? c.reads : [c.code]).join(", ")}. Absent counts as 0; exempt is left out.`,
      meta: { component: c.code, reads: c.reads && c.reads.length ? c.reads : [c.code] },
    });
  }

  if (tb.summary.indexOf("conduct") >= 0) {
    const max = def.structure.conduct_max || 40;
    out.push({
      key: "conduct",
      kind: "conduct",
      label: "Conduct mark",
      level: "learner_term",
      entered_by: "class_teacher",
      source: "workbench",
      required: false,
      storage: "column:behaviour_mark",
      validation: { type: "number", min: 0, max, step: 0.5 },
      help: `Optional. Conduct out of ${max}, entered by the class teacher each term.`,
    });
  }

  if (tb.trailing.indexOf("comment") >= 0) {
    const maxChars = def.structure.comments.max_chars || 220;
    out.push({
      key: "subject_comment",
      kind: "subject_comment",
      label: "Comment per subject",
      level: "learner_subject",
      entered_by: "subject_teacher",
      source: "workbench",
      required: true,
      storage: "table:report_card_subject_comments",
      validation: { type: "text", minChars: 10, maxChars },
      help: `10 to ${maxChars} characters, written by the subject teacher. AI drafts are allowed under the school's AI policy and stay marked until approved.`,
    });
  }

  if (tb.summary.indexOf("term_comment") >= 0) {
    out.push({
      key: "term_comment",
      kind: "term_comment",
      label: "Class trainer's comment",
      level: "learner_term",
      entered_by: "class_teacher",
      source: "workbench",
      required: true,
      // The current term's comment is the card's class_teacher_comment column.
      storage: "column:class_teacher_comment",
      validation: { type: "text", minChars: 10, maxChars: 200 },
      help: "One comment per term from the class teacher, 10 to 200 characters.",
    });
  }

  for (const b of visible(def, "comments")) {
    const who = b.who || [];
    if (who.indexOf("class_teacher") >= 0 && !out.some((r) => r.key === "class_teacher_comment"))
      out.push({
        key: "class_teacher_comment",
        kind: "class_teacher_comment",
        label: "Class teacher's comment",
        level: "learner",
        entered_by: "class_teacher",
        source: "workbench",
        required: true,
        storage: "column:class_teacher_comment",
        validation: { type: "text", minChars: 10, maxChars: 300 },
        help: "The class teacher's comment on the whole card, 10 to 300 characters.",
      });
    if (who.indexOf("head_teacher") >= 0 && !out.some((r) => r.key === "head_teacher_comment"))
      out.push({
        key: "head_teacher_comment",
        kind: "head_teacher_comment",
        label: "Head teacher's comment",
        level: "learner",
        entered_by: "head_teacher",
        source: "workbench",
        required: true,
        storage: "column:head_teacher_comment",
        validation: { type: "text", minChars: 10, maxChars: 300 },
        help: "The head teacher's comment, 10 to 300 characters.",
      });
  }

  const dec = def.calculation.decision;
  if (visible(def, "decision").length && dec.mode === "manual" && (annual || dec.on === "term")) {
    out.push({
      key: "decision",
      kind: "decision",
      label: "Decision",
      level: "learner",
      entered_by: "class_teacher",
      source: "workbench",
      required: true,
      storage: "column:decision",
      validation: { type: "select", options: dec.options.slice() },
      help: "The class teacher proposes the decision; the reviewer approves it.",
    });
  }

  if (visible(def, "attendance").length)
    out.push({
      key: "attendance",
      kind: "attendance",
      label: "Attendance",
      level: "learner_term",
      entered_by: "sync",
      source: "tendo",
      required: true,
      storage: "column:attendance_*",
      validation: { type: "number", min: 0 },
      help: "Synced from Tendo. Present + absent can't exceed the school days; refresh before approval.",
    });

  if (visible(def, "attributes").length)
    out.push({
      key: "attributes",
      kind: "attributes",
      label: "Learner attributes",
      level: "learner_attribute",
      entered_by: "class_teacher",
      source: "workbench",
      required: false,
      storage: "table:report_card_attributes",
      validation: { type: "select" },
      help: "Optional. A rating from the school's scale for each attribute.",
    });

  if (visible(def, "next_term").length)
    out.push({
      key: "next_term",
      kind: "next_term",
      label: "Next term begins",
      level: "school_term",
      entered_by: "admin",
      source: "cycle",
      required: true,
      storage: "column:report_cycles.next_term_begins_on",
      validation: { type: "date" },
      help: "Set in the report cycle; a date after the term ends.",
    });

  // Signatures and stamp images (a blank line prints without them).
  const roles = new Set<string>();
  for (const b of [...visible(def, "signatures"), ...visible(def, "grading_scale")]) for (const r of b.signatures || []) roles.add(r);
  roles.forEach((role) => {
    if (role === "parent") return; // signed by hand at home
    out.push({
      key: `signature:${role}`,
      kind: "signature",
      label: `${ROLE_LABELS[role] || role}'s signature`,
      level: "school",
      entered_by: "admin",
      source: "brand",
      required: false,
      storage: `brand:signatures.${role}`,
      validation: { type: "asset" },
      help: "An image of the signature, uploaded in the brand kit. Without it the card prints a line to sign.",
      meta: { role },
    });
  });
  if (roles.size)
    out.push({
      key: "stamp",
      kind: "stamp",
      label: "School stamp",
      level: "school",
      entered_by: "admin",
      source: "brand",
      required: false,
      storage: "brand:stamp",
      validation: { type: "asset" },
      help: "Printed over the head's signature.",
    });
  if (visible(def, "header").length)
    out.push({
      key: "logo",
      kind: "logo",
      label: "School logo",
      level: "school",
      entered_by: "admin",
      source: "brand",
      required: false,
      storage: "brand:logo",
      validation: { type: "asset" },
      help: "Replaces the crest in the header.",
    });

  const gov = visible(def, "header").some((b) => b.variant === "government" || b.variant === "official_table");
  if (gov || visible(def, "qualification").length)
    out.push({
      key: "school_details",
      kind: "school_details",
      label: "Qualification and school details",
      level: "school",
      entered_by: "admin",
      source: "mis",
      required: true,
      storage: "mis:school_profile",
      validation: { type: "text", minChars: 1 },
      help: "Qualification, trade, RQF level, sector, district and head teacher, from the MIS school profile.",
    });

  if (sumScaled)
    out.push({
      key: "module_weight",
      kind: "module_weight",
      label: "Module weight",
      level: "subject",
      entered_by: "admin",
      source: "mis",
      required: true,
      storage: "mis:subject.module_weight",
      validation: { type: "number", min: 1, max: 1000 },
      help: "Learning hours (credits × 10), from MIS; the school may override it.",
    });

  if (visible(def, "identity").some((b) => (b.fields || []).indexOf("registration") >= 0))
    out.push({
      key: "registration",
      kind: "registration",
      label: "Registration number",
      level: "learner",
      entered_by: "admin",
      source: "mis",
      required: false,
      storage: "mis:student.registration_number",
      validation: { type: "text", minChars: 1 },
      help: "The learner's registration (SDMS) number, from MIS.",
    });

  if ((ctx.commentTexts || []).some((t) => tokensIn(t).indexOf("student.preferred_name") >= 0))
    out.push({
      key: "preferred_name",
      kind: "preferred_name",
      label: "Preferred name",
      level: "learner",
      entered_by: "admin",
      source: "mis",
      required: false,
      storage: "mis:student.preferred_name",
      validation: { type: "text", minChars: 1, maxChars: 40 },
      help: "Used in comments. Falls back to the first name, with a warning.",
    });

  // School-defined fields, when a custom_fields block prints them.
  const fieldBlocks = visible(def, "custom_fields");
  if (fieldBlocks.length) {
    const listed = new Set<string>();
    let all = false;
    for (const b of fieldBlocks) {
      if (!b.fields || !b.fields.length) all = true;
      else b.fields.forEach((k) => listed.add(k));
    }
    for (const f of def.structure.fields || []) {
      if (!all && !listed.has(f.key)) continue;
      if (f.period === "year" && !annual) continue;
      out.push({
        key: `field:${f.key}`,
        kind: "custom_field",
        label: f.label,
        level: f.level === "class" ? (f.period === "year" ? "class_year" : "class_term") : f.period === "year" ? "learner_year" : "learner_term",
        entered_by: f.enteredBy,
        source: "workbench",
        required: !!f.required,
        storage: `input:field:${f.key}`,
        validation: {
          type: f.type,
          min: f.min,
          max: f.max,
          step: f.step,
          maxChars: f.type === "text" ? f.maxChars || 200 : undefined,
          options: f.type === "select" ? (f.options || []).slice() : undefined,
        },
        help: f.help || `Entered by the ${f.enteredBy.replace("_", " ")}.`,
        meta: { field: f.key },
      });
    }
  }
  return out;
}

/** Check one entered value against its requirement (V22). Returns an error message, or null when valid. */
export function checkRequirementValue(req: Requirement, value: unknown): string | null {
  const v = req.validation;
  if (value == null || value === "") return req.required ? "This is required." : null;
  switch (v.type) {
    case "number": {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n)) return "Enter a number.";
      if (v.min != null && n < v.min) return `At least ${v.min}.`;
      if (v.max != null && n > v.max) return `At most ${v.max}.`;
      if (v.step != null && v.step > 0) {
        const steps = (n - (v.min || 0)) / v.step;
        if (Math.abs(steps - Math.round(steps)) > 1e-9) return `Use steps of ${v.step}.`;
      }
      return null;
    }
    case "text": {
      if (typeof value !== "string") return "Enter text.";
      const t = value.trim();
      if (v.minChars != null && t.length < v.minChars) return `At least ${v.minChars} characters.`;
      if (v.maxChars != null && t.length > v.maxChars) return `At most ${v.maxChars} characters.`;
      if (/\{\{[^}]*$|^[^{]*\}\}/.test(t) || /\{\{\s*\}\}/.test(t)) return "A {{token}} is not closed.";
      return null;
    }
    case "select":
      if (typeof value !== "string") return "Pick an option.";
      return v.options && v.options.length && v.options.indexOf(value) < 0 ? "Pick one of the options." : null;
    case "date": {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || isNaN(Date.parse(value))) return "Enter a date (YYYY-MM-DD).";
      return null;
    }
    case "boolean":
      return typeof value === "boolean" ? null : "Yes or no.";
    default:
      return null;
  }
}
