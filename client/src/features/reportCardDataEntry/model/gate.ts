/**
 * V23 on the client, mirroring services/reportCardInputs/service.ts
 * missingRequiredFor(): required items still missing (missing, invalid or
 * an unapproved AI draft) and not waived. Marks and attendance are left to
 * the workflow's own readiness check; "review" skips what the head teacher
 * enters. Used for the blocking banner; the server is the authority.
 */
import type { Requirement } from "../../../vendor/report-card-engine";
import type { GateFailure, LearnerRow } from "../api/types";
import { MISSING_STATES } from "./values";

const LEARNER_LEVELS = new Set(["learner_subject", "learner_term", "learner", "learner_attribute", "learner_year", "class_term", "class_year", "learner_subject_component"]);

export type GateAction = "review" | "approve";

export interface GateItem {
  requirement: string;
  label: string;
  count: number;
  learners: number;
}

export function missingFor(row: LearnerRow, requirements: Requirement[], action: GateAction): GateFailure["missing"] {
  return Object.values(row.cells)
    .filter((c) => c.required && MISSING_STATES.has(c.state))
    .filter((c) => {
      const r = requirements.find((x) => x.key === c.requirement);
      if (!r || r.kind === "marks" || r.kind === "attendance" || !LEARNER_LEVELS.has(r.level)) return false;
      return action === "approve" || r.entered_by !== "head_teacher";
    })
    .map((c) => ({ key: c.key, requirement: c.requirement, subject_id: c.subject_id, state: c.state }));
}

/** Group missing items by requirement: "5 × Comment per subject". */
export function summarize(failures: GateFailure[], requirements: Requirement[]): GateItem[] {
  const by = new Map<string, GateItem & { cards: Set<number> }>();
  for (const f of failures) {
    for (const m of f.missing) {
      const r = requirements.find((x) => x.key === m.requirement);
      const e = by.get(m.requirement) ?? { requirement: m.requirement, label: r?.label ?? m.requirement, count: 0, learners: 0, cards: new Set<number>() };
      e.count++;
      e.cards.add(f.report_card_id);
      by.set(m.requirement, e);
    }
  }
  return [...by.values()].map(({ cards, ...rest }) => ({ ...rest, learners: cards.size })).sort((a, b) => b.count - a.count);
}

export function gateFailures(rows: LearnerRow[], requirements: Requirement[], action: GateAction): GateFailure[] {
  return rows
    .map((r) => ({ report_card_id: r.report_card_id, student_id: r.student_id, missing: missingFor(r, requirements, action) }))
    .filter((f) => f.missing.length > 0);
}

/** Read GateFailure[] from a 422 MISSING_REQUIRED_DATA body or StudioApiError details. */
export function gateFailuresFromError(details: unknown): GateFailure[] | null {
  const cards = (details as { cards?: unknown } | null)?.cards;
  if (!Array.isArray(cards)) return null;
  return cards.filter((c): c is GateFailure => !!c && typeof c === "object" && Array.isArray((c as GateFailure).missing));
}
