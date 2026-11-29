import { Op, QueryTypes } from "sequelize";
import { sequelize } from "../../config/database";
import { ReportCardInput, ReportCardInputOverride } from "../../models/ReportCardTemplate.models";

/**
 * Manual decisions and waivers as the card prints them (plan §20 default 3,
 * §11.3 waivers).
 *
 *  approved  report_cards.decision, written when a reviewer approves (values.ts
 *            settleDecisions). It wins over any rule, on every builder.
 *  proposed  the class teacher's proposal (report_card_inputs "decision"),
 *            shown only on cards that are not issued yet so the workbench
 *            preview reflects it.
 *  waived    requirement keys an approver waived; the card prints "–".
 *
 * Every reader is best effort: before the Studio migration the column and
 * tables do not exist, and the card must still build.
 */

export const WAIVED_MARK = "–";

export async function approvedDecisions(cardIds: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const ids = [...new Set(cardIds.filter((id) => Number.isInteger(id)))];
  if (!ids.length) return out;
  try {
    const rows = await sequelize.query<{ id: number; decision: string | null }>(
      "SELECT id, decision FROM report_cards WHERE id IN (:ids) AND decision IS NOT NULL",
      { replacements: { ids }, type: QueryTypes.SELECT },
    );
    for (const r of rows) if (r.decision && String(r.decision).trim()) out.set(Number(r.id), String(r.decision).trim());
  } catch {
    /* pre-migration tenant: no decision column yet */
  }
  return out;
}

export async function proposedDecisions(cardIds: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!cardIds.length) return out;
  try {
    const rows = await ReportCardInput.findAll({ where: { report_card_id: { [Op.in]: cardIds }, input_key: "decision" }, raw: true });
    for (const r of rows as any[]) {
      const v = typeof r.value === "string" ? r.value : r.value != null ? String(r.value) : "";
      const text = v.replace(/^"|"$/g, "").trim();
      if (text) out.set(Number(r.report_card_id), text);
    }
  } catch {
    /* pre-migration tenant */
  }
  return out;
}

/** card id -> waived requirement keys ("subject_comment:12", "field:clubs", "term_comment:t2", ...). */
export async function waivedKeys(cardIds: number[]): Promise<Map<number, Set<string>>> {
  const out = new Map<number, Set<string>>();
  if (!cardIds.length) return out;
  try {
    const rows = await ReportCardInputOverride.findAll({ where: { report_card_id: { [Op.in]: cardIds } }, attributes: ["report_card_id", "requirement_key"], raw: true });
    for (const r of rows as any[]) {
      const id = Number(r.report_card_id);
      if (!out.has(id)) out.set(id, new Set());
      out.get(id)!.add(String(r.requirement_key));
    }
  } catch {
    /* pre-migration tenant */
  }
  return out;
}
