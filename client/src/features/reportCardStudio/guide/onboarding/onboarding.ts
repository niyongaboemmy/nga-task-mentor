/**
 * First-run state per user (plan 10.1 / 10.2): whether the welcome was
 * answered and where the tour stands. Kept on the server per user (app
 * setting keyed by user id, GET/PUT /report-card-templates/onboarding) with
 * a browser copy keyed by school and person (storageKey). When the server
 * route is missing or fails, the browser copy is used alone.
 */
import axios from "../../../../utils/axiosConfig";
import { storageKey } from "../../../../tenancy/storageKey";
import { call } from "../../api/errors";

export type TourStatus = "never" | "active" | "ended" | "done";

export interface OnboardingState {
  version: 1;
  /** The welcome modal was answered (tour, ready card or skip). */
  welcomed: boolean;
  tour: {
    status: TourStatus;
    /** 0-based stop to resume at. */
    stop: number;
    /** Furthest 0-based stop reached (analytics). */
    furthest: number;
  };
  updated_at: string;
}

export const EMPTY_ONBOARDING: OnboardingState = { version: 1, welcomed: false, tour: { status: "never", stop: 0, furthest: 0 }, updated_at: new Date(0).toISOString() };

const BASE = "/report-card-templates/onboarding";
const LOCAL = "rcstudio.onboarding";
const STATUSES: TourStatus[] = ["never", "active", "ended", "done"];

/** Accepts anything and returns a valid state (bad input → empty). */
export function normalizeOnboarding(raw: unknown): OnboardingState {
  if (!raw || typeof raw !== "object") return { ...EMPTY_ONBOARDING };
  const r = raw as Partial<OnboardingState>;
  const t = (r.tour && typeof r.tour === "object" ? r.tour : {}) as Partial<OnboardingState["tour"]>;
  const int = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 100 ? (v as number) : 0);
  return {
    version: 1,
    welcomed: r.welcomed === true,
    tour: { status: STATUSES.includes(t.status as TourStatus) ? (t.status as TourStatus) : "never", stop: int(t.stop), furthest: int(t.furthest) },
    updated_at: typeof r.updated_at === "string" && !Number.isNaN(Date.parse(r.updated_at)) ? r.updated_at : EMPTY_ONBOARDING.updated_at,
  };
}

/** Combine two copies: answered and furthest are sticky; the newer copy decides the tour position. */
export function mergeOnboarding(a: OnboardingState, b: OnboardingState): OnboardingState {
  const newer = Date.parse(a.updated_at) >= Date.parse(b.updated_at) ? a : b;
  return {
    version: 1,
    welcomed: a.welcomed || b.welcomed,
    tour: { status: newer.tour.status, stop: newer.tour.stop, furthest: Math.max(a.tour.furthest, b.tour.furthest) },
    updated_at: newer.updated_at,
  };
}

export function readLocalOnboarding(): OnboardingState | null {
  try {
    const raw = window.localStorage.getItem(storageKey(LOCAL));
    return raw ? normalizeOnboarding(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeLocalOnboarding(s: OnboardingState): void {
  try {
    window.localStorage.setItem(storageKey(LOCAL), JSON.stringify(s));
  } catch {
    // Private mode or blocked storage: the server copy (if any) still holds it.
  }
}

export const onboardingApi = {
  get: () => call(async () => normalizeOnboarding((await axios.get<{ onboarding: unknown }>(BASE)).data?.onboarding)),
  put: (s: OnboardingState) => call(async () => normalizeOnboarding((await axios.put<{ onboarding: unknown }>(BASE, s)).data?.onboarding)),
};
