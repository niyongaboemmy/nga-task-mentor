import type { AttentionAssessmentIn, MarkKind } from "./marksAttention";
import { COVERAGE_EXCLUDED } from "./marksAttention";

/**
 * Marks recording completion: how far each subject is in recording the
 * marks its report card needs, per category of the school's card (Normal:
 * CW/HW/MD/EOT; TVET: FA/CA). IA is left out -- it isn't mandatory and is
 * given in whichever term the school holds it.
 *
 *  - A category's EXPECTED marks are roster x its finished assessments
 *    (due date passed, quiz closed, recorded-marks date reached); RECORDED
 *    marks are the students with a mark on them (capped at the roster).
 *  - A category with no assessment at all counts as 0 %: the card can't be
 *    complete without it. A category whose assessments aren't over yet is
 *    "upcoming" and leaves the rate alone.
 *  - A subject's RATE is the mean of its categories' rates (each category
 *    matters equally to a complete card); recorded/expected are shown too.
 *  - Marks in no category (unmapped) count nowhere: reported, not counted.
 *
 * Pure: the integration route loads the subjects, rosters and assessments.
 */

export type CompletionStatus = "not_started" | "upcoming" | "in_progress" | "complete";

export interface CompletionSubjectIn {
  id: number;
  name: string;
  code: string | null;
  students: number | null;
  class_groups: string[];
  teachers: string[];
}

export interface CompletionAssessment {
  kind: MarkKind;
  id: number;
  title: string;
  at: string | null;
  closed: boolean;
  recorded: number;
  expected: number | null;
  missing: number;
}

export interface CategoryCompletion {
  category: string;
  assessments: number;
  finished: number;
  recorded: number;
  expected: number;
  /** 0-100, null = nothing finished yet (upcoming). */
  rate: number | null;
  status: CompletionStatus;
  items: CompletionAssessment[];
}

export interface SubjectCompletion {
  subject_id: number;
  name: string;
  code: string | null;
  class_groups: string[];
  teachers: string[];
  students: number | null;
  categories: CategoryCompletion[];
  recorded: number;
  expected: number;
  rate: number | null;
  status: CompletionStatus;
  /** Assessments with marks in no category (they count nowhere). */
  unmapped: number;
  missing_marks: number;
}

export interface MarksCompletion {
  term: string | null;
  academic_year: string | null;
  builder: "normal" | "tvet";
  categories: Array<{ key: string; label: string; short: string }>;
  excluded: Array<{ key: string; label: string }>;
  scope: "all" | "assigned";
  generated_at: string;
  subjects: SubjectCompletion[];
  totals: {
    subjects: number;
    complete: number;
    in_progress: number;
    not_started: number;
    upcoming: number;
    recorded: number;
    expected: number;
    rate: number | null;
    missing_marks: number;
    unmapped: number;
    /** Per category across subjects: mean rate and subjects without any assessment. */
    by_category: Array<{ category: string; rate: number | null; not_started: number; recorded: number; expected: number }>;
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (xs: number[]) => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

const statusOf = (rate: number | null, started: boolean): CompletionStatus =>
  !started ? "not_started" : rate == null ? "upcoming" : rate >= 100 ? "complete" : "in_progress";

export function buildCompletion(input: {
  term: string | null;
  academic_year: string | null;
  builder: "normal" | "tvet";
  categories: Array<{ key: string; label: string; short: string }>;
  scope: "all" | "assigned";
  subjects: CompletionSubjectIn[];
  assessments: AttentionAssessmentIn[];
  /** "kind:id" -> category it counts under on this card (effective), absent = not mapped. */
  categoryOf: Map<string, string | null>;
  now?: Date;
}): MarksCompletion {
  const cats = input.categories.filter((c) => !COVERAGE_EXCLUDED.has(c.key));
  const excluded = input.categories.filter((c) => COVERAGE_EXCLUDED.has(c.key)).map((c) => ({ key: c.key, label: c.label }));
  const bySubject = new Map<number, AttentionAssessmentIn[]>();
  for (const a of input.assessments) bySubject.set(a.subject_id, [...(bySubject.get(a.subject_id) ?? []), a]);

  const subjects: SubjectCompletion[] = input.subjects.map((s) => {
    const list = bySubject.get(s.id) ?? [];
    const roster = s.students;
    const cap = (n: number) => (roster != null ? Math.min(n, roster) : n);
    const categories: CategoryCompletion[] = cats.map((c) => {
      const inCat = list.filter((a) => input.categoryOf.get(`${a.kind}:${a.id}`) === c.key);
      const finished = inCat.filter((a) => a.closed);
      const recorded = finished.reduce((n, a) => n + cap(a.recorded), 0);
      const expected = roster != null ? finished.length * roster : finished.reduce((n, a) => n + a.recorded, 0);
      const rate = !inCat.length ? 0 : finished.length && expected > 0 ? round1(Math.min(100, (recorded / expected) * 100)) : finished.length ? 100 : null;
      return {
        category: c.key,
        assessments: inCat.length,
        finished: finished.length,
        recorded,
        expected,
        rate,
        status: statusOf(rate, inCat.length > 0),
        items: inCat
          .map((a) => ({
            kind: a.kind,
            id: a.id,
            title: a.title,
            at: a.at,
            closed: a.closed,
            recorded: cap(a.recorded),
            expected: roster,
            missing: a.closed && roster != null ? Math.max(0, roster - cap(a.recorded)) : 0,
          }))
          .sort((x, y) => (x.at ?? "9999").localeCompare(y.at ?? "9999")),
      };
    });
    const rated = categories.filter((c) => c.rate != null).map((c) => c.rate as number);
    const rate = mean(rated);
    const recorded = categories.reduce((n, c) => n + c.recorded, 0);
    const expected = categories.reduce((n, c) => n + c.expected, 0);
    const started = categories.some((c) => c.assessments > 0);
    const unmapped = list.filter((a) => a.recorded > 0 && !input.categoryOf.has(`${a.kind}:${a.id}`)).length;
    return {
      subject_id: s.id,
      name: s.name,
      code: s.code,
      class_groups: s.class_groups,
      teachers: s.teachers,
      students: roster,
      categories,
      recorded,
      expected,
      rate,
      status: !started ? "not_started" : rate != null && rate >= 100 && categories.every((c) => c.status !== "not_started") ? "complete" : rate == null ? "upcoming" : "in_progress",
      unmapped,
      missing_marks: categories.reduce((n, c) => n + c.items.reduce((m, i) => m + i.missing, 0), 0),
    };
  });
  // Least complete first: the ones to chase.
  subjects.sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || (a.code || a.name).localeCompare(b.code || b.name));

  const recorded = subjects.reduce((n, s) => n + s.recorded, 0);
  const expected = subjects.reduce((n, s) => n + s.expected, 0);
  return {
    term: input.term,
    academic_year: input.academic_year,
    builder: input.builder,
    categories: cats.map((c) => ({ key: c.key, label: c.label, short: c.short })),
    excluded,
    scope: input.scope,
    generated_at: (input.now ?? new Date()).toISOString(),
    subjects,
    totals: {
      subjects: subjects.length,
      complete: subjects.filter((s) => s.status === "complete").length,
      in_progress: subjects.filter((s) => s.status === "in_progress").length,
      not_started: subjects.filter((s) => s.status === "not_started").length,
      upcoming: subjects.filter((s) => s.status === "upcoming").length,
      recorded,
      expected,
      rate: mean(subjects.filter((s) => s.rate != null).map((s) => s.rate as number)),
      missing_marks: subjects.reduce((n, s) => n + s.missing_marks, 0),
      unmapped: subjects.reduce((n, s) => n + s.unmapped, 0),
      by_category: cats.map((c) => {
        const cells = subjects.map((s) => s.categories.find((x) => x.category === c.key)!);
        return {
          category: c.key,
          rate: mean(cells.filter((x) => x.rate != null).map((x) => x.rate as number)),
          not_started: cells.filter((x) => x.status === "not_started").length,
          recorded: cells.reduce((n, x) => n + x.recorded, 0),
          expected: cells.reduce((n, x) => n + x.expected, 0),
        };
      }),
    },
  };
}
