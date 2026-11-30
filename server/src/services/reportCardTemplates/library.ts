import type { Request } from "express";
import { ReportCardLibraryItem, ReportCardTemplate, ReportCardTemplateVersion } from "../../models/ReportCardTemplate.models";
import { PRIMARY_TENANT_ID, primaryTenantCtx, runWithTenant } from "../../vendor/nga-tenancy";
import type { TemplateDefinition } from "../../vendor/report-card-engine";
import { ctid, tk } from "../../tenancy/keys";
import { audit } from "./audit";
import { definitionSha, parseDefinition, validateDefinition } from "./definition";
import { StudioError, notFound } from "./errors";
import { cardSchool } from "./school";
import { LIBRARY_MESSAGES, STUDIO_MESSAGES } from "./strings";

/**
 * The shared starting library ("Choose a starting card" → Library).
 *
 *  - One library for every school, stored in the PRIMARY school's database
 *    (report_card_library of tenant 1). Every read and write runs inside
 *    runWithTenant(primary), whichever school the caller is in.
 *  - Readable by anyone who may see templates (REPORT_CARDS_APPROVE or
 *    REPORT_CARD_TEMPLATES_MANAGE) in any school.
 *  - Written only by people of the primary school holding
 *    REPORT_CARD_LIBRARY_MANAGE (can_manage).
 *  - A published item is a copy of a template's LIVE version with every
 *    asset reference ("asset:<id>") removed: assets are tenant-local, so a
 *    logo id of one school would point at another school's image elsewhere.
 *  - Publishing the same template again updates its item (version + 1).
 *  - Delete is soft (deleted_at).
 */

export const LIBRARY_PERMISSION = "REPORT_CARD_LIBRARY_MANAGE";
const LIST_TTL_MS = 30_000;
const listCache = new Map<string, { at: number; items: LibraryItemJson[] }>();

export interface LibraryItemJson {
  id: number;
  name: string;
  description: string | null;
  tags: string[];
  preset_of: string | null;
  orientation: "portrait" | "landscape";
  definition: TemplateDefinition;
  source_school: string | null;
  version: number;
  updated_at: string;
}

/** Run `fn` against the primary school's database. */
export function inPrimary<T>(fn: () => Promise<T>): Promise<T> {
  return runWithTenant(primaryTenantCtx(), fn);
}

const permsOf = (req: Request): Set<string> => (req as any).user?.permissions ?? new Set();

/** The caller is in the primary school and holds REPORT_CARD_LIBRARY_MANAGE. */
export function canManageLibrary(req: Request): boolean {
  return ctid() === PRIMARY_TENANT_ID && permsOf(req).has(LIBRARY_PERMISSION);
}

function assertCanManage(req: Request) {
  if (!canManageLibrary(req)) throw new StudioError(403, "FORBIDDEN", LIBRARY_MESSAGES.forbidden);
}

const ASSET_REF = /^asset:\d{1,12}$/;

/**
 * A copy of `def` with every tenant-local asset reference removed:
 * image fields become null, signature entries are dropped (a signature map
 * holds image references only). Also drops the prototype dataset key.
 */
export function stripAssets(def: TemplateDefinition): { definition: TemplateDefinition; removed: number } {
  let removed = 0;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (ASSET_REF.test(v.trim())) {
        removed++;
        return null;
      }
      return v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (k === "signatures" && x && typeof x === "object" && !Array.isArray(x)) {
          const sig: Record<string, unknown> = {};
          for (const [role, ref] of Object.entries(x as Record<string, unknown>)) {
            if (typeof ref === "string" && ASSET_REF.test(ref.trim())) removed++;
            else sig[role] = walk(ref);
          }
          out[k] = sig;
        } else out[k] = walk(x);
      }
      return out;
    }
    return v;
  };
  const definition = walk(JSON.parse(JSON.stringify(def))) as TemplateDefinition;
  delete definition.dataset;
  return { definition, removed };
}

const cleanTags = (tags: string[] | null | undefined): string[] =>
  [...new Set((tags ?? []).map((t) => String(t).replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 6);

function itemJson(r: ReportCardLibraryItem): LibraryItemJson {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    tags: Array.isArray(r.tags) ? r.tags : [],
    preset_of: r.preset_of ?? null,
    orientation: r.orientation === "landscape" ? "landscape" : "portrait",
    definition: r.definition,
    source_school: r.source_school ?? null,
    version: r.version,
    updated_at: new Date(r.updated_at).toISOString(),
  };
}

const invalidate = () => listCache.clear();

/** Every live library item, newest first (cached 30 s in the primary key space). */
export async function listLibrary(): Promise<LibraryItemJson[]> {
  return inPrimary(async () => {
    const key = tk("rc-library");
    const hit = listCache.get(key);
    if (hit && Date.now() - hit.at < LIST_TTL_MS) return hit.items;
    const rows = await ReportCardLibraryItem.findAll({ order: [["updated_at", "DESC"]], limit: 200 });
    const items = rows.map(itemJson);
    listCache.set(key, { at: Date.now(), items });
    return items;
  });
}

/** The definition of one live item (for POST / { from: "library:<id>" }). */
export async function libraryItem(id: number): Promise<LibraryItemJson> {
  return inPrimary(async () => {
    const row = Number.isInteger(id) && id > 0 ? await ReportCardLibraryItem.findByPk(id) : null;
    if (!row) throw notFound(LIBRARY_MESSAGES.itemNotFound);
    return itemJson(row);
  });
}

export interface PublishInput {
  template_id: number;
  name?: string;
  description?: string | null;
  tags?: string[];
}

/** Copy a template's live version into the library (or update its earlier copy). */
export async function publishToLibrary(req: Request, input: PublishInput): Promise<{ item: LibraryItemJson; updated: boolean; removed_assets: number }> {
  assertCanManage(req);
  // The caller is in the primary school (assertCanManage), so the template is read there too.
  const t = Number.isInteger(input.template_id) && input.template_id > 0 ? await ReportCardTemplate.findByPk(input.template_id) : null;
  if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
  const live = t.current_version_id ? await ReportCardTemplateVersion.findByPk(t.current_version_id) : null;
  if (!live) throw new StudioError(422, "NOT_PUBLISHED", LIBRARY_MESSAGES.notPublished);
  const { definition, removed } = stripAssets(parseDefinition(live.definition));
  const name = (input.name ?? t.name).replace(/\s+/g, " ").trim().slice(0, 120);
  definition.name = name;
  const checked = validateDefinition(definition);
  if (checked.blockers) throw new StudioError(422, "INVALID_DEFINITION", LIBRARY_MESSAGES.invalid, checked.issues.filter((i) => i.severity === "blocker"));
  const school = (await cardSchool(req).catch(() => null))?.name || (req as any).tenant?.name || null;
  const userId = (req as any).user?.id ?? 0;
  const values = {
    name,
    description: input.description?.trim() || null,
    tags: cleanTags(input.tags),
    preset_of: t.preset_of,
    orientation: definition.layout?.page?.orientation === "landscape" ? "landscape" : "portrait",
    definition,
    definition_sha256: definitionSha(definition),
    source_template_id: t.id,
    source_tenant_id: ctid(),
    source_school: school ? String(school).slice(0, 160) : null,
  };
  const { row, updated } = await inPrimary(async () => {
    const earlier = await ReportCardLibraryItem.findOne({ where: { source_tenant_id: values.source_tenant_id, source_template_id: t.id } });
    if (earlier) {
      const keptName = input.name !== undefined ? values.name : earlier.name;
      await earlier.update({
        ...values,
        name: keptName,
        definition: { ...values.definition, name: keptName },
        definition_sha256: definitionSha({ ...values.definition, name: keptName }),
        description: input.description !== undefined ? values.description : earlier.description,
        tags: input.tags !== undefined ? values.tags : earlier.tags,
        version: earlier.version + 1,
      });
      return { row: earlier, updated: true };
    }
    return { row: await ReportCardLibraryItem.create({ ...values, version: 1, created_by: userId } as any), updated: false };
  });
  invalidate();
  await audit(req, {
    entity: "library",
    entityId: row.id,
    templateId: t.id,
    version: live.version,
    action: updated ? "library_update" : "library_publish",
    summary: `${updated ? "Updated" : "Published"} "${row.name}" in the starting library from v${live.version}`,
    details: { library_id: row.id, library_version: row.version, removed_assets: removed },
  });
  return { item: itemJson(row), updated, removed_assets: removed };
}

export interface LibraryPatch {
  name?: string;
  description?: string | null;
  tags?: string[];
}

export async function updateLibraryItem(req: Request, id: number, patch: LibraryPatch): Promise<LibraryItemJson> {
  assertCanManage(req);
  const { row, before } = await inPrimary(async () => {
    const r = Number.isInteger(id) && id > 0 ? await ReportCardLibraryItem.findByPk(id) : null;
    if (!r) throw notFound(LIBRARY_MESSAGES.itemNotFound);
    const b = { name: r.name, description: r.description, tags: r.tags };
    const next: Record<string, unknown> = {};
    if (patch.name !== undefined) next.name = patch.name.replace(/\s+/g, " ").trim();
    if (patch.description !== undefined) next.description = patch.description?.trim() || null;
    if (patch.tags !== undefined) next.tags = cleanTags(patch.tags);
    if (next.name !== undefined) next.definition = { ...r.definition, name: next.name };
    await r.update(next);
    return { row: r, before: b };
  });
  invalidate();
  await audit(req, {
    entity: "library",
    entityId: id,
    action: "library_edit",
    summary: `Edited "${row.name}" in the starting library`,
    details: { before, after: { name: row.name, description: row.description, tags: row.tags } },
  });
  return itemJson(row);
}

export async function deleteLibraryItem(req: Request, id: number): Promise<void> {
  assertCanManage(req);
  const name = await inPrimary(async () => {
    const r = Number.isInteger(id) && id > 0 ? await ReportCardLibraryItem.findByPk(id) : null;
    if (!r) throw notFound(LIBRARY_MESSAGES.itemNotFound);
    await r.destroy();
    return r.name;
  });
  invalidate();
  await audit(req, { entity: "library", entityId: id, action: "library_delete", summary: `Removed "${name}" from the starting library` });
}

/** Test helper: forget the cached list. */
export const clearLibraryCache = invalidate;
