import { buildMarksAttention, marksAttentionAlerts, pickUnmapped } from "../marksAttention";

const subjects = [
  { id: 1, name: "Web Application Development", code: "SPEWJ302", students: 18 },
  { id: 2, name: "Web3 Applications", code: null, students: null }, // rosters unavailable
];
const a = (o: Partial<Parameters<typeof buildMarksAttention>[0]["assessments"][number]>) => ({
  kind: "manual" as const,
  id: 1,
  title: "Class Work 1",
  subject_id: 1,
  at: "2026-10-01T00:00:00.000Z",
  closed: true,
  recorded: 18,
  ...o,
});

describe("marks attention", () => {
  it("flags marks not mapped and closed assessments with missing marks, unmapped first", () => {
    const m = buildMarksAttention({
      term: "Term 1",
      academic_year: "2026 - 2027",
      subjects,
      mapped: new Set(["manual:2", "quiz:5"]),
      assessments: [
        a({ id: 1, title: "Class Work 1" }), // marks, unmapped
        a({ id: 2, title: "Midterm 1", recorded: 16 }), // mapped, 2 missing
        a({ kind: "quiz", id: 5, title: "Quiz open", closed: false, recorded: 3 }), // mapped, still open: fine
        a({ kind: "assignment", id: 7, title: "No marks yet", recorded: 0, closed: false }), // nothing to map yet
        a({ kind: "assignment", id: 8, title: "Web3 task", subject_id: 2, recorded: 4 }), // unknown roster: unmapped only
      ],
    });
    expect(m.items.map((i) => [i.title, i.unmapped, i.missing])).toEqual([
      ["Class Work 1", true, 0],
      ["Web3 task", true, 0],
      ["Midterm 1", false, 2],
    ]);
    expect(m.totals).toEqual({ unmapped: 2, incomplete: 1, missing_marks: 2 });
    expect(m.subjects).toEqual([
      { subject_id: 1, name: "Web Application Development", code: "SPEWJ302", unmapped: 1, incomplete: 1 },
      { subject_id: 2, name: "Web3 Applications", code: null, unmapped: 1, incomplete: 0 },
    ]);
    expect(m.items[0].url).toBe("/grades/subjects/1");
  });

  it("turns it into bell alerts that link to the filtered Grades page, and notify again when it gets worse", () => {
    const m = buildMarksAttention({
      term: "Term 1",
      academic_year: "2026 - 2027",
      subjects,
      mapped: new Set(),
      assessments: [a({ id: 1, recorded: 15 })],
    });
    const alerts = marksAttentionAlerts(m);
    expect(alerts.map((x) => x.action?.url)).toEqual(["/grades?attention=unmapped", "/grades?attention=missing"]);
    expect(alerts[0].title).toBe("1 assessment with marks not mapped");
    expect(alerts[0].message).toContain("SPEWJ302 (1)");
    expect(alerts[1].message).toContain('3 marks not recorded, e.g. "Class Work 1" (15/18)');
    const worse = marksAttentionAlerts(buildMarksAttention({ term: "Term 1", academic_year: "x", subjects, mapped: new Set(), assessments: [a({ id: 1, recorded: 12 })] }));
    expect(worse[1].id).not.toBe(alerts[1].id);
  });

  it("says nothing when everything is mapped and complete", () => {
    const m = buildMarksAttention({ term: "Term 1", academic_year: "x", subjects, mapped: new Set(["manual:1"]), assessments: [a({ id: 1 })] });
    expect(m.items).toEqual([]);
    expect(marksAttentionAlerts(m)).toEqual([]);
  });
});

describe("unmapped marks on one report card", () => {
  it("lists marked assessments that aren't mapped, per subject, with the student's own mark", () => {
    const out = pickUnmapped(
      [
        a({ id: 1, title: "Class Work 1", recorded: 18 }), // mapped
        a({ id: 2, title: "Homework 2", recorded: 12, at: "2026-10-05T00:00:00.000Z" }), // unmapped, student has a mark
        a({ kind: "quiz", id: 9, title: "Quiz 1", recorded: 5, at: "2026-09-20T00:00:00.000Z" }), // unmapped, no mark for student
        a({ kind: "assignment", id: 4, title: "Not marked yet", recorded: 0 }), // nothing recorded: not listed
        a({ kind: "assignment", id: 6, title: "Lab", subject_id: 3, recorded: 2 }),
      ],
      new Set(["manual:1"]),
      new Map([["manual:2", { raw_score: 7.5, max_score: 10 }]]),
    );
    expect(Object.keys(out).sort()).toEqual(["1", "3"]);
    expect(out[1].map((x) => x.title)).toEqual(["Quiz 1", "Homework 2"]); // oldest first
    expect(out[1][1]).toMatchObject({ student_mark: { raw: 7.5, max: 10 }, recorded: 12, map_url: "/grades/subjects/1" });
    expect(out[1][0]).toMatchObject({ student_mark: null, url: "/quizzes/9/submissions" });
  });
});

describe("report card coverage (per subject x category)", () => {
  const tvet = {
    builder: "tvet" as const,
    categories: [
      { key: "FA", label: "Formative Assessment", short: "FA" },
      { key: "CA", label: "Comprehensive Assessment", short: "CA" },
      { key: "IA", label: "Integrated Assessment", short: "IA" },
    ],
  };
  const normal = {
    builder: "normal" as const,
    categories: ["CW", "HW", "MD", "EOT"].map((k) => ({ key: k, label: k, short: k })),
  };

  it("reviews every category but IA: none, waiting, incomplete and complete", () => {
    const m = buildMarksAttention({
      term: "Term 1",
      academic_year: "2026-2027",
      subjects: [
        { id: 1, name: "Web", code: "SPEWJ302", students: 18 },
        { id: 3, name: "Physics", code: "GENAP302", students: 10 },
      ],
      mapped: new Set(["manual:1", "manual:2", "manual:3", "manual:4"]),
      categoryOf: new Map([
        ["manual:1", "FA"],
        ["manual:2", "CA"],
        ["manual:3", "IA"],
        ["manual:4", "FA"],
      ]),
      structure: tvet,
      assessments: [
        a({ id: 1, recorded: 18 }), // Web FA complete
        a({ id: 2, title: "End term exam", recorded: 12 }), // Web CA: 6 missing
        a({ id: 3, title: "Integrated", recorded: 0 }), // Web IA: never reviewed, never "missing"
        a({ id: 4, subject_id: 3, closed: false, recorded: 0 }), // Physics FA: not over yet
      ],
    });
    // IA leaves the "missing" list too.
    expect(m.items.map((i) => [i.title, i.missing, i.category])).toEqual([["End term exam", 6, "CA"]]);
    const cov = m.coverage!;
    expect(cov.categories.map((c) => c.key)).toEqual(["FA", "CA"]);
    expect(cov.excluded).toEqual([{ key: "IA", label: "Integrated Assessment" }]);
    const web = cov.subjects.find((s) => s.subject_id === 1)!;
    const phys = cov.subjects.find((s) => s.subject_id === 3)!;
    expect(web.categories.map((c) => [c.category, c.status, c.missing_marks])).toEqual([
      ["FA", "complete", 0],
      ["CA", "incomplete", 6],
    ]);
    expect(phys.categories.map((c) => [c.category, c.status])).toEqual([
      ["FA", "waiting"],
      ["CA", "none"],
    ]);
    expect(cov.totals).toEqual({ subjects: 2, subjects_with_gaps: 2, empty: 1, incomplete: 1, complete: 1 });
  });

  it("alerts the subjects with an empty category, and names the school's own categories", () => {
    const m = buildMarksAttention({
      term: "Term 1",
      academic_year: "2026-2027",
      subjects: [{ id: 1, name: "Maths", code: "MAT", students: 5 }],
      mapped: new Set(["manual:1"]),
      categoryOf: new Map([["manual:1", "CW"]]),
      structure: normal,
      assessments: [a({ id: 1, recorded: 5 }), a({ id: 9, title: "Loose", recorded: 5 })],
    });
    const alerts = marksAttentionAlerts(m);
    const cov = alerts.find((x) => x.id.startsWith("marks-coverage"))!;
    expect(cov.title).toBe("1 subject without marks in a report card category");
    expect(cov.message).toContain("MAT: no HW, MD, EOT");
    expect(cov.action?.url).toBe("/grades?attention=coverage");
    expect(alerts.find((x) => x.id.startsWith("marks-unmapped"))!.message).toContain("CW, HW, MD or EOT");
  });

  it("keeps the old shape when the structure is unknown", () => {
    const m = buildMarksAttention({ term: null, academic_year: null, subjects, mapped: new Set(), assessments: [] });
    expect(m.coverage).toBeUndefined();
  });
});
