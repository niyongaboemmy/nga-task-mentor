import axios from "axios";
import { clientBasicAuth, misTimeoutMs } from "../access/misClient";
import { decideCardAccess, type AccessAction, type AccessCode, type CardAccessFacts } from "./reportCardRelease";
import type { ReleaseSettings } from "./tenantSettings";

/**
 * A parent's access to a child's report cards.
 *
 * The parent-child link, and what it covers, is the school's decision in MIS
 * (Parent requests): term cards, the year card, and optionally an end date.
 * Task Mentor never keeps a copy: every request asks MIS (fetchParentAccess,
 * with this app's own credentials, not the parent's token), then the card's
 * own release rules apply as for any parent (decideCardAccess: published, the
 * class's "Parents" switch for THAT term, the student's holds).
 *
 * Everything here that decides is pure, so the whole matrix is unit tested
 * (__tests__/parentCardAccess.test.ts). Refusal is the default: no link, an
 * unknown student, a failed MIS call or a missing card all refuse.
 */

export interface ParentLink {
  /** The child's MIS user id (report_cards.student_id). */
  student_id: number;
  status: "ACTIVE" | "ENDED";
  /** May open the card of a single term. */
  term_cards: boolean;
  /** May open the year card (all terms combined). */
  year_card: boolean;
  /** Last day of access, "YYYY-MM-DD" (inclusive), or null = no end. */
  valid_until: string | null;
}

export type ParentLinkCode = "NO_LINK" | "LINK_ENDED" | "LINK_EXPIRED" | "TERM_NOT_INCLUDED" | "YEAR_NOT_INCLUDED";
export type ParentCode = ParentLinkCode | AccessCode | "YEAR_NOT_READY";
export type ParentDecision = { allowed: true } | { allowed: false; code: ParentCode; message: string };

const no = (code: ParentCode, message: string): ParentDecision => ({ allowed: false, code, message });
const OK: ParentDecision = { allowed: true };

/** Today as "YYYY-MM-DD" in UTC (the end date is a calendar day, compared as text). */
export const dayOf = (now: Date): string => now.toISOString().slice(0, 10);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Does the school's approval cover this kind of card today? */
export function decideParentLink(kind: "term" | "year", link: ParentLink | null | undefined, now: Date): ParentDecision {
  if (!link) return no("NO_LINK", "You are not approved to see this learner's report cards.");
  if (link.status !== "ACTIVE") return no("LINK_ENDED", "The school ended your access to this learner's report cards.");
  if (link.valid_until != null) {
    // A date the school could not have saved refuses, it is never read as "no end".
    if (!DAY.test(link.valid_until) || link.valid_until < dayOf(now)) return no("LINK_EXPIRED", "Your access to this learner's report cards has ended. Ask the school to renew it.");
  }
  if (kind === "term" && link.term_cards !== true) return no("TERM_NOT_INCLUDED", "Your access covers the year card only, not the term cards.");
  if (kind === "year" && link.year_card !== true) return no("YEAR_NOT_INCLUDED", "Your access covers the term cards only, not the year card.");
  return OK;
}

/** One term card: the link first, then the card's own rules as the parent audience. */
export function decideParentTerm(
  action: AccessAction,
  link: ParentLink | null | undefined,
  card: CardAccessFacts | null | undefined,
  settings: ReleaseSettings | null | undefined,
  now: Date,
): ParentDecision {
  const l = decideParentLink("term", link, now);
  if (!l.allowed) return l;
  if (!card || !settings) return no("NOT_PUBLISHED", "This report card isn't published yet.");
  return decideCardAccess(action, "parent", card, settings);
}

export interface YearTerm {
  term: string;
  card: CardAccessFacts | null;
  settings: ReleaseSettings | null;
}

/**
 * The year card: every term of the year must have a card the parent may open.
 * A term that is missing or not published means the year isn't ready (a year
 * card from two of three terms would show a wrong yearly result); a term the
 * school blocked for parents (switch off, hold) blocks the year with that reason.
 */
export function decideParentYear(action: AccessAction, link: ParentLink | null | undefined, terms: YearTerm[], now: Date): ParentDecision {
  const l = decideParentLink("year", link, now);
  if (!l.allowed) return l;
  if (!terms.length) return no("YEAR_NOT_READY", "The year card isn't ready yet.");
  let notReady = false;
  for (const t of terms) {
    if (!t.card || !t.settings) {
      notReady = true;
      continue;
    }
    const d = decideCardAccess("view", "parent", t.card, t.settings);
    if (!d.allowed) {
      if (d.code === "NOT_PUBLISHED") notReady = true;
      else return no(d.code, d.message);
    }
  }
  if (notReady) return no("YEAR_NOT_READY", "The year card is ready when every term's card is published.");
  if (action !== "view") {
    for (const t of terms) {
      const d = decideCardAccess(action, "parent", t.card!, t.settings!);
      if (!d.allowed) return no(d.code, d.message);
    }
  }
  return OK;
}

// ─── What MIS says ───────────────────────────────────────────────────────────

export interface ParentAccess {
  parent_id: number;
  /** False when the parent's account is not active: nothing may be opened. */
  active: boolean;
  links: ParentLink[];
  /** The school's academic years with their term names, newest first. */
  years: Array<{ id: number; name: string; current: boolean; terms: string[] }>;
}

export class ParentAccessUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParentAccessUnavailable";
  }
}

const bool = (v: unknown): boolean => v === true;

/** Only well-formed rows are kept; anything else is dropped (and so refuses). */
export function normalizeParentAccess(parentId: number, raw: any): ParentAccess {
  const links: ParentLink[] = [];
  const seen = new Set<number>();
  for (const r of Array.isArray(raw?.links) ? raw.links : []) {
    const id = Number(r?.student_id);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    const until = r?.valid_until == null ? null : String(r.valid_until).slice(0, 10);
    links.push({ student_id: id, status: r?.status === "ACTIVE" ? "ACTIVE" : "ENDED", term_cards: bool(r?.term_cards), year_card: bool(r?.year_card), valid_until: until });
  }
  const years = (Array.isArray(raw?.years) ? raw.years : [])
    .map((y: any) => ({
      id: Number(y?.id),
      name: String(y?.name ?? "").trim(),
      current: bool(y?.current),
      terms: (Array.isArray(y?.terms) ? y.terms : []).map((t: any) => String(t ?? "").trim()).filter(Boolean),
    }))
    .filter((y: any) => Number.isInteger(y.id) && y.name);
  return { parent_id: parentId, active: Number(raw?.parent_id) === parentId && bool(raw?.active), links, years };
}

type Fetcher = (parentId: number) => Promise<unknown>;
let fetcher: Fetcher | null = null;
/** Tests only: answer for MIS. */
export const setParentAccessFetcher = (f: Fetcher | null) => {
  fetcher = f;
};

/**
 * The parent's links, straight from MIS, for the school of the current request
 * (the shared axios instance adds X-NGA-Tenant). Never cached: an approval
 * the school just ended must stop working on the next request.
 */
export async function fetchParentAccess(parentId: number): Promise<ParentAccess> {
  if (fetcher) return normalizeParentAccess(parentId, await fetcher(parentId));
  const auth = clientBasicAuth();
  const base = (process.env.NGA_MIS_BASE_URL || "").replace(/\/+$/, "");
  if (!auth || !base) throw new ParentAccessUnavailable("MIS connection is not configured");
  try {
    const r = await axios.get(`${base}/families/service/report-access/${parentId}`, { headers: { Authorization: auth }, timeout: Math.max(misTimeoutMs(), 5000) });
    if (!r.data?.success || !r.data?.data) throw new Error("unexpected answer");
    return normalizeParentAccess(parentId, r.data.data);
  } catch (e: any) {
    throw new ParentAccessUnavailable(e?.message ?? "MIS did not answer");
  }
}

type StaffFetcher = (misToken: string, studentId: number) => Promise<unknown>;
let staffFetcher: StaffFetcher | null = null;
/** Tests only: answer for MIS (null data = refused). */
export const setStaffCardCheck = (f: StaffFetcher | null) => {
  staffFetcher = f;
};

/**
 * May the person holding this MIS token look at this learner's cards from the
 * MIS Parents page? MIS decides (PARENT_ACCESS_MANAGE, and a learner who is on
 * that page). The school's years and terms, or null when MIS says no. Asked on
 * every request, never cached: a right taken away stops at once.
 */
export async function fetchStaffCardCheck(misToken: string, studentId: number): Promise<ParentAccess["years"] | null> {
  let data: any;
  if (staffFetcher) data = await staffFetcher(misToken, studentId);
  else {
    const base = (process.env.NGA_MIS_BASE_URL || "").replace(/\/+$/, "");
    if (!base || !misToken) throw new ParentAccessUnavailable("MIS connection is not configured");
    try {
      const r = await axios.get(`${base}/school/parent-access/cards/${studentId}/check`, { headers: { Authorization: `Bearer ${misToken}` }, timeout: Math.max(misTimeoutMs(), 5000) });
      if (!r.data?.success || !r.data?.data) throw new Error("unexpected answer");
      data = r.data.data;
    } catch (e: any) {
      const status = Number(e?.response?.status);
      if (status >= 400 && status < 500 && status !== 429) return null;
      throw new ParentAccessUnavailable(e?.message ?? "MIS did not answer");
    }
  }
  // The answer must be about this learner; anything else refuses.
  return data && Number(data.student_id) === studentId ? normalizeParentAccess(0, data).years : null;
}

/** The link to one child, if the parent's account is active. */
export const linkTo = (access: ParentAccess, studentId: number): ParentLink | null => (access.active ? (access.links.find((l) => l.student_id === studentId) ?? null) : null);
