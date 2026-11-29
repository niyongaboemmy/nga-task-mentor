import crypto from "crypto";
import type { Request } from "express";
import { Op, QueryTypes, UniqueConstraintError } from "sequelize";
import { sequelize } from "../../config/database";
import { ReportCard } from "../../models/ReportCard.model";
import { ReportCardSnapshot, ReportCardTransition } from "../../models/ReportCardWorkflow.model";
import { ctid } from "../../tenancy/keys";
import { generateVerificationCode, normalizeVerificationCode, verifyInfo } from "../../vendor/report-card-engine";
import { getBranding } from "../tenantSettings";
import { resolveTemplate } from "./resolve";

/**
 * Public verification codes (decision 5). Approval freezes a snapshot; this
 * gives it the template version that drew it and a random code (80 bits,
 * Crockford base32). The code is printed as a QR on new cards and checked
 * at GET /api/report-card-verify/:code, which shows only the school, the
 * learner's initials, class, term, status and issue date.
 *
 *  valid      the snapshot is the card's current, approved/published version
 *  replaced   the card was reopened (its snapshot superseded) - a newer version may exist
 *  withdrawn  the card no longer exists or is back in draft without a newer version
 *
 * The snapshot columns are written with SQL: the ReportCardSnapshot model
 * (owned by the workflow) does not declare them.
 */

export const verifyBase = () =>
  (process.env.REPORT_CARD_VERIFY_BASE_URL || `${(process.env.CLIENT_URL || process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "")}/verify`).replace(/\/+$/, "");

/** The public link for a code, with the school's tid (the verify endpoint reads one school's database). */
export function verificationLink(code: string, version: number) {
  const info = verifyInfo({ code, version, base: verifyBase() });
  return { ...info, url: `${info.url}&tid=${ctid()}` };
}

interface SnapshotCodeRow {
  id: number;
  report_card_id: number;
  version: number;
  template_version_id: number | null;
  verification_code: string | null;
}

/**
 * Give the active snapshots of `cardIds` their template version and a
 * verification code (only snapshots that have none yet). Never throws: a
 * failure is logged and the approval stands; the next call fills the gap.
 */
export async function assignVerification(req: Request | null, cardIds: number[]): Promise<Map<number, { code: string; version: number; template_version_id: number | null }>> {
  const out = new Map<number, { code: string; version: number; template_version_id: number | null }>();
  const ids = [...new Set(cardIds.filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return out;
  try {
    const cards = await ReportCard.findAll({ where: { id: { [Op.in]: ids }, status: { [Op.in]: ["approved", "published"] } } });
    for (const card of cards) {
      const [snap] = await sequelize.query<SnapshotCodeRow>(
        `SELECT id, report_card_id, version, template_version_id, verification_code
           FROM report_card_snapshots
          WHERE report_card_id = :id AND superseded_at IS NULL
          ORDER BY version DESC LIMIT 1`,
        { replacements: { id: card.id }, type: QueryTypes.SELECT },
      );
      if (!snap) continue;
      if (snap.verification_code) {
        out.set(card.id!, { code: snap.verification_code, version: snap.version, template_version_id: snap.template_version_id });
        continue;
      }
      const resolved = await resolveTemplate({ class_group_id: card.class_group_id }, { req }).catch(() => null);
      const templateVersionId = resolved?.version_id ?? null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = generateVerificationCode((n) => crypto.randomBytes(n));
        try {
          await sequelize.query(
            `UPDATE report_card_snapshots SET template_version_id = :tv, verification_code = :code
              WHERE id = :id AND verification_code IS NULL`,
            { replacements: { tv: templateVersionId, code, id: snap.id } },
          );
          out.set(card.id!, { code, version: snap.version, template_version_id: templateVersionId });
          break;
        } catch (e) {
          // A collision of 80 random bits is practically impossible; retry anyway.
          if (!(e instanceof UniqueConstraintError) && !/Duplicate entry/i.test(String((e as any)?.message))) throw e;
        }
      }
    }
  } catch (e: any) {
    console.error("[report-card-studio] verification codes not assigned:", e?.message ?? e);
  }
  return out;
}

/**
 * Before an approval snapshot of a Studio document is rendered: give the
 * document its verification code now, so the stored PDF and the frozen
 * payload print the card's own QR. Returns what recordSnapshotCode() must
 * write once the snapshot row exists (null for legacy documents).
 */
export function prepareSnapshotVerification(doc: { card: { version: number }; studio?: { template_version_id: number; verification?: unknown } }): { code: string; template_version_id: number } | null {
  const studio = doc.studio;
  if (!studio || studio.verification) return null;
  const code = generateVerificationCode((n) => crypto.randomBytes(n));
  const link = verificationLink(code, doc.card.version);
  studio.verification = { code: link.code, version: link.version, url: link.url };
  return { code, template_version_id: studio.template_version_id };
}

/** Write a pre-assigned code onto its snapshot (no-op when it already has one). Never throws. */
export async function recordSnapshotCode(snapshotId: number, prepared: { code: string; template_version_id: number }): Promise<void> {
  try {
    await sequelize.query(
      `UPDATE report_card_snapshots SET template_version_id = :tv, verification_code = :code WHERE id = :id AND verification_code IS NULL`,
      { replacements: { tv: prepared.template_version_id, code: prepared.code, id: snapshotId } },
    );
  } catch (e: any) {
    console.error("[report-card-studio] snapshot code not recorded:", e?.message ?? e);
  }
}

/** The code and link of a card's current snapshot (for renderers), or null. */
export async function cardVerification(cardId: number) {
  const [row] = await sequelize.query<SnapshotCodeRow>(
    `SELECT id, report_card_id, version, template_version_id, verification_code FROM report_card_snapshots
      WHERE report_card_id = :id AND superseded_at IS NULL AND verification_code IS NOT NULL
      ORDER BY version DESC LIMIT 1`,
    { replacements: { id: cardId }, type: QueryTypes.SELECT },
  );
  return row?.verification_code ? { ...verificationLink(row.verification_code, row.version), template_version_id: row.template_version_id } : null;
}

const initials = (name: string | null | undefined) =>
  String(name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(" ") || null;

export type VerifyStatus = "valid" | "replaced" | "withdrawn";

export interface VerifyResult {
  status: VerifyStatus;
  code: string;
  school: string;
  learner_initials: string | null;
  class_name: string | null;
  term: string;
  academic_year: string;
  version: number;
  issued_at: string | null;
  /** When replaced: the version that is valid now (null if none yet). */
  current_version: number | null;
}

/** Look a code up in the current tenant. Null = no such code. */
export async function verifyCode(input: string): Promise<VerifyResult | null> {
  const code = normalizeVerificationCode(input);
  if (!code) return null;
  const [row] = await sequelize.query<{ id: number; report_card_id: number; version: number; payload: unknown; approved_at: Date | null; superseded_at: Date | null }>(
    `SELECT id, report_card_id, version, payload, approved_at, superseded_at FROM report_card_snapshots WHERE verification_code = :code LIMIT 1`,
    { replacements: { code }, type: QueryTypes.SELECT },
  );
  if (!row) return null;
  const payload = (typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload) as any;
  const card = await ReportCard.findByPk(row.report_card_id, { attributes: ["id", "status", "version", "term", "academic_year", "class_name"] });
  const current = card ? await ReportCardSnapshot.findOne({ where: { report_card_id: card.id, superseded_at: { [Op.is]: null } as any }, order: [["version", "DESC"]], attributes: ["version"] }) : null;
  const frozen = card?.status === "approved" || card?.status === "published";
  // Unpublished (taken back from families): the last move was "unpublish" (plan §20 default 5).
  const last = card && card.status === "approved" ? await ReportCardTransition.findOne({ where: { report_card_id: card.id }, order: [["id", "DESC"]], attributes: ["action"] }) : null;
  const unpublished = last?.action === "unpublish";
  let status: VerifyStatus;
  if (!card) status = "withdrawn";
  else if (row.superseded_at) status = "replaced";
  else status = frozen && !unpublished ? "valid" : "withdrawn";
  const school = (await getBranding().catch(() => null))?.name ?? payload?.school?.name ?? "";
  return {
    status,
    code,
    school,
    learner_initials: initials(payload?.student?.name),
    class_name: payload?.student?.class_name ?? card?.class_name ?? null,
    term: payload?.card?.term ?? card?.term ?? "",
    academic_year: payload?.card?.academic_year ?? card?.academic_year ?? "",
    version: row.version,
    issued_at: row.approved_at ? new Date(row.approved_at).toISOString() : null,
    current_version: status === "replaced" && frozen && current && current.version !== row.version ? current.version : null,
  };
}
