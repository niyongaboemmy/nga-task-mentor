import type { ReactNode } from "react";
import type {
  Block,
  CohortData,
  ResultSet,
  StudentId,
  StudentResult,
  TemplateDefinition,
  Theme,
  VerifyInfo,
} from "../../../vendor/report-card-engine";

/** The school block the header, signatures and footer print (MIS school profile). */
export interface CardSchool {
  name: string;
  tagline?: string;
  phone?: string;
  email?: string;
  website?: string;
  district?: string;
  head_name?: string;
  country_line?: string;
  ministry_line?: string;
  /** Short school code, used only by the Studio's sample verification code. */
  code?: string;
  /** Base of the verification links in previews. */
  verify_base?: string;
}

/** Per-learner attendance (synced from Tendo). */
export interface AttendanceRecord {
  present?: number | null;
  absent?: number | null;
  late?: number | null;
  total?: number | null;
}

/** Data some blocks print that the cohort does not carry. Every part is optional. */
export interface CardExtras {
  /** String(student id) -> attendance for the card's period. */
  attendance?: Record<string, AttendanceRecord>;
  /** String(student id) -> attribute ratings. */
  attributes?: Record<string, Array<{ label: string; rating: string }>>;
  /** ISO date or display text of the next term's first day. */
  nextTermBegins?: string | null;
  /** Class-level custom field values (key -> value). */
  classFields?: Record<string, unknown>;
  /** Final class teacher / head teacher comments (String(student id) -> text). */
  classTeacherComments?: Record<string, string>;
  headTeacherComments?: Record<string, string>;
}

/** What is selected on the card, so blocks can mark it (column "lane:i", line key). */
export interface CardSelection {
  blockId?: string | null;
  column?: string | null;
  line?: string | null;
}

/** Everything a block renderer reads. Blocks never compute: they read the ResultSet. */
export interface BlockContext {
  def: TemplateDefinition;
  R: ResultSet;
  s: StudentResult;
  data: CohortData;
  school: CardSchool;
  theme: Theme;
  verify: VerifyInfo;
  extras: CardExtras;
  /** Edit mode: placeholders and hidden-line guides show. */
  editing: boolean;
  selection: CardSelection;
}

export interface BlockRendererProps {
  block: Block;
  ctx: BlockContext;
}

export type BlockRenderer = (props: BlockRendererProps) => ReactNode;

export type { StudentId };
