import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { protect, authorizePermission } from "../middleware/auth";
import { requireAi } from "../middleware/requireAi";
import { requireStudio } from "../services/reportCardTemplates/flags";
import { sendStudioError, studioForbiddenCode, validationError } from "../services/reportCardTemplates/errors";
import { STUDIO_MESSAGES } from "../services/reportCardTemplates/strings";
import { aiDisabledBody, isAiDisabledError } from "../services/aiPolicy";
import { sendHandoff } from "../services/aiHandoff";
import { COMMENT_TONES } from "../services/ai/reportCommentDrafter";
import { completeness, createOverride, deleteOverride, patchInputs, requirementMatrix } from "../services/reportCardInputs/service";
import { exportInputs, importInputs, MAX_IMPORT_BYTES } from "../services/reportCardInputs/excel";
import { draftCommentCells } from "../services/reportCardInputs/aiDrafts";
import { cycleCardDocument } from "../services/reportCardInputs/cardDocument";

/**
 * Template-driven data entry (plan §11.4). Two routers, mounted in
 * src/index.ts BEFORE the existing report-cycle / report-card routers on the
 * same paths; they only match /:id(\d+)/... paths the existing routers do
 * not define, and authenticate per route so other requests fall through
 * untouched. All gated by studio.enabled (404 FEATURE_DISABLED).
 *
 *   GET    /api/report-cycles/:id/requirements      the requirement matrix (learners x requirements)
 *   GET    /api/report-cycles/:id/completeness      counts per learner / requirement / person + deadline
 *   GET    /api/report-cycles/:id/inputs/export     .xlsx with the class's requirement columns
 *   POST   /api/report-cycles/:id/inputs/import     multipart file; ?dry_run=1 first, then commit
 *   PATCH  /api/report-cards/:id/inputs             { etag?, changes: [{ key, subject_id?, value, approve? }] } (If-Match)
 *   POST   /api/report-cards/:id/inputs/ai-draft    { targets: [{ key, subject_id? }], tone?, provider? }
 *   POST   /api/report-cards/:id/overrides          { requirement_key, subject_id?, reason }
 *   DELETE /api/report-cards/:id/overrides/:oid
 */

const VIEWERS = ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT", "REPORT_CARDS_CREATE"];
const WRITERS = ["REPORT_CARDS_EDIT", "REPORT_CARDS_CREATE", "REPORT_CARDS_COMMENT", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"];
const IMPORTERS = ["REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"];
const WAIVERS = ["REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"];

const gate = (perms: string[]) => [studioForbiddenCode, protect, requireStudio(), authorizePermission(...perms)];

const importLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => `t${req.tenant?.tid ?? 1}:rc-import:${(req as any).user?.id ?? req.ip}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ code: "RATE_LIMITED", message: STUDIO_MESSAGES.rateLimited }),
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } });

const ifMatch = (req: Request): string | null => {
  const h = req.header("if-match");
  return h ? h.replace(/^W\//, "").replace(/"/g, "").trim() || null : null;
};
const id = (req: Request, name = "id") => Number(req.params[name]);

function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw validationError(r.error);
  return r.data;
}

const handle = (context: string, fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (e: any) {
    if (sendHandoff(res, e)) return;
    if (isAiDisabledError(e)) return res.status(403).json(aiDisabledBody(e.reason));
    sendStudioError(res, e, context);
  }
};

const ChangesSchema = z.object({
  etag: z.string().trim().max(64).optional().nullable(),
  changes: z
    .array(z.object({ key: z.string().trim().min(1).max(80), subject_id: z.number().int().positive().optional().nullable(), value: z.unknown(), approve: z.boolean().optional() }))
    .min(1)
    .max(500),
});
const DraftSchema = z.object({
  targets: z.array(z.object({ key: z.string().trim().min(1).max(80), subject_id: z.number().int().positive().optional().nullable() })).min(1).max(40),
  tone: z.enum(COMMENT_TONES).optional(),
  provider: z.string().trim().max(40).optional().nullable(),
});
const OverrideSchema = z.object({
  requirement_key: z.string().trim().min(1).max(64),
  subject_id: z.number().int().positive().optional().nullable(),
  reason: z.string().trim().min(3).max(240),
});

// ─── /api/report-cycles ──────────────────────────────────────────────────────

export const cycleInputsRouter = Router();

cycleInputsRouter.get(
  "/:id(\\d+)/requirements",
  ...gate(VIEWERS),
  handle("loading the data to complete", async (req, res) => {
    const cg = req.query.class_group_id != null ? Number(req.query.class_group_id) : null;
    res.json(await requirementMatrix(req, id(req), Number.isInteger(cg) ? cg : null));
  }),
);

// The learner's real card (document + Studio payload) for "Fill in on the card".
cycleInputsRouter.get(
  "/:id(\\d+)/cards/:cardId(\\d+)/document",
  ...gate(VIEWERS),
  handle("loading the card", async (req, res) => res.json({ document: await cycleCardDocument(req, id(req), id(req, "cardId")) })),
);

cycleInputsRouter.get(
  "/:id(\\d+)/completeness",
  ...gate(VIEWERS),
  handle("loading completeness", async (req, res) => res.json(await completeness(req, id(req)))),
);

cycleInputsRouter.get(
  "/:id(\\d+)/inputs/export",
  ...gate(VIEWERS),
  handle("building the spreadsheet", async (req, res) => {
    const { filename, buffer } = await exportInputs(req, id(req));
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.end(buffer);
  }),
);

cycleInputsRouter.post(
  "/:id(\\d+)/inputs/import",
  ...gate(IMPORTERS),
  importLimiter,
  (req: Request, res: Response, next: NextFunction) =>
    upload.single("file")(req, res, (err: any) => {
      if (!err) return next();
      if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ code: "TOO_LARGE", message: `Spreadsheets can be at most ${MAX_IMPORT_BYTES / 1024 / 1024} MB.` });
      return res.status(400).json({ code: "VALIDATION", message: err?.message ?? "The upload could not be read." });
    }),
  handle("importing the spreadsheet", async (req, res) => {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file?.buffer) return res.status(400).json({ code: "VALIDATION", message: "Choose the .xlsx file to import.", details: [{ path: "file", message: "required" }] });
    const dryRun = req.query.dry_run === "1" || req.query.dry_run === "true";
    res.json(await importInputs(req, id(req), file.buffer, { dryRun }));
  }),
);

// ─── /api/report-cards ───────────────────────────────────────────────────────

export const cardInputsRouter = Router();

cardInputsRouter.patch(
  "/:id(\\d+)/inputs",
  ...gate(WRITERS),
  handle("saving the values", async (req, res) => {
    const body = parse(ChangesSchema, req.body);
    const out = await patchInputs(req, id(req), body, ifMatch(req));
    res.setHeader("ETag", `"${out.etag}"`);
    res.json(out);
  }),
);

cardInputsRouter.post(
  "/:id(\\d+)/inputs/ai-draft",
  ...gate(WRITERS),
  requireAi("author"),
  handle("drafting comments", async (req, res) => {
    const body = parse(DraftSchema, req.body);
    const out = await draftCommentCells(req, id(req), { targets: body.targets, tone: body.tone, provider: body.provider ?? null });
    if (out.etag) res.setHeader("ETag", `"${out.etag}"`);
    res.json(out);
  }),
);

cardInputsRouter.post(
  "/:id(\\d+)/overrides",
  ...gate(WAIVERS),
  handle("waiving the item", async (req, res) => {
    const body = parse(OverrideSchema, req.body);
    res.status(201).json(await createOverride(req, id(req), { requirement_key: body.requirement_key, subject_id: body.subject_id ?? null, reason: body.reason }));
  }),
);

cardInputsRouter.delete(
  "/:id(\\d+)/overrides/:oid(\\d+)",
  ...gate(WAIVERS),
  handle("removing the waiver", async (req, res) => res.json(await deleteOverride(req, id(req), id(req, "oid")))),
);
