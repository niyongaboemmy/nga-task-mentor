import fs from "fs";
import path from "path";
import { sequelize } from "../../config/database";
import { AppSetting } from "../../models/AiSettings.model";
import {
  ReportCardAsset,
  ReportCardBrand,
  ReportCardTemplate,
  ReportCardTemplateAudit,
  ReportCardTemplateBinding,
  ReportCardTemplateVersion,
} from "../../models/ReportCardTemplate.models";
import { ENGINE_VERSION, ensureVerification, type TemplateDefinition, type Theme } from "../../vendor/report-card-engine";
import fileServer from "../../utils/fileServer";
import { gradingOf } from "../reportCardBuilders";
import { schemeToDefinition } from "../reportCardEngineAdapter";
import { getBranding, getGradingBands, getReportCardScheme } from "../tenantSettings";
import { diffAreas } from "./audit";
import { definitionSha, newEtag, sha256, validateDefinition } from "./definition";
import { invalidateResolution } from "./resolve";
import { invalidateBrand } from "./brand";

/**
 * Phase 2 conversion (plan §5 "Conversion migration"): the tenant's
 * report_card.scheme + grading bands become template "School card" v1
 * (calculation.compat = "tm_legacy", so it computes exactly like today),
 * bound at tenant scope for any card kind, plus the brand row. The primary
 * tenant's built-in NGA logo becomes an uploaded logo asset.
 *
 * Idempotent: the result is recorded in app_settings `studio.converted`; a
 * second run changes nothing and reports how the current scheme differs
 * from v1 (a school that edited the old settings since). Dry run computes
 * everything, writes nothing, and returns the plan.
 */

export const CONVERTED_KEY = "studio.converted";
export const SCHOOL_CARD_NAME = "School card";
const NGA_LOGO = path.resolve(__dirname, "../../../assets/branding/nga-logo-horizontal.png");

export interface ConversionReport {
  tenant: number | null;
  dry_run: boolean;
  status: "converted" | "already_converted" | "would_convert" | "draft_only" | "failed";
  template_id: number | null;
  version_id: number | null;
  binding: "created" | "exists" | "skipped" | "would_create";
  brand: "created" | "exists" | "would_create";
  logo: "uploaded" | "exists" | "none" | "would_upload" | "failed";
  summary: string[];
  /** Areas where today's scheme differs from the stored v1 (second runs). */
  drift: string[];
  blockers: Array<{ path: string; code: string; message: string }>;
}

function describe(def: TemplateDefinition): string[] {
  const c = def.calculation;
  return [
    `components: ${def.structure.components.map((x) => `${x.code} ${x.weight}% (reads ${x.reads.join("/")})`).join(", ")}`,
    `subject groups: ${def.structure.subject_groups.map((g) => g.label).join(", ") || "none"}`,
    `term total: ${c.term_total.op}${c.term_total.default_weight ? ` (default module weight ${c.term_total.default_weight})` : ""}; year: ${c.annual.op}`,
    `grades: ${c.grade.type}, bands ${c.grade.bands.map((b) => `${b.letter}>=${b.min}`).join(" ")}${c.grade.pass_mark != null ? `, pass ${c.grade.pass_mark}` : ""}`,
    `thresholds: ${Object.entries(c.grade.thresholds ?? {}).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`,
    `ranking: ${c.rank.enabled ? "on" : "off"}; decision: ${c.decision.mode}`,
    `columns: ${["leading", "period", "annual", "trailing", "summary"].map((l) => `${l}=[${((def.layout.table as any)[l] ?? []).join(",")}]`).join(" ")}`,
    `blocks: ${def.layout.blocks.filter((b) => !b.hidden).map((b) => b.type).join(", ")}`,
    `compat: ${c.compat ?? "none"}`,
  ];
}

async function readConverted(): Promise<{ template_id: number; version_id: number | null } | null> {
  const row = await AppSetting.findByPk(CONVERTED_KEY);
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

/** Build the v1 definition from today's settings (pure apart from the settings reads). */
export async function schemeDefinition(): Promise<TemplateDefinition> {
  const scheme = await getReportCardScheme();
  const bands = await getGradingBands();
  const def = schemeToDefinition(scheme, bands, { weights: gradingOf(scheme).weights, groups: "scheme" });
  def.name = SCHOOL_CARD_NAME;
  ensureVerification(def);
  return def;
}

export async function convertTenant(opts: { dryRun: boolean; tenant: number | null; actorId?: number | null }): Promise<ConversionReport> {
  const report: ConversionReport = {
    tenant: opts.tenant,
    dry_run: opts.dryRun,
    status: "would_convert",
    template_id: null,
    version_id: null,
    binding: "skipped",
    brand: "exists",
    logo: "none",
    summary: [],
    drift: [],
    blockers: [],
  };
  const def = await schemeDefinition();
  report.summary = describe(def);
  const v = validateDefinition(def);
  report.blockers = v.issues.filter((i) => i.severity === "blocker").map((i) => ({ path: i.path, code: i.code, message: i.message }));

  const done = await readConverted();
  if (done) {
    report.status = "already_converted";
    report.template_id = done.template_id;
    report.version_id = done.version_id;
    const v1 = done.version_id ? await ReportCardTemplateVersion.findByPk(done.version_id) : null;
    if (v1) report.drift = diffAreas(v1.definition, def);
    report.binding = (await ReportCardTemplateBinding.count({ where: { scope: "tenant", scope_id: 0 } })) ? "exists" : "skipped";
    report.brand = (await ReportCardBrand.count()) ? "exists" : opts.dryRun ? "would_create" : "created";
    if (!opts.dryRun && report.brand === "created") await ensureBrand(opts, report);
    return report;
  }

  const branding = await getBranding();
  const wantsLogo = branding.logo === "nga" && fs.existsSync(NGA_LOGO);
  const hasBrand = (await ReportCardBrand.count()) > 0;
  const hasTenantBinding = (await ReportCardTemplateBinding.count({ where: { scope: "tenant", scope_id: 0 } })) > 0;
  report.brand = hasBrand ? "exists" : opts.dryRun ? "would_create" : "created";
  report.logo = hasBrand ? "exists" : wantsLogo ? (opts.dryRun ? "would_upload" : "uploaded") : "none";
  report.binding = hasTenantBinding ? "exists" : opts.dryRun ? "would_create" : "created";
  if (opts.dryRun) {
    report.status = v.blockers ? "draft_only" : "would_convert";
    return report;
  }

  const actor = opts.actorId ?? 0;
  try {
    await ensureBrand(opts, report, wantsLogo && !hasBrand);
    const result = await sequelize.transaction(async (t) => {
      const existing = await ReportCardTemplate.findOne({ where: { name: SCHOOL_CARD_NAME }, transaction: t });
      const template =
        existing ??
        (await ReportCardTemplate.create(
          { name: SCHOOL_CARD_NAME, preset_of: def.key ?? null, status: "draft", draft_definition: def, draft_etag: newEtag(), draft_updated_by: actor || null, draft_updated_at: new Date(), created_by: actor } as any,
          { transaction: t },
        ));
      let versionId: number | null = null;
      if (!v.blockers) {
        const version = await ReportCardTemplateVersion.create(
          {
            template_id: template.id,
            version: ((await ReportCardTemplateVersion.max("version", { where: { template_id: template.id }, transaction: t })) as number | null ?? 0) + 1,
            definition: def,
            definition_sha256: definitionSha(def),
            engine_version: ENGINE_VERSION,
            note: "Converted from the school's report card settings",
            published_by: actor,
            published_at: new Date(),
          } as any,
          { transaction: t },
        );
        versionId = version.id;
        await template.update({ current_version_id: version.id, status: "active", draft_definition: def }, { transaction: t });
        if (!hasTenantBinding) {
          await ReportCardTemplateBinding.create({ template_id: template.id, scope: "tenant", scope_id: 0, card_kind: "any", created_by: actor || null } as any, { transaction: t });
        }
      } else {
        report.binding = "skipped";
      }
      await ReportCardTemplateAudit.create(
        {
          actor_id: actor || null,
          actor_name: "conversion",
          entity: "conversion",
          entity_id: template.id,
          template_id: template.id,
          version: versionId ? 1 : null,
          action: "convert",
          summary: `Converted the report card settings into "${SCHOOL_CARD_NAME}"${versionId ? " v1" : " (draft: fix the blockers, then publish)"}`,
          details: { summary: report.summary, blockers: report.blockers },
        } as any,
        { transaction: t },
      );
      await AppSetting.upsert({ key: CONVERTED_KEY, value: JSON.stringify({ template_id: template.id, version_id: versionId, at: new Date().toISOString() }), updated_by: actor || null, updated_at: new Date() } as any, { transaction: t });
      return { template, versionId };
    });
    report.template_id = result.template.id;
    report.version_id = result.versionId;
    report.status = result.versionId ? "converted" : "draft_only";
  } catch (e: any) {
    report.status = "failed";
    report.summary.push(`error: ${e?.message ?? e}`);
  }
  invalidateResolution();
  invalidateBrand();
  return report;
}

async function ensureBrand(opts: { actorId?: number | null }, report: ConversionReport, uploadLogo = false): Promise<void> {
  if ((await ReportCardBrand.count()) > 0) return;
  const theme: Partial<Theme> = {};
  if (uploadLogo) {
    try {
      const buf = fs.readFileSync(NGA_LOGO);
      const sha = sha256(buf);
      let asset = await ReportCardAsset.findOne({ where: { sha256: sha, kind: "logo" } });
      if (!asset) {
        const key = `report-card-assets/${sha.slice(0, 2)}/${sha}.png`;
        await fileServer.uploadFile(buf, key);
        asset = await ReportCardAsset.create({ kind: "logo", role: null, file_key: key, mime: "image/png", bytes: buf.length, sha256: sha, created_by: opts.actorId ?? 0 } as any);
      }
      theme.logo = `asset:${asset.id}`;
      report.logo = "uploaded";
    } catch (e: any) {
      report.logo = "failed";
      report.summary.push(`logo not uploaded: ${e?.message ?? e}`);
    }
  }
  await ReportCardBrand.create({ id: 1, theme, etag: newEtag(), updated_by: opts.actorId ?? null, updated_at: new Date() } as any);
  report.brand = "created";
}
