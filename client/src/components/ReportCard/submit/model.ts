import type { MySubmissionRow, MySubmissions } from "../../../services/reportCardWorkflowApi";

/**
 * Rules of the "submit your marks" shortcut on the teacher dashboard.
 *  - ready: at least one subject has every mark in: the prompt shows, and the
 *    dialog opens by itself once a day until the marks are submitted.
 *  - done: every subject is submitted: a quiet confirmation.
 *  - hidden: nothing to submit yet (marks still missing are already listed in
 *    Notifications), or the person teaches nothing.
 */
export type PromptState = "ready" | "done" | "hidden";

export const promptState = (d: MySubmissions | null): PromptState => {
  if (!d || d.totals.all === 0) return "hidden";
  if (d.totals.ready > 0) return "ready";
  return d.totals.submitted === d.totals.all ? "done" : "hidden";
};

export const rowKey = (r: Pick<MySubmissionRow, "class_group_id" | "subject_id">) => `${r.class_group_id}:${r.subject_id}`;

/** The dialog opens by itself once per day and term, per person. */
export const popupKey = (userId: number | string | null | undefined, d: Pick<MySubmissions, "term" | "academic_year">, day = new Date()) =>
  `tm.submit-marks.popup:${userId ?? "me"}:${d.academic_year}:${d.term}:${day.toISOString().slice(0, 10)}`;

export const readyRows = (d: MySubmissions) => d.rows.filter((r) => r.status === "ready");

export const STATUS_TEXT: Record<MySubmissionRow["status"], string> = {
  ready: "Ready",
  missing: "Marks missing",
  not_ready: "Not ready",
  submitted: "Submitted",
};

export const summaryLine = (d: MySubmissions) => {
  const { ready, submitted, missing, not_ready } = d.totals;
  return [
    ready ? `${ready} ready` : null,
    submitted ? `${submitted} submitted` : null,
    missing ? `${missing} with marks missing` : null,
    not_ready ? `${not_ready} not ready` : null,
  ]
    .filter(Boolean)
    .join(" · ");
};
