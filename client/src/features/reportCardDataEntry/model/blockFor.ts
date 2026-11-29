import type { BlockType } from "../../../vendor/report-card-engine";
import type { GridColumn } from "./columns";

/** Which card block a missing item belongs to (its amber boxes sit on that block). */
export function blockFor(col: GridColumn): BlockType | null {
  switch (col.requirement.kind) {
    case "subject_comment":
    case "conduct":
    case "term_comment":
      return "results_table";
    case "class_teacher_comment":
    case "head_teacher_comment":
      return "comments";
    case "decision":
      return "decision";
    case "custom_field":
      return "custom_fields";
    case "attributes":
      return "attributes";
    case "next_term":
      return "next_term";
    default:
      return null;
  }
}
