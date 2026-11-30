"use strict";

/**
 * Report Card Studio starting library (docs/report-card-studio/api.md, "Library").
 * Runs in EVERY tenant database (only the primary school's report_card_library
 * is read and written; the table exists everywhere so the schema stays the same).
 * Additive and idempotent. Hand-apply equivalent: migrations/sql/20261202-report-card-library.sql.
 *
 *  1. report_card_assets.kind gains "reference" (a template's reference example);
 *     report_card_assets.name keeps the uploaded file name.
 *  2. report_card_library: shared starting cards published by the primary school.
 *  3. REPORT_CARD_LIBRARY_MANAGE permission, granted to the admin role.
 */

async function tableExists(qi, name) {
  const tables = await qi.showAllTables();
  return tables.map((t) => (typeof t === "string" ? t : t.tableName)).includes(name);
}

async function addIndexIfMissing(qi, table, fields, opts) {
  const indexes = await qi.showIndex(table);
  if (!indexes.some((i) => i.name === opts.name)) await qi.addIndex(table, fields, opts);
}

const PERMISSION = "REPORT_CARD_LIBRARY_MANAGE";
const KINDS = ["logo", "accreditation_logo", "signature", "stamp", "reference"];

module.exports = {
  async up(queryInterface, Sequelize) {
    const qi = queryInterface;
    const sq = qi.sequelize;
    const q = (sql, replacements) => sq.query(sql, { replacements, type: Sequelize.QueryTypes.SELECT });
    const INT = Sequelize.INTEGER;
    const DATE = Sequelize.DATE;

    // ── 1. Reference examples are assets ─────────────────────────────────────
    if (await tableExists(qi, "report_card_assets")) {
      const cols = await qi.describeTable("report_card_assets");
      if (cols.kind && !/'reference'/.test(String(cols.kind.type))) {
        await sq.query(`ALTER TABLE \`report_card_assets\` MODIFY COLUMN \`kind\` ENUM(${KINDS.map((k) => `'${k}'`).join(",")}) NOT NULL`);
      }
      if (!cols.name) await qi.addColumn("report_card_assets", "name", { type: Sequelize.STRING(160), allowNull: true });
    }

    // ── 2. Library ───────────────────────────────────────────────────────────
    if (!(await tableExists(qi, "report_card_library"))) {
      await qi.createTable("report_card_library", {
        id: { type: INT, autoIncrement: true, primaryKey: true },
        name: { type: Sequelize.STRING(120), allowNull: false },
        description: { type: Sequelize.STRING(300), allowNull: true },
        tags: { type: Sequelize.JSON, allowNull: true },
        preset_of: { type: Sequelize.STRING(32), allowNull: true },
        orientation: { type: Sequelize.ENUM("portrait", "landscape"), allowNull: false, defaultValue: "portrait" },
        definition: { type: Sequelize.JSON, allowNull: false },
        definition_sha256: { type: Sequelize.CHAR(64), allowNull: false },
        source_template_id: { type: INT, allowNull: true },
        source_tenant_id: { type: INT, allowNull: true },
        source_school: { type: Sequelize.STRING(160), allowNull: true },
        version: { type: INT, allowNull: false, defaultValue: 1 },
        created_by: { type: INT, allowNull: false },
        created_at: { type: DATE, allowNull: false },
        updated_at: { type: DATE, allowNull: false },
        deleted_at: { type: DATE, allowNull: true },
      });
    }
    await addIndexIfMissing(qi, "report_card_library", ["deleted_at", "updated_at"], { name: "idx_rcl_live" });
    await addIndexIfMissing(qi, "report_card_library", ["source_tenant_id", "source_template_id"], { name: "idx_rcl_source" });

    // ── 3. Permission ────────────────────────────────────────────────────────
    if (await tableExists(qi, "permissions")) {
      const now = new Date();
      const existing = await q(`SELECT id FROM permissions WHERE \`key\` = ? LIMIT 1`, [PERMISSION]).catch(() => null);
      if (existing && existing.length === 0) {
        await qi
          .bulkInsert("permissions", [
            {
              key: PERMISSION,
              category: "REPORT_CARDS",
              description: "Publish report card templates to the shared starting library (Report Card Studio)",
              created_at: now,
              updated_at: now,
            },
          ])
          .catch((e) => console.warn(`report-card-library: ${PERMISSION} insert skipped:`, e.message));
      }
      const [perm] = await q(`SELECT id FROM permissions WHERE \`key\` = ? LIMIT 1`, [PERMISSION]).catch(() => []);
      const [admin] = await q(`SELECT id FROM roles WHERE name = 'admin' LIMIT 1`).catch(() => []);
      if (perm && admin) {
        const has = await q(`SELECT 1 FROM role_permissions WHERE role_id = ? AND permission_id = ?`, [admin.id, perm.id]);
        if (has.length === 0) {
          await qi
            .bulkInsert("role_permissions", [{ role_id: admin.id, permission_id: perm.id, created_at: now }])
            .catch((e) => console.warn("report-card-library: admin grant skipped:", e.message));
        }
      }
    }
  },

  async down(queryInterface) {
    const qi = queryInterface;
    const sq = qi.sequelize;
    if (await tableExists(qi, "report_card_library")) await qi.dropTable("report_card_library");
    if (await tableExists(qi, "report_card_assets")) {
      // Reference examples go with the kind (they are only ever read through their template).
      await sq.query("DELETE FROM `report_card_assets` WHERE `kind` = 'reference'");
      await sq.query("ALTER TABLE `report_card_assets` MODIFY COLUMN `kind` ENUM('logo','accreditation_logo','signature','stamp') NOT NULL");
      const cols = await qi.describeTable("report_card_assets");
      if (cols.name) await qi.removeColumn("report_card_assets", "name");
    }
    await sq
      .query(`DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.\`key\` = '${PERMISSION}'`)
      .catch(() => {});
    await sq.query(`DELETE FROM permissions WHERE \`key\` = '${PERMISSION}'`).catch(() => {});
  },
};
