import type { Request } from "express";
import type { Transaction } from "sequelize";
import { ReportCardTemplateAudit } from "../../models/ReportCardTemplate.models";
import { actorName } from "../../utils/reportCardAccess";

/**
 * The Studio audit trail (plan §6: every write records actor, template,
 * version and a diff summary). Written inside the caller's transaction when
 * one is given, so a rolled-back publish leaves no audit row. Outside a
 * transaction a failed audit write is logged, never swallowed silently, and
 * never fails the user's action.
 */

export interface AuditEntry {
  entity: "template" | "version" | "binding" | "brand" | "asset" | "input" | "override" | "flag" | "conversion" | "library";
  entityId?: number | null;
  templateId?: number | null;
  version?: number | null;
  action: string;
  summary: string;
  details?: unknown;
}

export const actorIdOf = (req: Request | null | undefined): number | null => (req as any)?.user?.id ?? null;

export async function audit(req: Request | null, entry: AuditEntry, t?: Transaction): Promise<void> {
  const row = {
    actor_id: actorIdOf(req),
    actor_name: req ? await actorName(req).catch(() => null) : "system",
    entity: entry.entity,
    entity_id: entry.entityId ?? null,
    template_id: entry.templateId ?? null,
    version: entry.version ?? null,
    action: entry.action.slice(0, 40),
    summary: entry.summary.slice(0, 500),
    details: entry.details ?? null,
  };
  if (t) {
    await ReportCardTemplateAudit.create(row as any, { transaction: t });
    return;
  }
  try {
    await ReportCardTemplateAudit.create(row as any);
  } catch (e: any) {
    console.error(`[report-card-studio] audit write failed (${entry.entity}/${entry.action}):`, e?.message ?? e);
  }
}

/** Top-level areas that differ between two definitions ("structure.components", "layout.blocks", ...). */
export function diffAreas(a: unknown, b: unknown): string[] {
  const out: string[] = [];
  const A = (a ?? {}) as Record<string, any>;
  const B = (b ?? {}) as Record<string, any>;
  for (const top of ["structure", "calculation", "layout"]) {
    const x = A[top] ?? {};
    const y = B[top] ?? {};
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const k of keys) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) out.push(`${top}.${k}`);
  }
  for (const k of ["name", "key"]) if (JSON.stringify(A[k]) !== JSON.stringify(B[k])) out.push(k);
  return out;
}
