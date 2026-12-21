import type { MyCardEntry, MyCardSubject, MyTermCard } from "../../../services/myReportCardsApi";

/**
 * Pure rules of the student's report card page: which years and terms to
 * list, which to open first, and how the subjects are ordered.
 */

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** A term of the current year that has no card yet reads as "not ready". */
export const waitingEntry = (term: string, academic_year: string): MyCardEntry => ({
  term,
  academic_year,
  state: "waiting",
  code: "NOT_PUBLISHED",
  message: null,
  can_download: false,
  download_code: null,
  download_message: null,
  report_card_id: null,
  published_at: null,
  version: null,
});

/** Years that have a card, plus the current one; newest first. */
export function yearsOf(cards: MyCardEntry[], currentYear: string | null): string[] {
  const years = new Set(cards.map((c) => c.academic_year));
  if (currentYear) years.add(currentYear);
  return [...years].sort((a, b) => natural(b, a));
}

/** The terms of a year, in order; the current term is listed even before it has a card. */
export function termsOf(cards: MyCardEntry[], year: string, current: { term: string | null; year: string | null }): MyCardEntry[] {
  const list = cards.filter((c) => c.academic_year === year);
  if (current.term && current.year === year && !list.some((c) => c.term === current.term)) list.push(waitingEntry(current.term, year));
  return list.sort((a, b) => natural(a.term, b.term));
}

/** The term to open first: the current one when it can be read, else the latest readable, else the current one. */
export function firstTerm(terms: MyCardEntry[], currentTerm: string | null): string | null {
  const open = terms.filter((t) => t.state === "open");
  if (currentTerm && open.some((t) => t.term === currentTerm)) return currentTerm;
  if (open.length) return open[open.length - 1].term;
  if (currentTerm && terms.some((t) => t.term === currentTerm)) return currentTerm;
  return terms[terms.length - 1]?.term ?? null;
}

export type SubjectSort = "card" | "high" | "low";

export interface SubjectRow extends MyCardSubject {
  group: string;
}

/** Every subject in one list: the card's own order, or by mark (subjects without a mark last). */
export function subjectRows(card: Pick<MyTermCard, "groups">, sort: SubjectSort): SubjectRow[] {
  const rows = card.groups.flatMap((g) => g.subjects.map((s) => ({ ...s, group: g.name })));
  if (sort === "card") return rows;
  const dir = sort === "high" ? -1 : 1;
  return [...rows].sort((a, b) => (a.total == null ? 1 : b.total == null ? -1 : (a.total - b.total) * dir) || natural(a.name, b.name));
}

export interface CardFigures {
  best: SubjectRow | null;
  toImprove: SubjectRow | null;
  failed: number;
}

/** The strongest subject, the weakest one below the pass mark, and how many are below it. */
export function figuresOf(card: Pick<MyTermCard, "groups" | "pass_mark">): CardFigures {
  const marked = subjectRows(card, "high").filter((s) => s.total != null);
  const below = marked.filter((s) => s.passed === false || (s.passed == null && (s.total as number) < card.pass_mark));
  return { best: marked[0] ?? null, toImprove: below[below.length - 1] ?? null, failed: below.length };
}

export const ordinal = (n: number) => {
  const v = n % 100;
  const s = v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s}`;
};

export const STATE_LABEL: Record<MyCardEntry["state"], string> = { open: "Ready", waiting: "Not ready yet", blocked: "Not released" };

/** The short word shown on a term's pill. */
export const termBadge = (t: MyCardEntry): string =>
  t.state === "open" ? "Ready" : t.code === "VIEW_HELD" ? "Restricted" : t.code === "NO_CARD" ? "No card" : t.state === "blocked" ? "Not released" : "Not ready yet";
