/**
 * Wire types of the manager, versions, bindings, coverage and publish
 * endpoints as the server sends them (routes/reportCardTemplates.ts), plus
 * the normalised shapes the manager UI works with.
 */
import type { Suggestion, TemplateDefinition, Theme, ValidationIssue } from "../../../vendor/report-card-engine";
import type { BindingCardKind, BindingScope, TemplateBinding, TemplateStatus } from "../api/types";

export type { BindingCardKind, BindingScope, TemplateBinding, TemplateStatus };

/** Studio flag + rights (GET /flags). */
export interface StudioFlags {
  studio_enabled: boolean;
  engine_v2: "off" | "shadow" | "on";
  can_view: boolean;
  can_manage: boolean;
  /** A vision-capable AI provider is configured and AI is allowed by policy (POST /:id/reference/suggest). */
  ai_suggest_available?: boolean;
  /** A vision-capable AI provider is configured and AI is allowed by policy (POST /:id/reference/build). */
  ai_build_available?: boolean;
  /** Caller may publish to, rename in and remove from the shared library (primary school + REPORT_CARD_LIBRARY_MANAGE). */
  can_manage_library?: boolean;
}

/** One card of the shared library (GET /library), kept by the primary school for every school. */
export interface LibraryItem {
  id: number;
  name: string;
  description: string | null;
  tags: string[];
  preset_of: string | null;
  orientation: "portrait" | "landscape";
  definition: TemplateDefinition;
  source_school: string | null;
  version: number;
  updated_at: string;
}

export interface LibraryList {
  items: LibraryItem[];
  can_manage: boolean;
}

/** Body of POST /library and PATCH /library/:id (name 3-120, description <= 300, tags <= 6 of <= 24). */
export interface LibraryBody {
  name?: string;
  description?: string;
  tags?: string[];
}

/** The school's current card, uploaded as an example (image or PDF) for one template. */
export interface TemplateReference {
  asset_id: number;
  /** Signed URL, like the other asset URLs. */
  url: string;
  mime: string;
  name: string;
}

export interface SuggestionChange {
  label: string;
  /** JSON merge patch (RFC 7386) on the template definition. */
  patch: Record<string, unknown>;
}

/** POST /:id/reference/suggest: settings the AI read from the example. */
export interface ReferenceSuggestion {
  preset: "normal" | "tvet" | "cambridge" | "blank";
  orientation: "portrait" | "landscape";
  changes: SuggestionChange[];
  notes?: string;
}

/** Stages the build route streams (Accept: text/event-stream). */
export type AiBuildStage = "reading" | "provider" | "building" | "saving" | "done" | "error";

export interface AiBuildEvent {
  stage: AiBuildStage;
  provider?: string;
  message?: string;
}

/** POST /:id/reference/build: the whole card built from the example, already saved as the draft. */
export interface AiBuildResult {
  definition: TemplateDefinition;
  /** What was set, as sentences ("Landscape page"). */
  built: string[];
  /** What the person should check ("Weights were not printed: kept 15/10/25/50"). */
  check: string[];
  provider: string;
  model: string;
  ms: number;
  draft_etag: string;
}

export interface ThumbSummary {
  page: TemplateDefinition["layout"]["page"] | null;
  accent: string | null;
  blocks: string[];
  components: string[];
}

/** One template as the manager shows it (normalised from the list or a detail). */
export interface ManagerTemplate {
  id: number;
  name: string;
  preset_of: string | null;
  status: TemplateStatus;
  liveVersion: number | null;
  liveVersionId: number | null;
  publishedAt: string | null;
  /** The draft differs from the live version. */
  dirty: boolean;
  bindings: TemplateBinding[];
  updatedAt: string | null;
  draftUpdatedAt: string | null;
  draftUpdatedByName: string | null;
  /** A full definition when the server sends one; otherwise null and the card loads it. */
  thumbnailDef: TemplateDefinition | null;
  thumbnail: ThumbSummary | null;
}

export interface WireLive {
  version_id: number;
  version: number;
  definition: TemplateDefinition;
  note: string | null;
  engine_version: string;
  published_at: string;
  published_by: number | null;
  published_by_name: string | null;
}

/** GET /:id and every write that returns the template. */
export interface WireDetail {
  id: number;
  name: string;
  preset_of: string | null;
  status: TemplateStatus;
  draft: TemplateDefinition | null;
  etag: string | null;
  draft_updated_at: string | null;
  draft_updated_by: number | null;
  draft_updated_by_name: string | null;
  draft_dirty: boolean;
  live: WireLive | null;
  bindings: TemplateBinding[];
  brand: { theme: Partial<Theme>; etag: string | null };
  /** "asset:<id>" -> signed URL. */
  assets: Record<string, string>;
  /** The uploaded example of the school's current card, or null. */
  reference?: TemplateReference | null;
  created_at: string | null;
  updated_at: string | null;
  removed_bindings?: TemplateBinding[];
}

export interface WirePreset {
  key: string;
  from: string;
  name: string;
  definition: TemplateDefinition;
}

export interface VersionRow {
  id: number;
  version: number;
  note: string | null;
  engine_version: string;
  sha256: string | null;
  published_by_name: string | null;
  published_at: string;
  live: boolean;
}

export interface VersionDetail {
  id: number;
  version: number;
  definition: TemplateDefinition;
  note: string | null;
  published_at: string;
  live: boolean;
}

export interface RestoreResult {
  etag: string;
  previous: { definition: TemplateDefinition | null; etag: string | null };
  detail: WireDetail;
}

export interface BindingMove {
  scope: BindingScope;
  scope_id: number | null;
  card_kind: BindingCardKind;
  from_template_id: number;
  from_name: string | null;
}

export interface BindingsResult {
  bindings: TemplateBinding[];
  moved: BindingMove[];
  previous: TemplateBinding[];
}

export interface CoverageRow {
  class_group_id: number;
  grade_id: number | null;
  program_id: number | null;
  template_id: number | null;
  template_name: string | null;
  version: number | null;
  binding: { scope: BindingScope; scope_id: number | null; card_kind: BindingCardKind } | null;
}

export interface CoverageResult {
  class_groups: CoverageRow[];
  uncovered: number;
}

export interface PublishResult {
  version_id: number;
  version: number;
  unchanged: boolean;
  areas: string[];
  detail: WireDetail;
}

export interface ValidateResult {
  issues: ValidationIssue[];
  blockers: boolean;
  suggestions: Suggestion[];
  engine_version?: string;
}

export interface DryRunSide {
  total: number | null;
  max: number | null;
  pct: number | null;
  grade: string | null;
  position: number | null;
  position_of: number | null;
  decision: string | null;
}

export interface DryRunLearnerRow {
  student_id: number | string;
  name: string;
  draft: DryRunSide | null;
  live: DryRunSide | null;
  delta_pct: number | null;
  position_changed: boolean;
  grade_changed: boolean;
  missing_marks: Array<{ subject: string; term: number }>;
}

export interface DryRunAverage {
  subject: string;
  name: string;
  draft: number | null;
  live: number | null;
  delta: number | null;
}

export interface DryRunResult {
  class_group: { id: number; name: string } | null;
  year: string | number | null;
  term: string | number | null;
  view: "termly" | "annual";
  base: { label: string; template_id: number | null; version: number | null } | null;
  issues: ValidationIssue[];
  blockers: boolean;
  compute_errors: { draft: string | null; live: string | null };
  totals: {
    learners: number;
    changed: number;
    positions_changed: number;
    grades_changed: number;
    missing_marks: number;
    class_overall: { draft: number | null; live: number | null; delta: number | null };
  };
  learners: DryRunLearnerRow[];
  averages: DryRunAverage[];
  moved_averages: DryRunAverage[];
}

export interface DryRunBody {
  class_group_id?: number | null;
  term?: number | null;
  view?: "termly" | "annual";
  definition?: TemplateDefinition;
}

/** Report cycle row of the current term (GET /report-cycles), only the fields used here. */
export interface CycleClass {
  class_group_id: number;
  name: string;
  grade_name: string | null;
  program_name: string | null;
  students: number;
  counts: { draft: number; reviewed: number; approved: number; published: number; not_started: number };
  cycle: unknown | null;
}
