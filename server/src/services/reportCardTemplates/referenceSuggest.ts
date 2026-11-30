import type { Request } from "express";
import { decideAiFor } from "../../middleware/requireAi";
import { generateVisionJSON, visionAvailable, VisionUnavailableError, type JSONSchema } from "../aiProviders";
import { isAiDisabledError } from "../aiPolicy";
import { BLANK_KEY, PRESET_KEYS, blankDefinition, type TemplateDefinition } from "../../vendor/report-card-engine";
import { ReportCardTemplate, ReportCardTemplateVersion } from "../../models/ReportCardTemplate.models";
import { audit } from "./audit";
import { getBrand } from "./brand";
import { applyMergePatch, parseDefinition, validateDefinition } from "./definition";
import { StudioError, notFound } from "./errors";
import { pdfFirstPagePng, referenceBytes } from "./reference";
import { REFERENCE_MESSAGES, STUDIO_MESSAGES } from "./strings";

/**
 * "Suggest from my example": a vision model looks at the template's
 * reference example and proposes a starting preset, the page orientation
 * and a short list of changes, each a JSON Merge Patch on the template.
 *
 *  - The school AI policy decides first (feature "author", like the comment
 *    drafts); off, or no provider that reads images → 422 AI_UNAVAILABLE.
 *  - PDFs: the first page is rendered to PNG when pdftoppm is installed,
 *    else 422 AI_NEEDS_IMAGE.
 *  - Every change is applied in order to the template's draft (live
 *    version, else a blank card); a change that does not parse, touches
 *    images, or leaves a blocker is dropped. The client applies the rest.
 */

export type SuggestPreset = "normal" | "tvet" | "cambridge" | "blank";
export interface SuggestChange {
  label: string;
  patch: Record<string, unknown>;
}
export interface Suggestion {
  preset: SuggestPreset;
  orientation: "portrait" | "landscape";
  changes: SuggestChange[];
  notes?: string;
}

type ValidateOptions = Parameters<typeof validateDefinition>[1];

const MAX_CHANGES = 12;
const MAX_PATCH_BYTES = 16 * 1024;
const PRESETS: SuggestPreset[] = [...PRESET_KEYS, BLANK_KEY as "blank"];
const TOP_KEYS_DROPPED = ["key", "name", "dataset"];

const SCHEMA: JSONSchema = {
  type: "object",
  properties: {
    preset: { type: "string", description: `Closest starting card: one of ${PRESETS.join(", ")}.` },
    orientation: { type: "string", description: "portrait or landscape" },
    notes: { type: "string", description: "One or two sentences on what could not be matched (empty when none)." },
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string", description: "Short imperative description, e.g. 'Rename the title to END OF TERM REPORT'." },
          patch_json: { type: "string", description: "A JSON Merge Patch (RFC 7386) on the template definition, as a JSON string." },
        },
        required: ["label", "patch_json"],
      },
    },
  },
  required: ["preset", "orientation", "notes", "changes"],
};

/** What the model is told about the current card (small: no marks, no images). */
function cardSummary(def: TemplateDefinition) {
  return {
    page: def.layout?.page,
    blocks: (def.layout?.blocks ?? []).map((b: any) => {
      const { id, type, hidden, variant, termly, annual, fields, signatures, who, style } = b;
      return { id, type, hidden, variant, termly, annual, fields, signatures, who, style };
    }),
    table: def.layout?.table,
    labels: def.layout?.labels,
    components: def.structure?.components,
    subject_groups: def.structure?.subject_groups,
    comments: def.structure?.comments,
    calculation: { grade: { type: (def.calculation as any)?.grade?.type, pass_mark: (def.calculation as any)?.grade?.pass_mark }, rank: def.calculation?.rank, decision: def.calculation?.decision },
  };
}

function prompt(def: TemplateDefinition): string {
  return [
    "You help a school copy the look of its existing paper report card in a report card designer.",
    "The image is a photo, scan or screenshot of that card. Compare it with the current template below and propose changes that make the template match it.",
    "",
    "Rules:",
    `- preset: the closest starting card. normal = general education with class work, homework, mid-term and end-of-term columns; tvet = RTB/CAMIS modules with FA/IA/CA and competent / not yet competent; cambridge = A*-U grades, landscape; blank = none of these.`,
    "- orientation: portrait or landscape, as the paper card is.",
    "- changes: at most 12, each a JSON Merge Patch (RFC 7386) on the template definition, given as a JSON string in patch_json. Objects merge; arrays REPLACE the whole array, so send complete arrays (for example the full layout.blocks list or the full layout.table.period list); null removes a key.",
    "- Only use paths that exist in the summary: layout.page, layout.blocks, layout.table, layout.labels, structure.components, structure.subject_groups, structure.comments, calculation.rank, calculation.decision.",
    "- Block types: header, title, identity, qualification, results_table, comments, decision, deliberation, grading_scale, key, signatures, verification, footer_contacts. Keep one results_table and one verification block. Keep block ids unique.",
    "- Component weights add up to 100 unless the term total is sum_scaled. Component codes are 2-6 capital letters.",
    "- Never include images, logos, signatures, colours of the school or learner data. Do not invent learner names.",
    "- Labels: copy the exact column and heading words printed on the card.",
    "",
    "Current template (summary):",
    JSON.stringify(cardSummary(def)),
  ].join("\n");
}

const hasImageRef = (v: unknown): boolean => {
  if (typeof v === "string") return /^(asset:\d+|data:)/i.test(v.trim());
  if (Array.isArray(v)) return v.some(hasImageRef);
  if (v && typeof v === "object") return Object.values(v).some(hasImageRef);
  return false;
};

/** The model's changes that apply cleanly, in order, to `base`. */
export function acceptedChanges(base: TemplateDefinition, raw: Array<{ label?: unknown; patch_json?: unknown; patch?: unknown }>, brand: ValidateOptions): SuggestChange[] {
  const out: SuggestChange[] = [];
  let current = base;
  for (const c of raw.slice(0, MAX_CHANGES * 2)) {
    if (out.length >= MAX_CHANGES) break;
    const label = String(c?.label ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    if (!label) continue;
    let patch: unknown = c?.patch ?? null;
    if (patch == null && typeof c?.patch_json === "string") {
      if (c.patch_json.length > MAX_PATCH_BYTES) continue;
      try {
        patch = JSON.parse(c.patch_json);
      } catch {
        continue;
      }
    }
    if (!patch || typeof patch !== "object" || Array.isArray(patch) || hasImageRef(patch)) continue;
    const clean = { ...(patch as Record<string, unknown>) };
    for (const k of TOP_KEYS_DROPPED) delete clean[k];
    if (!Object.keys(clean).length) continue;
    try {
      const next = parseDefinition(applyMergePatch(current, clean));
      if (validateDefinition(next, brand).blockers) continue;
      current = next;
      out.push({ label, patch: clean });
    } catch {
      continue;
    }
  }
  return out;
}

async function baseDefinition(templateId: number): Promise<{ t: ReportCardTemplate; def: TemplateDefinition }> {
  const t = Number.isInteger(templateId) && templateId > 0 ? await ReportCardTemplate.findByPk(templateId) : null;
  if (!t) throw notFound(STUDIO_MESSAGES.templateNotFound);
  const live = !t.draft_definition && t.current_version_id ? await ReportCardTemplateVersion.findByPk(t.current_version_id) : null;
  return { t, def: (t.draft_definition ?? live?.definition ?? blankDefinition()) as TemplateDefinition };
}

/** Whether "Suggest from my example" can run for this caller (flags). Never throws. */
export async function aiSuggestAvailable(req: Request): Promise<boolean> {
  try {
    if (!visionAvailable()) return false;
    return (await decideAiFor(req, "author", null)).allowed;
  } catch {
    return false;
  }
}

export async function suggestFromReference(req: Request, templateId: number): Promise<Suggestion> {
  const verdict = await decideAiFor(req, "author", null);
  if (!verdict.allowed) throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.aiOff, { reason: verdict.reason });
  if (!visionAvailable()) throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.noVisionProvider);
  const { t, def } = await baseDefinition(templateId);
  const { asset, data } = await referenceBytes(templateId);
  let image = { data: data.toString("base64"), mime: asset.mime };
  if (asset.mime === "application/pdf") {
    const png = await pdfFirstPagePng(data);
    if (!png) throw new StudioError(422, "AI_NEEDS_IMAGE", REFERENCE_MESSAGES.needsImage);
    image = { data: png.toString("base64"), mime: "image/png" };
  }

  let answer: { preset?: unknown; orientation?: unknown; notes?: unknown; changes?: unknown };
  let provider = "";
  try {
    const r = await generateVisionJSON<typeof answer>({ prompt: prompt(def), schema: SCHEMA, schemaName: "report_card_suggestion", maxOutputTokens: 4096, image });
    answer = r.data ?? {};
    provider = r.providerUsed;
  } catch (e) {
    if (isAiDisabledError(e)) throw new StudioError(422, "AI_UNAVAILABLE", REFERENCE_MESSAGES.aiOff, { reason: (e as any).reason });
    if (e instanceof VisionUnavailableError) throw new StudioError(422, "AI_UNAVAILABLE", e.message);
    console.error("[report-card-studio] reference suggestion failed:", (e as Error)?.message ?? e);
    throw new StudioError(502, "AI_UNAVAILABLE", REFERENCE_MESSAGES.aiFailed);
  }

  const brand = { brand: (await getBrand()).theme };
  const currentOrientation = def.layout?.page?.orientation === "landscape" ? "landscape" : "portrait";
  const orientation = answer.orientation === "landscape" || answer.orientation === "portrait" ? answer.orientation : currentOrientation;
  const raw = Array.isArray(answer.changes) ? (answer.changes as any[]) : [];
  let changes = acceptedChanges(def, raw, brand);
  // The page turn is a change too, so applying the list alone gives the suggested orientation.
  const turnsPage = changes.some((c) => (c.patch as any)?.layout?.page?.orientation);
  if (orientation !== currentOrientation && !turnsPage) {
    changes = [{ label: orientation === "landscape" ? "Turn the page to landscape" : "Turn the page to portrait", patch: { layout: { page: { orientation } } } }, ...acceptedChanges(applyMergePatch(def, { layout: { page: { orientation } } }), changes, brand)].slice(0, MAX_CHANGES);
  }
  const preset = PRESETS.includes(answer.preset as SuggestPreset) ? (answer.preset as SuggestPreset) : ((t.preset_of as SuggestPreset) ?? "blank");
  const notes = typeof answer.notes === "string" ? answer.notes.replace(/\s+/g, " ").trim().slice(0, 600) : "";
  const dropped = Math.max(0, Math.min(raw.length, MAX_CHANGES) - changes.length);

  await audit(req, {
    entity: "template",
    entityId: t.id,
    templateId: t.id,
    action: "reference_suggest",
    summary: `AI suggested ${changes.length} change${changes.length === 1 ? "" : "s"} from the reference example`,
    details: { provider, preset, orientation, changes: changes.length, dropped },
  });
  return { preset: PRESETS.includes(preset) ? preset : "blank", orientation, changes, ...(notes ? { notes } : {}) };
}
