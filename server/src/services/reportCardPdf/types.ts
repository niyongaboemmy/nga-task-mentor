import type { ResultSet, StudentId, Theme } from "../../vendor/report-card-engine";

/**
 * Inputs of the Studio (template-driven) PDF renderer. Blocks read numbers
 * only from the engine ResultSet; everything else a card prints (school
 * contacts, attendance, comments...) comes in here.
 */

/** The school block of a card (MIS school profile + tenant branding). */
export interface SchoolDetails {
  name: string;
  tagline?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  district?: string | null;
  head_name?: string | null;
  country_line?: string | null;
  ministry_line?: string | null;
  /** Short school code (used only for preview verification codes). */
  code?: string | null;
  address_line?: string | null;
  /** Free-form contacts, printed when phone / email / website are not split out. */
  contact_line?: string | null;
  /** Absolute path of a built-in PNG logo, used when the brand has no logo asset. */
  logo_file?: string | null;
}

/** Card data that is not computed by the engine. */
export interface LearnerExtras {
  attendance?: {
    present?: number | null;
    absent?: number | null;
    excused?: number | null;
    late?: number | null;
    sick?: number | null;
    total?: number | null;
  } | null;
  attributes?: Array<{ name: string; rating: string }>;
  /** Teacher comments printed by the comments block, by role. */
  comments?: Partial<Record<"class_teacher" | "head_teacher", string | null>>;
  /** ISO date (YYYY-MM-DD) or a display string. */
  next_term_begins_on?: string | null;
  /** Class-level custom field values (learner-level ones live on the cohort student). */
  class_fields?: Record<string, unknown>;
}

/** The card's verification code and link (made when the snapshot is taken). */
export interface VerificationInfo {
  code: string;
  version: number;
  url: string;
}

export type RenderMode = "issued" | "preview";

/** One learner's card. `result` may hold the whole class or a single-learner slice. */
export interface StudioCardInput {
  result: ResultSet;
  studentId: StudentId;
  school: SchoolDetails;
  /** The school brand kit (report_card_brand.theme); the template's own theme overrides it. */
  brand?: Partial<Theme> | null;
  /** Null on cards that are not approved yet (the QR slot says it comes on approval). */
  verification?: VerificationInfo | null;
  extras?: LearnerExtras;
  /** Approved or published: no PROVISIONAL watermark. */
  issued?: boolean;
}

/** Image bytes for an uploaded brand asset (report_card_assets). PNG or JPEG for the PDF. */
export interface AssetBytes {
  bytes: Buffer;
  mime?: string | null;
}

/**
 * Loads a brand asset's bytes inside the current tenant context. Implemented
 * by the asset service (services/reportCardTemplates); returns null when the
 * asset is missing or deleted. Must never throw for a missing asset.
 */
export type GetAssetBytes = (id: number) => Promise<AssetBytes | null>;

export interface StudioPdfOptions {
  /** issued (default): real cards. preview: Studio export with editor placeholders and sample QR/comments. */
  mode?: RenderMode;
  /**
   * Watermark text. Undefined = PROVISIONAL for cards not issued and nothing
   * for issued ones (issued mode), or the theme's watermark (preview mode).
   * Null = no watermark.
   */
  watermark?: string | null;
  getAssetBytes?: GetAssetBytes;
  /** Points at the bottom of every page kept free (the school's letterhead footer). */
  bottomReserve?: number;
  /** Base URL for preview verification links. */
  previewVerifyBase?: string;
}

/**
 * What a ReportCardDocument carries when it was built from a published
 * template (`doc.studio`). Old snapshots have none and keep the legacy
 * Normal / TVET renderers.
 */
export interface StudioDocPayload {
  template_version_id: number;
  /** The engine result for this card, sliced to the learner (sliceResultForStudent). */
  result: ResultSet;
  student_id: StudentId;
  school?: SchoolDetails | null;
  brand?: Partial<Theme> | null;
  verification?: VerificationInfo | null;
  extras?: LearnerExtras | null;
  /**
   * "asset:<id>" -> signed image URL (relative to the API origin), refreshed
   * every time the document is served, so learners and parents (who may not
   * read the asset store) see the school's logo, signatures and stamp.
   * Never used by the PDF, which loads the bytes itself.
   */
  asset_urls?: Record<string, string>;
}
