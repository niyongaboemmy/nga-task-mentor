import axios from "axios";
import type { Request } from "express";
import { Op } from "sequelize";
import {
  ReportCardTemplate,
  ReportCardTemplateBinding,
  ReportCardTemplateVersion,
  type BindingCardKind,
  type BindingScope,
} from "../../models/ReportCardTemplate.models";
import type { TemplateDefinition } from "../../vendor/report-card-engine";
import { tk } from "../../tenancy/keys";
import { getMisToken } from "../../utils/misUtils";

/**
 * Which template a card uses (plan §5 "Resolution order"): class group, then
 * grade, then programme, then the tenant; inside a scope a binding for the
 * card's own kind (termly / annual) wins over "any". Only active templates
 * with a live version count. Versions are immutable, so their definitions
 * are cached by id; bindings for 60 s per tenant (cleared on every write).
 *
 * The grade and programme of a class group come from MIS. They are cached
 * per tenant for 6 h and refreshed whenever a request with an MIS token asks,
 * so background callers (snapshots, reminders) still resolve grade and
 * programme bindings once any staff member has used the school that day.
 */

export type CardKind = "termly" | "annual";

export interface CardPlacement {
  class_group_id: number | null;
  grade_id: number | null;
  program_id: number | null;
}

export interface ResolvedTemplate {
  template_id: number;
  template_name: string;
  version_id: number;
  version: number;
  definition: TemplateDefinition;
  binding: { scope: BindingScope; scope_id: number; card_kind: BindingCardKind };
}

const BINDINGS_TTL_MS = 60_000;
const PLACEMENT_TTL_MS = 6 * 60 * 60 * 1000;
const bindingCache = new Map<string, { at: number; rows: BindingRow[] }>();
const versionCache = new Map<string, { version: number; definition: TemplateDefinition }>();
const placementCache = new Map<string, { at: number; map: Map<number, CardPlacement> }>();

interface BindingRow {
  scope: BindingScope;
  scope_id: number;
  card_kind: BindingCardKind;
  template_id: number;
  template_name: string;
  version_id: number;
}

async function liveBindings(): Promise<BindingRow[]> {
  const key = tk("rct-bindings");
  const hit = bindingCache.get(key);
  if (hit && Date.now() - hit.at < BINDINGS_TTL_MS) return hit.rows;
  const bindings = await ReportCardTemplateBinding.findAll({ raw: true });
  const ids = [...new Set(bindings.map((b: any) => Number(b.template_id)))];
  const templates = ids.length
    ? await ReportCardTemplate.findAll({
        where: { id: { [Op.in]: ids }, status: "active", current_version_id: { [Op.ne]: null } },
        attributes: ["id", "name", "current_version_id"],
        raw: true,
      })
    : [];
  const byId = new Map(templates.map((t: any) => [Number(t.id), t]));
  const rows: BindingRow[] = [];
  for (const b of bindings as any[]) {
    const t = byId.get(Number(b.template_id));
    if (!t) continue;
    rows.push({
      scope: b.scope,
      scope_id: Number(b.scope_id),
      card_kind: b.card_kind,
      template_id: Number(t.id),
      template_name: t.name,
      version_id: Number(t.current_version_id),
    });
  }
  bindingCache.set(key, { at: Date.now(), rows });
  return rows;
}

/** Forget cached bindings (call after any template, version or binding write). */
export function invalidateResolution(): void {
  bindingCache.delete(tk("rct-bindings"));
}

export async function versionDefinition(versionId: number): Promise<{ version: number; definition: TemplateDefinition } | null> {
  const key = tk("rct-version", versionId);
  const hit = versionCache.get(key);
  if (hit) return hit;
  const row = await ReportCardTemplateVersion.findByPk(versionId, { attributes: ["id", "version", "definition"] });
  if (!row) return null;
  const value = { version: row.version, definition: row.definition };
  versionCache.set(key, value);
  return value;
}

async function loadPlacements(req: Request): Promise<Map<number, CardPlacement> | null> {
  const token = getMisToken(req, { quiet: true });
  const base = process.env.NGA_MIS_BASE_URL;
  if (!token || !base) return null;
  try {
    const res = await axios.get(`${base}/academics/class-groups`, { headers: { Authorization: `Bearer ${token}` }, timeout: 10_000 });
    const map = new Map<number, CardPlacement>();
    const num = (v: unknown) => (v != null && Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
    for (const g of res.data?.data ?? []) {
      const id = num(g.class_group_id ?? g.id);
      if (id == null) continue;
      map.set(id, {
        class_group_id: id,
        grade_id: num(g.grade_id ?? g.grade?.id),
        program_id: num(g.program_id ?? g.programme_id ?? g.grade?.program_id ?? g.program?.id),
      });
    }
    return map;
  } catch (e: any) {
    console.warn("[report-card-studio] class-group placements unavailable:", e?.message ?? e);
    return null;
  }
}

/** Grade and programme of a class group (MIS, cached per tenant). */
export async function placementFor(req: Request | null, classGroupId: number | null): Promise<CardPlacement> {
  const empty: CardPlacement = { class_group_id: classGroupId, grade_id: null, program_id: null };
  if (classGroupId == null) return empty;
  const key = tk("rct-placements");
  let hit = placementCache.get(key);
  const stale = !hit || Date.now() - hit.at > PLACEMENT_TTL_MS || !hit.map.has(classGroupId);
  if (stale && req) {
    const map = await loadPlacements(req);
    if (map) {
      hit = { at: Date.now(), map };
      placementCache.set(key, hit);
    }
  }
  return hit?.map.get(classGroupId) ?? empty;
}

/** Every known class group placement (programme coverage boards). */
export async function allPlacements(req: Request): Promise<CardPlacement[]> {
  await placementFor(req, -1);
  return [...(placementCache.get(tk("rct-placements"))?.map.values() ?? [])];
}

/** The binding that applies to a placement, or null (the card renders the legacy way). */
export async function resolveForPlacement(p: CardPlacement, cardKind: CardKind = "termly"): Promise<ResolvedTemplate | null> {
  const rows = await liveBindings();
  if (!rows.length) return null;
  const order: Array<[BindingScope, number | null]> = [
    ["class_group", p.class_group_id],
    ["grade", p.grade_id],
    ["program", p.program_id],
    ["tenant", 0],
  ];
  for (const [scope, id] of order) {
    if (id == null) continue;
    const inScope = rows.filter((r) => r.scope === scope && r.scope_id === id);
    const hit = inScope.find((r) => r.card_kind === cardKind) ?? inScope.find((r) => r.card_kind === "any");
    if (!hit) continue;
    const v = await versionDefinition(hit.version_id);
    if (!v) continue;
    return {
      template_id: hit.template_id,
      template_name: hit.template_name,
      version_id: hit.version_id,
      version: v.version,
      definition: v.definition,
      binding: { scope: hit.scope, scope_id: hit.scope_id, card_kind: hit.card_kind },
    };
  }
  return null;
}

/** resolveTemplate(card): the template + live version a report card uses. */
export async function resolveTemplate(
  card: { class_group_id: number | null },
  opts: { req?: Request | null; cardKind?: CardKind } = {},
): Promise<ResolvedTemplate | null> {
  const placement = await placementFor(opts.req ?? null, card.class_group_id ?? null);
  return resolveForPlacement(placement, opts.cardKind ?? "termly");
}

/** resolveTemplate for many cards at once (one placement lookup per class group). */
export async function resolveTemplatesForCards(
  cards: Array<{ id?: number | null; class_group_id: number | null }>,
  opts: { req?: Request | null; cardKind?: CardKind } = {},
): Promise<Map<number, ResolvedTemplate | null>> {
  const out = new Map<number, ResolvedTemplate | null>();
  const byClass = new Map<number | null, ResolvedTemplate | null>();
  for (const c of cards) {
    const cg = c.class_group_id ?? null;
    if (!byClass.has(cg)) byClass.set(cg, await resolveTemplate({ class_group_id: cg }, opts));
    if (c.id != null) out.set(c.id, byClass.get(cg) ?? null);
  }
  return out;
}

/** Tests only. */
export function clearResolutionCaches(): void {
  bindingCache.clear();
  versionCache.clear();
  placementCache.clear();
}
