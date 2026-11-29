import { QueryTypes } from "sequelize";
import { sequelize } from "../../config/database";
import { isActiveStatus } from "../../utils/activeUsers";

/**
 * Local users to notify. Notification recipients are local users.id (the
 * bell runs in Task Mentor); MIS ids from the directory are mapped through
 * users.mis_user_id. Inactive people (MIS status) are left out.
 */

/** Active local users whose role holds any of `keys`. */
export async function usersWithPermission(keys: string[]): Promise<number[]> {
  if (!keys.length) return [];
  const rows = await sequelize.query<{ id: number; mis_status: string | null }>(
    `SELECT DISTINCT u.id, u.mis_status
       FROM users u
       JOIN role_permissions rp ON rp.role_id = u.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE p.\`key\` IN (:keys)`,
    { replacements: { keys }, type: QueryTypes.SELECT },
  );
  return rows.filter((r) => isActiveStatus(r.mis_status)).map((r) => Number(r.id));
}

/** MIS user id -> active local users.id (unlinked people are absent). */
export async function localIdsForMis(misIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const ids = [...new Set(misIds.filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return out;
  const rows = await sequelize.query<{ id: number; mis_user_id: number; mis_status: string | null }>(
    `SELECT id, mis_user_id, mis_status FROM users WHERE mis_user_id IN (:ids)`,
    { replacements: { ids }, type: QueryTypes.SELECT },
  );
  for (const r of rows) if (isActiveStatus(r.mis_status)) out.set(Number(r.mis_user_id), Number(r.id));
  return out;
}

/** "First Last" of local users, for "changed by" lines. */
export async function userNames(ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const list = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
  if (!list.length) return out;
  const rows = await sequelize.query<{ id: number; first_name: string | null; last_name: string | null }>(
    `SELECT id, first_name, last_name FROM users WHERE id IN (:list)`,
    { replacements: { list }, type: QueryTypes.SELECT },
  );
  for (const r of rows) out.set(Number(r.id), `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || `User #${r.id}`);
  return out;
}
