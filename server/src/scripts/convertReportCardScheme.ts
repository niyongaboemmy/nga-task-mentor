/**
 * Report Card Studio, Phase 2 conversion: each school's report card settings
 * (report_card.scheme + grading bands + branding) become template
 * "School card" v1, bound at school level, plus the brand kit row.
 *
 * Run after migrations/sql/20261201-report-card-studio.sql, from the build:
 *
 *   node dist/scripts/convertReportCardScheme.js --dry-run          (every school: print the plan)
 *   node dist/scripts/convertReportCardScheme.js                    (every school: convert)
 *   node dist/scripts/convertReportCardScheme.js --tid 2 --dry-run  (one school)
 *
 * Idempotent: a converted school is reported as already converted, with any
 * drift between today's settings and v1. Exit code 1 when any school failed.
 */
import path from "path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  const dryRun = flag("dry-run");
  const onlyTid = arg("tid") != null ? Number(arg("tid")) : null;
  if (onlyTid != null && (!Number.isInteger(onlyTid) || onlyTid <= 0)) {
    console.error("Usage: node dist/scripts/convertReportCardScheme.js [--dry-run] [--tid <n>]");
    process.exit(2);
  }
  const { sequelize } = await import("../config/database");
  const m: any = await import("../models");
  const { REPORT_CARD_STUDIO_MODELS } = await import("../models/ReportCardTemplate.models");
  // The same models the server registers (src/index.ts), so associations resolve.
  sequelize.addModels([
    m.User, m.Assignment, m.Submission, m.Quiz, m.QuizQuestion, m.QuizAttempt, m.QuizSubmission,
    m.ProctoringSession, m.ProctoringEvent, m.ProctoringSettings, m.BloomsTaxonomyLevel, m.QuestionBank,
    m.ReportCard, m.ReportCardAttribute, m.ReportCardAssessment, m.SubjectAssessmentMapping,
    m.ManualAssessment, m.ManualAssessmentScore, m.DatabaseQueryLog, m.Role, m.Permission, m.RolePermission,
    ...m.TMCODE_MODELS, ...m.PROJECT_MODELS, ...m.REPORT_CARD_WORKFLOW_MODELS, ...REPORT_CARD_STUDIO_MODELS,
  ]);
  m.setupAssociations();
  const { allTenants } = await import("../tenancy/jobs");
  const { tenantDatabaseExists } = await import("../tenancy/provision");
  const { convertTenant } = await import("../services/reportCardTemplates/conversion");

  let failed = 0;
  try {
    await allTenants("report-card-studio-convert", async (t) => {
      if (onlyTid != null && t.tid !== onlyTid) return;
      if (!t.isPrimary && !(await tenantDatabaseExists(t.tid))) {
        console.log(`[convert] tenant ${t.tid} (${t.slug}): no database, skipped`);
        return;
      }
      const r = await convertTenant({ dryRun, tenant: t.tid });
      if (r.status === "failed") failed++;
      console.log(`\n[convert] tenant ${t.tid} (${t.slug}): ${r.status}${dryRun ? " (dry run)" : ""}`);
      console.log(`  template: ${r.template_id ?? "-"}  version: ${r.version_id ?? "-"}  binding: ${r.binding}  brand: ${r.brand}  logo: ${r.logo}`);
      for (const line of r.summary) console.log(`  + ${line}`);
      for (const b of r.blockers) console.log(`  ! ${b.code} ${b.path}: ${b.message}`);
      if (r.drift.length) console.log(`  ~ settings changed since v1 in: ${r.drift.join(", ")} (edit the template in the Studio to match)`);
    });
  } finally {
    await sequelize.close();
  }
  if (dryRun) console.log("\nDry run: nothing written. Run again without --dry-run to convert.");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("[convert] failed:", e?.message ?? e);
  process.exit(1);
});
