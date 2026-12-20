import { AppSetting } from "../models";
import { tk } from "../tenancy/keys";

/**
 * Subjects switched off on the report card for one term (school-wide).
 *
 * A subject that is not taught in a term (say Term 1 only) is switched off for
 * that term: it then counts in nothing built from report card marks that term
 * (subject totals, averages, positions, missing marks, completion, the class
 * and school reports, the printed card). Its marks and mappings stay saved and
 * count again when it is switched back on.
 *
 * Kept as one JSON value per school in app_settings:
 *   { "<academic year, no spaces>|<term number or name>": [subject ids] }
 * Only "off" is stored, so a subject nobody touched is on.
 */

export const SUBJECT_TERMS_KEY = "report_card.subjects_off";
// Short: another server process must see a switch soon after it is made.
const TTL_MS = 15_000;
const MAX_OFF_PER_TERM = 500;

type OffMap = Record<string, number[]>;
const cache = new Map<string, { at: number; map: OffMap }>();

/** "Term 3" / "Term III" / "Third term" -> 3 (same reading as the card's termIndex). */
function termNumber(term: string | null | undefined): number | null {
  const t = String(term ?? "").toLowerCase();
  const word: Record<string, number> = { first: 1, second: 2, third: 3, one: 1, two: 2, three: 3 };
  for (const [w, n] of Object.entries(word)) if (new RegExp(`\\b${w}\\b`).test(t)) return n;
  const roman = t.match(/\b(iii|ii|i)\b/);
  if (roman) return roman[1].length;
  const digit = t.match(/\b([1-4])\b/);
  return digit ? Number(digit[1]) : null;
}

/** One key per term of a year, however the names are spaced or cased ("2026 - 2027" = "2026-2027"). */
export function periodKey(term: string | null | undefined, academicYear: string | null | undefined): string {
  const year = String(academicYear ?? "").replace(/\s+/g, "").toLowerCase();
  const n = termNumber(term);
  return `${year}|${n ?? String(term ?? "").trim().toLowerCase()}`;
}

function clean(raw: unknown): OffMap {
  const out: OffMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, ids] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(ids)) continue;
    const list = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
    if (list.length) out[key] = list;
  }
  return out;
}

async function load(): Promise<OffMap> {
  const key = tk("report-card-subjects-off");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.map;
  let map: OffMap = {};
  try {
    const row: any = await AppSetting.findByPk(SUBJECT_TERMS_KEY);
    map = row?.value ? clean(JSON.parse(row.value)) : {};
  } catch {
    // No database (scripts, unit tests) or a broken value: every subject is on.
    map = {};
  }
  cache.set(key, { at: Date.now(), map });
  return map;
}

const EMPTY: ReadonlySet<number> = new Set<number>();

/** The subjects switched off for this term (empty when none, or when the term is unknown). */
export async function subjectsOffFor(term: string | null | undefined, academicYear: string | null | undefined): Promise<ReadonlySet<number>> {
  if (!term || !academicYear) return EMPTY;
  const ids = (await load())[periodKey(term, academicYear)];
  return ids?.length ? new Set(ids) : EMPTY;
}

/** The off lists of several terms at once, keyed by periodKey. */
export async function subjectsOffByPeriod(): Promise<(term: string | null | undefined, academicYear: string | null | undefined) => ReadonlySet<number>> {
  const map = await load();
  const sets = new Map<string, ReadonlySet<number>>();
  return (term, academicYear) => {
    if (!term || !academicYear) return EMPTY;
    const key = periodKey(term, academicYear);
    let set = sets.get(key);
    if (!set) {
      set = map[key]?.length ? new Set(map[key]) : EMPTY;
      sets.set(key, set);
    }
    return set;
  };
}

/** Listeners that hold a subject list in a cache of their own (dashboards, reports). */
const onChange: Array<() => void> = [];
export function onSubjectTermsChanged(fn: () => void) {
  onChange.push(fn);
}

/**
 * Switches subjects on or off for one term. Returns the ids whose state
 * really changed, and the term's off list after the change.
 */
export async function setSubjectsForTerm(
  subjectIds: number[],
  term: string,
  academicYear: string,
  enabled: boolean,
  by: number | null,
): Promise<{ changed: number[]; off: number[] }> {
  const ids = [...new Set(subjectIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  cache.delete(tk("report-card-subjects-off"));
  const map = { ...(await load()) };
  const key = periodKey(term, academicYear);
  const before = new Set(map[key] ?? []);
  const after = new Set(before);
  for (const id of ids) enabled ? after.delete(id) : after.add(id);
  const changed = ids.filter((id) => before.has(id) !== after.has(id));
  if (after.size > MAX_OFF_PER_TERM) throw Object.assign(new Error(`At most ${MAX_OFF_PER_TERM} subjects can be switched off for a term.`), { status: 400 });
  const off = [...after].sort((a, b) => a - b);
  if (changed.length) {
    if (off.length) map[key] = off;
    else delete map[key];
    await AppSetting.upsert({ key: SUBJECT_TERMS_KEY, value: JSON.stringify(map), updated_by: by, updated_at: new Date() } as any);
    cache.delete(tk("report-card-subjects-off"));
    for (const fn of onChange) {
      try {
        fn();
      } catch {
        // A cache that can't be cleared only stays stale for its own short life.
      }
    }
  }
  return { changed, off };
}

/** Every term's off list for a year: term key part (number or name) -> ids. */
export async function subjectsOffForYear(academicYear: string): Promise<Record<string, number[]>> {
  const prefix = `${String(academicYear ?? "").replace(/\s+/g, "").toLowerCase()}|`;
  const out: Record<string, number[]> = {};
  for (const [key, ids] of Object.entries(await load())) if (key.startsWith(prefix)) out[key.slice(prefix.length)] = ids;
  return out;
}

/** For tests: forget what was read. */
export function forgetSubjectTerms() {
  cache.clear();
}

/** The lists of a school directory that name subjects (kept loose so this file needs nothing from it). */
interface SubjectLists {
  subject_class_groups: Map<number, number[]>;
  subject_teachers: Map<number, any[]>;
  class_subject_teachers: Map<string, any[]>;
  class_group_subjects: Map<number, number[]>;
}

/**
 * The directory as one term sees it: the subjects switched off for the term
 * are in none of its subject lists. The same object comes back when nothing
 * is off, so the common case costs nothing.
 */
export function directoryWithout<T extends SubjectLists>(directory: T, off: ReadonlySet<number>): T {
  if (!off.size) return directory;
  return {
    ...directory,
    subject_class_groups: new Map([...directory.subject_class_groups].filter(([sid]) => !off.has(sid))),
    subject_teachers: new Map([...directory.subject_teachers].filter(([sid]) => !off.has(sid))),
    class_subject_teachers: new Map([...directory.class_subject_teachers].filter(([key]) => !off.has(Number(key.split(":")[1])))),
    class_group_subjects: new Map([...directory.class_group_subjects].map(([cg, ids]) => [cg, ids.filter((id) => !off.has(id))])),
  };
}
