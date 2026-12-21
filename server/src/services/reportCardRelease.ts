import type { Request } from "express";
import { Op } from "sequelize";
import { ReportCardControlEvent, ReportCardScopeSetting } from "../models/ReportCardWorkflow.model";
import {
  DEFAULT_RELEASE_SETTINGS,
  RELEASE_FIELDS,
  getReportCardScheme,
  type ReleaseField,
  type ReleaseSettings,
} from "./tenantSettings";
import { periodReleaseReader, type PeriodRelease } from "./reportCardPeriodRelease";
import { actorName, cardStudentTarget, isCardAdmin, isOwnStudent, scopedAllow, userPermissions } from "../utils/reportCardAccess";

/**
 * Report card controls (REPORT_CARD_CONTROLS_PLAN.md): the one place that
 * decides who may view, download or print a card. Approval and publishing
 * say the card is official; these rules say who gets to see it.
 *
 *   settings   the school's default (report_card.scheme.release), which the
 *              school may override for one year or one term
 *              (services/reportCardPeriodRelease.ts), and then a grade and
 *              a class per term
 *   holds      per student: view, download, print (report_cards.*_hold)
 *
 * The decision itself is pure (decideCardAccess, resolveRelease); the loaders
 * below feed it.
 */

/** Who is asking, as far as a card is concerned. */
export type Audience = "admin" | "manager" | "teacher" | "student" | "parent";
export type AccessAction = "view" | "download" | "print";
export type AccessCode = "NO_CARD" | "NOT_PUBLISHED" | "AUDIENCE_OFF" | "VIEW_HELD" | "DOWNLOAD_OFF" | "DOWNLOAD_HELD" | "PRINT_HELD";

export interface CardAccessFacts {
  status: string;
  view_hold?: boolean | null;
  download_hold?: boolean | null;
  print_hold?: boolean | null;
  /** The student gets no report card this term (services/reportCardStudentsOff.ts). */
  no_card?: boolean | null;
}

export type AccessDecision = { allowed: true } | { allowed: false; code: AccessCode; message: string };

const refuse = (code: AccessCode, message: string): AccessDecision => ({ allowed: false, code, message });

/** What the student or the parent reads when "Can view" is off for the student (the school's own words). */
export const viewHeldMessage = (audience: "student" | "parent"): string =>
  `Access restricted: School requirements not yet met due to outstanding fees. Kindly clear the balance to access ${audience === "parent" ? "your child's" : "your"} results.`;

const AUDIENCE_FIELD: Record<"student" | "parent" | "teacher", ReleaseField> = {
  student: "audience_student",
  parent: "audience_parent",
  teacher: "audience_teacher",
};

/**
 * May this audience take this action on this card? The school's admins and
 * super admins always may: any card, any status, whatever the holds and
 * switches say. For everyone else the first refusal wins:
 *
 *   0. a student who gets no card this term: no PDF or print-out for anyone,
 *      and nothing for the student or the family; staff can still look;
 *   1. a print hold stops every PDF and print-out, for everyone;
 *   2. staff who review, approve or publish the card always see it;
 *   3. teachers work on unpublished cards; the published card follows their switch;
 *   4. students and parents: published, no hold on the student (its message comes
 *      before "not released yet"), their switch on;
 *      parents also need the students' switch on (they never see more than the learner).
 */
export function decideCardAccess(action: AccessAction, audience: Audience, card: CardAccessFacts, settings: ReleaseSettings): AccessDecision {
  if (audience === "admin") return { allowed: true };
  if (card.no_card && (action !== "view" || audience === "student" || audience === "parent")) {
    return refuse("NO_CARD", "No report card is issued for this student this term. Ask the school office.");
  }
  if (action !== "view" && card.print_hold) {
    return refuse("PRINT_HELD", "Printing this report card is on hold. Ask the school office.");
  }
  if (audience === "manager") return { allowed: true };
  if (audience === "teacher") {
    if (card.status === "published" && !settings.audience_teacher) {
      return refuse("AUDIENCE_OFF", "The school has not opened published report cards to teachers for this class.");
    }
    return { allowed: true };
  }
  if (card.status !== "published") return refuse("NOT_PUBLISHED", "This report card has not been published yet");
  // The hold first: its message says what the family has to do, whatever the switches say.
  if (card.view_hold) return refuse("VIEW_HELD", viewHeldMessage(audience));
  // A parent never sees more than the learner: a card closed to students is closed to parents too.
  if (audience === "parent" && !settings.audience_student) {
    return refuse("AUDIENCE_OFF", "The report card is ready, but the school has not released it to students and parents yet.");
  }
  if (!settings[AUDIENCE_FIELD[audience]]) {
    return refuse(
      "AUDIENCE_OFF",
      audience === "student" ? "Your report card is ready, but the school has not released it to students yet." : "The report card is ready, but the school has not released it to parents yet.",
    );
  }
  if (action === "view") return { allowed: true };
  if (!settings.student_download) return refuse("DOWNLOAD_OFF", "Downloading is not available for this class. You can read the card on screen.");
  if (card.download_hold) return refuse("DOWNLOAD_HELD", "Downloading this report card is on hold. Ask the school office.");
  return { allowed: true };
}

// ─── Settings: class -> grade -> school ──────────────────────────────────────

export type ReleaseSource = "class_group" | "grade" | "term" | "year" | "school";
export type ScopeValues = Partial<Record<ReleaseField, boolean | null>>;

export interface ReleaseResolution {
  settings: ReleaseSettings;
  sources: Record<ReleaseField, ReleaseSource>;
}

/**
 * The effective settings of a class: its own value, else its grade's, else the
 * school's for the term, else the school's for the year, else the school's default.
 */
export function resolveRelease(school: ReleaseSettings, grade?: ScopeValues | null, classGroup?: ScopeValues | null, period?: Partial<PeriodRelease> | null): ReleaseResolution {
  const settings = { ...DEFAULT_RELEASE_SETTINGS } as ReleaseSettings;
  const sources = {} as Record<ReleaseField, ReleaseSource>;
  for (const k of RELEASE_FIELDS) {
    const own = classGroup?.[k];
    const g = grade?.[k];
    if (typeof own === "boolean") {
      settings[k] = own;
      sources[k] = "class_group";
    } else if (typeof g === "boolean") {
      settings[k] = g;
      sources[k] = "grade";
    } else if (typeof period?.term?.[k] === "boolean") {
      settings[k] = period.term[k] as boolean;
      sources[k] = "term";
    } else if (typeof period?.year?.[k] === "boolean") {
      settings[k] = period.year[k] as boolean;
      sources[k] = "year";
    } else {
      settings[k] = school[k];
      sources[k] = "school";
    }
  }
  // "Count only students with all marks" is retired: whatever was stored, missing marks exclude nobody.
  settings.complete_marks_only = false;
  return { settings, sources };
}

/** The nullable values a scope row carries (null = inherit). */
export const scopeValuesOf = (row: ReportCardScopeSetting | null | undefined): ScopeValues => {
  const out: ScopeValues = {};
  for (const k of RELEASE_FIELDS) out[k] = row ? (row[k] == null ? null : !!row[k]) : null;
  return out;
};

export interface ReleaseSubject {
  class_group_id?: number | null;
  grade_id?: number | null;
  term: string;
  academic_year: string;
}

export type ReleaseResolver = (card: ReleaseSubject) => ReleaseResolution;

/**
 * A resolver for cards of the given periods: one query for the scope rows,
 * then every card resolves in memory. Cards without a class stamp take the
 * school's default.
 */
export async function releaseResolver(periods: Array<{ term: string; academic_year: string }>): Promise<ReleaseResolver> {
  const school = (await getReportCardScheme()).release;
  const periodOf = await periodReleaseReader();
  const keys = [...new Set(periods.map((p) => `${p.term}\u0000${p.academic_year}`))];
  const rows = keys.length
    ? await ReportCardScopeSetting.findAll({
        where: {
          [Op.or]: keys.map((k) => {
            const [term, academic_year] = k.split("\u0000");
            return { term, academic_year };
          }),
        },
      })
    : [];
  const by = new Map<string, ReportCardScopeSetting>();
  for (const r of rows) by.set(`${r.scope}:${r.scope_id}:${r.term}\u0000${r.academic_year}`, r);
  return (card) => {
    const p = `${card.term}\u0000${card.academic_year}`;
    const grade = card.grade_id != null ? by.get(`grade:${card.grade_id}:${p}`) : null;
    const cls = card.class_group_id != null ? by.get(`class_group:${card.class_group_id}:${p}`) : null;
    return resolveRelease(school, grade ? scopeValuesOf(grade) : null, cls ? scopeValuesOf(cls) : null, periodOf(card.term, card.academic_year));
  };
}

/** The effective release settings of one card. */
export async function releaseFor(card: ReleaseSubject): Promise<ReleaseSettings> {
  return (await releaseResolver([card]))(card).settings;
}

// ─── Who is asking ───────────────────────────────────────────────────────────

const MANAGER_CAPS = ["REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"];

/** Does the caller review, approve or publish this student's card? */
export async function isCardManager(req: Request, studentId: number): Promise<boolean> {
  const perms = userPermissions(req);
  return scopedAllow(req, {
    caps: MANAGER_CAPS,
    target: () => cardStudentTarget(req, studentId),
    legacy: MANAGER_CAPS.some((c) => perms.has(c)),
  });
}

/**
 * The caller's audience for a student's card, given the read access already
 * established (utils/reportCardAccess.reportCardReadAccess).
 */
export async function audienceFor(req: Request, studentId: number, access: { canViewAll: boolean }): Promise<Audience> {
  if (isCardAdmin(req)) return "admin";
  if (access.canViewAll) return (await isCardManager(req, studentId)) ? "manager" : "teacher";
  return (await isOwnStudent(req, studentId)) ? "student" : "parent";
}

// ─── Completeness ────────────────────────────────────────────────────────────

/** Marks mapped on a card that are neither recorded nor resolved absent / exempt. */
export const missingMarksOf = (g: { missingBySubject: Map<number, number> }): number => {
  let n = 0;
  for (const v of g.missingBySubject.values()) n += v;
  return n;
};

/** Does this card count in class averages and positions under these settings? */
/**
 * Always: a mark still missing never takes a student out of the class average
 * or the positions (owner rule, 21 Dec 2026). Only "no report card this term"
 * (services/reportCardStudentsOff.ts) leaves a student out. The arguments stay
 * so callers read the same.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const countsInClass = (_settings: ReleaseSettings, _g: { missingBySubject: Map<number, number> }): boolean => true;

// ─── Audit trail ─────────────────────────────────────────────────────────────

export interface ControlEventInput {
  report_card_id?: number | null;
  student_id?: number | null;
  scope: "school" | "year" | "term" | "grade" | "class_group" | "card";
  scope_id?: number | null;
  class_group_id?: number | null;
  term?: string | null;
  academic_year?: string | null;
  field: string;
  old_value: unknown;
  new_value: unknown;
  reason?: string | null;
}

const show = (v: unknown): string | null => (v == null ? null : typeof v === "boolean" ? (v ? "on" : "off") : String(v).slice(0, 60));

/** Write the trail of a change (who, what, from, to, why). Values that did not change are skipped. */
export async function recordControlEvents(req: Request, events: ControlEventInput[]): Promise<number> {
  const changed = events.filter((e) => show(e.old_value) !== show(e.new_value));
  if (!changed.length) return 0;
  const name = await actorName(req);
  const actorId = (req as any).user?.id ?? null;
  await ReportCardControlEvent.bulkCreate(
    changed.map((e) => ({
      report_card_id: e.report_card_id ?? null,
      student_id: e.student_id ?? null,
      scope: e.scope,
      scope_id: e.scope_id ?? null,
      class_group_id: e.class_group_id ?? null,
      term: e.term ?? null,
      academic_year: e.academic_year ?? null,
      field: e.field,
      old_value: show(e.old_value),
      new_value: show(e.new_value),
      reason: e.reason?.trim() ? e.reason.trim().slice(0, 500) : null,
      actor_id: actorId,
      actor_name: name,
    })) as any,
  );
  return changed.length;
}
