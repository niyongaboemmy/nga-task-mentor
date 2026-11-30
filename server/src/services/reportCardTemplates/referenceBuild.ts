import type { Request } from "express";
import { decideAiFor } from "../../middleware/requireAi";
import {
  runVisionWithFallback,
  visionAvailable,
  VisionAllFailedError,
  VisionCancelledError,
  VisionUnavailableError,
  type JSONSchema,
  type VisionAttempt,
} from "../aiProviders";
import { preferredOrder } from "../aiProviders/registry";
import { isAiDisabledError } from "../aiPolicy";
import { CARD_SPEC_KEYS, buildFromSpec, validate, hasBlockers, type CardSpec, type TemplateDefinition } from "../../vendor/report-card-engine";
import { sequelize } from "../../config/database";
import { ReportCardTemplate, ReportCardTemplateVersion } from "../../models/ReportCardTemplate.models";
import { audit } from "./audit";
import { getBrand } from "./brand";
import { newEtag, parseDefinition, validateDefinition } from "./definition";
import { StudioError, notFound } from "./errors";
import { pdfFirstPagePng, referenceBytes } from "./reference";
import { REFERENCE_MESSAGES, STUDIO_MESSAGES } from "./strings";

/**
 * "Build it from my example" (POST /:id/reference/build): a vision model
 * reads the template's reference example and describes it as a CardSpec;
 * the engine's buildFromSpec turns that into a whole, valid definition,
 * saved as the template's DRAFT (new etag, audit "reference_build").
 *
 *  - Same AI policy gate as "Suggest" (feature "author"); off → 422 AI_UNAVAILABLE.
 *  - Providers: every configured one that reads images, in the platform
 *    order (a preferred provider first when asked), 25 s each, 60 s in all,
 *    one repair request after a reply that is not valid JSON. All fail →
 *    422 AI_UNAVAILABLE with details.tried[].
 *  - PDFs: first page through pdftoppm, else 422 AI_NEEDS_IMAGE.
 *  - The card's own images and colours (layout.theme) are kept; the spec's
 *    main colour wins.
 *  - Progress (for the streaming route) through onProgress.
 */

export const BUILD_PER_PROVIDER_MS = 25_000;
export const BUILD_TOTAL_BUDGET_MS = 60_000;

export type BuildStage = "reading" | "provider" | "building" | "saving" | "done";
export interface BuildProgress {
  stage: BuildStage;
  provider?: string;
  model?: string;
  message: string;
  elapsed_ms: number;
}

export interface BuildResult {
  definition: TemplateDefinition;
  built: string[];
  check: string[];
  provider: string;
  model: string;
  ms: number;
  draft_etag: string;
  tried: VisionAttempt[];
}

export interface BuildOptions {
  /** Preferred provider (tried first, then the platform order). */
  provider?: string | null;
  /** When given, the draft must still have this etag (else 409 CONFLICT). */
  ifMatch?: string | null;
  signal?: AbortSignal;
  onProgress?: (p: BuildProgress) => void;
}

export const PROVIDER_LABELS: Record<string, string> = {
  gemini: "Google Gemini",
  openai: "OpenAI",
  openrouter: "OpenRouter (free)",
  glm: "Zhipu GLM",
  groq: "Groq",
};
const labelOf = (p: string) => PROVIDER_LABELS[p] ?? p;

// ─── what the model is asked for ─────────────────────────────────────────────

const str = (description: string): JSONSchema => ({ type: "string", description });
const bool = (description: string): JSONSchema => ({ type: "boolean", description });
const num = (description: string): JSONSchema => ({ type: "number", description });
const strs = (description: string): JSONSchema => ({ type: "array", description, items: { type: "string" } });
const obj = (properties: Record<string, JSONSchema>, description?: string): JSONSchema => ({ type: "object", ...(description ? { description } : {}), properties, required: Object.keys(properties) });
const objs = (properties: Record<string, JSONSchema>, description: string): JSONSchema => ({ type: "array", description, items: obj(properties) });

const COLUMN_TOKENS = "total, grade, class_avg, pct, max, comp:<CODE> (one column per marks part, e.g. comp:CW)";

/**
 * Every property required (OpenAI / Groq strict mode): "" / 0 / [] mean
 * "not printed". toCardSpec turns this into a CardSpec.
 */
export const BUILD_SCHEMA: JSONSchema = obj({
  kind: str("normal (general education), tvet (RTB/CAMIS modules, FA/IA/CA, competent / not yet competent), cambridge (A* to U letters) or other."),
  orientation: str("portrait or landscape, as the paper is."),
  header: obj({
    variant: str("government (country and ministry lines at the top), crest_contacts_accreditation (school crest left, contacts, an accreditation logo right) or centered (school name centred). Empty when unsure."),
    has_accreditation_logo: bool("A second logo (accreditation / exam board) is printed on the header."),
    title_termly: str("The card title exactly as printed on a term card (empty when not seen)."),
    title_annual: str("The card title as printed on a year / annual card (empty when not seen)."),
  }),
  identity: objs({ field: str("name, class, registration, year, term or program"), label: str("The printed label, e.g. LEARNER'S NAME (empty when it is the usual one).") }, "The learner details printed above the table, in order."),
  qualification: bool("A qualification block (qualification title, trade, RQF level, sector) is printed."),
  table: obj({
    per_term: strs(`Columns repeated for each term, left to right, as tokens: ${COLUMN_TOKENS}.`),
    year: strs("Columns of the year / annual block, as tokens: total, grade, class_avg, pct, max. Empty when the card has no year block."),
    before: strs("Columns before the term columns (after the subject name): weight (module weight W), code (subject code)."),
    after: strs("Columns after the terms: comment (subject comment), teacher (teacher name or signature)."),
    summary_rows: strs("Rows under the table: overall (average / percentage), totals, position, conduct, term_comment."),
    groups: objs({ label: str("Group heading exactly as printed"), counts_in_average: bool("False when the card says this group is left out of the average.") }, "Subject group headings in the table (e.g. Core subjects, COMPLEMENTARY MODULES)."),
  }),
  components: objs(
    { code: str("The short code printed (e.g. CW, HW, MD, EOT, FA, IA, CA)"), label: str("Its full name when printed (empty otherwise)"), weight: num("Its weight in % when printed, else 0") },
    "The parts a term mark is made of, when the card shows them (column headings or a key).",
  ),
  grading: obj({
    type: str("letters (letter grades) or competence (competent / not yet competent)."),
    bands: objs({ letter: str("Letter, e.g. A*"), min: num("Lowest % for this letter") }, "The grading scale, when printed (highest first)."),
    pass_mark: num("The pass mark in %, when printed, else 0."),
    thresholds: objs({ group: str("Subject group label"), min: num("Pass line in %") }, "Pass lines per subject group (TVET), when printed."),
  }),
  comments: obj({
    per_subject: bool("A comment column per subject."),
    per_term: bool("A comment per term under the table."),
    class_teacher: bool("A class teacher's comment box."),
    head_teacher: bool("A head teacher's / principal's comment box."),
  }),
  decision: obj({ mode: str("none (no decision printed), manual (staff tick or write it) or rule (worked out, e.g. promoted when every module is passed)."), options: strs("The decision options printed, e.g. Promoted, Repeat.") }),
  signatures: strs("Signature lines, as roles: class_teacher, principal, head_teacher, headmaster, parent."),
  key: bool("A key of abbreviations is printed."),
  deliberation: bool("Deliberation conditions are printed (TVET)."),
  conduct_max: num("Conduct / behaviour is marked out of this number, else 0."),
  accent: str("The card's main colour as #RRGGBB (headings, bands), empty when black and white."),
  labels: objs({ token: str("A column or row token (total, grade, class_avg, pct, max, weight, comment, teacher, overall, totals, position, conduct, subjects, annual)"), text: str("The heading printed for it") }, "The printed headings of the columns and rows."),
  notes: str("One or two sentences on what the card shows that is not described above (empty when none)."),
});

export function buildPrompt(): string {
  return [
    "You help a school copy its existing paper report card into a report card designer.",
    "The image is a photo, scan or screenshot of one card. Describe the card's LAYOUT and RULES as JSON following the schema.",
    "",
    "Rules:",
    "- Describe what is printed; never invent. Use \"\", 0, false or [] for anything not printed.",
    "- Never copy learner names, marks, IDs, teacher names or other personal data.",
    `- Columns are tokens, not headings: ${COLUMN_TOKENS}; put the printed heading words in labels.`,
    "- A term block with headings like CW, HW, MD, EOT (or FA, IA, CA) is one comp:<CODE> column per part; list those parts under components with their weights when printed.",
    "- TOT / TO / Total = total; G.R / Grade / C/NYC = grade; C.A / Class average = class_avg; % = pct; MAX = max; W = weight (before).",
    "- Position / rank and conduct belong in summary_rows when printed under the table.",
    "- Grade bands: the letters and the lowest % of each, as printed in the grading scale.",
  ].join("\n");
}

const REPAIR = (problem: string) =>
  `Your previous answer could not be used (${problem.slice(0, 120)}). Reply again with ONLY one JSON object that follows the schema exactly: no markdown, no commentary.`;

// ─── reply → CardSpec ────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const list = (v: unknown) => (Array.isArray(v) ? v : undefined);
const nonEmpty = (v: unknown) => {
  const a = list(v);
  return a && a.length ? a : undefined;
};
const positive = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
const drop = <T extends Obj>(o: T): T => {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
};

/**
 * The model's reply as a CardSpec: "" / 0 / [] become "not printed", the
 * strict-schema arrays (thresholds, labels) become records. A reply already
 * shaped like a CardSpec passes through. Unknown keys are kept, so
 * buildFromSpec lists them in check[].
 */
export function toCardSpec(reply: unknown): CardSpec | null {
  if (!isObj(reply)) return null;
  const known = Object.keys(reply).filter((k) => (CARD_SPEC_KEYS as readonly string[]).includes(k) || k === "conduct_max" || k === "accent");
  if (!known.length) return null;
  const r = reply;
  const out: Obj = {};
  for (const k of Object.keys(r)) if (!(CARD_SPEC_KEYS as readonly string[]).includes(k) && k !== "conduct_max" && k !== "accent") out[k] = r[k];
  out.kind = text(r.kind);
  out.orientation = text(r.orientation);
  if (isObj(r.header)) {
    const h = r.header;
    out.header = drop({
      variant: text(h.variant),
      has_accreditation_logo: typeof h.has_accreditation_logo === "boolean" ? h.has_accreditation_logo : undefined,
      title_termly: text(h.title_termly),
      title_annual: text(h.title_annual),
    });
  }
  const identity = nonEmpty(r.identity);
  if (identity) out.identity = identity.map((i) => (isObj(i) ? drop({ field: i.field, label: text(i.label) }) : i));
  if (typeof r.qualification === "boolean") out.qualification = r.qualification;
  if (isObj(r.table)) {
    const t = r.table;
    const table: Obj = {};
    // No column per term read = the table was not read: keep the starting card's lanes.
    if (nonEmpty(t.per_term)) {
      table.per_term = t.per_term;
      for (const k of ["year", "before", "after", "summary_rows"]) if (list(t[k])) table[k] = t[k];
    }
    const groups = nonEmpty(t.groups);
    if (groups) table.groups = groups;
    if (Object.keys(table).length) out.table = table;
  }
  const comps = nonEmpty(r.components);
  if (comps) out.components = comps.map((c) => (isObj(c) ? drop({ code: c.code, label: text(c.label), weight: positive(c.weight) }) : c));
  if (isObj(r.grading)) {
    const g = r.grading;
    const thresholds: Record<string, number> = {};
    if (Array.isArray(g.thresholds)) for (const x of g.thresholds) if (isObj(x) && typeof x.group === "string" && typeof x.min === "number") thresholds[x.group] = x.min;
    if (isObj(g.thresholds)) Object.assign(thresholds, g.thresholds);
    out.grading = drop({
      type: text(g.type),
      bands: nonEmpty(g.bands),
      pass_mark: positive(g.pass_mark),
      thresholds: Object.keys(thresholds).length ? thresholds : undefined,
    });
  }
  if (isObj(r.comments)) out.comments = r.comments;
  if (isObj(r.decision)) out.decision = drop({ mode: text(r.decision.mode), options: nonEmpty(r.decision.options) });
  if (list(r.signatures)) out.signatures = r.signatures;
  if (typeof r.key === "boolean") out.key = r.key;
  if (typeof r.deliberation === "boolean") out.deliberation = r.deliberation;
  const conduct = positive(r.conduct_max) ?? (isObj(r.conduct) ? positive(r.conduct.max) : undefined);
  if (conduct) out.conduct = { max: conduct };
  const accent = text(r.accent) ?? (isObj(r.colors) ? text(r.colors.accent) : undefined);
  if (accent) out.colors = { accent };
  if (Array.isArray(r.labels)) {
    const labels: Record<string, string> = {};
    for (const x of r.labels) if (isObj(x) && typeof x.token === "string" && typeof x.text === "string" && x.text.trim()) labels[x.token] = x.text;
    if (Object.keys(labels).length) out.labels = labels;
  } else if (isObj(r.labels)) out.labels = r.labels;
  if (isObj(r.formats)) out.formats = r.formats;
  out.notes = text(r.notes);
  return drop(out) as CardSpec;
}

// ─── the build ───────────────────────────────────────────────────────────────

/** Whether "Build it from my example" can run for this caller (flags). Never throws. */
export async function aiBuildAvailable(req: Request): Promise<boolean> {
  try {
    if (!visionAvailable()) return false;
    return (await decideAiFor(req, "author", null)).allowed;
  } catch {
    return false;
  }
}

export async function buildFromReference(req: Request, templateId: number, opts: BuildOptions = {}): Promise<BuildResult> {
  const started = Date.now();
  const progress = (stage: BuildStage, message: string, extra: { provider?: string; model?: string } = {}) => {
    try {
      opts.onProgress?.({ stage, message, ...extra, elapsed_ms: Date.now() - started });
    } catch {
      /* a closed stream never stops the build */
    }
  };

  const verdict = await decideAiFor(req, "author", null);
  if (!verdict.allowed) throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.aiOff, { reason: verdict.reason, tried: [] });
  if (!visionAvailable()) throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.noVisionProviderBuild, { tried: [] });

  const t = Number.isInteger(templateId) && templateId > 0 ? await ReportCardTemplate.findByPk(templateId) : null;
  if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
  if (t.status === "archived") throw new StudioError(409, "ARCHIVED", STUDIO_MESSAGES.archived);
  if (opts.ifMatch && t.draft_etag && opts.ifMatch !== t.draft_etag) throw new StudioError(409, "CONFLICT", STUDIO_MESSAGES.conflict, { server: { etag: t.draft_etag } });

  progress("reading", REFERENCE_MESSAGES.stage.reading);
  const { asset, data } = await referenceBytes(templateId);
  let image = { data: data.toString("base64"), mime: asset.mime };
  if (asset.mime === "application/pdf") {
    const png = await pdfFirstPagePng(data);
    if (!png) throw new StudioError(422, "AI_NEEDS_IMAGE", REFERENCE_MESSAGES.needsImage);
    image = { data: png.toString("base64"), mime: "image/png" };
  }

  let run: { data: CardSpec; provider: string; model: string; tried: VisionAttempt[] };
  try {
    run = await runVisionWithFallback<CardSpec>(
      { prompt: buildPrompt(), schema: BUILD_SCHEMA, schemaName: "report_card_spec", maxOutputTokens: 4096, image },
      {
        order: preferredOrder(opts.provider ?? null),
        perProviderTimeoutMs: BUILD_PER_PROVIDER_MS,
        totalBudgetMs: BUILD_TOTAL_BUDGET_MS,
        signal: opts.signal,
        accept: toCardSpec,
        repairPrompt: REPAIR,
        onAttempt: ({ provider, model, repair }) =>
          progress("provider", repair ? REFERENCE_MESSAGES.stage.repair(labelOf(provider)) : REFERENCE_MESSAGES.stage.provider(labelOf(provider)), { provider, model }),
      },
    );
  } catch (e) {
    if (isAiDisabledError(e)) throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.aiOff, { reason: (e as any).reason, tried: [] });
    if (e instanceof VisionUnavailableError) throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.noVisionProviderBuild, { tried: [] });
    if (e instanceof VisionCancelledError) throw new StudioError(400, "CANCELLED", REFERENCE_MESSAGES.buildCancelled);
    if (e instanceof VisionAllFailedError) {
      await audit(req, {
        entity: "template",
        entityId: t.id,
        templateId: t.id,
        action: "reference_build_failed",
        summary: `AI could not build "${t.name}" from the example`,
        details: { tried: e.tried.map(({ provider, model, outcome, ms }) => ({ provider, model, outcome, ms })) },
      });
      throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.buildAllFailed, { tried: e.tried, reason: e.message });
    }
    throw e;
  }

  progress("building", REFERENCE_MESSAGES.stage.building, { provider: run.provider, model: run.model });
  const { definition: built0, built, check } = buildFromSpec(run.data);
  let definition = built0;
  delete definition.dataset;
  // Keep the card's own images and colours (the spec's main colour wins).
  const live = !t.draft_definition && t.current_version_id ? await ReportCardTemplateVersion.findByPk(t.current_version_id) : null;
  const previous = (t.draft_definition ?? live?.definition ?? null) as TemplateDefinition | null;
  const ownTheme = previous?.layout?.theme;
  if (ownTheme && typeof ownTheme === "object" && Object.keys(ownTheme).length) {
    const merged: TemplateDefinition = JSON.parse(JSON.stringify(definition));
    merged.layout.theme = { ...ownTheme, ...(definition.layout.theme ?? {}) };
    if (!hasBlockers(validate(merged))) {
      definition = merged;
      built.push("Kept this card's own images and colours");
    } else check.push("This card's own images and colours could not be kept: check them under Style.");
  }
  definition.name = t.name;
  definition = parseDefinition(definition);
  const brand = (await getBrand()).theme;
  const validation = validateDefinition(definition, { brand });
  if (validation.blockers) {
    // buildFromSpec never returns blockers on its own; a brand-only problem is reported, never saved over the draft.
    throw new StudioError(422, "BLOCKERS", STUDIO_MESSAGES.invalidDefinition, validation.issues.filter((i) => i.severity === "blocker"));
  }
  if (opts.signal?.aborted) throw new StudioError(400, "CANCELLED", REFERENCE_MESSAGES.buildCancelled);

  progress("saving", REFERENCE_MESSAGES.stage.saving, { provider: run.provider, model: run.model });
  const userId = (req as any).user?.id ?? null;
  const saved = await sequelize.transaction(async (tx) => {
    const row = await ReportCardTemplate.findByPk(t.id, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!row) throw notFound(STUDIO_MESSAGES.templateNotFound);
    if (row.status === "archived") throw new StudioError(409, "ARCHIVED", STUDIO_MESSAGES.archived);
    if (opts.ifMatch && row.draft_etag && opts.ifMatch !== row.draft_etag) throw new StudioError(409, "CONFLICT", STUDIO_MESSAGES.conflict, { server: { etag: row.draft_etag } });
    const previousEtag = row.draft_etag;
    const etag = newEtag();
    await row.update({ draft_definition: definition, draft_etag: etag, draft_updated_by: userId, draft_updated_at: new Date() }, { transaction: tx });
    const ms = Date.now() - started;
    await audit(
      req,
      {
        entity: "template",
        entityId: row.id,
        templateId: row.id,
        action: "reference_build",
        summary: `Draft of "${row.name}" built from the example by AI (${labelOf(run.provider)})`,
        details: {
          provider: run.provider,
          model: run.model,
          ms,
          preset: definition.key ?? null,
          built: built.length,
          check: check.length,
          previous_etag: previousEtag,
          tried: run.tried.map(({ provider, model, outcome, ms: m }) => ({ provider, model, outcome, ms: m })),
        },
      },
      tx,
    );
    return { etag, ms };
  });
  progress("done", REFERENCE_MESSAGES.stage.done, { provider: run.provider, model: run.model });
  return { definition, built, check, provider: run.provider, model: run.model, ms: saved.ms, draft_etag: saved.etag, tried: run.tried };
}
