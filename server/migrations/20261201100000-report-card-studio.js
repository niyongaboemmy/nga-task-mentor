"use strict";

/**
 * Report Card Studio (docs/REPORT_CARD_STUDIO_IMPLEMENTATION_PLAN.md §5, §11.4).
 * Runs in EVERY tenant database. Additive and idempotent: each step checks
 * what is already there. Hand-apply equivalent: migrations/sql/20261201-report-card-studio.sql.
 *
 *  1. Template tables: report_card_templates, report_card_template_versions,
 *     report_card_template_bindings, report_card_brand, report_card_assets.
 *  2. Data entry: report_card_subject_comments, report_card_inputs,
 *     report_card_input_overrides, report_cycle_responsibilities.
 *  3. Audit + in-app notifications: report_card_template_audit, report_card_notifications.
 *  4. report_cards.decision / decision_by / decision_at.
 *  5. report_card_snapshots.template_version_id / verification_code (unique).
 *  6. Mark categories become data: ENUM -> VARCHAR(16) (every stored value stays valid).
 *  7. REPORT_CARD_TEMPLATES_MANAGE permission, granted to the admin role.
 *
 * Nullable scope ids would defeat MySQL unique keys (NULL never collides), so
 * bindings store scope_id 0 for the tenant scope and inputs store subject_id 0
 * for card-level values.
 */

async function tableExists(qi, name) {
  const tables = await qi.showAllTables();
  return tables.map((t) => (typeof t === "string" ? t : t.tableName)).includes(name);
}

async function addColumnIfMissing(qi, table, column, spec) {
  const cols = await qi.describeTable(table);
  if (!cols[column]) await qi.addColumn(table, column, spec);
}

async function addIndexIfMissing(qi, table, fields, opts) {
  const indexes = await qi.showIndex(table);
  if (!indexes.some((i) => i.name === opts.name)) await qi.addIndex(table, fields, opts);
}

const PERMISSION = "REPORT_CARD_TEMPLATES_MANAGE";

module.exports = {
  async up(queryInterface, Sequelize) {
    const qi = queryInterface;
    const sq = qi.sequelize;
    const q = (sql, replacements) => sq.query(sql, { replacements, type: Sequelize.QueryTypes.SELECT });
    const exec = (sql, replacements) => sq.query(sql, { replacements });
    const INT = Sequelize.INTEGER;
    const DATE = Sequelize.DATE;
    const id = { type: INT, autoIncrement: true, primaryKey: true };

    // ── 1. Templates ──────────────────────────────────────────────────────────
    if (!(await tableExists(qi, "report_card_templates"))) {
      await qi.createTable("report_card_templates", {
        id,
        name: { type: Sequelize.STRING(120), allowNull: false },
        preset_of: { type: Sequelize.STRING(32), allowNull: true },
        status: { type: Sequelize.ENUM("draft", "active", "archived"), allowNull: false, defaultValue: "draft" },
        current_version_id: { type: INT, allowNull: true },
        draft_definition: { type: Sequelize.JSON, allowNull: true },
        draft_etag: { type: Sequelize.CHAR(32), allowNull: true },
        draft_updated_by: { type: INT, allowNull: true },
        draft_updated_at: { type: DATE, allowNull: true },
        created_by: { type: INT, allowNull: false },
        created_at: { type: DATE, allowNull: false },
        updated_at: { type: DATE, allowNull: false },
        deleted_at: { type: DATE, allowNull: true },
      });
    }
    await addIndexIfMissing(qi, "report_card_templates", ["name", "deleted_at"], { name: "idx_rct_name" });
    await addIndexIfMissing(qi, "report_card_templates", ["status"], { name: "idx_rct_status" });

    if (!(await tableExists(qi, "report_card_template_versions"))) {
      await qi.createTable("report_card_template_versions", {
        id,
        template_id: {
          type: INT,
          allowNull: false,
          references: { model: "report_card_templates", key: "id" },
          onDelete: "CASCADE",
        },
        version: { type: INT, allowNull: false },
        definition: { type: Sequelize.JSON, allowNull: false },
        definition_sha256: { type: Sequelize.CHAR(64), allowNull: false },
        engine_version: { type: Sequelize.STRING(16), allowNull: false },
        note: { type: Sequelize.STRING(240), allowNull: true },
        published_by: { type: INT, allowNull: false },
        published_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_template_versions", ["template_id", "version"], { unique: true, name: "uq_rctv" });

    if (!(await tableExists(qi, "report_card_template_bindings"))) {
      await qi.createTable("report_card_template_bindings", {
        id,
        template_id: { type: INT, allowNull: false },
        scope: { type: Sequelize.ENUM("tenant", "program", "grade", "class_group"), allowNull: false },
        scope_id: { type: INT, allowNull: false, defaultValue: 0 },
        card_kind: { type: Sequelize.ENUM("termly", "annual", "any"), allowNull: false, defaultValue: "any" },
        created_by: { type: INT, allowNull: true },
        created_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_template_bindings", ["scope", "scope_id", "card_kind"], { unique: true, name: "uq_binding" });
    await addIndexIfMissing(qi, "report_card_template_bindings", ["template_id"], { name: "idx_binding_template" });

    if (!(await tableExists(qi, "report_card_brand"))) {
      await qi.createTable("report_card_brand", {
        id: { type: Sequelize.TINYINT, primaryKey: true, defaultValue: 1 },
        theme: { type: Sequelize.JSON, allowNull: false },
        etag: { type: Sequelize.CHAR(32), allowNull: true },
        updated_by: { type: INT, allowNull: true },
        updated_at: { type: DATE, allowNull: true },
      });
    }

    if (!(await tableExists(qi, "report_card_assets"))) {
      await qi.createTable("report_card_assets", {
        id,
        kind: { type: Sequelize.ENUM("logo", "accreditation_logo", "signature", "stamp"), allowNull: false },
        role: { type: Sequelize.STRING(32), allowNull: true },
        file_key: { type: Sequelize.STRING(255), allowNull: false },
        mime: { type: Sequelize.STRING(40), allowNull: false },
        width: { type: INT, allowNull: true },
        height: { type: INT, allowNull: true },
        bytes: { type: INT, allowNull: true },
        sha256: { type: Sequelize.CHAR(64), allowNull: false },
        created_by: { type: INT, allowNull: false },
        created_at: { type: DATE, allowNull: false },
        deleted_at: { type: DATE, allowNull: true },
      });
    }
    await addIndexIfMissing(qi, "report_card_assets", ["sha256"], { name: "idx_rca_sha" });

    // ── 2. Data entry ────────────────────────────────────────────────────────
    if (!(await tableExists(qi, "report_card_subject_comments"))) {
      await qi.createTable("report_card_subject_comments", {
        id,
        report_card_id: { type: INT, allowNull: false },
        subject_id: { type: INT, allowNull: false },
        comment: { type: Sequelize.TEXT, allowNull: false },
        source: { type: Sequelize.ENUM("teacher", "ai_draft"), allowNull: false, defaultValue: "teacher" },
        author_id: { type: INT, allowNull: false },
        approved_by: { type: INT, allowNull: true },
        approved_at: { type: DATE, allowNull: true },
        updated_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_subject_comments", ["report_card_id", "subject_id"], { unique: true, name: "uq_rcsc" });

    if (!(await tableExists(qi, "report_card_inputs"))) {
      await qi.createTable("report_card_inputs", {
        id,
        report_card_id: { type: INT, allowNull: false },
        input_key: { type: Sequelize.STRING(48), allowNull: false },
        subject_id: { type: INT, allowNull: false, defaultValue: 0 },
        value: { type: Sequelize.JSON, allowNull: false },
        source: { type: Sequelize.ENUM("teacher", "ai_draft", "import", "sync"), allowNull: false, defaultValue: "teacher" },
        entered_by: { type: INT, allowNull: false },
        approved_by: { type: INT, allowNull: true },
        updated_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_inputs", ["report_card_id", "input_key", "subject_id"], { unique: true, name: "uq_rci" });

    if (!(await tableExists(qi, "report_card_input_overrides"))) {
      await qi.createTable("report_card_input_overrides", {
        id,
        report_card_id: { type: INT, allowNull: false },
        requirement_key: { type: Sequelize.STRING(64), allowNull: false },
        reason: { type: Sequelize.STRING(240), allowNull: false },
        created_by: { type: INT, allowNull: false },
        created_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_input_overrides", ["report_card_id", "requirement_key"], { unique: true, name: "uq_rcio" });

    if (!(await tableExists(qi, "report_cycle_responsibilities"))) {
      await qi.createTable("report_cycle_responsibilities", {
        id,
        cycle_id: { type: INT, allowNull: false },
        user_id: { type: INT, allowNull: false },
        role: { type: Sequelize.STRING(24), allowNull: false },
        subject_id: { type: INT, allowNull: false, defaultValue: 0 },
        updated_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_cycle_responsibilities", ["cycle_id", "user_id", "role", "subject_id"], {
      unique: true,
      name: "uq_rcr",
    });

    // ── 3. Audit + notifications ─────────────────────────────────────────────
    if (!(await tableExists(qi, "report_card_template_audit"))) {
      await qi.createTable("report_card_template_audit", {
        id,
        actor_id: { type: INT, allowNull: true },
        actor_name: { type: Sequelize.STRING(160), allowNull: true },
        entity: { type: Sequelize.STRING(32), allowNull: false },
        entity_id: { type: INT, allowNull: true },
        template_id: { type: INT, allowNull: true },
        version: { type: INT, allowNull: true },
        action: { type: Sequelize.STRING(40), allowNull: false },
        summary: { type: Sequelize.STRING(500), allowNull: false },
        details: { type: Sequelize.JSON, allowNull: true },
        created_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_template_audit", ["template_id", "created_at"], { name: "idx_rcta_template" });
    await addIndexIfMissing(qi, "report_card_template_audit", ["entity", "entity_id"], { name: "idx_rcta_entity" });

    if (!(await tableExists(qi, "report_card_notifications"))) {
      await qi.createTable("report_card_notifications", {
        id,
        user_id: { type: INT, allowNull: false },
        kind: { type: Sequelize.STRING(48), allowNull: false },
        group_key: { type: Sequelize.STRING(160), allowNull: false },
        severity: { type: Sequelize.STRING(12), allowNull: false, defaultValue: "info" },
        title: { type: Sequelize.STRING(200), allowNull: false },
        message: { type: Sequelize.STRING(500), allowNull: false },
        link: { type: Sequelize.STRING(300), allowNull: true },
        data: { type: Sequelize.JSON, allowNull: true },
        deliver_after: { type: DATE, allowNull: true },
        read_at: { type: DATE, allowNull: true },
        created_at: { type: DATE, allowNull: false },
        updated_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_notifications", ["user_id", "group_key"], { unique: true, name: "uq_rcn_group" });
    await addIndexIfMissing(qi, "report_card_notifications", ["user_id", "read_at", "created_at"], { name: "idx_rcn_user" });

    // ── 4. Decision on the card ──────────────────────────────────────────────
    await addColumnIfMissing(qi, "report_cards", "decision", { type: Sequelize.STRING(64), allowNull: true });
    await addColumnIfMissing(qi, "report_cards", "decision_by", { type: INT, allowNull: true });
    await addColumnIfMissing(qi, "report_cards", "decision_at", { type: DATE, allowNull: true });

    // ── 5. Snapshot template version + verification code ─────────────────────
    if (await tableExists(qi, "report_card_snapshots")) {
      await addColumnIfMissing(qi, "report_card_snapshots", "template_version_id", { type: INT, allowNull: true });
      await addColumnIfMissing(qi, "report_card_snapshots", "verification_code", { type: Sequelize.STRING(48), allowNull: true });
      await addIndexIfMissing(qi, "report_card_snapshots", ["verification_code"], { unique: true, name: "uq_verification_code" });
    }

    // ── 6. Categories as data ────────────────────────────────────────────────
    for (const table of ["report_card_assessments", "subject_assessment_mappings"]) {
      if (!(await tableExists(qi, table))) continue;
      const cols = await qi.describeTable(table);
      if (cols.category && /enum/i.test(String(cols.category.type))) {
        await exec(`ALTER TABLE \`${table}\` MODIFY COLUMN category VARCHAR(16) NOT NULL`);
      }
    }

    // ── 7. Permission ────────────────────────────────────────────────────────
    if (await tableExists(qi, "permissions")) {
      const now = new Date();
      const existing = await q(`SELECT id FROM permissions WHERE \`key\` = ? LIMIT 1`, [PERMISSION]).catch(() => null);
      if (existing && existing.length === 0) {
        await qi
          .bulkInsert("permissions", [
            {
              key: PERMISSION,
              category: "REPORT_CARDS",
              description: "Design, publish and bind report card templates (Report Card Studio)",
              created_at: now,
              updated_at: now,
            },
          ])
          .catch((e) => console.warn(`report-card-studio: ${PERMISSION} insert skipped:`, e.message));
      }
      const [perm] = await q(`SELECT id FROM permissions WHERE \`key\` = ? LIMIT 1`, [PERMISSION]).catch(() => []);
      const [admin] = await q(`SELECT id FROM roles WHERE name = 'admin' LIMIT 1`).catch(() => []);
      if (perm && admin) {
        const has = await q(`SELECT 1 FROM role_permissions WHERE role_id = ? AND permission_id = ?`, [admin.id, perm.id]);
        if (has.length === 0) {
          await qi
            .bulkInsert("role_permissions", [{ role_id: admin.id, permission_id: perm.id, created_at: now }])
            .catch((e) => console.warn("report-card-studio: admin grant skipped:", e.message));
        }
      }
    }
  },

  async down(queryInterface) {
    const qi = queryInterface;
    const sq = qi.sequelize;
    for (const t of [
      "report_card_notifications",
      "report_card_template_audit",
      "report_cycle_responsibilities",
      "report_card_input_overrides",
      "report_card_inputs",
      "report_card_subject_comments",
      "report_card_assets",
      "report_card_brand",
      "report_card_template_bindings",
      "report_card_template_versions",
      "report_card_templates",
    ]) {
      if (await tableExists(qi, t)) await qi.dropTable(t);
    }
    const cards = await qi.describeTable("report_cards");
    for (const c of ["decision", "decision_by", "decision_at"]) if (cards[c]) await qi.removeColumn("report_cards", c);
    if (await tableExists(qi, "report_card_snapshots")) {
      const snaps = await qi.describeTable("report_card_snapshots");
      const idx = await qi.showIndex("report_card_snapshots");
      if (idx.some((i) => i.name === "uq_verification_code")) await qi.removeIndex("report_card_snapshots", "uq_verification_code");
      for (const c of ["template_version_id", "verification_code"]) if (snaps[c]) await qi.removeColumn("report_card_snapshots", c);
    }
    // Categories stay VARCHAR: values written since (custom component codes) would not fit the old ENUM.
    await sq
      .query(`DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.\`key\` = '${PERMISSION}'`)
      .catch(() => {});
    await sq.query(`DELETE FROM permissions WHERE \`key\` = '${PERMISSION}'`).catch(() => {});
  },
};
