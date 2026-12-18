import { buildCompletion } from "../marksCompletion";

const a = (o: Partial<Parameters<typeof buildCompletion>[0]["assessments"][number]>) => ({
  kind: "manual" as const,
  id: 1,
  title: "Work",
  subject_id: 1,
  at: "2026-11-01T00:00:00.000Z",
  closed: true,
  recorded: 10,
  ...o,
});
const tvet = [
  { key: "FA", label: "Formative Assessment", short: "FA" },
  { key: "CA", label: "Comprehensive Assessment", short: "CA" },
  { key: "IA", label: "Integrated Assessment", short: "IA" },
];
const subject = (id: number, students: number | null = 10) => ({ id, name: `S${id}`, code: `C${id}`, students, class_groups: ["L3 A"], teachers: ["T"] });

describe("marks recording completion", () => {
  it("rates each card category (IA skipped), an empty one as 0 %, and the subject as their mean", () => {
    const m = buildCompletion({
      term: "Term 1",
      academic_year: "2026-2027",
      builder: "tvet",
      categories: tvet,
      scope: "assigned",
      subjects: [subject(1)],
      assessments: [a({ id: 1, recorded: 10 }), a({ id: 2, recorded: 6 }), a({ id: 3, recorded: 0, closed: false }), a({ id: 4, recorded: 0 })],
      categoryOf: new Map([
        ["manual:1", "FA"],
        ["manual:2", "FA"],
        ["manual:3", "FA"], // not over: not expected yet
        ["manual:4", "IA"], // never reviewed
      ]),
    });
    expect(m.categories.map((c) => c.key)).toEqual(["FA", "CA"]);
    expect(m.excluded).toEqual([{ key: "IA", label: "Integrated Assessment" }]);
    const s = m.subjects[0];
    const fa = s.categories[0];
    expect([fa.assessments, fa.finished, fa.recorded, fa.expected, fa.rate, fa.status]).toEqual([3, 2, 16, 20, 80, "in_progress"]);
    expect([s.categories[1].rate, s.categories[1].status]).toEqual([0, "not_started"]);
    expect(s.rate).toBe(40);
    expect(s.status).toBe("in_progress");
    expect(s.missing_marks).toBe(4);
    expect(m.totals.by_category).toEqual([
      { category: "FA", rate: 80, not_started: 0, recorded: 16, expected: 20 },
      { category: "CA", rate: 0, not_started: 1, recorded: 0, expected: 0 },
    ]);
  });

  it("calls a subject complete only when every category is fully recorded; upcoming when nothing is over; sorts least complete first", () => {
    const m = buildCompletion({
      term: "Term 1",
      academic_year: "y",
      builder: "normal",
      categories: ["CW", "EOT"].map((k) => ({ key: k, label: k, short: k })),
      scope: "all",
      subjects: [subject(1), subject(2), subject(3)],
      assessments: [
        a({ id: 1, subject_id: 1 }),
        a({ id: 2, subject_id: 1, recorded: 12 }), // capped at the roster
        a({ id: 3, subject_id: 2, closed: false, recorded: 0 }),
        a({ id: 4, subject_id: 2, closed: false, recorded: 0 }),
        a({ id: 9, subject_id: 3, recorded: 5 }), // unmapped: counts nowhere
      ],
      categoryOf: new Map([
        ["manual:1", "CW"],
        ["manual:2", "EOT"],
        ["manual:3", "CW"],
        ["manual:4", "EOT"],
      ]),
    });
    const by = new Map(m.subjects.map((s) => [s.subject_id, s]));
    expect([by.get(1)!.rate, by.get(1)!.status]).toEqual([100, "complete"]);
    expect([by.get(2)!.rate, by.get(2)!.status]).toEqual([null, "upcoming"]);
    expect([by.get(3)!.rate, by.get(3)!.status, by.get(3)!.unmapped]).toEqual([0, "not_started", 1]);
    expect(m.subjects.map((s) => s.subject_id)).toEqual([3, 1, 2]);
    expect(m.totals).toEqual(expect.objectContaining({ subjects: 3, complete: 1, upcoming: 1, not_started: 1, rate: 50, unmapped: 1 }));
  });
});
