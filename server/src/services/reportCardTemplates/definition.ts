import crypto from "crypto";
import { z } from "zod";
import {
  hasBlockers,
  validate,
  type TemplateDefinition,
  type Theme,
  type ValidationIssue,
} from "../../vendor/report-card-engine";
import { StudioError } from "./errors";
import { STUDIO_MESSAGES } from "./strings";

/**
 * Definitions on the way in: the zod TemplateDefinitionSchema (every typed
 * setting checked with its path, size capped), control characters stripped
 * (V14 "server strips"), then the engine's validate() as the authority for
 * V1-V15 + V21.
 * Server-only rules add V16 asset checks (images are asset ids, never inline).
 */

export const MAX_DEFINITION_BYTES = 256 * 1024;

const area = z.record(z.string(), z.unknown());
const str = (max: number) => z.string().max(max);
const strList = (max: number, n = 60) => z.array(str(max)).max(n);
const num = z.number().finite();

/*
 * TemplateDefinitionSchema (plan §7): the shape of every typed setting, so a
 * malformed body is refused with the exact path before the engine sees it.
 * Keys a definition leaves out stay optional here (the engine's validate()
 * reports what is missing as V-rule issues with fixes); unknown keys pass
 * through so newer clients and block settings are not stripped.
 */
const ComponentSchema = z.object({ code: str(8), label: str(60), weight: num, reads: strList(16, 12).optional() }).passthrough();
const SubjectGroupSchema = z.object({ key: str(40), label: str(60), counts_in_average: z.boolean().optional() }).passthrough();
const CustomFieldSchema = z
  .object({
    key: str(32),
    label: str(60),
    type: z.enum(["text", "number", "select", "date", "boolean"]),
    level: z.enum(["learner", "class"]).optional(),
    period: z.enum(["term", "year"]).optional(),
    required: z.boolean().optional(),
    options: strList(60, 20).optional(),
    min: num.optional(),
    max: num.optional(),
    step: num.optional(),
    maxChars: z.number().int().min(1).max(2000).optional(),
    help: str(240).optional(),
  })
  .passthrough();
const StructureSchema = z
  .object({
    components: z.array(ComponentSchema).max(20).optional(),
    subject_groups: z.array(SubjectGroupSchema).max(20).optional(),
    comments: z.object({ per_subject: z.boolean().optional(), per_term: z.boolean().optional(), class_teacher: z.boolean().optional(), head_teacher: z.boolean().optional(), max_chars: z.number().int().min(1).max(2000).optional() }).passthrough().optional(),
    fields: z.array(CustomFieldSchema).max(12).optional(),
    conduct_max: num.optional(),
  })
  .passthrough();
const BandSchema = z.object({ letter: str(8), min: num, remark: str(80).optional() }).passthrough();
const CalculationSchema = z
  .object({
    term_total: z.object({ op: z.enum(["weighted_mean", "sum_scaled"]), scale_to: num.optional(), default_weight: num.optional() }).passthrough().optional(),
    annual: z.object({ op: z.enum(["sum_of_terms", "mean_of_terms", "weighted_terms"]), term_weights: z.record(z.string(), num).optional(), scale_to: num.optional() }).passthrough().optional(),
    grade: z
      .object({
        type: z.enum(["band", "competence"]),
        bands: z.array(BandSchema).max(20).optional(),
        pass_mark: num.optional(),
        thresholds: z.record(z.string(), num).optional(),
        default_threshold: num.optional(),
      })
      .passthrough()
      .optional(),
    overall: z.object({ weighting: z.enum(["equal", "by_max"]) }).passthrough().optional(),
    rank: z.object({ enabled: z.boolean(), per_subject: z.boolean().optional() }).passthrough().optional(),
    decision: z
      .object({ mode: z.enum(["none", "manual", "rule"]), on: z.enum(["annual", "term"]).optional(), options: strList(40, 10).optional(), rule: z.enum(["all_passed", "average_at_least"]).optional(), threshold: num.optional() })
      .passthrough()
      .optional(),
    compat: z.literal("tm_legacy").optional(),
  })
  .passthrough();
const BlockSchema = z.object({ id: str(40), type: str(40), hidden: z.boolean().optional() }).passthrough();
const LayoutSchema = z
  .object({
    page: z.object({ size: z.enum(["A4", "Letter"]).optional(), orientation: z.enum(["portrait", "landscape"]).optional(), font: z.enum(["serif", "sans"]).optional() }).passthrough(),
    table: z
      .object({
        leading: strList(40).optional(),
        period: strList(40).optional(),
        period_annual: strList(40).optional(),
        annual: strList(40).optional(),
        trailing: strList(40).optional(),
        summary: strList(40).optional(),
        group_bands: z.boolean().optional(),
        formats: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough(),
    labels: z.record(z.string(), z.string().max(200)),
    blocks: z.array(BlockSchema).max(60),
    theme: area.optional(),
  })
  .passthrough();

export const TemplateDefinitionSchema = z
  .object({
    key: z.string().max(64).optional(),
    name: z.string().max(120).optional(),
    dataset: z.string().max(32).optional(),
    structure: StructureSchema,
    calculation: CalculationSchema,
    layout: LayoutSchema,
  })
  .passthrough();
/** Kept for callers of the earlier name. */
export const TemplateDefinitionEnvelope = TemplateDefinitionSchema;

/** JSON Patch (RFC 6902) operations accepted by PATCH /:id/draft. */
export const JsonPatchSchema = z
  .array(
    z.object({
      op: z.enum(["add", "remove", "replace", "move", "copy", "test"]),
      path: z.string().max(300),
      from: z.string().max(300).optional(),
      value: z.unknown().optional(),
    }),
  )
  .min(1)
  .max(500);
export type JsonPatchOp = z.infer<typeof JsonPatchSchema>[number];

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Deep copy with control characters removed from every string. */
export function stripControl<T>(value: T): T {
  if (typeof value === "string") return value.replace(CONTROL, "") as unknown as T;
  if (Array.isArray(value)) return value.map((v) => stripControl(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = stripControl(v);
    return out as T;
  }
  return value;
}

/** Stable JSON (sorted keys): the same definition always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(",")}}`;
}

export const sha256 = (s: string | Buffer) => crypto.createHash("sha256").update(s).digest("hex");
export const definitionSha = (def: TemplateDefinition) => sha256(canonicalJson(def));
export const newEtag = () => crypto.randomBytes(16).toString("hex");

/** Parse a definition body: envelope + size + control characters. Throws INVALID_DEFINITION. */
export function parseDefinition(input: unknown): TemplateDefinition {
  const size = Buffer.byteLength(JSON.stringify(input ?? null), "utf8");
  if (size > MAX_DEFINITION_BYTES) {
    throw new StudioError(413, "INVALID_DEFINITION", STUDIO_MESSAGES.invalidDefinition, [
      { path: "", code: "TOO_LARGE", message: `The template is ${Math.round(size / 1024)} KB; the limit is ${MAX_DEFINITION_BYTES / 1024} KB.`, severity: "blocker" },
    ]);
  }
  const parsed = TemplateDefinitionEnvelope.safeParse(input);
  if (!parsed.success) {
    throw new StudioError(
      400,
      "INVALID_DEFINITION",
      STUDIO_MESSAGES.invalidDefinition,
      parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), code: "INVALID_SHAPE", message: i.message, severity: "blocker" })),
    );
  }
  return stripControl(parsed.data) as unknown as TemplateDefinition;
}

const ASSET_REF = /^asset:(\d{1,12})$/;

/** Every asset id a definition (or a theme) references. */
export function assetRefs(theme: Partial<Theme> | null | undefined): number[] {
  if (!theme) return [];
  const refs: string[] = [];
  for (const k of ["logo", "accreditation_logo", "stamp"] as const) {
    const v = theme[k];
    if (typeof v === "string") refs.push(v);
  }
  for (const v of Object.values(theme.signatures ?? {})) if (typeof v === "string") refs.push(v);
  return [...new Set(refs.map((r) => ASSET_REF.exec(r)?.[1]).filter((x): x is string => !!x).map(Number))];
}

/** V16 on a theme: images must be uploaded assets that still exist (never inline data URLs). */
export function assetIssues(theme: Partial<Theme> | null | undefined, basePath: string, existing: Set<number>): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  if (!theme) return out;
  const check = (key: string, v: unknown) => {
    if (typeof v !== "string" || !v) return;
    if (v.startsWith("data:")) {
      out.push({ path: `${basePath}.${key}`, code: "V16_ASSET_INLINE", message: "Upload images in the brand kit instead of pasting them into the template.", severity: "blocker", fix: { id: "reset_theme_field", label: "Remove image", params: { key } } });
      return;
    }
    const m = ASSET_REF.exec(v);
    if (m && !existing.has(Number(m[1]))) {
      out.push({ path: `${basePath}.${key}`, code: "V16_ASSET_MISSING", message: "This image was deleted. Upload it again or remove it.", severity: "blocker", fix: { id: "reset_theme_field", label: "Remove image", params: { key } } });
    }
  };
  for (const k of ["logo", "accreditation_logo", "stamp"] as const) check(k, theme[k]);
  for (const [role, v] of Object.entries(theme.signatures ?? {})) check(`signatures.${role}`, v);
  return out;
}

export interface FullValidation {
  issues: ValidationIssue[];
  blockers: boolean;
}

/** Engine validation (+ server asset rules when asset ids are known). */
export function validateDefinition(def: unknown, opts: { brand?: Partial<Theme> | null; existingAssets?: Set<number> } = {}): FullValidation {
  const issues = validate(def, { brand: opts.brand ?? null });
  if (opts.existingAssets && def && typeof def === "object") {
    const theme = ((def as TemplateDefinition).layout?.theme ?? null) as Partial<Theme> | null;
    issues.push(...assetIssues(theme, "layout.theme", opts.existingAssets));
  }
  return { issues, blockers: hasBlockers(issues) };
}

// ─── JSON Patch (RFC 6902) ───────────────────────────────────────────────────

const unescape = (s: string) => s.replace(/~1/g, "/").replace(/~0/g, "~");
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function tokens(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) throw new Error(`"${path}" is not a JSON pointer`);
  const parts = path.slice(1).split("/").map(unescape);
  if (parts.some((p) => FORBIDDEN_KEYS.has(p))) throw new Error(`"${path}" is not allowed`);
  return parts;
}

function parentOf(doc: any, parts: string[]): { parent: any; key: string } {
  let cur = doc;
  for (const p of parts.slice(0, -1)) {
    if (cur == null || typeof cur !== "object") throw new Error(`path segment "${p}" does not exist`);
    cur = Array.isArray(cur) ? cur[Number(p)] : cur[p];
  }
  if (cur == null || typeof cur !== "object") throw new Error("parent does not exist");
  return { parent: cur, key: parts[parts.length - 1] };
}

function getAt(doc: any, path: string): any {
  let cur = doc;
  for (const p of tokens(path)) {
    if (cur == null || typeof cur !== "object") throw new Error(`"${path}" does not exist`);
    cur = Array.isArray(cur) ? cur[Number(p)] : cur[p];
  }
  return cur;
}

function addAt(doc: any, path: string, value: unknown): any {
  const parts = tokens(path);
  if (!parts.length) return value;
  const { parent, key } = parentOf(doc, parts);
  if (Array.isArray(parent)) {
    const i = key === "-" ? parent.length : Number(key);
    if (!Number.isInteger(i) || i < 0 || i > parent.length) throw new Error(`index ${key} is out of range`);
    parent.splice(i, 0, value);
  } else parent[key] = value;
  return doc;
}

function removeAt(doc: any, path: string): any {
  const parts = tokens(path);
  if (!parts.length) throw new Error("can't remove the whole document");
  const { parent, key } = parentOf(doc, parts);
  if (Array.isArray(parent)) {
    const i = Number(key);
    if (!Number.isInteger(i) || i < 0 || i >= parent.length) throw new Error(`index ${key} is out of range`);
    parent.splice(i, 1);
  } else {
    if (!(key in parent)) throw new Error(`"${path}" does not exist`);
    delete parent[key];
  }
  return doc;
}

/** Apply a JSON Patch to a copy of `doc`. Throws INVALID_DEFINITION naming the failing operation. */
export function applyJsonPatch<T>(doc: T, ops: JsonPatchOp[]): T {
  let out: any = JSON.parse(JSON.stringify(doc ?? {}));
  ops.forEach((op, i) => {
    try {
      const clone = (v: unknown) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
      switch (op.op) {
        case "add":
          out = addAt(out, op.path, clone(op.value));
          break;
        case "remove":
          out = removeAt(out, op.path);
          break;
        case "replace":
          getAt(out, op.path);
          out = tokens(op.path).length ? addAt(removeAt(out, op.path), op.path, clone(op.value)) : clone(op.value);
          break;
        case "move": {
          if (op.from == null) throw new Error("move needs from");
          const v = getAt(out, op.from);
          out = addAt(removeAt(out, op.from), op.path, v);
          break;
        }
        case "copy": {
          if (op.from == null) throw new Error("copy needs from");
          out = addAt(out, op.path, clone(getAt(out, op.from)));
          break;
        }
        case "test":
          if (JSON.stringify(getAt(out, op.path)) !== JSON.stringify(op.value)) throw new Error(`test failed at "${op.path}"`);
          break;
      }
    } catch (e) {
      throw new StudioError(422, "INVALID_DEFINITION", STUDIO_MESSAGES.invalidPatch, [
        { path: op.path, code: "PATCH_FAILED", message: `Operation ${i + 1} (${op.op}): ${e instanceof Error ? e.message : String(e)}`, severity: "blocker" },
      ]);
    }
  });
  return out as T;
}

// ─── JSON Merge Patch (RFC 7386) ─────────────────────────────────────────────

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Apply a JSON Merge Patch to a copy of `target`: objects merge key by key,
 * null removes a key, anything else (arrays included) replaces. Prototype
 * keys are refused (throws).
 */
export function applyMergePatch<T>(target: T, patch: unknown): T {
  const merge = (t: unknown, p: unknown): unknown => {
    if (!isPlainObject(p)) return p === undefined ? t : JSON.parse(JSON.stringify(p));
    const out: Record<string, unknown> = isPlainObject(t) ? { ...t } : {};
    for (const [k, v] of Object.entries(p)) {
      if (FORBIDDEN_KEYS.has(k)) throw new Error(`"${k}" is not allowed`);
      if (v === null) delete out[k];
      else out[k] = merge(out[k], v);
    }
    return out;
  };
  return merge(JSON.parse(JSON.stringify(target ?? {})), patch) as T;
}
