import { AppSetting } from "../models";
import { tk } from "../tenancy/keys";
import { periodKey } from "./reportCardSubjectTerms";
import { RELEASE_FIELDS, type ReleaseField } from "./tenantSettings";

/**
 * The whole school's own release settings for one academic year, and for one
 * term of it. They sit between the school's default (every year) and a
 * grade's or a class's own setting:
 *
 *   class -> grade -> this term -> this year -> school default
 *
 * So the office can close (or open) students' access to the report cards of
 * one term or of a whole year without touching any other period.
 *
 * Kept as one JSON value per school in app_settings (no migration):
 *   { "<year>": { field: bool }, "<year>|<term>": { field: bool } }
 * Only own values are stored; a missing field follows the level above.
 */

export const PERIOD_RELEASE_KEY = "report_card.period_release";
// Short: another server process must see a switch soon after it is made.
const TTL_MS = 15_000;

export type PeriodValues = Partial<Record<ReleaseField, boolean | null>>;
type PeriodMap = Record<string, Partial<Record<ReleaseField, boolean>>>;

const cache = new Map<string, { at: number; map: PeriodMap }>();
const cacheKey = () => tk("report-card-period-release");

/** The key of a whole academic year, however the name is spaced or cased. */
export const yearKey = (academicYear: string | null | undefined) => String(academicYear ?? "").replace(/\s+/g, "").toLowerCase();

function clean(raw: unknown): PeriodMap {
  const out: PeriodMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, values] of Object.entries(raw as Record<string, unknown>)) {
    if (!values || typeof values !== "object" || Array.isArray(values)) continue;
    const own: Partial<Record<ReleaseField, boolean>> = {};
    for (const f of RELEASE_FIELDS) {
      const v = (values as Record<string, unknown>)[f];
      if (typeof v === "boolean") own[f] = v;
    }
    if (Object.keys(own).length) out[key] = own;
  }
  return out;
}

async function load(): Promise<PeriodMap> {
  const key = cacheKey();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.map;
  let map: PeriodMap = {};
  try {
    const row: any = await AppSetting.findByPk(PERIOD_RELEASE_KEY);
    map = row?.value ? clean(JSON.parse(row.value)) : {};
  } catch {
    // No database (scripts, unit tests) or a broken value: nothing is set per period.
    map = {};
  }
  cache.set(key, { at: Date.now(), map });
  return map;
}

const nullable = (own: Partial<Record<ReleaseField, boolean>> | undefined): PeriodValues => {
  const out: PeriodValues = {};
  for (const f of RELEASE_FIELDS) out[f] = typeof own?.[f] === "boolean" ? own[f] : null;
  return out;
};

export interface PeriodRelease {
  term: PeriodValues;
  year: PeriodValues;
}

/** A reader of the term's and the year's own values, for several periods at once. */
export async function periodReleaseReader(): Promise<(term: string | null | undefined, academicYear: string | null | undefined) => PeriodRelease> {
  const map = await load();
  return (term, academicYear) => ({
    term: nullable(term && academicYear ? map[periodKey(term, academicYear)] : undefined),
    year: nullable(academicYear ? map[yearKey(academicYear)] : undefined),
  });
}

export async function periodReleaseFor(term: string | null | undefined, academicYear: string | null | undefined): Promise<PeriodRelease> {
  return (await periodReleaseReader())(term, academicYear);
}

/** Test hook. */
export function forgetPeriodRelease() {
  cache.clear();
}

/**
 * Sets (true / false) or removes (null) the school's own values for a term or
 * a whole year. Returns the values before and after.
 */
export async function setPeriodRelease(
  scope: "term" | "year",
  term: string,
  academicYear: string,
  patch: PeriodValues,
  by: number | null,
): Promise<{ before: PeriodValues; after: PeriodValues }> {
  cache.delete(cacheKey());
  const map = { ...(await load()) };
  const key = scope === "year" ? yearKey(academicYear) : periodKey(term, academicYear);
  const own = { ...(map[key] ?? {}) };
  const before = nullable(own);
  for (const f of RELEASE_FIELDS) {
    const v = patch[f];
    if (v === undefined) continue;
    if (typeof v === "boolean") own[f] = v;
    else delete own[f];
  }
  if (Object.keys(own).length) map[key] = own;
  else delete map[key];
  await AppSetting.upsert({ key: PERIOD_RELEASE_KEY, value: JSON.stringify(map), updated_by: by, updated_at: new Date() } as any);
  cache.delete(cacheKey());
  return { before, after: nullable(own) };
}
