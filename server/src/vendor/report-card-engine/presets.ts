// DO NOT EDIT - synced from shared/report-card-engine/src/presets.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:ff4b1143c15cd1d30faed01843a30aebdde5645ae13dc1097321edb4a66e65f7
/**
 * Presets (Normal, TVET, Cambridge) and the invented sample classes the
 * Studio previews with and the engine checks run on.
 *
 * All people, schools and IDs here are invented. The marks of learners
 * "Amani Keza" and "Teta Ineza" reuse the mark patterns of two printed
 * Cambridge cards (Sample G1 and Sample G6) so the checks can compare the
 * engine against numbers a real card printed. No real names are used.
 */

import { ensureVerification } from "./verification";
import type { CohortData, CohortStudent, CohortSubject, GradeBandDef, TemplateDefinition } from "./types";

export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// ─── school (invented) ──────────────────────────────────────────────────────

export interface SampleSchool {
  name: string;
  tagline: string;
  phone: string;
  email: string;
  website: string;
  district: string;
  head_name: string;
  country_line: string;
  ministry_line: string;
  code?: string;
  verify_base?: string;
}

export const SCHOOL: SampleSchool = {
  name: "Hillside Academy",
  tagline: "Learning for life",
  phone: "+250 700 000 000",
  email: "office@hillside.example",
  website: "www.hillside.example",
  district: "Sample District",
  head_name: "J. Head Teacher",
  country_line: "REPUBLIC OF RWANDA",
  ministry_line: "MINISTRY OF EDUCATION",
};

// ─── grading bands ──────────────────────────────────────────────────────────

export const BANDS: Record<"cambridge" | "general", GradeBandDef[]> = {
  cambridge: [
    { letter: "A*", min: 90 },
    { letter: "A", min: 80 },
    { letter: "B", min: 70 },
    { letter: "C", min: 60 },
    { letter: "D", min: 50 },
    { letter: "E", min: 40 },
    { letter: "F", min: 30 },
    { letter: "G", min: 20 },
    { letter: "U", min: 0 },
  ],
  general: [
    { letter: "A", min: 80, remark: "Excellent" },
    { letter: "B", min: 70, remark: "Very good" },
    { letter: "C", min: 60, remark: "Good" },
    { letter: "D", min: 50, remark: "Satisfactory" },
    { letter: "E", min: 40, remark: "Fair" },
    { letter: "F", min: 0, remark: "Fail" },
  ],
};

// ─── presets ────────────────────────────────────────────────────────────────

export type PresetKey = "cambridge" | "tvet" | "normal";
export const PRESET_KEYS: PresetKey[] = ["normal", "tvet", "cambridge"];

export const PRESETS: Record<PresetKey, TemplateDefinition> = {
  cambridge: {
    key: "cambridge",
    name: "Cambridge annual",
    dataset: "primary",
    structure: {
      components: [
        { code: "CW", label: "Class work", weight: 15, reads: ["CW"] },
        { code: "HW", label: "Homework", weight: 10, reads: ["HW"] },
        { code: "MD", label: "Mid-term", weight: 25, reads: ["MD"] },
        { code: "EOT", label: "End of term", weight: 50, reads: ["EOT"] },
      ],
      subject_groups: [
        { key: "core", label: "Core subjects", counts_in_average: true },
        { key: "non_core", label: "Non Core Subjects", counts_in_average: true },
      ],
      comments: { per_subject: true, per_term: false, class_teacher: false, head_teacher: false },
    },
    calculation: {
      term_total: { op: "weighted_mean", scale_to: 100 },
      annual: { op: "sum_of_terms", term_weights: { 1: 1, 2: 1, 3: 1 } },
      grade: { type: "band", bands: clone(BANDS.cambridge), band_set: "cambridge", pass_mark: 50 },
      overall: { weighting: "equal" },
      rank: { enabled: false },
      decision: { mode: "manual", on: "annual", options: ["Promoted", "Advised to repeat", "Dismissed"], rule: "average_at_least", threshold: 50 },
    },
    layout: {
      page: { size: "A4", orientation: "landscape", font: "serif" },
      table: {
        leading: [],
        period: ["total", "grade", "class_avg"],
        annual: ["total", "grade", "class_avg"],
        trailing: ["comment", "teacher"],
        summary: ["overall"],
        group_bands: true,
        not_enrolled: "collapse",
        formats: { total: "auto1", pct: "fixed2", class_avg: "fixed2", overall: "fixed2" },
      },
      labels: {
        total: "TOT",
        grade: "G.R",
        class_avg: "C.A",
        pct: "%",
        max: "MAX",
        weight: "W",
        comment: "Comment",
        teacher: "Teacher",
        overall: "Overall Average",
        totals: "Totals",
        position: "Position",
        conduct: "Conduct",
        subjects: "SUBJECTS",
        annual: "Annual",
      },
      blocks: [
        { id: "b1", type: "header", variant: "crest_contacts_accreditation", accreditation: true, show_tagline: true },
        { id: "b2", type: "title", termly: "STUDENT TERM REPORT", annual: "STUDENT ANNUAL REPORT" },
        { id: "b3", type: "identity", fields: ["name", "class", "registration", "year"], field_labels: { class: "GRADE" } },
        { id: "b4", type: "results_table" },
        { id: "b5", type: "decision", style: "checkboxes" },
        { id: "b6", type: "grading_scale", signatures: ["class_teacher", "principal"] },
        { id: "b7", type: "key" },
        { id: "b11", type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true },
        { id: "b8", type: "footer_contacts" },
      ],
    },
  },

  tvet: {
    key: "tvet",
    name: "TVET (RTB / CAMIS style)",
    dataset: "tvet",
    structure: {
      components: [
        { code: "FA", label: "Formative assessment", weight: 100, reads: ["FA", "CW", "HW", "MD"] },
        { code: "IA", label: "Integrated assessment", weight: 100, reads: ["IA"] },
        { code: "CA", label: "Comprehensive assessment", weight: 100, reads: ["CA", "EOT"] },
      ],
      subject_groups: [
        { key: "complementary", label: "COMPLEMENTARY MODULES", counts_in_average: true },
        { key: "general", label: "CORE MODULES · GENERAL", counts_in_average: true },
        { key: "specific", label: "CORE MODULES · SPECIFIC", counts_in_average: true },
      ],
      comments: { per_subject: false, per_term: true, class_teacher: false, head_teacher: false },
    },
    calculation: {
      term_total: { op: "sum_scaled", default_weight: 100 },
      annual: { op: "sum_of_terms", term_weights: { 1: 1, 2: 1, 3: 1 } },
      grade: {
        type: "competence",
        thresholds: { specific: 70, general: 50, complementary: 50 },
        default_threshold: 50,
        bands: clone(BANDS.general),
        band_set: "general",
      },
      overall: { weighting: "by_max" },
      rank: { enabled: true },
      decision: { mode: "rule", on: "annual", rule: "all_passed", options: ["Promoted", "Re-assessment required"], threshold: 50 },
    },
    layout: {
      page: { size: "A4", orientation: "portrait", font: "sans" },
      table: {
        leading: ["weight"],
        period: ["comp:FA", "comp:IA", "comp:CA", "total", "pct", "grade"],
        annual: ["total", "pct", "grade"],
        trailing: [],
        summary: ["totals", "overall", "position", "conduct", "term_comment"],
        group_bands: true,
        result_group: true,
        not_enrolled: "collapse",
        formats: { total: "auto2", pct: "fixed1", class_avg: "fixed1", overall: "fixed1", comp: "auto2" },
      },
      labels: {
        total: "TO",
        grade: "C/NYC",
        class_avg: "C.A",
        pct: "%",
        max: "MAX",
        weight: "W",
        comment: "Comment",
        teacher: "Trainer",
        overall: "PERCENTAGE",
        totals: "TOTALS",
        position: "POSITION",
        conduct: "Conduct /40",
        subjects: "MODULES",
        annual: "ANNUAL",
        term_comment: "Class trainer's comment",
        annual_total: "AT",
      },
      blocks: [
        { id: "b1", type: "header", variant: "government", accreditation: false, show_tagline: false },
        { id: "b2", type: "title", termly: "LEARNER'S ASSESSMENT REPORT", annual: "LEARNER'S ASSESSMENT REPORT" },
        { id: "b3", type: "identity", fields: ["year", "class", "name", "registration"], field_labels: { name: "LEARNER'S NAME", registration: "SDMS ID" } },
        { id: "b9", type: "qualification" },
        { id: "b4", type: "results_table" },
        { id: "b10", type: "deliberation" },
        { id: "b5", type: "decision", style: "statement" },
        { id: "b7", type: "key" },
        { id: "b6", type: "signatures", signatures: ["headmaster"] },
        { id: "b11", type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true },
      ],
    },
  },

  normal: {
    key: "normal",
    name: "Normal (general education)",
    dataset: "primary",
    structure: {
      components: [
        { code: "CW", label: "Class work", weight: 15, reads: ["CW"] },
        { code: "HW", label: "Homework", weight: 10, reads: ["HW"] },
        { code: "MD", label: "Mid-term", weight: 25, reads: ["MD", "FA"] },
        { code: "EOT", label: "End of term", weight: 50, reads: ["EOT", "CA"] },
      ],
      subject_groups: [
        { key: "core", label: "Core subjects", counts_in_average: true },
        { key: "non_core", label: "Other subjects", counts_in_average: true },
      ],
      comments: { per_subject: false, per_term: false, class_teacher: true, head_teacher: true },
    },
    calculation: {
      term_total: { op: "weighted_mean", scale_to: 100 },
      annual: { op: "mean_of_terms", term_weights: { 1: 1, 2: 1, 3: 1 } },
      grade: { type: "band", bands: clone(BANDS.general), band_set: "general", pass_mark: 50 },
      overall: { weighting: "equal" },
      rank: { enabled: true },
      decision: { mode: "none", on: "annual", options: ["Promoted", "Repeat"], rule: "average_at_least", threshold: 50 },
    },
    layout: {
      page: { size: "A4", orientation: "portrait", font: "sans" },
      table: {
        leading: [],
        period: ["comp:CW", "comp:HW", "comp:MD", "comp:EOT", "total", "grade", "class_avg"],
        period_annual: ["total", "grade"],
        annual: ["total", "grade"],
        trailing: ["teacher"],
        summary: ["overall", "position"],
        group_bands: true,
        not_enrolled: "collapse",
        formats: { total: "fixed1", pct: "fixed1", class_avg: "fixed1", overall: "fixed2", comp: "fixed1" },
      },
      labels: {
        total: "Total",
        grade: "Grade",
        class_avg: "Class avg",
        pct: "%",
        max: "Max",
        weight: "W",
        comment: "Comment",
        teacher: "Teacher",
        overall: "Average",
        totals: "Totals",
        position: "Position",
        conduct: "Conduct",
        subjects: "Subject",
        annual: "Year",
      },
      blocks: [
        { id: "b1", type: "header", variant: "centered", accreditation: false, show_tagline: true },
        { id: "b2", type: "title", termly: "REPORT CARD", annual: "END OF YEAR REPORT CARD" },
        { id: "b3", type: "identity", fields: ["name", "registration", "class", "term", "year"] },
        { id: "b4", type: "results_table" },
        { id: "b12", type: "comments", who: ["class_teacher", "head_teacher"] },
        { id: "b6", type: "grading_scale", signatures: [] },
        { id: "b13", type: "signatures", signatures: ["class_teacher", "head_teacher", "parent"] },
        { id: "b11", type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true },
      ],
    },
  },
};

/**
 * The Studio's starting copy of a definition: a visible QR block, a page
 * style (classic for serif, modern otherwise) and an accent. Mutates and
 * returns `def`.
 */
export function prepareDefinition(def: TemplateDefinition): TemplateDefinition {
  ensureVerification(def);
  def.layout.page.style = def.layout.page.style || (def.layout.page.font === "serif" ? "classic" : "modern");
  def.layout.page.accent = def.layout.page.accent || "#16324F";
  return def;
}

/** A fresh, prepared copy of a preset. */
export function presetDefinition(key: PresetKey): TemplateDefinition {
  const def = prepareDefinition(clone(PRESETS[key]));
  if (key === "cambridge") def.layout.page.style = "classic";
  return def;
}

/** Key of the blank starting card (not a preset: PRESET_KEYS stays the three presets). */
export const BLANK_KEY = "blank";

/**
 * A minimal valid card to build from scratch: header, title, identity, one
 * Total column (100 %), a results table, the QR verification block and the
 * contacts footer. Passes validate() with no blockers.
 */
export function blankDefinition(): TemplateDefinition {
  return prepareDefinition({
    key: BLANK_KEY,
    name: "Blank card",
    structure: {
      components: [{ code: "TOT", label: "Total", weight: 100, reads: ["CW", "HW", "MD", "EOT", "FA", "CA", "IA"] }],
      subject_groups: [{ key: "core", label: "Subjects", counts_in_average: true }],
      comments: { per_subject: false, per_term: false, class_teacher: false, head_teacher: false },
    },
    calculation: {
      term_total: { op: "weighted_mean", scale_to: 100 },
      annual: { op: "mean_of_terms", term_weights: { 1: 1, 2: 1, 3: 1 } },
      grade: { type: "band", bands: clone(BANDS.general), band_set: "general", pass_mark: 50 },
      overall: { weighting: "equal" },
      rank: { enabled: false },
      decision: { mode: "none", on: "annual", options: ["Promoted", "Repeat"], rule: "average_at_least", threshold: 50 },
    },
    layout: {
      page: { size: "A4", orientation: "portrait", font: "sans" },
      table: {
        leading: [],
        period: ["total", "grade"],
        annual: ["total", "grade"],
        trailing: [],
        summary: ["overall"],
        group_bands: false,
        not_enrolled: "collapse",
        formats: { total: "fixed1", pct: "fixed1", class_avg: "fixed1", overall: "fixed1", comp: "fixed1" },
      },
      labels: {
        total: "Total",
        grade: "Grade",
        class_avg: "Class avg",
        pct: "%",
        max: "Max",
        weight: "W",
        comment: "Comment",
        teacher: "Teacher",
        overall: "Average",
        totals: "Totals",
        position: "Position",
        conduct: "Conduct",
        subjects: "Subject",
        annual: "Year",
      },
      blocks: [
        { id: "b1", type: "header", variant: "crest_contacts_accreditation", accreditation: false, show_tagline: true },
        { id: "b2", type: "title", termly: "REPORT CARD", annual: "ANNUAL REPORT" },
        { id: "b3", type: "identity", fields: ["name", "class", "registration", "year"] },
        { id: "b4", type: "results_table" },
        { id: "b5", type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true },
        { id: "b6", type: "footer_contacts" },
      ],
    },
  });
}

// ─── sample classes (invented learners) ─────────────────────────────────────

/** Deterministic pseudo-random numbers (LCG) for the sample classes. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  // s * 1664525 stays below 2^53, so this is exact (same sequence as the prototype).
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** Spread a term total over CW/HW/MD/EOT (15/10/25/50) so the weighted mean gives the total back exactly. */
export function splitTotal(t: number): Record<string, number> {
  const clamp = (x: number) => Math.max(0, Math.min(100, x));
  const CW = clamp(t + 6);
  const HW = clamp(t - 4);
  const MD = clamp(t + 2);
  const EOT = (100 * t - 15 * CW - 10 * HW - 25 * MD) / 50;
  if (EOT < 0 || EOT > 100) return { CW: t, HW: t, MD: t, EOT: t };
  return { CW, HW, MD, EOT };
}

const PRIMARY_SUBJECTS: CohortSubject[] = [
  { code: "COD", name: "Coding & Robotics", group: "core", teacher: "A. Uwimana" },
  { code: "ENG", name: "English", group: "core", teacher: "B. Mukamana" },
  { code: "FRE", name: "French", group: "core", teacher: "C. Habimana" },
  { code: "KIN", name: "Kinyarwanda", group: "core", teacher: "C. Habimana" },
  { code: "MAT", name: "Mathematics", group: "core", teacher: "D. Kamanzi" },
  { code: "SCI", name: "Science", group: "core", teacher: "E. Uwase" },
  { code: "SSB", name: "Social Studies & Bible Studies", group: "core", teacher: "C. Habimana" },
  { code: "MUS", name: "Music", group: "non_core", teacher: "F. Ndayisenga" },
  { code: "PES", name: "Physical Education", group: "non_core", teacher: "G. Ishimwe" },
];

// Sample G1 pattern (three terms) and Sample G6 pattern (Terms 2 and 3, Term 1 not enrolled), by subject.
const G1: Record<string, number[]> = { COD: [79, 73, 88], ENG: [71, 77, 81], FRE: [85, 87, 87], KIN: [82, 94, 85], MAT: [67, 76, 75], SCI: [64, 66, 81], SSB: [75, 84, 76], MUS: [63, 68, 77], PES: [74, 77, 91] };
const G6: Record<string, number[]> = { COD: [63, 60], ENG: [84, 88], FRE: [59, 75], KIN: [93, 80], MAT: [39, 49], SCI: [46, 59], SSB: [70, 69], MUS: [57, 67], PES: [80, 88] };

export const COMMENT_BANK: Record<string, string> = {
  top: "{{student.preferred_name}} is outstanding in {{subject.name}}. Keep setting high goals.",
  good: "{{student.preferred_name}} works steadily in {{subject.name}} and is making good progress.",
  fair: "{{student.preferred_name}} is improving in {{subject.name}}; regular practice will help.",
  low: "{{student.preferred_name}} needs support in {{subject.name}}. Let us work on it together next year.",
};

function primaryClass(): CohortData {
  const r = rng(7);
  const students: CohortStudent[] = [];
  const mk = (
    id: number,
    name: string,
    preferred: string,
    reg: string,
    totalsBySubject: Record<string, number[]>,
    enrolled: number[],
    decision: string,
    comments?: Record<string, string>,
  ) => {
    const marks: NonNullable<CohortStudent["marks"]> = {};
    for (const t of [1, 2, 3]) {
      if (enrolled.indexOf(t) < 0) continue;
      marks[t] = {};
      const idx = enrolled.indexOf(t);
      for (const s of PRIMARY_SUBJECTS) marks[t][s.code] = splitTotal(totalsBySubject[s.code][idx]);
    }
    students.push({ id, name, preferred_name: preferred, registration: reg, enrolled, marks, decision, comments: comments || {} });
  };
  mk(1, "Amani Keza", "Amani", "DEMO-25-0001", G1, [1, 2, 3], "Promoted", {
    COD: "{{student.preferred_name}} shows great enthusiasm for robotics and coding activities.",
    MAT: "{{student.preferred_name}} has improved a lot in mathematics. Keep it up!",
  });
  mk(2, "Teta Ineza", "Teta", "DEMO-26-0002", G6, [2, 3], "Promoted");
  const others: Array<[string, string, number]> = [
    ["Ganza Mugabo", "Ganza", 84],
    ["Keza Uwera", "Keza", 76],
    ["Hirwa Nshuti", "Hirwa", 69],
    ["Isaro Umutoni", "Isaro", 88],
    ["Bwiza Ikirezi", "Bwiza", 62],
    ["Shema Kalisa", "Shema", 47],
  ];
  others.forEach(([name, pref, level], i) => {
    const totals: Record<string, number[]> = {};
    for (const s of PRIMARY_SUBJECTS) {
      const bias = (r() - 0.5) * 16;
      totals[s.code] = [0, 1, 2].map(() => Math.round(Math.max(30, Math.min(99, level + bias + (r() - 0.5) * 12))));
    }
    mk(3 + i, name, pref, `DEMO-25-00${String(3 + i).padStart(2, "0")}`, totals, [1, 2, 3], level < 50 ? "Advised to repeat" : "Promoted");
  });
  return {
    key: "primary",
    class_name: "Grade 1 A",
    year: "2025-2026",
    program: "Primary",
    class_teacher: "B. Mukamana",
    terms: [1, 2, 3],
    subjects: PRIMARY_SUBJECTS,
    students,
    comment_bank: COMMENT_BANK,
  };
}

const TVET_SUBJECTS: CohortSubject[] = [
  { code: "CCMEN302", name: "Communicate in English", group: "complementary", weight: 30, teacher: "H. Mugeni" },
  { code: "CCMEP302", name: "Entrepreneurship", group: "complementary", weight: 30, teacher: "I. Rukundo" },
  { code: "GENAM302", name: "Applied mathematics", group: "general", weight: 50, teacher: "J. Tuyishime" },
  { code: "GENAP302", name: "Applied physics", group: "general", weight: 40, teacher: "J. Tuyishime" },
  { code: "SWDWD302", name: "Web design", group: "specific", weight: 60, teacher: "K. Niyonsaba" },
  { code: "SWDBE302", name: "Backend development", group: "specific", weight: 80, teacher: "K. Niyonsaba" },
  { code: "SWDDB302", name: "Database design", group: "specific", weight: 70, teacher: "L. Iradukunda" },
  { code: "SWDNF302", name: "Network fundamentals", group: "specific", weight: 50, teacher: "L. Iradukunda" },
];

function tvetClass(): CohortData {
  const r = rng(11);
  const names: Array<[string, string]> = [
    ["Nshuti Divine", "Divine"],
    ["Uwase Grace", "Grace"],
    ["Iradukunda Yves", "Yves"],
    ["Mutesi Aline", "Aline"],
    ["Habimana Olivier", "Olivier"],
    ["Ingabire Clarisse", "Clarisse"],
  ];
  const levels = [86, 74, 66, 91, 58, 79];
  const students: CohortStudent[] = names.map(([name, pref], i) => {
    const marks: NonNullable<CohortStudent["marks"]> = {};
    for (const t of [1, 2, 3]) {
      marks[t] = {};
      for (const s of TVET_SUBJECTS) {
        const v = () => Math.round(Math.max(35, Math.min(99, levels[i] + (r() - 0.5) * 22)) * 10) / 10;
        marks[t][s.code] = { FA: v(), CA: v() };
        if (t === 3 && s.group === "specific") marks[t][s.code].IA = v();
      }
    }
    return {
      id: 101 + i,
      name,
      preferred_name: pref,
      registration: `SDMS-DEMO-${1001 + i}`,
      enrolled: [1, 2, 3],
      marks,
      behaviour: { 1: 30 + Math.round(r() * 9), 2: 30 + Math.round(r() * 9), 3: 30 + Math.round(r() * 9) },
      term_comments: { 1: "Good start; keep practising.", 2: "Steady progress this term.", 3: "Well done this year." },
    };
  });
  // Fixed marks behind the checks: W 30 -> FA 22.5 + CA 27.5 = 50; W 80 module -> AT 477.9 / 560.
  const m = students[0].marks!;
  m[1].CCMEN302 = { FA: 75, CA: (27.5 / 30) * 100 };
  m[1].SWDBE302 = { FA: 87.5, CA: 90 };
  m[2].SWDBE302 = { FA: 85, CA: 88 };
  m[3].SWDBE302 = { FA: 83.125, CA: 76.25, IA: 87.5 };
  return {
    key: "tvet",
    class_name: "Level 3 SWD A",
    year: "2025-2026",
    program: "Software Development",
    qualification: { title: "TVET Certificate III in Software Development", trade: "Software Development", rqf: "3", sector: "ICT & Multimedia" },
    class_teacher: "K. Niyonsaba",
    terms: [1, 2, 3],
    subjects: TVET_SUBJECTS,
    students,
    comment_bank: COMMENT_BANK,
  };
}

/** The invented sample classes, by preset dataset key. Built once; clone before mutating. */
export const DATASETS: Record<"primary" | "tvet", CohortData> = { primary: primaryClass(), tvet: tvetClass() };
