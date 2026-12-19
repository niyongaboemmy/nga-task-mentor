import { createContext, type ReactNode } from "react";
import type { DocumentSubject, ReportCardDocument, UnmappedMark } from "../../../services/reportCardApi";
import type { SchoolProfileField } from "../../../services/reportCardWorkflowApi";

/** The visual editor: renders a school field as an inline-editable value. */
export interface TemplateEditor {
  field: (key: SchoolProfileField, value: string, opts?: { placeholder?: string; upper?: boolean }) => ReactNode;
}

/** What every report card template (screen) takes. */
export interface TemplateProps {
  doc: ReportCardDocument;
  verificationUrl?: string | null;
  /** Staff guidance on a draft (per subject id); undefined for students and frozen cards. */
  unmapped?: Record<number, UnmappedMark[]>;
  /** In-app navigation for the guidance links (falls back to plain links). */
  onOpen?: (url: string) => void;
  /** Visual editing of the school's details (template preview); absent = the printed card. */
  editor?: TemplateEditor;
}

/**
 * The sample card's weight editor (templates page): draws a subject's weight
 * as a control in its row. Given through context, so real cards, which have
 * no provider, print exactly as before.
 */
export interface SampleWeightSlot {
  cell: (subject: DocumentSubject) => ReactNode;
}
export const SampleWeightsContext = createContext<SampleWeightSlot | null>(null);
