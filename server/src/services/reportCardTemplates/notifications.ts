import { Op } from "sequelize";
import { ReportCardNotification } from "../../models/ReportCardTemplate.models";
import type { DashboardAlert } from "../instructorOverview.service";

/**
 * In-app notifications for the top-bar bell (plan §8.4, §11.3).
 *
 * The bell shows the instructor dashboard's alerts (computed per request in
 * reportCardAlerts.ts); Studio events are stored here and joined into those
 * alerts by `studioBellAlerts(userId)`. One row per (user, group key): the
 * group key folds events into one notification per class per person per
 * day, so a second event the same day updates the row instead of adding one.
 *
 * Quiet hours (20:00-07:00 school time, Africa/Kigali = UTC+2, no DST): a
 * reminder created then is held until 07:00 via deliver_after.
 */

const SCHOOL_UTC_OFFSET_H = 2;
export const QUIET_START_H = 20;
export const QUIET_END_H = 7;
const KEEP_DAYS = 14;
const MAX_BELL = 10;

export type NotifySeverity = "info" | "warning" | "critical";

export interface NotifyInput {
  kind: string;
  /** What the group is about, e.g. "cycle:12" or "template:3". */
  scope: string;
  title: string;
  message: string;
  link?: string | null;
  severity?: NotifySeverity;
  data?: Record<string, unknown>;
  /** Group per school day (default true). False = one row per scope for good (stage reminders). */
  perDay?: boolean;
  /** Hold until the end of quiet hours when created during them (reminders). */
  respectQuietHours?: boolean;
}

/** YYYY-MM-DD in school time. */
export function schoolDay(at: Date = new Date()): string {
  return new Date(at.getTime() + SCHOOL_UTC_OFFSET_H * 3600_000).toISOString().slice(0, 10);
}

/** The hour (0-23) in school time. */
export const schoolHour = (at: Date = new Date()) => new Date(at.getTime() + SCHOOL_UTC_OFFSET_H * 3600_000).getUTCHours();

export const inQuietHours = (at: Date = new Date()) => {
  const h = schoolHour(at);
  return h >= QUIET_START_H || h < QUIET_END_H;
};

/** The next 07:00 school time at or after `at` (when `at` is inside quiet hours). */
export function quietHoursEnd(at: Date = new Date()): Date {
  const local = new Date(at.getTime() + SCHOOL_UTC_OFFSET_H * 3600_000);
  const end = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), QUIET_END_H, 0, 0));
  if (local.getUTCHours() >= QUIET_START_H) end.setUTCDate(end.getUTCDate() + 1);
  return new Date(end.getTime() - SCHOOL_UTC_OFFSET_H * 3600_000);
}

export const groupKey = (n: Pick<NotifyInput, "kind" | "scope" | "perDay">, at: Date = new Date()) =>
  `${n.kind}:${n.scope}${n.perDay === false ? "" : `:${schoolDay(at)}`}`.slice(0, 160);

/** Upsert one grouped notification per recipient. Returns how many rows were written. Never throws. */
export async function notify(userIds: number[], n: NotifyInput): Promise<number> {
  const recipients = [...new Set(userIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (!recipients.length) return 0;
  const now = new Date();
  const key = groupKey(n, now);
  const deliverAfter = n.respectQuietHours && inQuietHours(now) ? quietHoursEnd(now) : null;
  let written = 0;
  for (const userId of recipients) {
    try {
      const existing = await ReportCardNotification.findOne({ where: { user_id: userId, group_key: key } });
      const count = Number((existing?.data as any)?.count ?? 0) + 1;
      const data = { ...(n.data ?? {}), count };
      if (existing) {
        await existing.update({ title: n.title, message: n.message, link: n.link ?? null, severity: n.severity ?? "info", data, read_at: null });
      } else {
        await ReportCardNotification.create({
          user_id: userId,
          kind: n.kind.slice(0, 48),
          group_key: key,
          severity: n.severity ?? "info",
          title: n.title.slice(0, 200),
          message: n.message.slice(0, 500),
          link: n.link ? n.link.slice(0, 300) : null,
          data,
          deliver_after: deliverAfter,
        } as any);
      }
      written++;
    } catch (e: any) {
      console.warn(`[report-card-studio] notification ${key} for user ${userId} not written:`, e?.message ?? e);
    }
  }
  return written;
}

/** True when this person already has the group (used to send a stage reminder once). */
export async function hasNotification(userId: number, n: Pick<NotifyInput, "kind" | "scope" | "perDay">): Promise<boolean> {
  return (await ReportCardNotification.count({ where: { user_id: userId, group_key: groupKey(n) } })) > 0;
}

/** Unread, deliverable notifications of the last 14 days, newest first. */
export async function listNotifications(userId: number, opts: { includeRead?: boolean; limit?: number; kinds?: string[] } = {}) {
  const since = new Date(Date.now() - KEEP_DAYS * 86_400_000);
  return ReportCardNotification.findAll({
    where: {
      user_id: userId,
      created_at: { [Op.gte]: since },
      ...(opts.kinds ? { kind: { [Op.in]: opts.kinds } } : {}),
      ...(opts.includeRead ? {} : { read_at: { [Op.is]: null } as any }),
      [Op.or]: [{ deliver_after: { [Op.is]: null } as any }, { deliver_after: { [Op.lte]: new Date() } }],
    },
    order: [["updated_at", "DESC"]],
    limit: Math.min(opts.limit ?? 50, 200),
  });
}

export async function markRead(userId: number, ids: number[] | "all"): Promise<number> {
  const where: any = { user_id: userId, read_at: { [Op.is]: null } };
  if (ids !== "all") where.id = { [Op.in]: ids };
  const [n] = await ReportCardNotification.update({ read_at: new Date() }, { where });
  return n;
}

/**
 * Studio notifications as bell alerts. Wire into staffReportCardAlerts
 * (services/reportCardAlerts.ts) so the existing NotificationBell shows them.
 */
export async function studioBellAlerts(userId: number | null | undefined, kinds?: string[]): Promise<DashboardAlert[]> {
  if (!userId) return [];
  try {
    const rows = await listNotifications(userId, { limit: MAX_BELL, kinds });
    return rows.map((r) => ({
      id: `rcs-${r.id}-${new Date(r.updated_at).getTime()}`,
      severity: r.severity === "critical" ? "critical" : r.severity === "warning" ? "warning" : "info",
      title: r.title,
      message: r.message,
      subject_id: null,
      ...(r.link ? { action: { label: "Open", url: r.link } } : {}),
    })) as DashboardAlert[];
  } catch (e: any) {
    console.warn("[report-card-studio] bell alerts unavailable:", e?.message ?? e);
    return [];
  }
}
