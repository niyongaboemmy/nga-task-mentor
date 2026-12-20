import type { Request } from "express";
import { AppSetting, User } from "../models";
import { resolveSelectedAcademicPeriodNames } from "../utils/misUtils";
import { tk } from "../tenancy/keys";
import { periodKey } from "./reportCardSubjectTerms";

/**
 * Students who get no report card for one term.
 *
 * A student who should not appear on the term's report cards (left during the
 * term, a visiting student, a registration kept for the record) is switched
 * off for that term in Report card settings > Student access. They are then
 * in nothing built for the term's cards: the class workbench and its missing
 * marks, the recording-completion and teacher dashboards, reminders, class
 * averages and positions, the school reports, and no card can be reviewed,
 * approved, published, opened by the family or printed for them. Their marks
 * stay saved and count again when the student is switched back on.
 *
 * Kept as one JSON value per school in app_settings (as the subjects are):
 *   { "<academic year, no spaces>|<term number or name>": [student MIS ids] }
 * Only "off" is stored, so a student nobody touched is on.
 */

export const STUDENTS_OFF_KEY = "report_card.students_off";
// Short: another server process must see a switch soon after it is made.
const TTL_MS = 15_000;
const MAX_OFF_PER_TERM = 2000;

type OffMap = Record<string, number[]>;
const cache = new Map<string, { at: number; map: OffMap }>();
const cacheKey = () => tk("report-card-students-off");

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
  const key = cacheKey();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.map;
  let map: OffMap = {};
  try {
    const row: any = await AppSetting.findByPk(STUDENTS_OFF_KEY);
    map = row?.value ? clean(JSON.parse(row.value)) : {};
  } catch {
    // No database (scripts, unit tests) or a broken value: every student is on.
    map = {};
  }
  cache.set(key, { at: Date.now(), map });
  return map;
}

const EMPTY: ReadonlySet<number> = new Set<number>();

/** The students (MIS ids) who get no card this term (empty when none, or when the term is unknown). */
export async function studentsOffFor(term: string | null | undefined, academicYear: string | null | undefined): Promise<ReadonlySet<number>> {
  if (!term || !academicYear) return EMPTY;
  const ids = (await load())[periodKey(term, academicYear)];
  return ids?.length ? new Set(ids) : EMPTY;
}

/** The off lists of several terms at once. */
export async function studentsOffByPeriod(): Promise<(term: string | null | undefined, academicYear: string | null | undefined) => ReadonlySet<number>> {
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

/** Test hook, and after a write from another module. */
export function forgetStudentsOff() {
  cache.clear();
}

/**
 * Switches students on or off the term's report cards. Returns the ids whose
 * state really changed, and the term's off list after the change.
 */
export async function setStudentsForTerm(studentIds: number[], term: string, academicYear: string, onCard: boolean, by: number | null): Promise<{ changed: number[]; off: number[] }> {
  const ids = [...new Set(studentIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  cache.delete(cacheKey());
  const map = { ...(await load()) };
  const key = periodKey(term, academicYear);
  const before = new Set(map[key] ?? []);
  const after = new Set(before);
  for (const id of ids) onCard ? after.delete(id) : after.add(id);
  const changed = ids.filter((id) => before.has(id) !== after.has(id));
  if (after.size > MAX_OFF_PER_TERM) throw Object.assign(new Error(`At most ${MAX_OFF_PER_TERM} students can be left off a term's report cards.`), { status: 400 });
  const off = [...after].sort((a, b) => a - b);
  if (changed.length) {
    if (off.length) map[key] = off;
    else delete map[key];
    await AppSetting.upsert({ key: STUDENTS_OFF_KEY, value: JSON.stringify(map), updated_by: by, updated_at: new Date() } as any);
    cache.delete(cacheKey());
  }
  return { changed, off };
}

interface StudentLists {
  rosters: Map<number, number[]>;
  students: Array<{ mis_user_id: number }>;
}

/** The school directory without the students who get no card: no class list or count built from it has them. */
export function directoryWithoutStudents<T extends StudentLists>(directory: T, off: ReadonlySet<number>): T {
  if (!off.size) return directory;
  return {
    ...directory,
    rosters: new Map([...directory.rosters].map(([cg, ids]) => [cg, ids.filter((id) => !off.has(id))])),
    students: directory.students.filter((s) => !off.has(s.mis_user_id)),
  };
}

/**
 * Marks, on cards about to be checked for access, the ones whose student gets
 * no card that term (`no_card`, read by decideCardAccess). Not a column:
 * nothing is saved.
 */
export async function flagNoCard<T extends { student_id: number; term: string; academic_year: string }>(cards: T[]): Promise<T[]> {
  if (!cards.length) return cards;
  const offFor = await studentsOffByPeriod();
  for (const c of cards) (c as any).no_card = offFor(c.term, c.academic_year).has(Number(c.student_id));
  return cards;
}

/**
 * The term's no-card students as both kinds of id marks are keyed on:
 * recorded marks carry the MIS id, submissions the local account id. For
 * "recorded 17 of 17" counts, which must not count a mark of a student who is
 * not on the term's cards. The term is the one given, else the selected one.
 */
export async function noCardIds(req: Request, term?: string | null, academicYear?: string | null): Promise<{ mis: ReadonlySet<number>; local: ReadonlySet<number> }> {
  let t = term ?? null;
  let y = academicYear ?? null;
  if (!t || !y) {
    const p = await resolveSelectedAcademicPeriodNames(req).catch(() => null);
    t = t ?? p?.term ?? null;
    y = y ?? p?.academicYear ?? null;
  }
  const mis = await studentsOffFor(t, y);
  if (!mis.size) return { mis, local: EMPTY };
  const accounts = (await User.findAll({ where: { mis_user_id: [...mis] }, attributes: ["id"], raw: true }).catch(() => [])) as Array<{ id: number }>;
  return { mis, local: new Set(accounts.map((u) => Number(u.id))) };
}

/**
 * Drops, from rows keyed the way the rankings key a student ("m<MIS id>" or
 * "l<local account id>"), those of students who get no report card this
 * term: they hold no place in a ranking and do not shift anyone else's.
 */
export async function dropNoCardKeyed<T>(req: Request, rows: T[], keyOf: (row: T) => string): Promise<T[]> {
  const off = await noCardIds(req);
  if (!off.mis.size) return rows;
  return rows.filter((r) => {
    const k = keyOf(r);
    const id = Number(k.slice(1));
    return !(k.startsWith("m") ? off.mis.has(id) : k.startsWith("l") ? off.local.has(id) : false);
  });
}
