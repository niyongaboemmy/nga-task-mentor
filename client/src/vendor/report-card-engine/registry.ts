// DO NOT EDIT - synced from shared/report-card-engine/src/registry.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:0985c480a33d441fadded817e56e147d55b8fb617a3b56f25478ab5ad546b9ed
/**
 * Closed sets the definition may reference (columns, blocks, roles,
 * categories) with their English names. This is the engine's single strings
 * module, so it can be translated later.
 */

import type { Block, BlockType } from "./types";

/** Engine version, stored with every published template version. */
export const ENGINE_VERSION = "2.0.0";

/** Stored mark categories Task Mentor records today (report_card_assessments.category). */
export const KNOWN_CATEGORIES = ["CW", "HW", "MD", "EOT", "FA", "CA", "IA"] as const;

/** Every metric a period / annual column can show. */
export const METRICS: Record<string, { name: string; scope: "both" }> = {
  total: { name: "Term total", scope: "both" },
  max: { name: "Maximum", scope: "both" },
  pct: { name: "Percentage", scope: "both" },
  grade: { name: "Grade / competence", scope: "both" },
  class_avg: { name: "Class average", scope: "both" },
};

export const LEADING: Record<string, string> = { weight: "Module weight (W)", code: "Subject code" };
export const TRAILING: Record<string, string> = { comment: "Subject comment", teacher: "Subject teacher" };
export const SUMMARY: Record<string, string> = {
  overall: "Overall average",
  totals: "Totals",
  position: "Position in class",
  conduct: "Conduct / behaviour",
  term_comment: "Comment per term",
};

export const BLOCKS: Record<BlockType, string> = {
  header: "Header (logos and school details)",
  title: "Title",
  identity: "Learner details",
  qualification: "Qualification (TVET)",
  results_table: "Results table",
  comments: "Teacher comments",
  decision: "Decision",
  deliberation: "Deliberation conditions",
  grading_scale: "Grading scale",
  key: "Key / abbreviations",
  signatures: "Signatures",
  verification: "QR verification",
  footer_contacts: "Contacts footer",
  attendance: "Attendance",
  attributes: "Learner attributes",
  next_term: "Next term begins",
  custom_fields: "School fields",
};

export const BLOCK_TYPES = Object.keys(BLOCKS) as BlockType[];

/** Blocks every card must show exactly once (V8, V9). */
export const REQUIRED_BLOCKS: BlockType[] = ["header", "title", "results_table", "verification"];

export const FIELD_LABELS: Record<string, string> = {
  name: "NAME",
  class: "CLASS",
  registration: "REGISTRATION NUMBER",
  year: "ACADEMIC YEAR",
  term: "TERM",
  program: "PROGRAMME",
};

export const ROLE_LABELS: Record<string, string> = {
  class_teacher: "Class Teacher",
  principal: "Principal",
  head_teacher: "Head Teacher",
  headmaster: "Headmaster",
  parent: "Parent / Guardian",
};

export const HEADER_VARIANTS = ["crest_contacts_accreditation", "government", "centered", "official_table"] as const;

/**
 * An "official_table" header is one bordered table: school lines and learner
 * details side by side, the title in its own row, then the qualification
 * cells. It draws the card's first visible title, identity and qualification
 * blocks inside itself, so those blocks print nothing of their own.
 * Null when the card's header is another kind.
 */
export function framedHeaderParts(blocks: Block[]): { header: Block; title?: Block; identity?: Block; qualification?: Block } | null {
  const shown = (blocks || []).filter((b) => b && !b.hidden);
  const header = shown.find((b) => b.type === "header");
  if (!header || header.variant !== "official_table") return null;
  const first = (type: BlockType) => shown.find((b) => b.type === type);
  return { header, title: first("title"), identity: first("identity"), qualification: first("qualification") };
}

/**
 * How many of a term's last columns are results (%, grade) to show in their
 * own heading group. 0 = one group, as before: the option is off, it is the
 * year card, or the term has no marks column before its results.
 */
export function resultGroupSize(table: { result_group?: boolean }, cols: string[], annual: boolean): number {
  if (!table.result_group || annual) return 0;
  let n = 0;
  while (n < cols.length && (cols[cols.length - 1 - n] === "pct" || cols[cols.length - 1 - n] === "grade")) n++;
  return n > 0 && n < cols.length ? n : 0;
}

/** The national lines a national or official-table header prints when the school gives none. */
export const NATIONAL_LINES = { country: "REPUBLIC OF RWANDA", ministry: "MINISTRY OF EDUCATION" } as const;

/** True for a block an "official_table" header already draws. */
export function inFramedHeader(blocks: Block[], b: Block): boolean {
  const parts = framedHeaderParts(blocks);
  return !!parts && (parts.title?.id === b.id || parts.identity?.id === b.id || parts.qualification?.id === b.id);
}
export const COMMENT_ROLES = ["class_teacher", "head_teacher"] as const;

export const COMPONENT_CODE = /^[A-Z][A-Z0-9]{0,7}$/;
export const FIELD_KEY = /^[a-z][a-z0-9_]{1,30}$/;
export const MAX_CUSTOM_FIELDS = 12;
export const MAX_LABEL = 40;
export const MAX_TITLE = 80;
export const MAX_OPTION = 32;

export const metricKeys = () => Object.keys(METRICS);

/** Keys valid in each table lane for a definition's components. */
export function laneKeys(lane: "leading" | "period" | "period_annual" | "annual" | "trailing" | "summary", componentCodes: string[]): string[] {
  if (lane === "period" || lane === "period_annual") return [...componentCodes.map((c) => `comp:${c}`), ...metricKeys()];
  if (lane === "annual") return metricKeys();
  if (lane === "leading") return Object.keys(LEADING);
  if (lane === "trailing") return Object.keys(TRAILING);
  return Object.keys(SUMMARY);
}
