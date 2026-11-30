import { Table, Column, Model, DataType, ForeignKey, BelongsTo, HasMany } from "sequelize-typescript";
import type { TemplateDefinition, Theme } from "../vendor/report-card-engine";

/**
 * Report Card Studio tables (migration 20261201100000-report-card-studio, plan §5 and §11.4).
 * Every table lives in the tenant database; ids are tenant-local.
 *
 *  ReportCardTemplate          a card design: the autosaved draft + a pointer to its live version
 *  ReportCardTemplateVersion   an immutable published definition (what snapshots point at)
 *  ReportCardTemplateBinding   which template a tenant / programme / grade / class group uses
 *  ReportCardBrand             the school brand kit (one row, id 1)
 *  ReportCardAsset             logos, signatures, stamp (stored on the file server)
 *  ReportCardSubjectComment    a subject teacher's comment on one card
 *  ReportCardInput             other entered values (conduct, term comments, decision proposal, custom fields)
 *  ReportCardInputOverride     an approver's waiver of one missing required item
 *  ReportCycleResponsibility   who enters what for a cycle (feeds reminders, which run without a user token)
 *  ReportCardTemplateAudit     audit trail of every Studio and data-entry write
 *  ReportCardNotification      in-app notifications for the bell, grouped per class per person per day
 *  ReportCardLibraryItem       shared starting cards (migration 20261202100000; only the PRIMARY
 *                              school's table is read and written, see services/reportCardTemplates/library.ts)
 */

export type TemplateStatus = "draft" | "active" | "archived";
export type BindingScope = "tenant" | "program" | "grade" | "class_group";
export type BindingCardKind = "termly" | "annual" | "any";
export type AssetKind = "logo" | "accreditation_logo" | "signature" | "stamp" | "reference";
export type InputSource = "teacher" | "ai_draft" | "import" | "sync";

@Table({
  tableName: "report_card_templates",
  timestamps: true,
  paranoid: true,
  createdAt: "created_at",
  updatedAt: "updated_at",
  deletedAt: "deleted_at",
  underscored: true,
  modelName: "ReportCardTemplate",
  indexes: [
    { name: "idx_rct_name", fields: ["name", "deleted_at"] },
    { name: "idx_rct_status", fields: ["status"] },
  ],
})
export class ReportCardTemplate extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.STRING(120), allowNull: false }) name!: string;
  @Column({ type: DataType.STRING(32), allowNull: true }) preset_of!: string | null;
  @Column({ type: DataType.ENUM("draft", "active", "archived"), allowNull: false, defaultValue: "draft" }) status!: TemplateStatus;
  @Column({ type: DataType.INTEGER, allowNull: true }) current_version_id!: number | null;
  @Column({ type: DataType.JSON, allowNull: true }) draft_definition!: TemplateDefinition | null;
  @Column({ type: DataType.CHAR(32), allowNull: true }) draft_etag!: string | null;
  @Column({ type: DataType.INTEGER, allowNull: true }) draft_updated_by!: number | null;
  @Column({ type: DataType.DATE, allowNull: true }) draft_updated_at!: Date | null;
  @Column({ type: DataType.INTEGER, allowNull: false }) created_by!: number;
  declare created_at: Date;
  declare updated_at: Date;
  declare deleted_at: Date | null;

  @HasMany(() => ReportCardTemplateVersion, { foreignKey: "template_id", constraints: false })
  versions?: ReportCardTemplateVersion[];
}

@Table({
  tableName: "report_card_template_versions",
  timestamps: false,
  underscored: true,
  modelName: "ReportCardTemplateVersion",
  indexes: [{ name: "uq_rctv", unique: true, fields: ["template_id", "version"] }],
})
export class ReportCardTemplateVersion extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @ForeignKey(() => ReportCardTemplate)
  @Column({ type: DataType.INTEGER, allowNull: false }) template_id!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) version!: number;
  @Column({ type: DataType.JSON, allowNull: false }) definition!: TemplateDefinition;
  @Column({ type: DataType.CHAR(64), allowNull: false }) definition_sha256!: string;
  @Column({ type: DataType.STRING(16), allowNull: false }) engine_version!: string;
  @Column({ type: DataType.STRING(240), allowNull: true }) note!: string | null;
  @Column({ type: DataType.INTEGER, allowNull: false }) published_by!: number;
  @Column({ type: DataType.DATE, allowNull: false }) published_at!: Date;

  @BelongsTo(() => ReportCardTemplate, { foreignKey: "template_id", constraints: false })
  template?: ReportCardTemplate;
}

@Table({
  tableName: "report_card_template_bindings",
  timestamps: true,
  createdAt: "created_at",
  updatedAt: false,
  underscored: true,
  modelName: "ReportCardTemplateBinding",
  indexes: [
    { name: "uq_binding", unique: true, fields: ["scope", "scope_id", "card_kind"] },
    { name: "idx_binding_template", fields: ["template_id"] },
  ],
})
export class ReportCardTemplateBinding extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) template_id!: number;
  @Column({ type: DataType.ENUM("tenant", "program", "grade", "class_group"), allowNull: false }) scope!: BindingScope;
  /** MIS id of the programme / grade / class group; 0 for the tenant scope. */
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 }) scope_id!: number;
  @Column({ type: DataType.ENUM("termly", "annual", "any"), allowNull: false, defaultValue: "any" }) card_kind!: BindingCardKind;
  @Column({ type: DataType.INTEGER, allowNull: true }) created_by!: number | null;
  declare created_at: Date;
}

@Table({ tableName: "report_card_brand", timestamps: false, underscored: true, modelName: "ReportCardBrand" })
export class ReportCardBrand extends Model {
  @Column({ type: DataType.TINYINT, primaryKey: true, defaultValue: 1 }) id!: number;
  @Column({ type: DataType.JSON, allowNull: false }) theme!: Partial<Theme>;
  @Column({ type: DataType.CHAR(32), allowNull: true }) etag!: string | null;
  @Column({ type: DataType.INTEGER, allowNull: true }) updated_by!: number | null;
  @Column({ type: DataType.DATE, allowNull: true }) updated_at!: Date | null;
}

@Table({
  tableName: "report_card_assets",
  timestamps: true,
  createdAt: "created_at",
  updatedAt: false,
  paranoid: true,
  deletedAt: "deleted_at",
  underscored: true,
  modelName: "ReportCardAsset",
  indexes: [{ name: "idx_rca_sha", fields: ["sha256"] }],
})
export class ReportCardAsset extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.ENUM("logo", "accreditation_logo", "signature", "stamp", "reference"), allowNull: false }) kind!: AssetKind;
  /** Signature role; for kind "reference" the template it belongs to ("template:<id>"). */
  @Column({ type: DataType.STRING(32), allowNull: true }) role!: string | null;
  /** The uploaded file name (reference examples). */
  @Column({ type: DataType.STRING(160), allowNull: true }) name!: string | null;
  @Column({ type: DataType.STRING(255), allowNull: false }) file_key!: string;
  @Column({ type: DataType.STRING(40), allowNull: false }) mime!: string;
  @Column({ type: DataType.INTEGER, allowNull: true }) width!: number | null;
  @Column({ type: DataType.INTEGER, allowNull: true }) height!: number | null;
  @Column({ type: DataType.INTEGER, allowNull: true }) bytes!: number | null;
  @Column({ type: DataType.CHAR(64), allowNull: false }) sha256!: string;
  @Column({ type: DataType.INTEGER, allowNull: false }) created_by!: number;
  declare created_at: Date;
  declare deleted_at: Date | null;
}

@Table({
  tableName: "report_card_subject_comments",
  timestamps: true,
  createdAt: false,
  updatedAt: "updated_at",
  underscored: true,
  modelName: "ReportCardSubjectComment",
  indexes: [{ name: "uq_rcsc", unique: true, fields: ["report_card_id", "subject_id"] }],
})
export class ReportCardSubjectComment extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) report_card_id!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) subject_id!: number;
  @Column({ type: DataType.TEXT, allowNull: false }) comment!: string;
  @Column({ type: DataType.ENUM("teacher", "ai_draft"), allowNull: false, defaultValue: "teacher" }) source!: "teacher" | "ai_draft";
  @Column({ type: DataType.INTEGER, allowNull: false }) author_id!: number;
  @Column({ type: DataType.INTEGER, allowNull: true }) approved_by!: number | null;
  @Column({ type: DataType.DATE, allowNull: true }) approved_at!: Date | null;
  declare updated_at: Date;
}

@Table({
  tableName: "report_card_inputs",
  timestamps: true,
  createdAt: false,
  updatedAt: "updated_at",
  underscored: true,
  modelName: "ReportCardInput",
  indexes: [{ name: "uq_rci", unique: true, fields: ["report_card_id", "input_key", "subject_id"] }],
})
export class ReportCardInput extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) report_card_id!: number;
  /** e.g. conduct:t2, term_comment:t3, decision, field:clubs. */
  @Column({ type: DataType.STRING(48), allowNull: false }) input_key!: string;
  /** 0 = a card-level value. */
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 }) subject_id!: number;
  @Column({ type: DataType.JSON, allowNull: false }) value!: unknown;
  @Column({ type: DataType.ENUM("teacher", "ai_draft", "import", "sync"), allowNull: false, defaultValue: "teacher" }) source!: InputSource;
  @Column({ type: DataType.INTEGER, allowNull: false }) entered_by!: number;
  @Column({ type: DataType.INTEGER, allowNull: true }) approved_by!: number | null;
  declare updated_at: Date;
}

@Table({
  tableName: "report_card_input_overrides",
  timestamps: true,
  createdAt: "created_at",
  updatedAt: false,
  underscored: true,
  modelName: "ReportCardInputOverride",
  indexes: [{ name: "uq_rcio", unique: true, fields: ["report_card_id", "requirement_key"] }],
})
export class ReportCardInputOverride extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) report_card_id!: number;
  /** A requirement key, with ":<subject id>" for per-subject items (e.g. subject_comment:12). */
  @Column({ type: DataType.STRING(64), allowNull: false }) requirement_key!: string;
  @Column({ type: DataType.STRING(240), allowNull: false }) reason!: string;
  @Column({ type: DataType.INTEGER, allowNull: false }) created_by!: number;
  declare created_at: Date;
}

@Table({
  tableName: "report_cycle_responsibilities",
  timestamps: true,
  createdAt: false,
  updatedAt: "updated_at",
  underscored: true,
  modelName: "ReportCycleResponsibility",
  indexes: [{ name: "uq_rcr", unique: true, fields: ["cycle_id", "user_id", "role", "subject_id"] }],
})
export class ReportCycleResponsibility extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) cycle_id!: number;
  /** Local users.id. */
  @Column({ type: DataType.INTEGER, allowNull: false }) user_id!: number;
  /** class_teacher | subject_teacher | head_teacher | admin | reviewer */
  @Column({ type: DataType.STRING(24), allowNull: false }) role!: string;
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 }) subject_id!: number;
  declare updated_at: Date;
}

@Table({
  tableName: "report_card_template_audit",
  timestamps: true,
  createdAt: "created_at",
  updatedAt: false,
  underscored: true,
  modelName: "ReportCardTemplateAudit",
  indexes: [
    { name: "idx_rcta_template", fields: ["template_id", "created_at"] },
    { name: "idx_rcta_entity", fields: ["entity", "entity_id"] },
  ],
})
export class ReportCardTemplateAudit extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.INTEGER, allowNull: true }) actor_id!: number | null;
  @Column({ type: DataType.STRING(160), allowNull: true }) actor_name!: string | null;
  /** template | version | binding | brand | asset | input | override | flag */
  @Column({ type: DataType.STRING(32), allowNull: false }) entity!: string;
  @Column({ type: DataType.INTEGER, allowNull: true }) entity_id!: number | null;
  @Column({ type: DataType.INTEGER, allowNull: true }) template_id!: number | null;
  @Column({ type: DataType.INTEGER, allowNull: true }) version!: number | null;
  @Column({ type: DataType.STRING(40), allowNull: false }) action!: string;
  @Column({ type: DataType.STRING(500), allowNull: false }) summary!: string;
  @Column({ type: DataType.JSON, allowNull: true }) details!: unknown;
  declare created_at: Date;
}

@Table({
  tableName: "report_card_notifications",
  timestamps: true,
  createdAt: "created_at",
  updatedAt: "updated_at",
  underscored: true,
  modelName: "ReportCardNotification",
  indexes: [
    { name: "uq_rcn_group", unique: true, fields: ["user_id", "group_key"] },
    { name: "idx_rcn_user", fields: ["user_id", "read_at", "created_at"] },
  ],
})
export class ReportCardNotification extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  /** Local users.id. */
  @Column({ type: DataType.INTEGER, allowNull: false }) user_id!: number;
  @Column({ type: DataType.STRING(48), allowNull: false }) kind!: string;
  /** One row per group: `${kind}:${scope}:${yyyy-mm-dd}` folds a day's events into one notification. */
  @Column({ type: DataType.STRING(160), allowNull: false }) group_key!: string;
  @Column({ type: DataType.STRING(12), allowNull: false, defaultValue: "info" }) severity!: "info" | "warning" | "critical";
  @Column({ type: DataType.STRING(200), allowNull: false }) title!: string;
  @Column({ type: DataType.STRING(500), allowNull: false }) message!: string;
  @Column({ type: DataType.STRING(300), allowNull: true }) link!: string | null;
  @Column({ type: DataType.JSON, allowNull: true }) data!: Record<string, unknown> | null;
  /** Quiet hours: not shown before this instant. */
  @Column({ type: DataType.DATE, allowNull: true }) deliver_after!: Date | null;
  @Column({ type: DataType.DATE, allowNull: true }) read_at!: Date | null;
  declare created_at: Date;
  declare updated_at: Date;
}

@Table({
  tableName: "report_card_library",
  timestamps: true,
  paranoid: true,
  createdAt: "created_at",
  updatedAt: "updated_at",
  deletedAt: "deleted_at",
  underscored: true,
  modelName: "ReportCardLibraryItem",
  indexes: [
    { name: "idx_rcl_live", fields: ["deleted_at", "updated_at"] },
    { name: "idx_rcl_source", fields: ["source_tenant_id", "source_template_id"] },
  ],
})
export class ReportCardLibraryItem extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true }) id!: number;
  @Column({ type: DataType.STRING(120), allowNull: false }) name!: string;
  @Column({ type: DataType.STRING(300), allowNull: true }) description!: string | null;
  @Column({ type: DataType.JSON, allowNull: true }) tags!: string[] | null;
  @Column({ type: DataType.STRING(32), allowNull: true }) preset_of!: string | null;
  @Column({ type: DataType.ENUM("portrait", "landscape"), allowNull: false, defaultValue: "portrait" }) orientation!: "portrait" | "landscape";
  /** The published definition with every tenant-local asset reference removed. */
  @Column({ type: DataType.JSON, allowNull: false }) definition!: TemplateDefinition;
  @Column({ type: DataType.CHAR(64), allowNull: false }) definition_sha256!: string;
  @Column({ type: DataType.INTEGER, allowNull: true }) source_template_id!: number | null;
  @Column({ type: DataType.INTEGER, allowNull: true }) source_tenant_id!: number | null;
  @Column({ type: DataType.STRING(160), allowNull: true }) source_school!: string | null;
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 1 }) version!: number;
  @Column({ type: DataType.INTEGER, allowNull: false }) created_by!: number;
  declare created_at: Date;
  declare updated_at: Date;
  declare deleted_at: Date | null;
}

export const REPORT_CARD_STUDIO_MODELS = [
  ReportCardTemplate,
  ReportCardTemplateVersion,
  ReportCardTemplateBinding,
  ReportCardBrand,
  ReportCardAsset,
  ReportCardSubjectComment,
  ReportCardInput,
  ReportCardInputOverride,
  ReportCycleResponsibility,
  ReportCardTemplateAudit,
  ReportCardNotification,
  ReportCardLibraryItem,
];
