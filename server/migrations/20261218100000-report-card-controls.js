"use strict";

/**
 * Report card controls (REPORT_CARD_CONTROLS_PLAN.md): who may view, download
 * and print a card, per class / grade and per student, and which students are
 * left out of an approval round. Runs in EVERY tenant database. Additive and
 * idempotent. Hand-apply equivalent: migrations/sql/20261218-report-card-controls.sql.
 *
 *  1. report_cards: grade_id (stamped with the class), the four holds
 *     (view / download / print / approval), their reasons and who set them.
 *  2. report_card_scope_settings: a grade's or a class's own release settings
 *     for a term (NULL = inherit: class -> grade -> the school's default).
 *  3. report_card_control_events: the audit trail of every switch and hold.
 *
 * No new permission: release controls ride on REPORT_CARDS_PUBLISH.
 */

async function tableExists(qi, name) {
  const tables = await qi.showAllTables();
  return tables.map((t) => (typeof t === "string" ? t : t.tableName)).includes(name);
}

async function addIndexIfMissing(qi, table, fields, opts) {
  const indexes = await qi.showIndex(table);
  if (!indexes.some((i) => i.name === opts.name)) await qi.addIndex(table, fields, opts);
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const qi = queryInterface;
    const INT = Sequelize.INTEGER;
    const DATE = Sequelize.DATE;
    const FLAG = { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false };
    const TRI = { type: Sequelize.BOOLEAN, allowNull: true };

    // ── 1. Holds on the card ─────────────────────────────────────────────────
    if (await tableExists(qi, "report_cards")) {
      const cols = await qi.describeTable("report_cards");
      const add = async (name, spec) => {
        if (!cols[name]) await qi.addColumn("report_cards", name, spec);
      };
      await add("grade_id", { type: INT, allowNull: true });
      await add("view_hold", FLAG);
      await add("download_hold", FLAG);
      await add("print_hold", FLAG);
      await add("approval_hold", FLAG);
      await add("hold_reason", { type: Sequelize.STRING(500), allowNull: true });
      await add("approval_hold_reason", { type: Sequelize.STRING(500), allowNull: true });
      await add("hold_by", { type: INT, allowNull: true });
      await add("hold_at", { type: DATE, allowNull: true });
    }

    // ── 2. Release settings of a grade or a class ────────────────────────────
    if (!(await tableExists(qi, "report_card_scope_settings"))) {
      await qi.createTable("report_card_scope_settings", {
        id: { type: INT, autoIncrement: true, primaryKey: true },
        scope: { type: Sequelize.ENUM("grade", "class_group"), allowNull: false },
        scope_id: { type: INT, allowNull: false },
        term: { type: Sequelize.STRING(50), allowNull: false },
        academic_year: { type: Sequelize.STRING(20), allowNull: false },
        complete_marks_only: TRI,
        audience_student: TRI,
        audience_parent: TRI,
        audience_teacher: TRI,
        student_download: TRI,
        updated_by: { type: INT, allowNull: true },
        created_at: { type: DATE, allowNull: false },
        updated_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_scope_settings", ["scope", "scope_id", "term", "academic_year"], {
      name: "uq_rcss_scope_period",
      unique: true,
    });

    // ── 3. Audit trail ───────────────────────────────────────────────────────
    if (!(await tableExists(qi, "report_card_control_events"))) {
      await qi.createTable("report_card_control_events", {
        id: { type: INT, autoIncrement: true, primaryKey: true },
        report_card_id: { type: INT, allowNull: true },
        student_id: { type: INT, allowNull: true },
        scope: { type: Sequelize.STRING(16), allowNull: false },
        scope_id: { type: INT, allowNull: true },
        class_group_id: { type: INT, allowNull: true },
        term: { type: Sequelize.STRING(50), allowNull: true },
        academic_year: { type: Sequelize.STRING(20), allowNull: true },
        field: { type: Sequelize.STRING(40), allowNull: false },
        old_value: { type: Sequelize.STRING(60), allowNull: true },
        new_value: { type: Sequelize.STRING(60), allowNull: true },
        reason: { type: Sequelize.STRING(500), allowNull: true },
        actor_id: { type: INT, allowNull: true },
        actor_name: { type: Sequelize.STRING(160), allowNull: true },
        created_at: { type: DATE, allowNull: false },
        updated_at: { type: DATE, allowNull: false },
      });
    }
    await addIndexIfMissing(qi, "report_card_control_events", ["term", "academic_year", "class_group_id", "created_at"], { name: "idx_rcce_period_class" });
    await addIndexIfMissing(qi, "report_card_control_events", ["report_card_id", "created_at"], { name: "idx_rcce_card" });
  },

  async down(queryInterface) {
    const qi = queryInterface;
    if (await tableExists(qi, "report_card_control_events")) await qi.dropTable("report_card_control_events");
    if (await tableExists(qi, "report_card_scope_settings")) await qi.dropTable("report_card_scope_settings");
    if (await tableExists(qi, "report_cards")) {
      const cols = await qi.describeTable("report_cards");
      for (const c of ["grade_id", "view_hold", "download_hold", "print_hold", "approval_hold", "hold_reason", "approval_hold_reason", "hold_by", "hold_at"]) {
        if (cols[c]) await qi.removeColumn("report_cards", c);
      }
    }
  },
};
