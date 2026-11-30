import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { Op } from "sequelize";
import { protect, authorizePermission } from "../middleware/auth";
import { tenantFromCallerHint } from "../tenancy/request";
import { ReportCard } from "../models/ReportCard.model";
import { ReportCardAsset, ReportCardTemplateAudit } from "../models/ReportCardTemplate.models";
import { engineV2Mode } from "../services/reportCardEngineAdapter";
import { StudioError, sendStudioError, studioForbiddenCode, validationError } from "../services/reportCardTemplates/errors";
import { requireStudio, setStudioEnabled, studioEnabled } from "../services/reportCardTemplates/flags";
import { audit } from "../services/reportCardTemplates/audit";
import { JsonPatchSchema } from "../services/reportCardTemplates/definition";
import {
  TEMPLATE_PERMISSION,
  archiveTemplate,
  createTemplate,
  getVersion,
  listTemplates,
  listVersions,
  normalizeBindings,
  presetList,
  publishTemplate,
  renameTemplate,
  replaceBindings,
  restoreVersion,
  saveDraft,
  templateDetail,
  unarchiveTemplate,
  validateTemplate,
  loadTemplate,
} from "../services/reportCardTemplates/repository";
import { getBrand, saveBrand } from "../services/reportCardTemplates/brand";
import {
  ASSET_KINDS,
  MAX_ASSET_BYTES,
  assetJson,
  assetUrlMap,
  deleteAsset,
  readAsset,
  restoreAsset,
  uploadAsset,
  verifyAssetSignature,
} from "../services/reportCardTemplates/assets";
import { buildSampleCohort } from "../services/reportCardTemplates/sample";
import { convertedVersionId } from "../services/reportCardTemplates/studioDocuments";
import { publishImpact } from "../services/reportCardTemplates/publishImpact";
import { countMetric, metricsSnapshot, METRIC_NAME } from "../services/reportCardTemplates/metrics";
import { notifyRequirementsAdded } from "../services/reportCardInputs/reminders";
import { exportCardPdf, exportClassPack, exportFileName, MAX_PACK_CARDS, prepareExport } from "../services/reportCardTemplates/pdfExport";
import { dryRun } from "../services/reportCardTemplates/dryRun";
import { allPlacements, placementFor, resolveForPlacement, type CardKind } from "../services/reportCardTemplates/resolve";
import { listNotifications, markRead } from "../services/reportCardTemplates/notifications";
import { usersWithPermission } from "../services/reportCardTemplates/people";
import { notify } from "../services/reportCardTemplates/notifications";
import { ASSET_KIND_LABEL, NOTIFY_MESSAGES, STUDIO_MESSAGES } from "../services/reportCardTemplates/strings";
import { actorName } from "../utils/reportCardAccess";
import { cardSchool } from "../services/reportCardTemplates/school";
import { OnboardingSchema, getOnboarding, saveOnboarding } from "../services/reportCardTemplates/onboarding";
import { canManageLibrary, deleteLibraryItem, listLibrary, publishToLibrary, updateLibraryItem } from "../services/reportCardTemplates/library";
import { MAX_REFERENCE_BYTES, deleteReference, uploadReference } from "../services/reportCardTemplates/reference";
import { aiSuggestAvailable, suggestFromReference } from "../services/reportCardTemplates/referenceSuggest";
import { aiBuildAvailable, buildFromReference, type BuildProgress } from "../services/reportCardTemplates/referenceBuild";
import { REFERENCE_MESSAGES } from "../services/reportCardTemplates/strings";

/**
 * Report Card Studio API: /api/report-card-templates (plan §6).
 * Gated per tenant by app setting studio.enabled (404 FEATURE_DISABLED);
 * GET /flags answers either way so the client knows. Errors: { code, message, details? }.
 *
 *   GET    /flags                         studio on/off, engine mode, what the caller may do
 *   PUT    /flags                         turn the Studio on/off (MANAGE)
 *   GET    /                              templates (?archived=1 includes archived)
 *   POST   /                              create { from: "preset:<key>" | "template:<id>" | "library:<id>" | "blank", name }
 *   GET    /presets                       built-in presets
 *   GET    /library                       shared starting cards (primary school's database) + can_manage
 *   POST   /library                       { template_id, name?, description?, tags? } copy a live version in (library managers)
 *   PATCH  /library/:id | DELETE /library/:id   edit | soft delete (library managers)
 *   GET    /coverage                      class groups x the template each resolves to
 *   GET    /resolve                       ?student_id&term&year | ?class_group_id [&card_kind]
 *   GET    /class-templates               ?class_group_ids=1,2,3: the template + version each class's term and year cards use (staff)
 *   GET    /brand | PATCH /brand          school brand kit (If-Match)
 *   GET    /assets | POST /assets         list | upload (multipart: kind, role?, file)
 *   GET    /assets/:id                    image (signed URL or signed-in user)
 *   DELETE /assets/:id | POST /assets/:id/restore
 *   GET    /audit                         ?template_id: the audit trail
 *   GET    /notifications | POST /notifications/read
 *   GET    /:id | PATCH /:id              detail (ETag) | rename { name }
 *   PATCH  /:id/draft                     autosave (If-Match): { definition } or { patch: JSON Patch }
 *   POST   /:id/validate                  { definition? }
 *   POST   /:id/dry-run                   { class_group_id?, term?, year?, view?, definition? }
 *   POST   /:id/publish                   { note? }
 *   POST   /:id/publish-impact            { definition? }: extra required entries a publish adds, per class
 *   GET    /:id/versions | GET /:id/versions/:v | POST /:id/versions/:v/restore
 *   PUT    /:id/bindings                  { bindings: [{ scope, scope_id, card_kind }] }
 *   POST   /:id/archive | POST /:id/unarchive { bindings? }
 *   POST   /:id/reference | DELETE /:id/reference   reference example (multipart: file; PNG/JPEG/WebP/PDF <= 10 MB)
 *   POST   /:id/reference/suggest         AI reads the reference example: { suggestion: { preset, orientation, changes, notes? } }
 *   POST   /:id/reference/build           { provider? } (If-Match optional) AI builds the whole card from the example and saves
 *                                         it as the draft: { definition, built, check, provider, model, ms, draft_etag }.
 *                                         Accept: text/event-stream streams progress events, then "result" (or "error").
 *   GET    /:id/sample                    ?class_group_id&term&year (term: name or number)
 *   POST   /:id/pdf                       { scope: card|class, class_group_id?, term?, year?, view?, definition?, student_id? }
 *                                         preview PDF; class packs stream with X-Card-Count
 *   GET    /onboarding | PUT /onboarding  the caller's Studio welcome / tour state
 *   POST   /events                        { events: [{ name, n? }] } client usage counters (tour, help, What's new)
 *   GET    /metrics                       per-tenant usage counters since the last restart (MANAGE)
 */

const router = Router();
// 403s from the shared permission checks carry { code: "FORBIDDEN" } like every Studio refusal.
router.use(studioForbiddenCode);

const MANAGE = TEMPLATE_PERMISSION;
const canView = authorizePermission("REPORT_CARDS_APPROVE", MANAGE);
const canManage = authorizePermission(MANAGE);
const STAFF = ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_EDIT", "REPORT_CARDS_CREATE", "REPORT_CARDS_COMMENT", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH", MANAGE];
const canStaff = authorizePermission(...STAFF);

const userKey = (req: Request) => `t${req.tenant?.tid ?? 1}:u${(req as any).user?.id ?? req.ip}`;
const limited = (windowMs: number, max: number, key: (req: Request) => string) =>
  rateLimit({
    windowMs,
    max,
    keyGenerator: key,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ code: "RATE_LIMITED", message: STUDIO_MESSAGES.rateLimited }),
  });
const uploadLimiter = limited(60 * 60 * 1000, 20, userKey);
const dryRunLimiter = limited(60 * 60 * 1000, 30, userKey);
const pdfLimiter = limited(60 * 60 * 1000, 40, userKey);
const eventsLimiter = limited(60 * 60 * 1000, 120, userKey);
const suggestLimiter = limited(60 * 60 * 1000, 10, userKey);
const buildLimiter = limited(60 * 60 * 1000, 10, userKey);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ASSET_BYTES + 1, files: 1, fields: 4 } });
const referenceUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_REFERENCE_BYTES + 1, files: 1, fields: 4 } });

/** If-Match without quotes / weak prefix. */
const ifMatch = (req: Request): string | null => {
  const h = req.header("if-match");
  return h ? h.replace(/^W\//, "").replace(/"/g, "").trim() || null : null;
};
const idParam = (req: Request, name = "id") => Number(req.params[name]);
const userId = (req: Request) => (req as any).user?.id ?? null;

type Handler = (req: Request, res: Response) => Promise<unknown>;
const handle = (context: string, fn: Handler) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (e) {
    sendStudioError(res, e, context);
  }
};

function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw validationError(r.error);
  return r.data;
}

// ─── Schemas ─────────────────────────────────────────────────────────────────

const CreateSchema = z.object({ from: z.string().trim().min(1).max(40), name: z.string().trim().min(3).max(120) });
const RenameSchema = z.object({ name: z.string().trim().min(3).max(120) });
const DraftSchema = z
  .object({ definition: z.unknown().optional(), patch: JsonPatchSchema.optional(), name: z.string().trim().min(3).max(120).optional() })
  .refine((b) => (b.definition !== undefined) !== (b.patch !== undefined), { message: "Send either definition or patch." });
const ValidateSchema = z.object({ definition: z.unknown().optional() });
/** A term name ("Term 2") or its number (2), as the Studio sends it. */
const TermParam = z.union([z.string().trim().max(50), z.number().int().min(1).max(9).transform(String)]);
const DryRunSchema = z.object({
  class_group_id: z.coerce.number().int().positive().optional().nullable(),
  term: TermParam.optional().nullable(),
  year: z.string().trim().max(20).optional().nullable(),
  view: z.enum(["termly", "annual"]).optional(),
  definition: z.unknown().optional(),
});
const PdfSchema = DryRunSchema.extend({
  scope: z.enum(["card", "class"]).default("card"),
  student_id: z.union([z.string().trim().max(40), z.number().int().positive()]).optional().nullable(),
});
const EventsSchema = z.object({
  events: z.array(z.object({ name: z.string().trim().regex(METRIC_NAME), n: z.number().int().min(1).max(100).optional() })).min(1).max(50),
});
const PublishSchema = z.object({ note: z.string().trim().max(240).optional().nullable() });
const BindingsSchema = z.union([z.object({ bindings: z.array(z.unknown()).max(500) }), z.array(z.unknown()).max(500)]);
const BrandSchema = z.object({ theme: z.record(z.string(), z.unknown()), merge: z.boolean().optional() });
const FlagsSchema = z.object({ studio_enabled: z.boolean() });
const ReadSchema = z.object({ ids: z.union([z.array(z.number().int().positive()).max(200), z.literal("all")]) });
const SampleQuery = z.object({
  class_group_id: z.coerce.number().int().positive().optional(),
  term: z.string().trim().max(50).optional(),
  year: z.string().trim().max(20).optional(),
});
const Tags = z.array(z.string().trim().min(1).max(24)).max(6);
const LibraryPublishSchema = z.object({
  template_id: z.coerce.number().int().positive(),
  name: z.string().trim().min(3).max(120).optional(),
  description: z.string().trim().max(300).optional().nullable(),
  tags: Tags.optional(),
});
const LibraryPatchSchema = z
  .object({ name: z.string().trim().min(3).max(120).optional(), description: z.string().trim().max(300).optional().nullable(), tags: Tags.optional() })
  .refine((b) => b.name !== undefined || b.description !== undefined || b.tags !== undefined, { message: "Send name, description or tags." });
const BuildSchema = z.object({ provider: z.enum(["gemini", "openai", "openrouter", "glm", "groq"]).optional().nullable() }).strict();
const AssetFields = z.object({ kind: z.enum(ASSET_KINDS as [string, ...string[]]), role: z.string().trim().max(32).optional().nullable() });

// ─── Assets by signed URL (no session: <img> tags carry no Authorization) ───

async function serveAsset(req: Request, res: Response) {
  const id = idParam(req);
  try {
    const { asset, data } = await readAsset(id);
    res.setHeader("Content-Type", asset.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("ETag", `"${asset.sha256}"`);
    if (asset.mime === "image/svg+xml") res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.end(data);
  } catch (e) {
    sendStudioError(res, e, "loading the image");
  }
}

router.get(
  "/assets/:id(\\d+)",
  (req: Request, res: Response, next: NextFunction) => (req.query.sig ? tenantFromCallerHint(req, res, next) : protect(req, res, next)),
  async (req: Request, res: Response, next: NextFunction) => {
    if (req.query.sig) {
      if (!verifyAssetSignature(idParam(req), req.query.exp, req.query.sig)) return res.status(403).json({ code: "FORBIDDEN", message: STUDIO_MESSAGES.badSignature });
      return serveAsset(req, res);
    }
    return next();
  },
  canStaff,
  serveAsset,
);

router.use(protect);

// ─── Flags (answers whether or not the Studio is on) ─────────────────────────

// ─── Usage counters (signed in; not gated by the flag so the welcome can count too) ───

router.post(
  "/events",
  eventsLimiter,
  handle("recording usage", async (req, res) => {
    const body = parse(EventsSchema, req.body);
    for (const e of body.events) countMetric(`client.${e.name}`, e.n ?? 1);
    res.status(204).end();
  }),
);

router.get(
  "/metrics",
  canManage,
  handle("reading usage", async (_req, res) => res.json(metricsSnapshot())),
);

router.get(
  "/flags",
  handle("reading the Studio settings", async (req, res) => {
    const perms: Set<string> = (req as any).user?.permissions ?? new Set();
    res.json({
      studio_enabled: await studioEnabled(),
      engine_v2: engineV2Mode(),
      can_view: perms.has("REPORT_CARDS_APPROVE") || perms.has(MANAGE),
      can_manage: perms.has(MANAGE),
      can_manage_library: canManageLibrary(req),
      ai_suggest_available: perms.has(MANAGE) ? await aiSuggestAvailable(req) : false,
      ai_build_available: perms.has(MANAGE) ? await aiBuildAvailable(req) : false,
    });
  }),
);

router.put(
  "/flags",
  canManage,
  handle("changing the Studio settings", async (req, res) => {
    const body = parse(FlagsSchema, req.body);
    const before = await studioEnabled();
    await setStudioEnabled(body.studio_enabled, userId(req));
    await audit(req, { entity: "flag", action: "studio_enabled", summary: `Report Card Studio turned ${body.studio_enabled ? "on" : "off"}`, details: { before, after: body.studio_enabled } });
    res.json({ studio_enabled: body.studio_enabled, previous: before });
  }),
);

// ─── Studio onboarding (personal UI state; works with the Studio on or off) ──

router.get(
  "/onboarding",
  handle("loading your Studio tour", async (req, res) => {
    res.json({ onboarding: await getOnboarding(userId(req)) });
  }),
);

router.put(
  "/onboarding",
  handle("saving your Studio tour", async (req, res) => {
    if (JSON.stringify(req.body ?? {}).length > 1024) throw new StudioError(413, "TOO_LARGE", "The tour state is too large.");
    const body = parse(OnboardingSchema, req.body);
    res.json({ onboarding: await saveOnboarding(userId(req), body) });
  }),
);

router.use(requireStudio());

// ─── Collection ──────────────────────────────────────────────────────────────

router.get(
  "/",
  canView,
  handle("listing templates", async (req, res) => {
    res.json({ templates: await listTemplates({ includeArchived: req.query.archived === "1" || req.query.archived === "true" }) });
  }),
);

router.post(
  "/",
  canManage,
  handle("creating the template", async (req, res) => {
    const body = parse(CreateSchema, req.body);
    const detail = await createTemplate(req, body);
    res.setHeader("ETag", `"${detail.etag}"`);
    res.status(201).json(detail);
  }),
);

router.get("/presets", canView, handle("loading presets", async (_req, res) => res.json({ presets: presetList() })));

// ─── Starting library (shared by every school; stored in the primary school's database) ───

router.get(
  "/library",
  canView,
  handle("loading the starting library", async (req, res) => {
    res.json({ items: await listLibrary(), can_manage: canManageLibrary(req) });
  }),
);

router.post(
  "/library",
  canView,
  handle("adding the card to the library", async (req, res) => {
    const body = parse(LibraryPublishSchema, req.body);
    const out = await publishToLibrary(req, body);
    res.status(201).json({ item: out.item, updated: out.updated, removed_assets: out.removed_assets });
  }),
);

router.patch(
  "/library/:id(\\d+)",
  canView,
  handle("editing the library card", async (req, res) => {
    const body = parse(LibraryPatchSchema, req.body);
    res.json({ item: await updateLibraryItem(req, idParam(req), body) });
  }),
);

router.delete(
  "/library/:id(\\d+)",
  canView,
  handle("removing the library card", async (req, res) => {
    await deleteLibraryItem(req, idParam(req));
    res.json({ id: idParam(req), deleted: true });
  }),
);

const ClassTemplatesQuery = z.object({
  class_group_ids: z
    .string()
    .trim()
    .max(2000)
    .transform((v) => [...new Set(v.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200)),
});

router.get(
  "/class-templates",
  canStaff,
  handle("loading the templates classes use", async (req, res) => {
    const { class_group_ids } = parse(ClassTemplatesQuery, req.query);
    const converted = await convertedVersionId();
    const brief = (r: Awaited<ReturnType<typeof resolveForPlacement>>) =>
      r ? { template_id: r.template_id, template_name: r.template_name, version: r.version, version_id: r.version_id, card_kind: r.binding.card_kind, legacy: r.version_id === converted } : null;
    const classes = [];
    for (const id of class_group_ids) {
      const p = await placementFor(req, id);
      const [termly, annual] = await Promise.all([resolveForPlacement(p, "termly"), resolveForPlacement(p, "annual")]);
      classes.push({ class_group_id: id, termly: brief(termly), annual: brief(annual) });
    }
    res.json({ classes });
  }),
);

router.get(
  "/coverage",
  canView,
  handle("loading programme coverage", async (req, res) => {
    const placements = await allPlacements(req);
    const rows = [];
    for (const p of placements) {
      const r = await resolveForPlacement(p, "termly");
      rows.push({ ...p, template_id: r?.template_id ?? null, template_name: r?.template_name ?? null, version: r?.version ?? null, binding: r?.binding ?? null });
    }
    res.json({ class_groups: rows, uncovered: rows.filter((r) => r.template_id == null).length });
  }),
);

router.get(
  "/resolve",
  canStaff,
  handle("resolving the template", async (req, res) => {
    const kind: CardKind = req.query.card_kind === "annual" ? "annual" : "termly";
    let classGroupId = req.query.class_group_id != null ? Number(req.query.class_group_id) : null;
    if (classGroupId == null && req.query.student_id != null) {
      const card = await ReportCard.findOne({
        where: { student_id: Number(req.query.student_id), ...(req.query.term ? { term: String(req.query.term) } : {}), ...(req.query.year ? { academic_year: String(req.query.year) } : {}) },
        order: [["updated_at", "DESC"]],
        attributes: ["class_group_id"],
      });
      if (!card) throw new StudioError(404, "NOT_FOUND", "No report card for that learner and term.");
      classGroupId = card.class_group_id;
    }
    if (classGroupId != null && (!Number.isInteger(classGroupId) || classGroupId <= 0)) throw new StudioError(400, "VALIDATION", "class_group_id must be a positive number.");
    const placement = await placementFor(req, classGroupId);
    const resolved = await resolveForPlacement(placement, kind);
    res.json({ placement, card_kind: kind, template: resolved, legacy: !resolved });
  }),
);

// ─── Brand kit ───────────────────────────────────────────────────────────────

router.get(
  "/brand",
  canStaff,
  handle("loading the brand kit", async (_req, res) => {
    const brand = await getBrand();
    if (brand.etag) res.setHeader("ETag", `"${brand.etag}"`);
    res.json({ ...brand, assets: assetUrlMap(brand.theme) });
  }),
);

router.patch(
  "/brand",
  canManage,
  handle("saving the brand kit", async (req, res) => {
    const body = parse(BrandSchema, req.body);
    const out = await saveBrand(req, { theme: body.theme as any, merge: body.merge }, ifMatch(req));
    res.setHeader("ETag", `"${out.brand.etag}"`);
    const images = out.changed.filter((k) => ["logo", "accreditation_logo", "stamp", "signatures"].includes(k));
    if (images.length) {
      const by = (await actorName(req)) ?? "Someone";
      const to = (await usersWithPermission([MANAGE])).filter((u) => u !== userId(req));
      for (const k of images) await notify(to, { kind: "asset_changed", scope: `brand:${k}`, ...NOTIFY_MESSAGES.assetChanged(ASSET_KIND_LABEL[k === "signatures" ? "signature" : k] ?? k, by), link: "/report-cards/templates?panel=brand" });
    }
    res.json({ ...out.brand, changed: out.changed, previous: out.previous, assets: assetUrlMap(out.brand.theme) });
  }),
);

// ─── Assets ──────────────────────────────────────────────────────────────────

router.get(
  "/assets",
  canView,
  handle("listing images", async (req, res) => {
    const where: any = {};
    // Reference examples belong to their template (GET /:id), not to the brand images.
    where.kind = req.query.kind && ASSET_KINDS.includes(String(req.query.kind) as any) ? String(req.query.kind) : { [Op.ne]: "reference" };
    const rows = await ReportCardAsset.findAll({ where, order: [["created_at", "DESC"]], limit: 200 });
    res.json({ assets: rows.map(assetJson) });
  }),
);

router.post(
  "/assets",
  canManage,
  uploadLimiter,
  (req: Request, res: Response, next: NextFunction) =>
    upload.single("file")(req, res, (err: any) => {
      if (!err) return next();
      if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ code: "TOO_LARGE", message: STUDIO_MESSAGES.tooLarge(MAX_ASSET_BYTES / 1024 / 1024) });
      return res.status(400).json({ code: "VALIDATION", message: err?.message ?? "The upload could not be read." });
    }),
  handle("uploading the image", async (req, res) => {
    const fields = parse(AssetFields, req.body);
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file?.buffer) throw new StudioError(400, "VALIDATION", "Choose an image to upload.", [{ path: "file", message: "required" }]);
    const { asset, deduped } = await uploadAsset(req, { kind: fields.kind as any, role: fields.role ?? null, buffer: file.buffer });
    res.status(deduped ? 200 : 201).json({ asset: assetJson(asset), deduped });
  }),
);

router.delete(
  "/assets/:id(\\d+)",
  canManage,
  handle("deleting the image", async (req, res) => {
    await deleteAsset(req, idParam(req), (await getBrand()).theme);
    res.json({ id: idParam(req), deleted: true });
  }),
);

router.post(
  "/assets/:id(\\d+)/restore",
  canManage,
  handle("restoring the image", async (req, res) => {
    res.json({ asset: assetJson(await restoreAsset(req, idParam(req))) });
  }),
);

// ─── Audit + notifications ───────────────────────────────────────────────────

router.get(
  "/audit",
  canView,
  handle("loading the history", async (req, res) => {
    const where: any = {};
    if (req.query.template_id) where.template_id = Number(req.query.template_id);
    if (req.query.entity) where.entity = String(req.query.entity);
    if (req.query.before) where.id = { [Op.lt]: Number(req.query.before) };
    const rows = await ReportCardTemplateAudit.findAll({ where, order: [["id", "DESC"]], limit: Math.min(Number(req.query.limit) || 50, 200) });
    res.json({ entries: rows });
  }),
);

router.get(
  "/notifications",
  handle("loading notifications", async (req, res) => {
    const rows = await listNotifications(userId(req), { includeRead: req.query.all === "1" });
    res.json({ notifications: rows });
  }),
);

router.post(
  "/notifications/read",
  handle("updating notifications", async (req, res) => {
    const body = parse(ReadSchema, req.body);
    res.json({ updated: await markRead(userId(req), body.ids) });
  }),
);

// ─── One template ────────────────────────────────────────────────────────────

router.get(
  "/:id(\\d+)",
  canView,
  handle("loading the template", async (req, res) => {
    const detail = await templateDetail(idParam(req));
    if (detail.etag) res.setHeader("ETag", `"${detail.etag}"`);
    res.json(detail);
  }),
);

router.patch(
  "/:id(\\d+)",
  canManage,
  handle("renaming the template", async (req, res) => {
    const body = parse(RenameSchema, req.body);
    res.json(await renameTemplate(req, idParam(req), body.name));
  }),
);

router.patch(
  "/:id(\\d+)/draft",
  canManage,
  handle("saving the draft", async (req, res) => {
    const body = parse(DraftSchema, req.body);
    // The Studio renames together with the draft (V20). Rename first: a taken name saves nothing.
    if (body.name !== undefined && (await loadTemplate(idParam(req))).name !== body.name) await renameTemplate(req, idParam(req), body.name);
    const out = await saveDraft(req, idParam(req), { definition: body.definition, patch: body.patch }, ifMatch(req));
    res.setHeader("ETag", `"${out.etag}"`);
    res.json(out);
  }),
);

router.post(
  "/:id(\\d+)/validate",
  canView,
  handle("checking the template", async (req, res) => {
    res.json(await validateTemplate(idParam(req), parse(ValidateSchema, req.body)));
  }),
);

router.post(
  "/:id(\\d+)/dry-run",
  canView,
  dryRunLimiter,
  handle("running the dry run", async (req, res) => {
    const body = parse(DryRunSchema, req.body);
    countMetric("dry_run");
    res.json(await dryRun(req, idParam(req), body, { includeNames: true }));
  }),
);

router.post(
  "/:id(\\d+)/publish",
  canManage,
  handle("publishing the template", async (req, res) => {
    const body = parse(PublishSchema, req.body);
    // Measured before publishing: afterwards the draft equals the live version and adds nothing.
    const impact = await publishImpact(req, idParam(req), {}).catch(() => null);
    const out = await publishTemplate(req, idParam(req), { note: body.note ?? null }, ifMatch(req));
    countMetric(out.unchanged ? "publish.unchanged" : "publish");
    if (out.detail.etag) res.setHeader("ETag", `"${out.detail.etag}"`);
    res.json(out);
    if (!out.unchanged && impact && impact.entries > 0) {
      // Each person's own items for the open cycles that now ask for more (after the response).
      void notifyRequirementsAdded(idParam(req), out.detail.name, out.version, impact.classes).catch((e) =>
        console.warn("[report-card-studio] requirements notices failed:", e?.message ?? e),
      );
    }
  }),
);

router.get("/:id(\\d+)/versions", canView, handle("loading versions", async (req, res) => res.json({ versions: await listVersions(idParam(req)) })));

router.get(
  "/:id(\\d+)/versions/:v(\\d+)",
  canView,
  handle("loading the version", async (req, res) => res.json(await getVersion(idParam(req), idParam(req, "v")))),
);

router.post(
  "/:id(\\d+)/versions/:v(\\d+)/restore",
  canManage,
  handle("restoring the version", async (req, res) => {
    const out = await restoreVersion(req, idParam(req), idParam(req, "v"), ifMatch(req));
    res.setHeader("ETag", `"${out.etag}"`);
    res.json(out);
  }),
);

router.put(
  "/:id(\\d+)/bindings",
  canManage,
  handle("saving where the template is used", async (req, res) => {
    const body = parse(BindingsSchema, req.body);
    const list = normalizeBindings(Array.isArray(body) ? body : body.bindings);
    res.json(await replaceBindings(req, idParam(req), list));
  }),
);

router.post("/:id(\\d+)/archive", canManage, handle("archiving the template", async (req, res) => res.json(await archiveTemplate(req, idParam(req)))));

router.post(
  "/:id(\\d+)/unarchive",
  canManage,
  handle("unarchiving the template", async (req, res) => {
    const raw = (req.body ?? {}).bindings;
    res.json(await unarchiveTemplate(req, idParam(req), raw ? normalizeBindings(raw) : undefined));
  }),
);

router.post(
  "/:id(\\d+)/publish-impact",
  canView,
  dryRunLimiter,
  handle("working out the extra data entry", async (req, res) => {
    const body = parse(ValidateSchema, req.body);
    res.json(await publishImpact(req, idParam(req), body));
  }),
);

router.post(
  "/:id(\\d+)/pdf",
  canView,
  pdfLimiter,
  handle("exporting the PDF", async (req, res) => {
    const body = parse(PdfSchema, req.body);
    const p = await prepareExport(req, idParam(req), body);
    countMetric(`pdf.${body.scope}`);
    if (body.scope === "card") {
      const pdf = await exportCardPdf(p, body.student_id ?? null);
      res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${exportFileName(p, "")}"`, "Content-Length": String(pdf.length), "Cache-Control": "no-store" });
      res.status(200).end(pdf);
      return;
    }
    const total = Math.min(p.studentIds.length, MAX_PACK_CARDS);
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${exportFileName(p, "-class")}"`,
      "Cache-Control": "no-store",
      "X-Card-Count": String(total),
      "Access-Control-Expose-Headers": "X-Card-Count, Content-Disposition",
    });
    res.status(200);
    try {
      const done = await exportClassPack(p, res);
      await audit(req, { entity: "template", entityId: idParam(req), action: "export_pdf", summary: `Exported a class pack of ${done.cards} cards (${p.className}, ${p.periodLabel})` }).catch(() => undefined);
    } catch (e) {
      // Headers are gone: the PDF is incomplete, so cut the connection and the client reports it.
      console.error(`[report-card-studio] class pack failed: ${e instanceof Error ? e.message : String(e)}`);
      res.destroy(e instanceof Error ? e : undefined);
    }
  }),
);

// ─── Reference example ───────────────────────────────────────────────────────

router.post(
  "/:id(\\d+)/reference",
  canManage,
  uploadLimiter,
  (req: Request, res: Response, next: NextFunction) =>
    referenceUpload.single("file")(req, res, (err: any) => {
      if (!err) return next();
      if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ code: "TOO_LARGE", message: REFERENCE_MESSAGES.tooLarge(MAX_REFERENCE_BYTES / 1024 / 1024) });
      return res.status(400).json({ code: "VALIDATION", message: err?.message ?? "The upload could not be read." });
    }),
  handle("uploading the reference example", async (req, res) => {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file?.buffer) throw new StudioError(400, "VALIDATION", REFERENCE_MESSAGES.required, [{ path: "file", message: "required" }]);
    const reference = await uploadReference(req, idParam(req), { buffer: file.buffer, name: file.originalname });
    res.status(201).json({ reference });
  }),
);

router.delete(
  "/:id(\\d+)/reference",
  canManage,
  handle("removing the reference example", async (req, res) => {
    const out = await deleteReference(req, idParam(req));
    res.json({ ...out, deleted: true });
  }),
);

router.post(
  "/:id(\\d+)/reference/suggest",
  canManage,
  suggestLimiter,
  handle("reading the reference example", async (req, res) => {
    res.json({ suggestion: await suggestFromReference(req, idParam(req)) });
  }),
);

/**
 * Build the whole card from the reference example. Plain JSON by default;
 * with Accept: text/event-stream the same work streams
 *   event: progress  data: { stage, provider?, model?, message, elapsed_ms }
 *   event: result    data: { definition, built, check, provider, model, ms, draft_etag }
 *   event: error     data: { stage: "error", status, code, message, details? }
 * Closing the connection cancels the build (the draft is left unchanged).
 */
router.post(
  "/:id(\\d+)/reference/build",
  canManage,
  buildLimiter,
  async (req: Request, res: Response) => {
    const stream = String(req.header("accept") ?? "").includes("text/event-stream");
    const ctl = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) ctl.abort();
    });
    let body: z.infer<typeof BuildSchema>;
    try {
      body = parse(BuildSchema, req.body);
    } catch (e) {
      return sendStudioError(res, e, "building the card from the example");
    }
    if (!stream) {
      try {
        const out = await buildFromReference(req, idParam(req), { provider: body.provider ?? null, ifMatch: ifMatch(req), signal: ctl.signal });
        const { tried: _tried, ...payload } = out;
        return res.json(payload);
      } catch (e) {
        if (ctl.signal.aborted) return;
        return sendStudioError(res, e, "building the card from the example");
      }
    }
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    const send = (event: string, data: unknown) => {
      if (res.writableEnded || ctl.signal.aborted) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      (res as any).flush?.();
    };
    // A comment line every 10 s keeps proxies from closing a quiet stream.
    const ping = setInterval(() => !res.writableEnded && res.write(": ping\n\n"), 10_000);
    try {
      const out = await buildFromReference(req, idParam(req), {
        provider: body.provider ?? null,
        ifMatch: ifMatch(req),
        signal: ctl.signal,
        onProgress: (p: BuildProgress) => send("progress", p),
      });
      const { tried: _tried, ...payload } = out;
      send("result", payload);
    } catch (e) {
      // The same { code, message, details? } as the JSON route, carried in the "error" event.
      const capture = { status: 500, body: null as any };
      const fake = {
        status(n: number) {
          capture.status = n;
          return this;
        },
        json(b: unknown) {
          capture.body = b;
          return this;
        },
      } as unknown as Response;
      sendStudioError(fake, e, "building the card from the example");
      send("progress", { stage: "error", message: capture.body?.message ?? "" });
      send("error", { stage: "error", status: capture.status, ...capture.body });
    } finally {
      clearInterval(ping);
      if (!res.writableEnded) res.end();
    }
  },
);

router.get(
  "/:id(\\d+)/sample",
  canView,
  handle("loading the sample class", async (req, res) => {
    const q = parse(SampleQuery, req.query);
    const t = await loadTemplate(idParam(req));
    const [sample, school] = await Promise.all([
      buildSampleCohort(req, { class_group_id: q.class_group_id ?? null, term: q.term ?? null, year: q.year ?? null }, t.draft_definition),
      cardSchool(req),
    ]);
    res.json({ ...sample, school });
  }),
);

export default router;
