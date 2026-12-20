import { describe, expect, it } from "vitest";
import { bandOf, buildRows, buildStats, filterRows, formatDuration, sortRows, type SubmissionIn } from "../components/Quizzes/results/model";

const attempt = (n: number, name: string, pct: number, over: Partial<SubmissionIn> = {}): SubmissionIn =>
  ({
    submission_id: 700 + n,
    student_id: 300 + n,
    student_name: name,
    student_email: `${name.toLowerCase()}@school.example`,
    completed_at: "2030-11-19T09:21:00Z",
    time_taken: 125,
    total_score: String(pct / 10),
    max_score: "10",
    percentage: pct,
    status: "completed",
    grade_status: "auto_graded",
    ...over,
  }) as SubmissionIn;

const roster = [1, 2, 3, 4, 5].map((n) => ({ id: 300 + n, name: ["Avo", "Bexley", "Cirro", "Delphine", "Emeka"][n - 1], email: "" }));
const submissions = [
  attempt(1, "Avo", 95),
  attempt(2, "Bexley", 40),
  attempt(3, "Cirro", 0, { grade_status: "pending" }),
  attempt(4, "Delphine", 0, { status: "in_progress" }),
];

describe("quiz results model", () => {
  it("lists every attempt, then the students of the class with no attempt", () => {
    const rows = buildRows(submissions, roster);
    expect(rows.map((r) => [r.key, r.state])).toEqual([
      ["s701", "marked"],
      ["s702", "marked"],
      ["s703", "to_grade"],
      ["s704", "in_progress"],
      ["r305", "no_mark"],
    ]);
    expect(rows[2].pct).toBeNull();
    expect(rows[4].student).toEqual(roster[4]);
  });

  it("adds nobody when the class list could not be read", () => {
    expect(buildRows(submissions, null)).toHaveLength(4);
    expect(buildStats(buildRows(submissions, null), null)).toMatchObject({ class_size: null, rate: null, no_mark: 0 });
  });

  it("counts states, marks and grades", () => {
    const stats = buildStats(buildRows(submissions, roster), roster);
    expect(stats).toMatchObject({ class_size: 5, marked: 2, to_grade: 1, in_progress: 1, no_mark: 1, best: 95, lowest: 40, average: 68, rate: 40 });
    expect(stats.bands).toEqual({ A: 1, B: 0, C: 0, D: 0, F: 1 });
  });

  it("filters by state, grade and search, and sorts", () => {
    const rows = buildRows(submissions, roster);
    expect(filterRows(rows, "no_mark", null, "").map((r) => r.name)).toEqual(["Emeka"]);
    expect(filterRows(rows, "all", "F", "").map((r) => r.name)).toEqual(["Bexley"]);
    expect(filterRows(rows, "all", null, " cir ").map((r) => r.name)).toEqual(["Cirro"]);
    expect(sortRows(rows, "high")[0].name).toBe("Avo");
    expect(sortRows(rows, "low")[0].name).toBe("Bexley");
    expect(sortRows(rows, "name").map((r) => r.name)).toEqual(["Avo", "Bexley", "Cirro", "Delphine", "Emeka"]);
  });

  it("grades and formats", () => {
    expect([90, 89.9, 70, 60, 59].map(bandOf)).toEqual(["A", "B", "C", "D", "F"]);
    expect(formatDuration(125)).toBe("2m 5s");
    expect(formatDuration(null)).toBe("–");
  });
});
