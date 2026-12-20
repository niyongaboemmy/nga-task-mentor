import type { Request } from "express";
import type { Transaction } from "sequelize";
import { ReportCardTemplateAudit } from "../models/ReportCardTemplate.models";
import { audit } from "./reportCardTemplates/audit";

/**
 * Who typed what on a report card: every saved change to a comment, the
 * attendance days, the behaviour mark and the attribute ratings, with the
 * value before and after and how it was made (typed, AI draft, import).
 *
 * Rows live in report_card_template_audit as entity "input" (the data-entry
 * grid has written there since it shipped), so one feed serves every save
 * path. Nothing is written when nothing changed.
 */

export type EntrySource = "teacher" | "ai_draft" | "import" | "sync";

export interface EntryChange {
  key: string;
  before: unknown;
  after: unknown;
}

const LABELS: Record<string, string> = {
  class_teacher_comment: "Class teacher's comment",
  term_comment: "Class teacher's comment",
  head_teacher_comment: "Head teacher's comment",
  attendance_present: "Days present",
  attendance_absent: "Days absent",
  attendance_late: "Days late",
  attendance_excused: "Days excused",
  attendance_sick: "Days sick",
  behaviour_mark: "Behaviour mark",
  conduct_mark: "Behaviour mark",
  attributes: "Attribute ratings",
};

export const entryLabel = (key: string): string => {
  const [name] = String(key).split(":");
  return LABELS[name] ?? name.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
};

const same = (a: unknown, b: unknown): boolean => {
  const norm = (v: unknown) => (v == null || v === "" ? null : typeof v === "number" ? Number(v) : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
};

/** Only the fields whose value really changed. */
export function changedEntries(before: Record<string, unknown>, after: Record<string, unknown>): EntryChange[] {
  const out: EntryChange[] = [];
  for (const key of Object.keys(after)) {
    if (!same(before[key], after[key])) out.push({ key, before: before[key] ?? null, after: after[key] ?? null });
  }
  return out;
}

/** Write the trail of one save. Never throws outside a transaction: a failed audit must not lose the teacher's work. */
export async function recordEntryChanges(
  req: Request | null,
  cardId: number,
  changes: EntryChange[],
  source: EntrySource,
  /** Per-field source when one save mixes typed values with an AI draft. */
  sources: Record<string, EntrySource> = {},
  t?: Transaction,
): Promise<number> {
  if (!changes.length) return 0;
  const names = [...new Set(changes.map((c) => entryLabel(c.key)))];
  await audit(
    req,
    {
      entity: "input",
      entityId: cardId,
      action: source === "import" ? "import" : "update",
      summary: `Report card #${cardId}: ${names.join(", ")} changed`.slice(0, 500),
      details: { keys: changes.map((c) => ({ key: c.key, before: c.before, after: c.after, ...(sources[c.key] ? { source: sources[c.key] } : {}) })), source },
    },
    t,
  );
  return changes.length;
}

export interface EntryEvent {
  id: number;
  at: Date | string;
  actor_name: string | null;
  source: EntrySource;
  changes: Array<{ key: string; label: string; before: unknown; after: unknown; source: EntrySource }>;
}

/** The entry history of the given cards, newest first. */
export async function entryHistory(cardIds: number[], limit = 300): Promise<Map<number, EntryEvent[]>> {
  const out = new Map<number, EntryEvent[]>();
  if (!cardIds.length) return out;
  const rows = await ReportCardTemplateAudit.findAll({ where: { entity: "input", entity_id: cardIds }, order: [["id", "DESC"]], limit });
  for (const r of rows as any[]) {
    let d = r.details;
    if (typeof d === "string") {
      try {
        d = JSON.parse(d);
      } catch {
        d = null;
      }
    }
    const source: EntrySource = ["teacher", "ai_draft", "import", "sync"].includes(d?.source) ? d.source : "teacher";
    const changes = (Array.isArray(d?.keys) ? d.keys : []).map((k: any) => ({
      key: String(k?.key ?? ""),
      label: entryLabel(String(k?.key ?? "")),
      before: k?.before ?? null,
      // Saves recorded before the new value was kept: undefined says "not recorded".
      after: k && "after" in k ? (k.after ?? null) : undefined,
      source: (["teacher", "ai_draft", "import", "sync"].includes(k?.source) ? k.source : source) as EntrySource,
    }));
    const list = out.get(Number(r.entity_id)) ?? [];
    list.push({ id: r.id, at: r.created_at ?? r.createdAt, actor_name: r.actor_name ?? null, source, changes });
    out.set(Number(r.entity_id), list);
  }
  return out;
}
