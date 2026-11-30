import type { Request } from "express";
import { Op, QueryTypes } from "sequelize";
import { sequelize } from "../../config/database";
import {
  ReportCardTemplate,
  ReportCardTemplateAudit,
  ReportCardTemplateBinding,
  ReportCardTemplateVersion,
  type BindingCardKind,
  type BindingScope,
} from "../../models/ReportCardTemplate.models";
import {
  BLANK_KEY,
  ENGINE_VERSION,
  PRESET_KEYS,
  blankDefinition,
  presetDefinition,
  suggestions,
  type PresetKey,
  type TemplateDefinition,
} from "../../vendor/report-card-engine";
import { audit, diffAreas } from "./audit";
import { assetRefs, applyJsonPatch, canonicalJson, definitionSha, newEtag, parseDefinition, validateDefinition, type JsonPatchOp } from "./definition";
import { StudioError, notFound } from "./errors";
import { assetUrlMap, existingAssetIds } from "./assets";
import { getBrand } from "./brand";
import { invalidateResolution, placementFor, resolveForPlacement } from "./resolve";
import { notify } from "./notifications";
import { usersWithPermission, userNames } from "./people";
import { NOTIFY_MESSAGES, STUDIO_MESSAGES } from "./strings";
import { libraryItem } from "./library";
import { referenceFor } from "./reference";

/**
 * Templates, versions and bindings (plan §6). Publishing, restoring and
 * binding changes run in one transaction with the template row locked, so
 * two editors can never publish the same version number or leave a scope
 * bound twice. Every write is audited; resolution caches are cleared after.
 */

export const TEMPLATE_PERMISSION = "REPORT_CARD_TEMPLATES_MANAGE";
const NAME_MIN = 3;
const NAME_MAX = 120;
const STALE_DRAFT_DAYS = 14;
const DRAFT_AUDIT_COALESCE_MS = 15 * 60 * 1000;

export interface BindingInput {
  scope: BindingScope;
  scope_id: number | null;
  card_kind: BindingCardKind;
}

const bindingJson = (b: ReportCardTemplateBinding | any) => ({
  id: Number(b.id),
  template_id: Number(b.template_id),
  scope: b.scope as BindingScope,
  scope_id: b.scope === "tenant" ? null : Number(b.scope_id),
  card_kind: b.card_kind as BindingCardKind,
});

function cleanName(raw: unknown): string {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) throw new StudioError(400, "VALIDATION", STUDIO_MESSAGES.nameLength, [{ path: "name", message: STUDIO_MESSAGES.nameLength }]);
  return name;
}

async function assertNameFree(name: string, exceptId?: number) {
  const clash = await ReportCardTemplate.findOne({
    where: { [Op.and]: [sequelize.where(sequelize.fn("LOWER", sequelize.col("name")), name.toLowerCase()), exceptId ? { id: { [Op.ne]: exceptId } } : {}] },
  });
  if (clash) throw new StudioError(409, "NAME_TAKEN", STUDIO_MESSAGES.nameTaken(name), { template_id: clash.id });
}

export async function loadTemplate(id: number): Promise<ReportCardTemplate> {
  const t = Number.isInteger(id) && id > 0 ? await ReportCardTemplate.findByPk(id) : null;
  if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
  return t;
}

async function liveVersion(t: ReportCardTemplate): Promise<ReportCardTemplateVersion | null> {
  return t.current_version_id ? ReportCardTemplateVersion.findByPk(t.current_version_id) : null;
}

function thumbnail(def: TemplateDefinition | null | undefined) {
  if (!def?.layout) return null;
  return {
    page: def.layout.page ?? null,
    accent: def.layout.theme?.accent ?? def.layout.page?.accent ?? null,
    blocks: (def.layout.blocks ?? []).filter((b) => !b.hidden).map((b) => b.type),
    components: (def.structure?.components ?? []).map((c) => c.code),
  };
}

// ─── list / get ──────────────────────────────────────────────────────────────

export async function listTemplates(opts: { includeArchived?: boolean } = {}) {
  const templates = await ReportCardTemplate.findAll({
    where: opts.includeArchived ? {} : { status: { [Op.ne]: "archived" } },
    order: [["updated_at", "DESC"]],
  });
  const ids = templates.map((t) => t.id);
  const [versions, bindings] = await Promise.all([
    ids.length
      ? ReportCardTemplateVersion.findAll({
          where: { id: { [Op.in]: templates.map((t) => t.current_version_id).filter((x): x is number => !!x) } },
          attributes: ["id", "template_id", "version", "definition_sha256", "published_at", "definition"],
        })
      : [],
    ids.length ? ReportCardTemplateBinding.findAll({ where: { template_id: { [Op.in]: ids } } }) : [],
  ]);
  const names = await userNames(templates.map((t) => t.draft_updated_by ?? 0));
  return templates.map((t) => {
    const live = versions.find((v) => v.id === t.current_version_id) ?? null;
    return {
      id: t.id,
      name: t.name,
      preset_of: t.preset_of,
      status: t.status,
      live: live ? { version_id: live.id, version: live.version, published_at: live.published_at } : null,
      draft_dirty: !!t.draft_definition && (!live || definitionSha(t.draft_definition) !== live.definition_sha256),
      draft_updated_at: t.draft_updated_at,
      draft_updated_by: t.draft_updated_by,
      draft_updated_by_name: t.draft_updated_by ? (names.get(t.draft_updated_by) ?? null) : null,
      bindings: bindings.filter((b) => b.template_id === t.id).map(bindingJson),
      updated_at: t.updated_at,
      thumbnail: thumbnail(t.draft_definition ?? live?.definition ?? null),
    };
  });
}

export async function templateDetail(id: number) {
  const t = await loadTemplate(id);
  const [live, bindings, brand, reference] = await Promise.all([
    liveVersion(t),
    ReportCardTemplateBinding.findAll({ where: { template_id: t.id } }),
    getBrand(),
    referenceFor(t.id),
  ]);
  const names = await userNames([t.draft_updated_by ?? 0, live?.published_by ?? 0]);
  return {
    id: t.id,
    name: t.name,
    preset_of: t.preset_of,
    status: t.status,
    draft: t.draft_definition,
    etag: t.draft_etag,
    draft_updated_at: t.draft_updated_at,
    draft_updated_by: t.draft_updated_by,
    draft_updated_by_name: t.draft_updated_by ? (names.get(t.draft_updated_by) ?? null) : null,
    draft_dirty: !!t.draft_definition && (!live || definitionSha(t.draft_definition) !== live.definition_sha256),
    live: live
      ? {
          version_id: live.id,
          version: live.version,
          definition: live.definition,
          note: live.note,
          engine_version: live.engine_version,
          published_at: live.published_at,
          published_by: live.published_by,
          published_by_name: names.get(live.published_by) ?? null,
        }
      : null,
    bindings: bindings.map(bindingJson),
    brand: { theme: brand.theme, etag: brand.etag },
    assets: assetUrlMap(brand.theme, t.draft_definition?.layout?.theme, live?.definition?.layout?.theme),
    reference,
    created_at: t.created_at,
    updated_at: t.updated_at,
  };
}

// ─── create ──────────────────────────────────────────────────────────────────

export async function createTemplate(req: Request, input: { from: string; name: string }) {
  const name = cleanName(input.name);
  await assertNameFree(name);
  let definition: TemplateDefinition;
  let presetOf: string | null = null;
  const from = String(input.from ?? "").trim();
  const m = from.toLowerCase() === BLANK_KEY ? ([from, BLANK_KEY, ""] as const) : /^(preset|template|library):([a-z0-9]+)$/i.exec(from);
  if (!m) throw new StudioError(400, "VALIDATION", STUDIO_MESSAGES.unknownSource, [{ path: "from", message: STUDIO_MESSAGES.unknownSource }]);
  if (m[1].toLowerCase() === BLANK_KEY) {
    definition = blankDefinition();
    presetOf = BLANK_KEY;
  } else if (m[1].toLowerCase() === "library") {
    // The shared library lives in the primary school's database (library.ts); its cards carry no asset references.
    const item = await libraryItem(Number(m[2]));
    definition = parseDefinition(JSON.parse(JSON.stringify(item.definition)));
    presetOf = item.preset_of;
  } else if (m[1].toLowerCase() === "preset") {
    const key = m[2].toLowerCase() as PresetKey;
    if (!PRESET_KEYS.includes(key)) throw new StudioError(400, "VALIDATION", STUDIO_MESSAGES.unknownSource, [{ path: "from", message: STUDIO_MESSAGES.unknownSource }]);
    definition = presetDefinition(key);
    presetOf = key;
  } else {
    const source = await loadTemplate(Number(m[2]));
    const live = await liveVersion(source);
    const def = source.draft_definition ?? live?.definition;
    if (!def) throw new StudioError(422, "VALIDATION", STUDIO_MESSAGES.noDraft);
    definition = JSON.parse(JSON.stringify(def));
    presetOf = source.preset_of;
  }
  definition.name = name;
  delete definition.dataset;
  const userId = (req as any).user?.id ?? 0;
  const t = await sequelize.transaction(async (tx) => {
    const row = await ReportCardTemplate.create(
      {
        name,
        preset_of: presetOf,
        status: "draft",
        draft_definition: definition,
        draft_etag: newEtag(),
        draft_updated_by: userId,
        draft_updated_at: new Date(),
        created_by: userId,
      } as any,
      { transaction: tx },
    );
    await audit(req, { entity: "template", entityId: row.id, templateId: row.id, action: "create", summary: `Template "${name}" created from ${input.from}` }, tx);
    return row;
  });
  return templateDetail(t.id);
}

export async function renameTemplate(req: Request, id: number, rawName: string) {
  const name = cleanName(rawName);
  const t = await loadTemplate(id);
  if (t.name === name) return templateDetail(id);
  await assertNameFree(name, id);
  const before = t.name;
  await t.update({ name });
  await audit(req, { entity: "template", entityId: id, templateId: id, action: "rename", summary: `Renamed "${before}" to "${name}"` });
  invalidateResolution();
  return templateDetail(id);
}

// ─── draft autosave ──────────────────────────────────────────────────────────

export interface DraftPatchInput {
  definition?: unknown;
  patch?: JsonPatchOp[];
}

export async function saveDraft(req: Request, id: number, input: DraftPatchInput, ifMatch: string | null) {
  const userId = (req as any).user?.id ?? null;
  const brand = await getBrand();
  const saved = await sequelize.transaction(async (tx) => {
    const t = await ReportCardTemplate.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
    if (t.status === "archived") throw new StudioError(409, "ARCHIVED", STUDIO_MESSAGES.archived);
    if (t.draft_etag) {
      if (!ifMatch) throw new StudioError(428, "PRECONDITION_REQUIRED", STUDIO_MESSAGES.etagRequired);
      if (ifMatch !== t.draft_etag) {
        const names = await userNames([t.draft_updated_by ?? 0]);
        throw new StudioError(409, "CONFLICT", STUDIO_MESSAGES.conflict, {
          server: {
            definition: t.draft_definition,
            etag: t.draft_etag,
            updated_by: t.draft_updated_by,
            updated_by_name: t.draft_updated_by ? (names.get(t.draft_updated_by) ?? null) : null,
            updated_at: t.draft_updated_at,
          },
        });
      }
    }
    const before = t.draft_definition;
    const next = input.patch ? applyJsonPatch(before ?? {}, input.patch) : input.definition;
    const definition = parseDefinition(next);
    const etag = newEtag();
    const now = new Date();
    await t.update({ draft_definition: definition, draft_etag: etag, draft_updated_by: userId, draft_updated_at: now }, { transaction: tx });
    return { t, before, definition, etag, now };
  });
  await auditDraftSave(req, saved.t.id, diffAreas(saved.before, saved.definition));
  const validation = validateDefinition(saved.definition, { brand: brand.theme });
  return { etag: saved.etag, saved_at: saved.now, issues: validation.issues, blockers: validation.blockers };
}

/** Autosave runs every few seconds: one audit row per editor per 15 minutes, its areas merged. */
async function auditDraftSave(req: Request, templateId: number, areas: string[]) {
  if (!areas.length) return;
  const actor = (req as any).user?.id ?? null;
  try {
    const last = await ReportCardTemplateAudit.findOne({
      where: { template_id: templateId, action: "draft_save", actor_id: actor, created_at: { [Op.gte]: new Date(Date.now() - DRAFT_AUDIT_COALESCE_MS) } },
      order: [["created_at", "DESC"]],
    });
    if (last) {
      const merged = [...new Set([...(((last.details as any)?.areas as string[]) ?? []), ...areas])];
      await last.update({ details: { areas: merged }, summary: `Draft edited: ${merged.join(", ")}`.slice(0, 500) });
      return;
    }
  } catch (e: any) {
    console.warn("[report-card-studio] draft audit coalesce failed:", e?.message ?? e);
  }
  await audit(req, { entity: "template", entityId: templateId, templateId, action: "draft_save", summary: `Draft edited: ${areas.join(", ")}`, details: { areas } });
}

// ─── validate ────────────────────────────────────────────────────────────────

export async function validateTemplate(id: number, body: { definition?: unknown }) {
  const t = await loadTemplate(id);
  const def = body.definition !== undefined ? parseDefinition(body.definition) : t.draft_definition;
  if (!def) throw new StudioError(422, "VALIDATION", STUDIO_MESSAGES.noDraft);
  const brand = await getBrand();
  const refs = [...assetRefs(def.layout?.theme ?? null), ...assetRefs(brand.theme)];
  const v = validateDefinition(def, { brand: brand.theme, existingAssets: await existingAssetIds(refs) });
  let tips: ReturnType<typeof suggestions> = [];
  try {
    tips = suggestions(def, { brand: brand.theme });
  } catch (e: any) {
    // Suggestions need a readable definition; the blockers above already say why it isn't.
    console.warn("[report-card-studio] suggestions skipped:", e?.message ?? e);
  }
  return { issues: v.issues, blockers: v.blockers, suggestions: tips, engine_version: ENGINE_VERSION };
}

// ─── publish ─────────────────────────────────────────────────────────────────

export async function publishTemplate(req: Request, id: number, input: { note?: string | null }, ifMatch: string | null) {
  const userId = (req as any).user?.id ?? 0;
  const brand = await getBrand();
  const result = await sequelize.transaction(async (tx) => {
    const t = await ReportCardTemplate.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
    if (t.status === "archived") throw new StudioError(409, "ARCHIVED", STUDIO_MESSAGES.archived);
    if (ifMatch && t.draft_etag && ifMatch !== t.draft_etag) {
      throw new StudioError(409, "CONFLICT", STUDIO_MESSAGES.conflict, { server: { definition: t.draft_definition, etag: t.draft_etag, updated_at: t.draft_updated_at } });
    }
    const def = t.draft_definition;
    if (!def) throw new StudioError(422, "BLOCKERS", STUDIO_MESSAGES.noDraft, []);
    const refs = [...assetRefs(def.layout?.theme ?? null), ...assetRefs(brand.theme)];
    const v = validateDefinition(def, { brand: brand.theme, existingAssets: await existingAssetIds(refs) });
    const blockers = v.issues.filter((i) => i.severity === "blocker");
    if (blockers.length) throw new StudioError(422, "BLOCKERS", STUDIO_MESSAGES.blockers(blockers.length), v.issues);
    const bindings = await ReportCardTemplateBinding.count({ where: { template_id: t.id }, transaction: tx });
    if (bindings === 0) throw new StudioError(422, "NO_BINDING", STUDIO_MESSAGES.noBinding);
    const previous = await liveVersion(t);
    const sha = definitionSha(def);
    if (previous && previous.definition_sha256 === sha) {
      return { t, version: previous, unchanged: true, areas: [] as string[] };
    }
    const max = (await ReportCardTemplateVersion.max("version", { where: { template_id: t.id }, transaction: tx })) as number | null;
    const version = await ReportCardTemplateVersion.create(
      {
        template_id: t.id,
        version: (max ?? 0) + 1,
        definition: def,
        definition_sha256: sha,
        engine_version: ENGINE_VERSION,
        note: input.note?.trim() ? input.note.trim().slice(0, 240) : null,
        published_by: userId,
        published_at: new Date(),
      } as any,
      { transaction: tx },
    );
    await t.update({ current_version_id: version.id, status: "active" }, { transaction: tx });
    const areas = diffAreas(previous?.definition, def);
    await audit(
      req,
      {
        entity: "version",
        entityId: version.id,
        templateId: t.id,
        version: version.version,
        action: "publish",
        summary: `Published "${t.name}" v${version.version}${areas.length ? `: ${areas.join(", ")}` : ""}`,
        details: { areas, note: version.note, previous_version: previous?.version ?? null, warnings: v.issues.filter((i) => i.severity === "warning").length },
      },
      tx,
    );
    return { t, version, unchanged: false, areas };
  });
  invalidateResolution();
  if (!result.unchanged) {
    const msg = NOTIFY_MESSAGES.published(result.t.name, result.version.version);
    const to = await usersWithPermission(["REPORT_CARDS_APPROVE", "REPORT_CARDS_REVIEW", TEMPLATE_PERMISSION]);
    await notify(to.filter((u) => u !== userId), { kind: "template_published", scope: `template:${result.t.id}`, ...msg, link: `/report-cards/templates/${result.t.id}`, severity: "info" });
  }
  return { version_id: result.version.id, version: result.version.version, unchanged: result.unchanged, areas: result.areas, detail: await templateDetail(id) };
}

// ─── versions / restore ──────────────────────────────────────────────────────

export async function listVersions(id: number) {
  const t = await loadTemplate(id);
  const versions = await ReportCardTemplateVersion.findAll({
    where: { template_id: t.id },
    order: [["version", "DESC"]],
    attributes: ["id", "version", "note", "engine_version", "definition_sha256", "published_by", "published_at"],
  });
  const names = await userNames(versions.map((v) => v.published_by));
  return versions.map((v) => ({
    id: v.id,
    version: v.version,
    note: v.note,
    engine_version: v.engine_version,
    sha256: v.definition_sha256,
    published_by: v.published_by,
    published_by_name: names.get(v.published_by) ?? null,
    published_at: v.published_at,
    live: v.id === t.current_version_id,
  }));
}

export async function getVersion(id: number, version: number) {
  const t = await loadTemplate(id);
  const v = await ReportCardTemplateVersion.findOne({ where: { template_id: t.id, version } });
  if (!v) throw notFound(STUDIO_MESSAGES.versionNotFound);
  return { id: v.id, version: v.version, definition: v.definition, note: v.note, published_at: v.published_at, live: v.id === t.current_version_id };
}

/** Copy a version into the draft (never touches live). Returns the replaced draft for Undo. */
export async function restoreVersion(req: Request, id: number, version: number, ifMatch: string | null) {
  const userId = (req as any).user?.id ?? null;
  const out = await sequelize.transaction(async (tx) => {
    const t = await ReportCardTemplate.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
    if (t.status === "archived") throw new StudioError(409, "ARCHIVED", STUDIO_MESSAGES.archived);
    if (ifMatch && t.draft_etag && ifMatch !== t.draft_etag) {
      throw new StudioError(409, "CONFLICT", STUDIO_MESSAGES.conflict, { server: { definition: t.draft_definition, etag: t.draft_etag, updated_at: t.draft_updated_at } });
    }
    const v = await ReportCardTemplateVersion.findOne({ where: { template_id: t.id, version }, transaction: tx });
    if (!v) throw notFound(STUDIO_MESSAGES.versionNotFound);
    const previous = { definition: t.draft_definition, etag: t.draft_etag };
    const etag = newEtag();
    await t.update({ draft_definition: v.definition, draft_etag: etag, draft_updated_by: userId, draft_updated_at: new Date() }, { transaction: tx });
    await audit(req, { entity: "template", entityId: t.id, templateId: t.id, version, action: "restore", summary: `Restored v${version} of "${t.name}" into the draft` }, tx);
    return { t, etag, previous };
  });
  const to = await usersWithPermission([TEMPLATE_PERMISSION]);
  await notify(to.filter((u) => u !== userId), { kind: "template_restored", scope: `template:${id}`, ...NOTIFY_MESSAGES.restored(out.t.name, version), link: `/report-cards/templates/${id}` });
  return { etag: out.etag, previous: out.previous, detail: await templateDetail(id) };
}

// ─── bindings ────────────────────────────────────────────────────────────────

/** scope_id is an INT column: larger ids can't exist and used to fail the whole save with 500. */
const MAX_SCOPE_ID = 2_147_483_647;
const SCOPES: BindingScope[] = ["tenant", "program", "grade", "class_group"];
const KINDS: BindingCardKind[] = ["termly", "annual", "any"];

export function normalizeBindings(input: unknown): BindingInput[] {
  if (!Array.isArray(input)) throw new StudioError(400, "VALIDATION", "bindings must be a list.");
  const out: BindingInput[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of input.entries()) {
    const b = (raw ?? {}) as Record<string, unknown>;
    const scope = String(b.scope ?? "") as BindingScope;
    if (!SCOPES.includes(scope)) throw new StudioError(422, "SCOPE_UNKNOWN", STUDIO_MESSAGES.scopeUnknown(String(b.scope)), [{ path: `bindings[${i}].scope`, message: STUDIO_MESSAGES.scopeUnknown(String(b.scope)) }]);
    const kind = (b.card_kind == null ? "any" : String(b.card_kind)) as BindingCardKind;
    if (!KINDS.includes(kind)) throw new StudioError(400, "VALIDATION", "card_kind is termly, annual or any.", [{ path: `bindings[${i}].card_kind`, message: "termly, annual or any" }]);
    const scopeId = scope === "tenant" ? 0 : Number(b.scope_id);
    if (scope !== "tenant" && (!Number.isInteger(scopeId) || scopeId <= 0 || scopeId > MAX_SCOPE_ID)) {
      throw new StudioError(422, "SCOPE_UNKNOWN", `A ${scope.replace("_", " ")} binding needs its id.`, [{ path: `bindings[${i}].scope_id`, message: "a positive id" }]);
    }
    const key = `${scope}:${scopeId}:${kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ scope, scope_id: scope === "tenant" ? null : scopeId, card_kind: kind });
  }
  return out;
}

/**
 * Replace a template's bindings. A scope another template holds moves here
 * (V17: one template per scope and card kind); archived templates can't be bound.
 */
export async function replaceBindings(req: Request, id: number, input: BindingInput[]) {
  const userId = (req as any).user?.id ?? null;
  const out = await sequelize.transaction(async (tx) => {
    const t = await ReportCardTemplate.findByPk(id, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
    if (t.status === "archived") throw new StudioError(409, "ARCHIVED", STUDIO_MESSAGES.archived);
    const before = await ReportCardTemplateBinding.findAll({ where: { template_id: t.id }, transaction: tx });
    await ReportCardTemplateBinding.destroy({ where: { template_id: t.id }, transaction: tx });
    const moved: Array<{ scope: BindingScope; scope_id: number | null; card_kind: BindingCardKind; from_template_id: number; from_name: string | null }> = [];
    for (const b of input) {
      const scopeId = b.scope === "tenant" ? 0 : Number(b.scope_id);
      const other = await ReportCardTemplateBinding.findOne({ where: { scope: b.scope, scope_id: scopeId, card_kind: b.card_kind }, transaction: tx, lock: tx.LOCK.UPDATE });
      if (other) {
        const from = await ReportCardTemplate.findByPk(other.template_id, { transaction: tx, paranoid: false, attributes: ["id", "name"] });
        moved.push({ scope: b.scope, scope_id: b.scope_id, card_kind: b.card_kind, from_template_id: other.template_id, from_name: from?.name ?? null });
        await other.destroy({ transaction: tx });
      }
      await ReportCardTemplateBinding.create({ template_id: t.id, scope: b.scope, scope_id: scopeId, card_kind: b.card_kind, created_by: userId } as any, { transaction: tx });
    }
    await audit(
      req,
      {
        entity: "binding",
        entityId: t.id,
        templateId: t.id,
        action: "replace",
        summary: `"${t.name}" now used by ${input.length ? input.map((b) => `${b.scope}${b.scope_id ? ` ${b.scope_id}` : ""} (${b.card_kind})`).join(", ") : "nothing"}${moved.length ? `; moved ${moved.length} from other templates` : ""}`,
        details: { before: before.map(bindingJson), after: input, moved },
      },
      tx,
    );
    return { t, moved, before: before.map(bindingJson) };
  });
  invalidateResolution();
  if (out.moved.length || input.length) {
    const to = await usersWithPermission(["REPORT_CARDS_REVIEW", "REPORT_CARDS_COMMENT"]);
    const where = out.moved.length ? `${out.moved.length} place${out.moved.length === 1 ? "" : "s"}` : "Its classes";
    await notify(to.filter((u) => u !== userId), { kind: "binding_moved", scope: `template:${id}`, ...NOTIFY_MESSAGES.bindingMoved(where, out.t.name), link: "/report-cards" });
  }
  const bindings = await ReportCardTemplateBinding.findAll({ where: { template_id: id } });
  return { bindings: bindings.map(bindingJson), moved: out.moved, previous: out.before };
}

// ─── archive ─────────────────────────────────────────────────────────────────

/** Open cycles (cards not yet published) whose class resolves to this template. */
export async function openCyclesUsing(req: Request | null, templateId: number) {
  const rows = await sequelize.query<{ class_group_id: number; class_name: string | null; term: string; academic_year: string }>(
    `SELECT class_group_id, MAX(class_name) AS class_name, term, academic_year
       FROM report_cards
      WHERE status IN ('draft','reviewed','approved') AND class_group_id IS NOT NULL
      GROUP BY class_group_id, term, academic_year`,
    { type: QueryTypes.SELECT },
  );
  const out: typeof rows = [];
  for (const r of rows) {
    const resolved = await resolveForPlacement(await placementFor(req, Number(r.class_group_id)), "termly");
    if (resolved?.template_id === templateId) out.push(r);
  }
  return out;
}

export async function archiveTemplate(req: Request, id: number) {
  const t = await loadTemplate(id);
  if (t.status === "archived") return templateDetail(id);
  const open = await openCyclesUsing(req, id);
  if (open.length) throw new StudioError(409, "IN_USE_BY_OPEN_CYCLE", STUDIO_MESSAGES.inUseByOpenCycle(open.length), { cycles: open });
  const previous = await sequelize.transaction(async (tx) => {
    const bindings = await ReportCardTemplateBinding.findAll({ where: { template_id: id }, transaction: tx });
    await ReportCardTemplateBinding.destroy({ where: { template_id: id }, transaction: tx });
    await t.update({ status: "archived" }, { transaction: tx });
    await audit(req, { entity: "template", entityId: id, templateId: id, action: "archive", summary: `Archived "${t.name}" (${bindings.length} binding${bindings.length === 1 ? "" : "s"} removed)`, details: { bindings: bindings.map(bindingJson) } }, tx);
    return bindings.map(bindingJson);
  });
  invalidateResolution();
  const userId = (req as any).user?.id ?? null;
  const to = await usersWithPermission([TEMPLATE_PERMISSION]);
  await notify(to.filter((u) => u !== userId), { kind: "template_archived", scope: `template:${id}`, ...NOTIFY_MESSAGES.archived(t.name), link: "/report-cards/templates" });
  return { ...(await templateDetail(id)), removed_bindings: previous };
}

/** Unarchive; `bindings` (from the archive response) restores them for Undo. */
export async function unarchiveTemplate(req: Request, id: number, bindings?: BindingInput[]) {
  const t = await loadTemplate(id);
  if (t.status !== "archived") return templateDetail(id);
  await t.update({ status: t.current_version_id ? "active" : "draft" });
  await audit(req, { entity: "template", entityId: id, templateId: id, action: "unarchive", summary: `Unarchived "${t.name}"` });
  invalidateResolution();
  if (bindings?.length) await replaceBindings(req, id, bindings);
  return templateDetail(id);
}

// ─── presets ─────────────────────────────────────────────────────────────────

export function presetList() {
  return PRESET_KEYS.map((key) => {
    const definition = presetDefinition(key);
    return { key, from: `preset:${key}`, name: definition.name ?? key, definition, thumbnail: thumbnail(definition) };
  });
}

// ─── stale drafts (Reminder: "Edits to X aren't live") ───────────────────────

export async function notifyStaleDrafts(): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_DRAFT_DAYS * 86_400_000);
  const templates = await ReportCardTemplate.findAll({
    where: { status: { [Op.ne]: "archived" }, draft_updated_at: { [Op.lte]: cutoff }, draft_updated_by: { [Op.ne]: null } },
  });
  let sent = 0;
  for (const t of templates) {
    const live = await liveVersion(t);
    if (!t.draft_definition || (live && canonicalJson(t.draft_definition) === canonicalJson(live.definition))) continue;
    sent += await notify([t.draft_updated_by!], {
      kind: "template_stale_draft",
      scope: `template:${t.id}:${new Date(t.draft_updated_at!).toISOString().slice(0, 10)}`,
      perDay: false,
      ...NOTIFY_MESSAGES.staleDraft(t.name),
      link: `/report-cards/templates/${t.id}`,
      severity: "warning",
      respectQuietHours: true,
    });
  }
  return sent;
}
