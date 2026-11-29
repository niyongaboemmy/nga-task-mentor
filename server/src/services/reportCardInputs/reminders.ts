import { Op, QueryTypes } from "sequelize";
import { sequelize } from "../../config/database";
import { ReportCycle } from "../../models/ReportCardWorkflow.model";
import { ReportCardTemplate, ReportCardTemplateAudit, ReportCardTemplateVersion, ReportCycleResponsibility } from "../../models/ReportCardTemplate.models";
import { allTenants } from "../../tenancy/jobs";
import { appUrl } from "../../integration/homeSummary";
import { misServiceCall, reminderSyncDisabledReason, SOURCE_APP } from "../reminderSync";
import { studioEnabled } from "../reportCardTemplates/flags";
import { hasNotification, notify } from "../reportCardTemplates/notifications";
import { usersWithPermission } from "../reportCardTemplates/people";
import { notifyStaleDrafts } from "../reportCardTemplates/repository";
import { NOTIFY_MESSAGES, describeItems } from "../reportCardTemplates/strings";
import { canonicalJson } from "../reportCardTemplates/definition";
import { schoolDay, schoolHour, QUIET_END_H } from "../reportCardTemplates/notifications";
import { TEMPLATE_PERMISSION } from "../reportCardTemplates/repository";
import { loadCycleContext, type CycleContext } from "./context";
import { readCells } from "./values";

/**
 * Missing-data reminders (plan §11.3, decision 9), every 30 minutes in every
 * tenant whose Studio is on (the same setInterval + allTenants pattern as
 * the report card publish sweep):
 *
 *  open        once, when a cycle with a deadline still has required items missing
 *  d3 / d1     3 days and 1 day before the deadline, to each responsible person
 *  escalation  48 h before, a summary to the reviewers (class teacher / DoS)
 *
 * Each stage is sent once per person per cycle (stage-keyed notification
 * groups); quiet hours hold them until 07:00. The d3 / d1 stages also go to
 * the MIS Reminder Hub as kind `report_card_data_missing` (the MIS must
 * accept that source type; until it does MIS refuses the item and it is
 * logged). Subject-teacher items go to the teachers recorded for the cycle
 * (report_cycle_responsibilities, filled whenever staff open the grid);
 * class-teacher items, which have no recorded owner, go to the reviewers.
 *
 * Each person's notice names their own items ("18 comments to write by
 * Fri"). A publish that adds required items notifies the people of every
 * open cycle using the template (notifyRequirementsAdded). Stale template
 * drafts also go to the Reminder Hub (kind report_card_template_stale), and
 * reviewers / approvers get one daily digest after 07:00 of escalations and
 * publishes (runDailyDigest).
 */

const EVERY_MS = 30 * 60 * 1000;
const FIRST_DELAY_MS = 90 * 1000;
const HORIZON_DAYS = 30;
export const REMINDER_HUB_KIND = "report_card_data_missing";
export const STALE_DRAFT_HUB_KIND = "report_card_template_stale";
const STALE_DRAFT_DAYS = 14;
let timer: NodeJS.Timeout | null = null;
let first: NodeJS.Timeout | null = null;

type Stage = "open" | "d3" | "d1";

export function stageFor(hoursLeft: number): Stage | null {
  if (hoursLeft <= 0) return null;
  if (hoursLeft <= 24) return "d1";
  if (hoursLeft <= 72) return "d3";
  return "open";
}

const dueLabel = (d: Date) => new Date(d.getTime() + 2 * 3600_000).toISOString().slice(0, 10);
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Fri" within the week, else "12 Dec" (school time). */
export function dueText(d: Date, now = new Date()): string {
  const local = new Date(d.getTime() + 2 * 3600_000);
  const days = (d.getTime() - now.getTime()) / 86_400_000;
  return days < 6.5 ? WEEKDAYS[local.getUTCDay()] : `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]}`;
}

export interface MissingByPerson {
  perPerson: Map<number, number>;
  /** user id -> requirement kind -> missing count ("18 comments and 2 decisions"). */
  kinds: Map<number, Map<string, number>>;
  total: number;
}

/** Missing required items per local user for one cycle. */
export async function missingByPerson(ctx: CycleContext): Promise<MissingByPerson> {
  const cards = (await readCells(ctx)).filter((c) => c.status === "draft");
  const responsibilities = await ReportCycleResponsibility.findAll({ where: { cycle_id: ctx.cycle.id }, raw: true });
  const reviewers = await usersWithPermission(["REPORT_CARDS_REVIEW"]);
  const perPerson = new Map<number, number>();
  const kinds = new Map<number, Map<string, number>>();
  let total = 0;
  const add = (ids: number[], kind: string) =>
    ids.forEach((id) => {
      perPerson.set(id, (perPerson.get(id) ?? 0) + 1);
      if (!kinds.has(id)) kinds.set(id, new Map());
      const k = kinds.get(id)!;
      k.set(kind, (k.get(kind) ?? 0) + 1);
    });
  for (const cc of cards) {
    for (const cell of Object.values(cc.cells)) {
      if (!cell.required || !["missing", "invalid", "draft"].includes(cell.state)) continue;
      const r = ctx.requirements.find((x) => x.key === cell.requirement);
      if (!r || r.kind === "marks" || r.kind === "attendance" || r.level.startsWith("school") || r.level === "subject") continue;
      total++;
      if (r.entered_by === "subject_teacher") {
        const owners = (responsibilities as any[]).filter((x) => x.role === "subject_teacher" && (cell.subject_id == null || Number(x.subject_id) === cell.subject_id)).map((x) => Number(x.user_id));
        add(owners.length ? [...new Set(owners)] : reviewers, r.kind);
      } else add(reviewers, r.kind);
    }
  }
  return { perPerson, kinds, total };
}

async function misIdsOf(localIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (!localIds.length) return out;
  const rows = await sequelize.query<{ id: number; mis_user_id: number | null }>(`SELECT id, mis_user_id FROM users WHERE id IN (:ids)`, { replacements: { ids: localIds }, type: QueryTypes.SELECT });
  for (const r of rows) if (r.mis_user_id != null) out.set(Number(r.id), Number(r.mis_user_id));
  return out;
}

async function pushReminderHub(cycle: ReportCycle, stage: Stage, people: Map<number, number>, deadline: Date): Promise<void> {
  if (stage !== "d3" && stage !== "d1") return;
  const mis = await misIdsOf([...people.keys()]);
  const items = [...people.entries()]
    .filter(([id]) => mis.has(id))
    .map(([id, n]) => ({
      source_app: SOURCE_APP,
      source_type: REMINDER_HUB_KIND,
      external_id: `rc-missing-${cycle.id}-${stage}-${mis.get(id)}`,
      title: NOTIFY_MESSAGES.missing(cycle.class_name ?? `Class ${cycle.class_group_id}`, n, dueLabel(deadline)).title.slice(0, 191),
      starts_at: new Date().toISOString(),
      ends_at: deadline.toISOString(),
      link: `${appUrl()}/report-cards?cycle=${cycle.id}&missing=1`,
      location: null,
      critical: stage === "d1",
      audience_user_ids: [mis.get(id)!],
    }));
  await pushHubItems(items);
}

/** PUT /reminders/sources/batch on the MIS; refusals are logged, never thrown. */
async function pushHubItems(items: unknown[]): Promise<void> {
  if (!items.length || reminderSyncDisabledReason()) return;
  try {
    const res = await misServiceCall("PUT", "/reminders/sources/batch", { items });
    if (res.status < 200 || res.status >= 300) console.warn(`[report-card-reminders] Reminder Hub refused ${items.length} item(s) (HTTP ${res.status})`);
  } catch (e: any) {
    console.warn("[report-card-reminders] Reminder Hub push failed:", e?.message ?? e);
  }
}

/** Stale template drafts as Reminder Hub items for the person who last edited them (idempotent by external_id). */
export async function pushStaleDraftsToHub(): Promise<number> {
  if (reminderSyncDisabledReason()) return 0;
  const cutoff = new Date(Date.now() - STALE_DRAFT_DAYS * 86_400_000);
  const templates = await ReportCardTemplate.findAll({
    where: { status: { [Op.ne]: "archived" }, draft_updated_at: { [Op.lte]: cutoff }, draft_updated_by: { [Op.ne]: null } },
  });
  const stale: Array<{ t: ReportCardTemplate; userId: number }> = [];
  for (const t of templates) {
    if (!t.draft_definition) continue;
    const live = t.current_version_id ? await ReportCardTemplateVersion.findByPk(t.current_version_id, { attributes: ["definition"] }) : null;
    if (live && canonicalJson(t.draft_definition) === canonicalJson(live.definition)) continue;
    stale.push({ t, userId: t.draft_updated_by! });
  }
  const mis = await misIdsOf([...new Set(stale.map((x) => x.userId))]);
  const items = stale
    .filter((x) => mis.has(x.userId))
    .map(({ t, userId }) => ({
      source_app: SOURCE_APP,
      source_type: STALE_DRAFT_HUB_KIND,
      external_id: `rc-template-stale-${t.id}-${new Date(t.draft_updated_at!).toISOString().slice(0, 10)}`,
      title: NOTIFY_MESSAGES.staleDraftHub(t.name).slice(0, 191),
      starts_at: new Date().toISOString(),
      ends_at: null,
      link: `${appUrl()}/report-cards/templates/${t.id}`,
      location: null,
      critical: false,
      audience_user_ids: [mis.get(userId)!],
    }));
  await pushHubItems(items);
  return items.length;
}

export async function runReminderPass(now = new Date()): Promise<{ cycles: number; sent: number }> {
  const horizon = new Date(now.getTime() + HORIZON_DAYS * 86_400_000);
  const cycles = await ReportCycle.findAll({
    where: {
      [Op.or]: [
        { review_due_at: { [Op.gt]: now, [Op.lte]: horizon } },
        { review_due_at: { [Op.is]: null } as any, marks_due_at: { [Op.gt]: now, [Op.lte]: horizon } },
      ],
    },
  });
  let sent = 0;
  const reviewers = await usersWithPermission(["REPORT_CARDS_REVIEW"]);
  for (const cycle of cycles) {
    try {
      const deadline = (cycle.review_due_at ?? cycle.marks_due_at)!;
      const hoursLeft = (deadline.getTime() - now.getTime()) / 3600_000;
      const stage = stageFor(hoursLeft);
      if (!stage) continue;
      const ctx = await loadCycleContext(null, cycle);
      if (!ctx.cards.length) continue;
      const { perPerson, kinds, total } = await missingByPerson(ctx);
      if (!total) continue;
      const due = dueText(deadline, now);
      const cls = cycle.class_name ?? `Class ${cycle.class_group_id}`;
      const link = `/report-cards?cycle=${cycle.id}&missing=1`;
      const fresh = new Map<number, number>();
      for (const [userId, n] of perPerson) {
        const group = { kind: "data_missing", scope: `cycle:${cycle.id}:${stage}`, perDay: false };
        if (await hasNotification(userId, group)) continue;
        sent += await notify([userId], { ...group, ...NOTIFY_MESSAGES.myItems(cls, describeItems(kinds.get(userId) ?? new Map([["item", n]])), due), link, severity: stage === "d1" ? "critical" : stage === "d3" ? "warning" : "info", respectQuietHours: true, data: { cycle_id: cycle.id, missing: n } });
        fresh.set(userId, n);
      }
      if (fresh.size) await pushReminderHub(cycle, stage, fresh, deadline);
      if (hoursLeft <= 48) {
        const group = { kind: "data_missing_escalation", scope: `cycle:${cycle.id}`, perDay: false };
        const to = [];
        for (const r of reviewers) if (!(await hasNotification(r, group))) to.push(r);
        sent += await notify(to, { ...group, ...NOTIFY_MESSAGES.escalation(cls, total), link, severity: "critical", respectQuietHours: true, data: { cycle_id: cycle.id, missing: total } });
      }
    } catch (e: any) {
      console.warn(`[report-card-reminders] cycle ${cycle.id}:`, e?.message ?? e);
    }
  }
  return { cycles: cycles.length, sent };
}

/**
 * A publish added required items: tell the people of every open cycle whose
 * class now uses the template what they must enter (once per cycle and
 * version). Runs after the response; never throws.
 */
export async function notifyRequirementsAdded(templateId: number, templateName: string, version: number, classes: Array<{ class_group_id: number; term: string; academic_year: string }>): Promise<number> {
  let sent = 0;
  for (const c of classes) {
    try {
      const cycle = await ReportCycle.findOne({ where: { class_group_id: c.class_group_id, term: c.term, academic_year: c.academic_year } });
      if (!cycle) continue;
      const ctx = await loadCycleContext(null, cycle);
      if (!ctx.cards.length || ctx.template?.template_id !== templateId) continue;
      const { kinds } = await missingByPerson(ctx);
      const deadline = cycle.review_due_at ?? cycle.marks_due_at ?? null;
      const cls = cycle.class_name ?? `Class ${cycle.class_group_id}`;
      for (const [userId, k] of kinds) {
        const group = { kind: "requirements_added", scope: `cycle:${cycle.id}:v${version}`, perDay: false };
        if (await hasNotification(userId, group)) continue;
        sent += await notify([userId], {
          ...group,
          ...NOTIFY_MESSAGES.requirementsAdded(cls, describeItems(k), deadline ? dueText(deadline) : null, templateName),
          link: `/report-cards?cycle=${cycle.id}&missing=1`,
          severity: "info",
          respectQuietHours: true,
          data: { cycle_id: cycle.id, template_id: templateId, version },
        });
      }
    } catch (e: any) {
      console.warn(`[report-card-reminders] requirements notice for class ${c.class_group_id}:`, e?.message ?? e);
    }
  }
  return sent;
}

/**
 * One digest per school day for reviewers, approvers and template managers,
 * sent from 07:00: cycles inside the 48 h escalation window with items
 * missing, and templates published in the last day. Nothing to report, no
 * digest.
 */
export async function runDailyDigest(now = new Date()): Promise<number> {
  if (schoolHour(now) < QUIET_END_H) return 0;
  const group = { kind: "daily_digest", scope: `digest:${schoolDay(now)}`, perDay: false };
  const to = await usersWithPermission(["REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", TEMPLATE_PERMISSION]);
  const pending: number[] = [];
  for (const u of to) if (!(await hasNotification(u, group))) pending.push(u);
  if (!pending.length) return 0;
  const soon = new Date(now.getTime() + 48 * 3600_000);
  const cycles = await ReportCycle.findAll({
    where: {
      [Op.or]: [
        { review_due_at: { [Op.gt]: now, [Op.lte]: soon } },
        { review_due_at: { [Op.is]: null } as any, marks_due_at: { [Op.gt]: now, [Op.lte]: soon } },
      ],
    },
  });
  let escalations = 0;
  for (const cycle of cycles) {
    try {
      const ctx = await loadCycleContext(null, cycle);
      if (ctx.cards.length && (await missingByPerson(ctx)).total > 0) escalations++;
    } catch {
      /* one broken cycle must not stop the digest */
    }
  }
  const publishes = await ReportCardTemplateAudit.count({ where: { action: "publish", created_at: { [Op.gte]: new Date(now.getTime() - 86_400_000) } } as any });
  if (!escalations && !publishes) return 0;
  return notify(pending, { ...group, ...NOTIFY_MESSAGES.digest(escalations, publishes), link: "/report-cards", severity: escalations ? "warning" : "info", data: { escalations, publishes } });
}

/** Started from src/index.ts after listen. Off with REPORT_CARD_STUDIO_JOBS=off. */
export function startReportCardStudioJobs(): void {
  if (process.env.REPORT_CARD_STUDIO_JOBS === "off" || process.env.NODE_ENV === "test" || timer) return;
  const run = () =>
    void allTenants("report-card-studio", async () => {
      if (!(await studioEnabled())) return;
      const r = await runReminderPass();
      const stale = await notifyStaleDrafts();
      const hub = await pushStaleDraftsToHub().catch(() => 0);
      const digest = await runDailyDigest().catch(() => 0);
      if (r.sent || stale || hub || digest)
        console.log(`[report-card-studio] reminders: ${r.sent} sent over ${r.cycles} cycle(s); stale-draft notices: ${stale} (hub ${hub}); digests: ${digest}`);
    });
  first = setTimeout(run, FIRST_DELAY_MS);
  first.unref?.();
  timer = setInterval(run, EVERY_MS);
  timer.unref?.();
}

export function stopReportCardStudioJobs(): void {
  if (timer) clearInterval(timer);
  if (first) clearTimeout(first);
  timer = null;
  first = null;
}
