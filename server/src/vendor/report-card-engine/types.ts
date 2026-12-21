// DO NOT EDIT - synced from shared/report-card-engine/src/types.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:d4a13ccb5d219c29a12abcf08f091b15f220152efdb2473cc62e53a8721fea51
/**
 * Report card template definition, cohort input and ResultSet types.
 *
 * A TemplateDefinition says three things: what is assessed (structure), how
 * numbers are worked out (calculation) and how the card looks (layout).
 * engine.compute(definition, cohort, view) turns it into a ResultSet; blocks
 * only read metric keys from the ResultSet and never compute.
 */

import type { FormatStyle } from "./format";

// ─── structure ──────────────────────────────────────────────────────────────

/** A part of the term mark (CW, HW, MD, EOT / FA, CA, IA / custom). */
export interface Component {
  /** ^[A-Z][A-Z0-9]{0,7}$, unique in the template. */
  code: string;
  label: string;
  /** weighted_mean: share of 100. sum_scaled: ignored (marks are out of the module weight). */
  weight: number;
  /** Stored mark categories this part reads (mean of those present). Defaults to [code]. */
  reads: string[];
}

export interface SubjectGroup {
  key: string;
  label: string;
  /** False = shown on the card but left out of the overall average. */
  counts_in_average: boolean;
}

export interface CommentsConfig {
  per_subject: boolean;
  per_term: boolean;
  class_teacher: boolean;
  head_teacher: boolean;
  /** Maximum characters of a subject comment (default 220). */
  max_chars?: number;
}

export type CustomFieldType = "text" | "number" | "select" | "date" | "boolean";
export type CustomFieldLevel = "learner" | "class";
export type CustomFieldPeriod = "term" | "year";
export type EnteredBy = "class_teacher" | "subject_teacher" | "head_teacher" | "admin";

/** A school-defined field printed by the custom_fields block (plan 11.1). */
export interface CustomField {
  /** ^[a-z][a-z0-9_]{1,30}$ */
  key: string;
  /** Printed on the card, at most 40 characters. */
  label: string;
  type: CustomFieldType;
  level: CustomFieldLevel;
  period: CustomFieldPeriod;
  required: boolean;
  enteredBy: EnteredBy;
  max?: number;
  min?: number;
  step?: number;
  /** select: 2-20 options. */
  options?: string[];
  /** text: maximum characters. */
  maxChars?: number;
  /** Shown as the field's info icon. */
  help?: string;
}

export interface Structure {
  components: Component[];
  subject_groups: SubjectGroup[];
  comments: CommentsConfig;
  /** School-defined fields (max 12). */
  fields?: CustomField[];
  /** Conduct (behaviour) mark maximum, default 40 (RTB/CAMIS). */
  conduct_max?: number;
}

// ─── calculation ────────────────────────────────────────────────────────────

export type TermTotalOp = "weighted_mean" | "sum_scaled";
export type AnnualOp = "sum_of_terms" | "mean_of_terms" | "weighted_terms";

export interface TermTotalConfig {
  op: TermTotalOp;
  /** weighted_mean: the scale the total is shown out of (default 100). */
  scale_to?: number;
  /** sum_scaled: module weight used when a subject has none (default 100). */
  default_weight?: number;
}

export interface AnnualConfig {
  op: AnnualOp;
  /** weighted_terms: term number -> weight (rescaled over the terms present). */
  term_weights?: Record<string, number>;
  /** mean_of_terms / weighted_terms: scale of the annual total (default 100). */
  scale_to?: number;
}

export interface GradeBandDef {
  letter: string;
  /** Lowest % (inclusive) that earns this letter. */
  min: number;
  remark?: string;
}

export type GradeType = "band" | "competence";

export interface GradeConfig {
  type: GradeType;
  /** Letter bands. Competence templates keep them for the overall letter. */
  bands: GradeBandDef[];
  band_set?: string;
  /** A subject at or above this passes (default 50). */
  pass_mark?: number;
  /** Pass line per subject group (competence; also reported on band templates when set). */
  thresholds?: Record<string, number>;
  default_threshold?: number;
}

export interface OverallConfig {
  /**
   * equal: plain mean of subject %; by_max: sum of totals over sum of maxima;
   * by_weight: mean of subject % weighted by each subject's weight (1 when it has none).
   */
  weighting: "equal" | "by_max" | "by_weight";
}

export interface RankConfig {
  enabled: boolean;
  /** Also rank learners within each subject. */
  per_subject?: boolean;
}

export type DecisionMode = "none" | "manual" | "rule";
export type DecisionRule = "all_passed" | "average_at_least";

export interface DecisionConfig {
  mode: DecisionMode;
  /** annual: only on the year card; term: on every card. */
  on: "annual" | "term";
  options: string[];
  rule?: DecisionRule;
  threshold?: number;
}

export interface Calculation {
  term_total: TermTotalConfig;
  annual: AnnualConfig;
  grade: GradeConfig;
  overall: OverallConfig;
  rank: RankConfig;
  decision: DecisionConfig;
  /**
   * "tm_legacy" reproduces the pre-engine Task Mentor arithmetic exactly
   * (per-part 2-decimal rounding, toFixed totals). Set only by the server
   * adapter for schools still on the old scheme; never by the Studio.
   */
  compat?: "tm_legacy";
}

// ─── layout ─────────────────────────────────────────────────────────────────

export type PageSize = "A4" | "Letter";
export type PageStyle = "classic" | "modern" | "compact";

export interface PageConfig {
  size: PageSize;
  orientation: "portrait" | "landscape";
  font: "serif" | "sans";
  style?: PageStyle;
  /** Legacy accent from the guided step; the theme accent wins when set. */
  accent?: string;
}

export interface TableConfig {
  /** Columns before the terms: "weight", "code". */
  leading: string[];
  /** Columns per term: metric keys or "comp:<CODE>". */
  period: string[];
  /** On the year card, the columns per term (absent = same as period). */
  period_annual?: string[];
  /** Columns of the year block. */
  annual: string[];
  /** Columns after the terms: "comment", "teacher". */
  trailing: string[];
  /** Rows under the table: overall, totals, position, conduct, term_comment. */
  summary: string[];
  group_bands: boolean;
  /**
   * On a term card, put the result columns (%, grade) in their own heading group
   * ("Term") beside the marks group ("TERM 2"), as on the official TVET card.
   */
  result_group?: boolean;
  not_enrolled: "collapse" | "blank";
  /** Metric key (or "comp") -> format style. */
  formats: Record<string, FormatStyle>;
}

export type BlockType =
  | "header"
  | "title"
  | "identity"
  | "qualification"
  | "results_table"
  | "comments"
  | "decision"
  | "deliberation"
  | "grading_scale"
  | "key"
  | "signatures"
  | "verification"
  | "footer_contacts"
  | "attendance"
  | "attributes"
  | "next_term"
  | "custom_fields";

export type HeaderVariant = "crest_contacts_accreditation" | "government" | "centered" | "official_table";
export type SignatureRole = "class_teacher" | "principal" | "head_teacher" | "headmaster" | "parent";
export type IdentityField = "name" | "class" | "registration" | "year" | "term" | "program";

/**
 * A block on the card. Known settings are typed; renderers ignore the rest.
 * Kept as one flexible interface (not a union) so editors can switch a
 * block's settings without casts.
 */
export interface Block {
  id: string;
  type: BlockType;
  hidden?: boolean;
  // header
  variant?: HeaderVariant;
  accreditation?: boolean;
  show_tagline?: boolean;
  // title
  termly?: string;
  annual?: string;
  // identity
  fields?: string[];
  field_labels?: Record<string, string>;
  // decision
  style?: "checkboxes" | "statement" | "list" | "two_column";
  // grading_scale / signatures
  signatures?: string[];
  // comments
  who?: string[];
  // verification
  size?: "sm" | "md" | "lg";
  align?: "left" | "center" | "right";
  text?: string;
  show_link?: boolean;
}

export interface TemplateDefinition {
  /** Preset key the template started from (informational). */
  key?: string;
  name?: string;
  /** Prototype sample class the preset previews with. */
  dataset?: string;
  structure: Structure;
  calculation: Calculation;
  layout: {
    page: PageConfig;
    table: TableConfig;
    labels: Record<string, string>;
    blocks: Block[];
    /** This card's brand overrides (over the school brand). */
    theme?: Partial<Theme>;
  };
}

// ─── theme ──────────────────────────────────────────────────────────────────

export type FontKey = "times" | "georgia" | "source_serif" | "inter" | "nunito" | "grotesk";
export type RuleStyle = "solid" | "double" | "dashed" | "dotted";
export type BoxLineStyle = "solid" | "dashed" | "dotted";

/**
 * The look of a card. Image values are asset references ("asset:<id>") in
 * production, or data URLs in the prototype / local previews.
 */
export interface Theme {
  accent: string;
  ink: string;
  rule: string;
  head_band: string;
  group_band: string;
  stripe: string;
  body_font: FontKey | "";
  heading_font: FontKey | "";
  base_size: number;
  title_size: number;
  title_align: "left" | "center" | "right";
  title_case: "none" | "uppercase" | "capitalize";
  borders: "full" | "h" | "none";
  striped: boolean;
  margin: number;
  watermark: string;
  watermark_opacity: number;
  logo: string | null;
  logo_height: number;
  /** The logo is never wider than this (px on the card). */
  logo_max_width: number;
  accreditation_logo: string | null;
  signatures: Record<string, string>;
  stamp: string | null;
  title_rule_w: number;
  title_rule_style: RuleStyle;
  title_rule_color: string;
  /** -1 = automatic (depends on the header variant). */
  header_rule_w: number;
  header_rule_style: RuleStyle;
  header_rule_color: string;
  table_w: number;
  table_style: BoxLineStyle;
  box_w: number;
  box_style: BoxLineStyle;
  box_radius: number;
  block_gap: number;
}

// ─── cohort input ───────────────────────────────────────────────────────────

export type StudentId = number | string;

export interface CohortSubject {
  /** Key of the subject in marks (any unique string, e.g. the MIS id). */
  code: string;
  name: string;
  /** Subject group key (structure.subject_groups[].key). */
  group: string;
  teacher?: string | null;
  /** Module weight (sum_scaled), or the subject's weight in the overall average (by_weight). */
  weight?: number | null;
}

/** term -> subject code -> stored category -> % (0-100). */
export type StoredMarks = Record<number, Record<string, Record<string, number | null | undefined>>>;

export interface CohortStudent {
  id: StudentId;
  name?: string;
  preferred_name?: string | null;
  registration?: string | null;
  /** Terms the learner was enrolled in (default: every term). */
  enrolled?: number[];
  marks?: StoredMarks;
  /** term -> conduct mark. */
  behaviour?: Record<number, number | null | undefined>;
  /** Manual decision (class teacher proposal / reviewer approval). */
  decision?: string | null;
  /** subject code -> comment text (may contain tokens). */
  comments?: Record<string, string>;
  term_comments?: Record<number, string>;
  /** Custom field key -> value. */
  fields?: Record<string, unknown>;
  /**
   * Left out of class averages and positions (e.g. marks still missing when
   * the school counts complete cards only). The learner's own results are
   * still computed; they get no position.
   */
  unranked?: boolean;
}

export interface CohortData {
  key?: string;
  class_name?: string;
  year?: string;
  program?: string;
  class_teacher?: string;
  qualification?: { title?: string; trade?: string; rqf?: string; sector?: string };
  /** Every term of the year, in order. */
  terms: number[];
  subjects: CohortSubject[];
  students: CohortStudent[];
  comment_bank?: Record<string, string>;
}

export type CardView = { kind: "termly"; term: number } | { kind: "annual" };
export type CardKind = "termly" | "annual";
export type PeriodKey = number | "annual";

// ─── result set ─────────────────────────────────────────────────────────────

export interface PartResult {
  /** The component's % (0-100). */
  pct: number;
  /** Marks earned out of `max`. */
  mark: number;
  max: number;
}

export interface GradeResult {
  /** What the card prints in the grade column (letter, or C / NYC). */
  label: string;
  /** Passed (band) or competent (competence). */
  ok: boolean;
  remark: string;
  explain: string;
  /** Letter from the bands (also on competence templates when bands exist). */
  letter?: string;
  /** % >= pass_mark. */
  passed?: boolean;
  /** % >= the group's pass line, when thresholds are configured. */
  competent?: boolean;
  threshold?: number;
}

export interface TermResult {
  total: number;
  max: number;
  /** total / max x 100. */
  pct: number;
  /**
   * The subject's headline %: what grades, class averages and subject ranks
   * read. Equals pct, except tm_legacy TVET where it is the equal-weight mean
   * of the component percentages (the historic module mark).
   */
  score_pct: number;
  parts: Record<string, PartResult>;
  /** Marks earned before scaling, and the weight they are out of. */
  points: number;
  weight_covered: number;
  explain: string;
  grade?: GradeResult | null;
}

export interface OkTermCell extends TermResult {
  status: "ok";
}
export interface EmptyCell {
  status: "not_assessed" | "not_enrolled";
}
export type TermCell = OkTermCell | EmptyCell;

export interface AnnualResult {
  total: number;
  max: number;
  pct: number;
  score_pct: number;
  explain: string;
  /** Terms that contributed. */
  terms: number[];
  grade?: GradeResult | null;
}
export interface OkAnnualCell extends AnnualResult {
  status: "ok";
}
export type AnnualCell = OkAnnualCell | { status: "not_assessed" };

export interface PeriodSummary {
  total: number;
  max: number;
  pct: number;
  /** Subjects counted. */
  n: number;
  explain: string;
  /** Overall letter from the bands. */
  band: { letter: string; remark: string } | null;
  /** Component code -> sum of part marks over the counted subjects (null when none). */
  parts: Record<string, number | null>;
}

export interface DecisionResult {
  value: string | null;
  explain: string;
}

export interface StudentResult {
  st: CohortStudent;
  /** subject code -> term -> cell (only the view's periods). */
  cells: Record<string, Record<number, TermCell>>;
  /** subject code -> annual cell (annual view only). */
  annualCells: Record<string, AnnualCell>;
  summary: Partial<Record<PeriodKey, PeriodSummary | null>>;
  behaviour: Partial<Record<PeriodKey, number | null>>;
  decision: DecisionResult | null;
}

export interface RankResult {
  /** String(student id) -> place (1, 1, 3). */
  ranks: Record<string, number>;
  /** Learners ranked. */
  of: number;
  explain: string;
}

export interface ValueExplained {
  value: number;
  n: number;
  explain: string;
}

export interface ResultSet {
  def: TemplateDefinition;
  data: CohortData;
  view: CardView;
  /** Terms on this card. */
  periods: number[];
  annual: boolean;
  students: StudentResult[];
  /** subject code -> period -> class average (%). */
  classAvg: Record<string, Partial<Record<PeriodKey, ValueExplained | null>>>;
  /** period -> mean of the learners' overall %. */
  classOverall: Partial<Record<PeriodKey, ValueExplained | null>>;
  /** period -> positions on the overall % (empty when ranking is off). */
  positions: Partial<Record<PeriodKey, RankResult>>;
  /** subject code -> period -> positions in that subject (rank.per_subject). */
  subjectPositions: Record<string, Partial<Record<PeriodKey, RankResult | null>>>;
}

// ─── validation / suggestions ───────────────────────────────────────────────

export type Severity = "blocker" | "warning";

export type FixId =
  | "balance_weights"
  | "turn_ranking_on"
  | "add_verification"
  | "sort_bands"
  | "remove_column"
  | "use_landscape"
  | "totals_only"
  | "use_dark_text"
  | "darken_accent"
  | "reset_head_band"
  | "reset_theme_field"
  | "add_block"
  | "collapse_not_enrolled";

/** A one-click fix the client (or server) applies with applyFix(). */
export interface Fix {
  id: FixId;
  label: string;
  params?: Record<string, string>;
}

export interface ValidationIssue {
  /** Dot/bracket path into the definition, e.g. "structure.components[2].code". */
  path: string;
  /** Rule code, e.g. "V1_WEIGHTS_SUM". */
  code: string;
  message: string;
  severity: Severity;
  fix?: Fix;
}

export type SuggestionLevel = "bad" | "warn" | "info";

export interface Suggestion {
  id: string;
  level: SuggestionLevel;
  text: string;
  detail: string;
  fix?: Fix;
}

// ─── requirements (plan 11.1) ───────────────────────────────────────────────

export type RequirementKind =
  | "marks"
  | "conduct"
  | "subject_comment"
  | "term_comment"
  | "class_teacher_comment"
  | "head_teacher_comment"
  | "decision"
  | "attendance"
  | "attributes"
  | "next_term"
  | "signature"
  | "stamp"
  | "logo"
  | "school_details"
  | "module_weight"
  | "registration"
  | "preferred_name"
  | "custom_field";

export type RequirementLevel =
  | "learner_subject_component"
  | "learner_subject"
  | "learner_term"
  | "learner"
  | "learner_attribute"
  | "class_term"
  | "class_year"
  | "learner_year"
  | "subject"
  | "school"
  | "school_term";

export type RequirementSource = "marks" | "workbench" | "brand" | "mis" | "tendo" | "cycle";

export interface RequirementValidation {
  type: "number" | "text" | "select" | "date" | "boolean" | "asset" | "marks";
  min?: number;
  max?: number;
  step?: number;
  minChars?: number;
  maxChars?: number;
  options?: string[];
}

export interface Requirement {
  /** Stable key, e.g. "marks:CW", "conduct", "subject_comment", "field:clubs". */
  key: string;
  kind: RequirementKind;
  label: string;
  level: RequirementLevel;
  entered_by: EnteredBy | "reviewer" | "sync";
  source: RequirementSource;
  /** Required items block submit / approve (V23); optional ones never do. */
  required: boolean;
  /**
   * Where the value lives: an existing column ("column:behaviour_mark"), a
   * report_card_inputs key pattern ("input:conduct:t{term}"), the subject
   * comments table ("table:report_card_subject_comments"), or elsewhere.
   */
  storage: string;
  validation: RequirementValidation;
  help: string;
  /** Extra data: component reads, signature role, custom field key. */
  meta?: Record<string, unknown>;
}
