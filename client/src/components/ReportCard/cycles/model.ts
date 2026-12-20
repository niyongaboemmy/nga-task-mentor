import { ClipboardList, Eye, FileCheck2, Send, ShieldCheck } from "lucide-react";
import { STATUS_META, type ReportCardStatus } from "../../../services/reportCardApi";
import type { CycleRow } from "../../../services/reportCardWorkflowApi";

/** The classes page's rules: where a class is in the flow and what is left. */

export const ORDER: Array<ReportCardStatus | "not_started"> = ["not_started", "draft", "reviewed", "approved", "published"];

/** One blue, light to dark as a card moves on (dark mode: dim to bright). */
export const BAR: Record<string, string> = {
  not_started: "bg-gray-300 dark:bg-white/15",
  draft: "bg-blue-200 dark:bg-blue-800",
  reviewed: "bg-blue-400 dark:bg-blue-700",
  approved: "bg-blue-600 dark:bg-blue-500",
  published: "bg-blue-800 dark:bg-blue-300",
};
export const LABEL: Record<string, string> = { not_started: "Not started", ...Object.fromEntries(Object.entries(STATUS_META).map(([k, v]) => [k, v.label])) };

/** Where a class is in the flow, from the least advanced card. */
export const STAGES = [
  { key: "marks", title: "Collecting marks", short: "Marks", cta: "Collect marks", hint: "Subject teachers submit their marks." },
  { key: "review", title: "Ready to review", short: "Review", cta: "Review cards", hint: "Comments, attributes, then review." },
  { key: "approve", title: "Awaiting approval", short: "Approve", cta: "Approve", hint: "Approval locks the cards and their marks." },
  { key: "publish", title: "Ready to publish", short: "Publish", cta: "Publish", hint: "Students see cards once published." },
  { key: "done", title: "Published", short: "Done", cta: "View cards", hint: "Every card is out." },
] as const;

export const STAGE_ICON = [ClipboardList, FileCheck2, ShieldCheck, Send, Eye];

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const classes = (n: number) => `${n} class${n === 1 ? "" : "es"}`;
export { classes as pluralClasses };

/** The cycle id, once the cycles endpoint returns it (data entry completeness needs it). */
export const cycleIdOf = (r: CycleRow): number | null => (r.cycle as { id?: number } | null)?.id ?? null;

export function stageOf(r: CycleRow): number {
  if (r.subjects_total > 0 && r.subjects_submitted < r.subjects_total) return 0;
  if (r.counts.not_started + r.counts.draft > 0) return 1;
  if (r.counts.reviewed > 0) return 2;
  if (r.counts.approved > 0) return 3;
  return 4;
}

/** What is left at this stage, in one short line under the action. */
export function stageHint(st: number, r: CycleRow): string {
  if (st === 0) return `${plural(r.subjects_total - r.subjects_submitted, "subject")} to submit`;
  if (st === 1) return `${plural(r.counts.not_started + r.counts.draft, "card")} to review`;
  if (st === 2) return `${plural(r.counts.reviewed, "card")} to approve`;
  if (st === 3) return `${plural(r.counts.approved, "card")} to publish`;
  return `All ${r.students} published`;
}

/** How far the class is from marks to published, 0–100: a quarter per stage plus its share of the current one. */
export function progressOf(r: CycleRow): number {
  const st = stageOf(r);
  if (st === 4) return 100;
  const n = r.students || 1;
  const within =
    st === 0
      ? r.subjects_total
        ? r.subjects_submitted / r.subjects_total
        : 0
      : st === 1
        ? (r.counts.reviewed + r.counts.approved + r.counts.published) / n
        : st === 2
          ? (r.counts.approved + r.counts.published) / n
          : r.counts.published / n;
  return Math.round((st + Math.min(1, within)) * 25);
}

/** "in 3 days" / "today" / "2 days ago" — and whether it's overdue. */
export function due(iso?: string | null): { text: string; overdue: boolean; days: number } | null {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.round((new Date(d.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
  const text = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : days > 0 ? `in ${days} days` : `${-days} days ago`;
  return { text, overdue: days < 0, days };
}

/** The deadline that matters at the class's stage: marks while collecting, review until approved. */
export function deadlineOf(r: CycleRow): { label: string; text: string; overdue: boolean; days: number } | null {
  const st = stageOf(r);
  const marks = st === 0 ? due(r.cycle?.marks_due_at) : null;
  if (marks) return { label: "Marks due", ...marks };
  const review = st > 0 && st < 3 ? due(r.cycle?.review_due_at) : null;
  return review ? { label: "Review due", ...review } : null;
}

export const shortDate = (iso?: string | null): string | null => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null);
