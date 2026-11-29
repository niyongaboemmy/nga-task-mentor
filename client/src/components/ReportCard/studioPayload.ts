import type { ResultSet, Theme } from "../../vendor/report-card-engine";
import type { ReportCardDocument } from "../../services/reportCardApi";
import type { CardSchool } from "./blocks/types";

/** `studio` on a ReportCardDocument (server services/reportCardPdf/types.ts StudioDocPayload). */
export interface StudioPayload {
  template_version_id: number;
  result: ResultSet;
  student_id: number | string;
  school?: Partial<CardSchool> | null;
  brand?: Partial<Theme> | null;
  verification?: { code: string; version: number; url: string } | null;
  /** "asset:<id>" -> signed image URL relative to the API origin (fresh on every serve). */
  asset_urls?: Record<string, string>;
}

/** The document's Studio payload when it is well formed, else null (legacy renderers). */
export function studioPayloadOf(doc: ReportCardDocument): StudioPayload | null {
  const p = doc.studio as Partial<StudioPayload> | null | undefined;
  if (!p || typeof p !== "object" || typeof p.template_version_id !== "number" || p.student_id == null) return null;
  const R = p.result as Partial<ResultSet> | undefined;
  if (!R || !R.def || !R.def.layout || !Array.isArray(R.def.layout.blocks) || !Array.isArray(R.students) || !R.data) return null;
  return p as StudioPayload;
}

