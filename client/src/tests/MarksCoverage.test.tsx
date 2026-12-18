import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import MarksAttentionBar from "../components/Grades/MarksAttentionBar";
import MarksCoveragePanel, { typeForCategory } from "../components/Grades/MarksCoveragePanel";
import RecordMarksLauncher from "../components/Grades/RecordMarksLauncher";
import type { MarksAttention, MarksCoverage } from "../services/instructorOverviewApi";

const coverage: MarksCoverage = {
  builder: "tvet",
  categories: [
    { key: "FA", label: "Formative Assessment", short: "FA" },
    { key: "CA", label: "Comprehensive Assessment", short: "CA" },
  ],
  excluded: [{ key: "IA", label: "Integrated Assessment" }],
  subjects: [
    {
      subject_id: 1,
      name: "Web Development",
      code: "SPEWJ302",
      students: 18,
      gaps: 2,
      categories: [
        { category: "FA", assessments: 2, with_marks: 2, missing_marks: 3, status: "incomplete" },
        { category: "CA", assessments: 0, with_marks: 0, missing_marks: 0, status: "none" },
      ],
    },
    {
      subject_id: 2,
      name: "Physics",
      code: null,
      students: 10,
      gaps: 0,
      categories: [
        { category: "FA", assessments: 1, with_marks: 1, missing_marks: 0, status: "complete" },
        { category: "CA", assessments: 1, with_marks: 0, missing_marks: 0, status: "waiting" },
      ],
    },
  ],
  totals: { subjects: 2, subjects_with_gaps: 1, empty: 1, incomplete: 1, complete: 1 },
};

const attention: MarksAttention = {
  term: "Term 1",
  academic_year: "2026 - 2027",
  totals: { unmapped: 0, incomplete: 1, missing_marks: 3 },
  subjects: [],
  items: [],
  coverage,
};

describe("report card coverage", () => {
  it("adds a card for subjects with an empty category, naming the school's categories and leaving IA out", () => {
    const onFilter = vi.fn();
    render(<MarksAttentionBar data={attention} loading={false} error={false} active={null} onFilter={onFilter} />);
    const card = screen.getByTestId("attention-coverage");
    expect(card).toHaveTextContent("1 subject with an empty category");
    expect(card).toHaveTextContent("(FA, CA) has no marks yet. IA isn't reviewed.");
    expect(screen.getByTestId("attention-unmapped")).toBeDisabled();
    fireEvent.click(card);
    expect(onFilter).toHaveBeenCalledWith("coverage");
  });

  it("shows each subject x category, with one-click Record and Complete", () => {
    const onRecord = vi.fn();
    const onComplete = vi.fn();
    render(<MarksCoveragePanel coverage={coverage} canCreate onRecord={onRecord} onComplete={onComplete} />);
    const web = within(screen.getByTestId("coverage-row-1"));
    fireEvent.click(web.getByRole("button", { name: "Record Comprehensive Assessment" }));
    expect(onRecord).toHaveBeenCalledWith(1, "CA");
    fireEvent.click(web.getByRole("button", { name: /3 missing/ }));
    expect(onComplete).toHaveBeenCalledWith(1);
    const phys = within(screen.getByTestId("coverage-row-2"));
    expect(phys.getByText("Not over yet")).toBeInTheDocument();
    expect(screen.getByTestId("marks-coverage")).toHaveTextContent("Integrated Assessment isn't reviewed here");
  });

  it("starts the right kind of assessment for a category", () => {
    expect(typeForCategory("CA")).toBe("ca_end_of_term");
    expect(typeForCategory("EOT")).toBe("ca_end_of_term");
    expect(typeForCategory("HW")).toBe("homework");
    expect(typeForCategory("MD")).toBe("midterm");
    expect(typeForCategory("FA")).toBe("class_work");
  });
});

describe("Record marks launcher", () => {
  const subjects = [
    { courseId: 2, title: "Physics", rows: [] },
    {
      courseId: 1,
      title: "Web Development",
      rows: [
        { key: "manual-5", kind: "manual" as const, id: 5, title: "Class work 1", date: "2026-11-01", recorded: 18 },
        { key: "manual-6", kind: "manual" as const, id: 6, title: "Class work 2", date: "2026-11-10", recorded: 15 },
      ],
    },
  ];

  it("lists subjects with gaps first, then assessments still missing marks first, and starts the exam in one click", () => {
    const onOpenRow = vi.fn();
    const onCreate = vi.fn();
    render(
      <RecordMarksLauncher
        open
        onClose={vi.fn()}
        subjects={subjects}
        enrolled={new Map([[1, 18]])}
        coverage={coverage}
        period="Term 1 · 2026 - 2027"
        canCreate
        onOpenRow={onOpenRow}
        onCreate={onCreate}
      />,
    );
    const items = within(screen.getByRole("list", { name: "Subjects" })).getAllByRole("button");
    expect(items[0]).toHaveTextContent("Web Development");
    expect(items[0]).toHaveTextContent("no CA yet");
    fireEvent.click(items[0]);
    const rows = within(screen.getByRole("list", { name: "Assessments" })).getAllByRole("button");
    expect(rows[0]).toHaveTextContent("Class work 2");
    expect(rows[0]).toHaveTextContent("15/18");
    fireEvent.click(rows[0]);
    expect(onOpenRow).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }));
    fireEvent.click(screen.getByTestId("launcher-new-exam"));
    expect(onCreate).toHaveBeenCalledWith(1, "ca_end_of_term");
    expect(screen.getByTestId("launcher-new-exam")).toHaveTextContent("End-of-term exam (CA)");
  });

  it("filters subjects as you type and opens the first on Enter", () => {
    render(
      <RecordMarksLauncher open onClose={vi.fn()} subjects={subjects} enrolled={new Map()} coverage={coverage} period="" canCreate={false} onOpenRow={vi.fn()} onCreate={vi.fn()} />,
    );
    const search = screen.getByPlaceholderText("Search your subjects");
    fireEvent.change(search, { target: { value: "phys" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByRole("heading", { name: "Physics" })).toBeInTheDocument();
    expect(screen.queryByTestId("launcher-new-exam")).toBeNull();
  });
});
