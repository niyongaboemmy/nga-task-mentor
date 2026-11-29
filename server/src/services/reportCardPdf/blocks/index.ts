import type { BlockType } from "../../../vendor/report-card-engine";
import type { BlockRenderer } from "../context";
import { header } from "./header";
import { attendance, attributes, customFields, decision, deliberation, key, nextTerm } from "./info";
import { resultsTable } from "./resultsTable";
import { gradingScale, signatures } from "./signatures";
import { comments, footer, identity, qualification, title } from "./text";
import { verification } from "./verification";

/** One pdfkit renderer per block type (the twins of the React blocks). */
export const BLOCK_RENDERERS: Record<BlockType, BlockRenderer> = {
  header,
  title,
  identity,
  qualification,
  results_table: resultsTable,
  comments,
  decision,
  deliberation,
  grading_scale: gradingScale,
  key,
  signatures,
  verification,
  footer_contacts: footer,
  attendance,
  attributes,
  next_term: nextTerm,
  custom_fields: customFields,
};

export { drawWatermark } from "./verification";
