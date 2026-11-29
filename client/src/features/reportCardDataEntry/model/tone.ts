import type { DeadlineSeverity } from "../api/types";

/** Completeness tone: complete is blue, missing amber, red within 48 h of the deadline. */
export type Tone = "done" | "amber" | "red" | "grey";

export function toneFor(missing: number, severity: DeadlineSeverity | undefined): Tone {
  if (missing <= 0) return "done";
  return severity === "red" || severity === "overdue" ? "red" : "amber";
}
