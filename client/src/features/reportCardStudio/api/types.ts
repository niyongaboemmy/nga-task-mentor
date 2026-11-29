/**
 * Wire types of /api/report-card-templates (plan section 6) and the data
 * entry additions (plan 11.4). Definitions, issues and cohorts are the
 * engine's own types, so client and server share one vocabulary.
 */
import type {
  CohortData,
  Suggestion,
  TemplateDefinition,
  Theme,
  ValidationIssue,
} from "../../../vendor/report-card-engine";
import type { CardSchool } from "../../../components/ReportCard/blocks";

export type TemplateStatus = "draft" | "active" | "archived";
export type BindingScope = "tenant" | "program" | "grade" | "class_group";
export type BindingCardKind = "termly" | "annual" | "any";

export interface TemplateBinding {
  scope: BindingScope;
  scope_id: number | null;
  card_kind: BindingCardKind;
  /** Display name of the scope (programme / grade / class), filled by the server. */
  label?: string | null;
}

export interface PersonRef {
  id: number;
  name: string;
}

export interface TemplateSummary {
  id: number;
  name: string;
  preset_of: string | null;
  status: TemplateStatus;
  current_version_id: number | null;
  /** Live version number (null while never published). */
  current_version: number | null;
  /** The draft differs from the live version. */
  has_unpublished_edits: boolean;
  bindings: TemplateBinding[];
  versions_count: number;
  updated_at: string;
  draft_updated_at: string | null;
  draft_updated_by: PersonRef | null;
  /** Definition used to draw the manager thumbnail (live, else draft). */
  thumbnail?: TemplateDefinition | null;
}

export interface TemplateLive {
  version_id: number;
  version: number;
  definition: TemplateDefinition;
  published_at: string;
}

export interface TemplateDetail {
  template: TemplateSummary;
  draft: TemplateDefinition;
  live: TemplateLive | null;
  /** Draft etag for If-Match. */
  etag: string;
}

export interface CreateTemplateBody {
  /** "preset:normal" | "preset:tvet" | "preset:cambridge" | "template:<id>" */
  from: string;
  name: string;
}

export interface SaveDraftBody {
  definition: TemplateDefinition;
  /** Rename together with the draft (V20). */
  name?: string;
}

export interface SaveDraftResult {
  etag: string;
  draft_updated_at: string;
  has_unpublished_edits?: boolean;
}

export interface ValidateResult {
  issues: ValidationIssue[];
  suggestions: Suggestion[];
}

export interface TemplateVersion {
  id: number;
  version: number;
  note: string | null;
  engine_version: string;
  definition_sha256: string;
  published_by: PersonRef | null;
  published_at: string;
}

export interface PublishBody {
  note?: string;
}

export interface PublishResult {
  version: TemplateVersion;
  template: TemplateSummary;
  etag: string;
}

export interface SampleClassOption {
  id: number;
  name: string;
}

export interface SampleQuery {
  class_group_id?: number | null;
  /** Term number (1-3) or the stored term name. */
  term?: number | string | null;
}

export interface SampleResult {
  class_group_id: number;
  term: number | null;
  cohort: CohortData;
  /** Classes the user may preview with. */
  classes: SampleClassOption[];
  school: CardSchool;
}

export interface BrandResult {
  theme: Partial<Theme>;
  etag: string;
}

export type AssetKind = "logo" | "accreditation_logo" | "signature" | "stamp";

export interface AssetUploadBody {
  kind: AssetKind;
  role?: string;
  file: File | Blob;
}

export interface AssetResult {
  id: number;
  kind: AssetKind;
  role: string | null;
  mime: string;
  width: number | null;
  height: number | null;
  bytes: number;
  /** "asset:<id>", the value a theme stores. */
  ref: string;
  sha256?: string;
  /** Signed GET URL (works without the session header). */
  url?: string;
  created_at?: string;
  deleted?: boolean;
}

export interface ResolveQuery {
  student_id?: number;
  class_group_id?: number;
  /** Term name as stored on cards ("Term 2"). */
  term?: string | null;
  year?: string | null;
  card_kind?: "termly" | "annual";
}

/** The template a class resolves to (null = the converted school settings / legacy cards). */
export interface ResolveResult {
  template_id: number;
  template_name: string;
  version_id: number;
  version: number;
  definition: TemplateDefinition;
  binding: { scope: BindingScope; scope_id: number; card_kind: BindingCardKind };
}

export interface PresetResult {
  key: string;
  name: string;
  definition: TemplateDefinition;
}

export type VerificationStatus = "valid" | "replaced" | "withdrawn";

/** GET /api/report-card-verify/:code (public). */
export interface VerifyResult {
  status: VerificationStatus;
  code: string;
  school: string;
  learner_initials: string | null;
  class_name: string | null;
  term: string | null;
  academic_year: string | null;
  version: number;
  issued_at: string | null;
  current_version: number | null;
  version_matches: boolean;
}

/** Feature flag + rights (app setting studio.enabled). */
export interface StudioStatus {
  enabled: boolean;
  can_manage: boolean;
  can_view: boolean;
}

// Data-entry wire types (plan 11.4) live in features/reportCardDataEntry/api/types.ts.
