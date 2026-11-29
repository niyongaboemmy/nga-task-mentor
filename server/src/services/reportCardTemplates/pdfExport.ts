import type { Request } from "express";
import type { Writable } from "stream";
import { compute, type CardView, type ResultSet, type TemplateDefinition } from "../../vendor/report-card-engine";
import { renderStudioCardPdf, streamStudioClassPack, type SchoolDetails, type StudioCardInput } from "../reportCardPdf";
import { getBrand } from "./brand";
import { parseDefinition, validateDefinition } from "./definition";
import { StudioError } from "./errors";
import { loadTemplate } from "./repository";
import { buildSampleCohort, type SampleQuery } from "./sample";
import { cardSchool } from "./school";
import { STUDIO_MESSAGES } from "./strings";

/**
 * Studio PDF export (plan §8.3 "PDF export", Phase 4): the card being
 * designed, drawn by the same pdfkit renderer as real cards, in preview mode
 * (sample QR, PREVIEW watermark from the theme) on a real class.
 *
 *  card   one learner's card (the learner shown in the Studio, else the first)
 *  class  the whole class as one streamed PDF; the response carries
 *         X-Card-Count so the client can show "Preparing 32 cards… 12/32".
 */

export const MAX_PACK_CARDS = 120;

export interface PdfExportInput extends SampleQuery {
  view?: "termly" | "annual";
  definition?: unknown;
  student_id?: string | number | null;
}

export interface PreparedExport {
  def: TemplateDefinition;
  R: ResultSet;
  school: SchoolDetails;
  brand: Awaited<ReturnType<typeof getBrand>>["theme"] | null;
  className: string;
  periodLabel: string;
  studentIds: Array<string | number>;
}

function safeName(v: string): string {
  return v.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "card";
}

export function exportFileName(p: PreparedExport, suffix: string): string {
  return `${safeName(p.def.name || "Report_card")}-${safeName(p.className)}-${safeName(p.periodLabel)}${suffix}.pdf`;
}

/** Compute the template on the chosen class; refuses a definition with blockers. */
export async function prepareExport(req: Request, templateId: number, input: PdfExportInput): Promise<PreparedExport> {
  const t = await loadTemplate(templateId);
  const def = input.definition !== undefined ? parseDefinition(input.definition) : t.draft_definition;
  if (!def) throw new StudioError(422, "VALIDATION", STUDIO_MESSAGES.noDraft);
  const brand = await getBrand();
  const v = validateDefinition(def, { brand: brand.theme });
  if (v.blockers) {
    throw new StudioError(422, "INVALID_DEFINITION", STUDIO_MESSAGES.pdfBlocked, v.issues.filter((i) => i.severity === "blocker").map((i) => ({ path: i.path, message: i.message })));
  }
  const sample = await buildSampleCohort(req, input, def);
  if (!sample.cohort.students.length) throw new StudioError(422, "NO_CLASS_DATA", STUDIO_MESSAGES.pdfNoLearners);
  const view: CardView =
    input.view === "annual" ? { kind: "annual" } : { kind: "termly", term: sample.term_number ?? sample.cohort.terms[sample.cohort.terms.length - 1] ?? 1 };
  const R = compute(def, sample.cohort, view);
  const s = await cardSchool(req);
  const school: SchoolDetails = { name: s.name, tagline: s.tagline ?? null, phone: s.phone ?? null, email: s.email ?? null, district: s.district ?? null, head_name: s.head_name ?? null };
  return {
    def,
    R,
    school,
    brand: brand.theme ?? null,
    className: sample.class_group.name ?? `Class ${sample.class_group.id}`,
    periodLabel: view.kind === "annual" ? `Year ${sample.year}` : `${sample.term ?? `Term ${view.term}`} ${sample.year}`,
    studentIds: sample.cohort.students.map((st) => st.id),
  };
}

function inputFor(p: PreparedExport, studentId: string | number): StudioCardInput {
  return { result: p.R, studentId, school: p.school, brand: p.brand, verification: null, issued: false };
}

/** One learner's preview card. */
export async function exportCardPdf(p: PreparedExport, studentId: string | number | null | undefined): Promise<Buffer> {
  const wanted = studentId != null ? p.studentIds.find((id) => String(id) === String(studentId)) : undefined;
  return renderStudioCardPdf(inputFor(p, wanted ?? p.studentIds[0]), { mode: "preview" });
}

/** The class pack, streamed to `out`. */
export async function exportClassPack(p: PreparedExport, out: Writable): Promise<{ cards: number; pages: number }> {
  const ids = p.studentIds.slice(0, MAX_PACK_CARDS);
  return streamStudioClassPack(
    ids.map((id) => inputFor(p, id)),
    out,
    { mode: "preview", title: `${p.def.name || "Report cards"} · ${p.className} · ${p.periodLabel}`, total: ids.length },
  );
}
