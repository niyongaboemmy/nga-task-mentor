import { buildMatrix } from "../marksMatrix";

const roster = [
  { student_id: 1, name: "Ana", reg_number: null },
  { student_id: 2, name: "Ben", reg_number: null },
];
const a = (kind: "manual" | "quiz" | "assignment", id: number, category: string | null, closed = true, at: string | null = null) => ({ kind, id, title: `${kind} ${id}`, category, max_score: 20, at, closed });

describe("buildMatrix", () => {
  it("orders columns by the card's categories, optional and unmapped last", () => {
    const m = buildMatrix({
      roster,
      assessments: [a("manual", 1, null), a("manual", 2, "IA"), a("quiz", 3, "CA"), a("assignment", 4, "FA", true, "2026-11-02"), a("manual", 5, "FA", true, "2026-11-01")],
      marks: [],
      categoryOrder: ["FA", "CA"],
      canEdit: { manual: true, assignment: true },
    });
    expect(m.assessments.map((x) => x.key)).toEqual(["manual:5", "assignment:4", "quiz:3", "manual:2", "manual:1"]);
    // A quiz total is never typed.
    expect(m.assessments.map((x) => x.editable)).toEqual([true, true, false, true, true]);
  });

  it("counts a gap only on work that is due, and never on integrated assessment", () => {
    const m = buildMatrix({
      roster,
      assessments: [a("manual", 1, "FA"), a("quiz", 2, "FA", false), a("manual", 3, "IA")],
      marks: [
        { kind: "manual", assessment_id: 1, student_id: 1, score: 12, state: "scored" },
        { kind: "manual", assessment_id: 1, student_id: 99, score: 5, state: "scored" },
      ],
      categoryOrder: ["FA", "CA"],
      canEdit: {},
    });
    const [ana, ben] = m.students;
    expect(ana.cells["manual:1"]).toEqual({ state: "scored", score: 12 });
    expect(ben.cells["manual:1"].state).toBe("missing");
    expect(ben.cells["quiz:2"].state).toBe("upcoming");
    expect(ben.cells["manual:3"].state).toBe("missing");
    expect([ana.missing, ben.missing]).toEqual([0, 1]);
    expect(m.totals).toEqual({ students: 2, assessments: 3, recorded: 1, expected: 2, missing: 1, to_grade: 0, students_with_gaps: 1 });
    expect(m.assessments.every((x) => !x.editable)).toBe(true);
  });

  it("keeps the best attempt, and a score over work still to grade", () => {
    const m = buildMatrix({
      roster,
      assessments: [a("quiz", 1, "FA")],
      marks: [
        { kind: "quiz", assessment_id: 1, student_id: 1, score: null, state: "to_grade" },
        { kind: "quiz", assessment_id: 1, student_id: 1, score: 9, state: "scored" },
        { kind: "quiz", assessment_id: 1, student_id: 1, score: 14, state: "scored" },
        { kind: "quiz", assessment_id: 1, student_id: 2, score: null, state: "to_grade" },
      ],
      categoryOrder: ["FA"],
      canEdit: {},
    });
    expect(m.students[0].cells["quiz:1"]).toEqual({ state: "scored", score: 14 });
    expect(m.students[1].cells["quiz:1"].state).toBe("to_grade");
    expect(m.totals).toEqual(expect.objectContaining({ recorded: 1, to_grade: 1, missing: 0 }));
  });
});
