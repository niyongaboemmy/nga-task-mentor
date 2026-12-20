import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { WorkbenchData, WorkbenchStudent, WorkbenchSubject } from "../services/reportCardWorkflowApi";

// The class report card page as redesigned: one next step, step cards with
// a detail panel, missing marks by subject / teacher / student, a subject
// teacher's own lens, reminders, and previewing any card at any time.

const { api, toast } = vi.hoisted(() => ({
  api: {
    workbench: vi.fn(),
    transition: vi.fn(),
    remindMarks: vi.fn(),
    importAttendance: vi.fn(),
    history: vi.fn(),
    diff: vi.fn(),
    classPdfWithInfo: vi.fn(),
  },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("../services/reportCardWorkflowApi", async () => {
  const actual = await vi.importActual<typeof import("../services/reportCardWorkflowApi")>("../services/reportCardWorkflowApi");
  return { ...actual, ReportCardWorkflowApi: { ...actual.ReportCardWorkflowApi, ...api } };
});
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, currentAcademicTerm: { name: "Term 1" }, currentAcademicYear: { name: "2026-2027" } } }),
}));
vi.mock("react-toastify", () => ({
  toast: { success: (...a: unknown[]) => toast.success(...a), error: (...a: unknown[]) => toast.error(...a), info: (...a: unknown[]) => toast.info(...a) },
}));
vi.mock("../components/ReportCard/ReportCardPreview", () => ({
  default: (p: { studentName: string; pager?: { index: number; total: number; onPrev: () => void; onNext: () => void } }) => (
    <div data-testid="preview-modal">
      <span data-testid="preview-name">{p.studentName}</span>
      <span data-testid="preview-pos">{p.pager ? `${p.pager.index + 1}/${p.pager.total}` : "none"}</span>
      <button onClick={p.pager?.onNext}>next card</button>
      <button onClick={p.pager?.onPrev}>previous card</button>
    </div>
  ),
}));
vi.mock("../components/ReportCard/SubmitMarksDialog", () => ({
  default: (p: { subjectName: string }) => <div data-testid="signoff-dialog">{p.subjectName}</div>,
}));

import ReportCardWorkbenchPage from "../pages/ReportCardWorkbenchPage";
import ClassPdfPreview from "../components/ReportCard/ClassPdfPreview";
import { myShare, subjectRows, teacherRows } from "../components/ReportCard/workbench/model";

const item = (id: number, title: string) => ({ assessment_type: "quiz", assessment_id: id, category: "FA", title, href: `/quizzes/${id}/grades` });

const student = (id: number, name: string, subjects: WorkbenchStudent["subjects"], over: Partial<WorkbenchStudent> = {}): WorkbenchStudent => ({
  student_id: id,
  name,
  registration_number: `REG-${id}`,
  gender: null,
  card: { id: 100 + id, uuid: `u${id}`, status: "draft", version: 0, reviewed_at: null, approved_at: null, published_at: null, publish_at: null, returned_reason: null, editable: true },
  subjects,
  average: 60,
  has_comment: true,
  attributes_rated: 2,
  attendance_days: 50,
  attendance_source: "imported",
  blockers: [{ code: "MISSING_MARKS", message: "Marks are missing" }],
  warnings: [],
  changed_since_approval: 0,
  actions: [],
  ...over,
});

const subject = (id: number, name: string, over: Partial<WorkbenchSubject> = {}): WorkbenchSubject => ({
  subject_id: id,
  name,
  code: null,
  teachers: ["Mira Okafor"],
  i_teach: false,
  mapped_cards: 3,
  total_cards: 3,
  missing_marks: 0,
  signoff: { status: "open", submitted_by: null, submitted_at: null, returned_reason: null },
  ...over,
});

const LONG = "Quiz 2: responsive page layouts with flexbox and CSS grid";

/** Three students; Web (mine) misses 3 marks over two quizzes, Maths 1, Physics submitted, Design not mapped. */
const workbench = (over: Partial<WorkbenchData> = {}): WorkbenchData => ({
  class_group: { id: 5, name: "Year 1 A", grade_name: "Year 1", program_name: "SPES" },
  term: "Term 1",
  academic_year: "2026-2027",
  cycle: { id: 1, marks_due_at: null, review_due_at: null, publish_at: null, next_term_begins_on: null },
  scheme: { attributes: ["Respect", "Effort"], pass_mark: 50, require_distinct_approver: false },
  subjects: [
    subject(1, "Web Design", { i_teach: true, missing_marks: 3 }),
    subject(2, "Maths", { teachers: ["Ruth Adeyemi"], missing_marks: 1 }),
    subject(3, "Physics", { teachers: ["Ruth Adeyemi"], signoff: { status: "submitted", submitted_by: "Ruth Adeyemi", submitted_at: null, returned_reason: null } }),
    subject(4, "Graphic Design", { i_teach: true, mapped_cards: 0 }),
  ],
  students: [
    student(1, "Nia Okoro", {
      1: { total: 60, missing: 2, missing_items: [item(11, LONG), item(12, "Practical: landing page")] },
      2: { total: 70, missing: 0 },
      3: { total: 80, missing: 0 },
    }),
    student(2, "Ben Achterberg", { 1: { total: 55, missing: 1, missing_items: [item(11, LONG)] }, 2: { total: 64, missing: 1, missing_items: [item(21, "Algebra test")] }, 3: { total: 71, missing: 0 } }),
    student(3, "Lea Marchetti", { 1: { total: 90, missing: 0 }, 2: { total: 88, missing: 0 }, 3: { total: 77, missing: 0 } }, { blockers: [] }),
  ],
  counts: { draft: 3, reviewed: 0, approved: 0, published: 0, scheduled: 0, ready: 1 },
  blockers: [{ code: "MISSING_MARKS", students: 2, example: "Marks are missing" }],
  can: { review: true, approve: true, publish: true, edit_settings: true, comment: true },
  roster_complete: true,
  ...over,
});

const open = (query = "") =>
  render(
    <MemoryRouter initialEntries={[`/report-cards/5?term=Term%201&year=2026-2027${query}`]}>
      <Routes>
        <Route path="/report-cards/:classGroupId" element={<ReportCardWorkbenchPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(toast).forEach((f) => f.mockReset());
});

describe("class page model", () => {
  it("orders subjects by what they still owe and names the assessments behind the number", () => {
    const rows = subjectRows(workbench());
    expect(rows.map((r) => [r.subject.name, r.state])).toEqual([
      ["Web Design", "missing"],
      ["Maths", "missing"],
      ["Graphic Design", "unmapped"],
      ["Physics", "submitted"],
    ]);
    expect(rows[0].gaps.map((g) => [g.title, g.missing.map((m) => m.name)])).toEqual([
      [LONG, ["Nia Okoro", "Ben Achterberg"]],
      ["Practical: landing page", ["Nia Okoro"]],
    ]);
  });

  it("groups by teacher, and works out one teacher's own share", () => {
    const data = workbench();
    const rows = subjectRows(data);
    expect(teacherRows(rows).map((t) => [t.name, t.missing, t.open, t.unmapped])).toEqual([
      ["Mira Okafor", 3, 2, 1],
      ["Ruth Adeyemi", 1, 1, 0],
    ]);
    const mine = myShare(data, rows);
    expect(mine.missing).toBe(3);
    expect([mine.complete, mine.pairs, mine.pct]).toEqual([1, 3, 33]);
    expect(mine.first?.gap.title).toBe(LONG);
    expect(mine.owing.map((o) => [o.student.name, o.missing])).toEqual([
      ["Nia Okoro", 2],
      ["Ben Achterberg", 1],
    ]);
    expect(mine.unmapped.map((r) => r.subject.name)).toEqual(["Graphic Design"]);
  });
});

describe("class page for a reviewer", () => {
  it("leads with one next step and keeps the students table closed until asked", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench({ subjects: workbench().subjects.map((s) => ({ ...s, i_teach: false })) }) });
    open();
    const hero = await screen.findByTestId("next-step");
    expect(hero).toHaveTextContent("Collect the missing marks");
    expect(hero).toHaveTextContent("1/3");
    expect(within(hero).getByTestId("next-step-action")).toHaveTextContent("Remind 2 teachers");
    expect(screen.queryByTestId("workbench-matrix")).toBeNull();
    fireEvent.click(screen.getByTestId("students-toggle"));
    expect(await screen.findByTestId("workbench-matrix")).toBeInTheDocument();
  });

  it("reminds every teacher who still owes marks, and says so", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench({ subjects: workbench().subjects.map((s) => ({ ...s, i_teach: false })) }) });
    api.remindMarks.mockResolvedValue({ success: true, message: "Reminder sent to 2 teachers.", data: { teachers: 2, unreachable: 0, subjects: 3 } });
    open();
    fireEvent.click(await screen.findByTestId("next-step-action"));
    await waitFor(() => expect(api.remindMarks).toHaveBeenCalledWith({ class_group_id: 5, term: "Term 1", academic_year: "2026-2027", subject_ids: [1, 2, 4] }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Reminder sent to 2 teachers."));
    expect(await screen.findByTestId("next-step-action")).toHaveTextContent("2 teachers reminded");
  });

  it("says why when nobody could be reminded", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench({ subjects: workbench().subjects.map((s) => ({ ...s, i_teach: false })) }) });
    api.remindMarks.mockResolvedValue({ success: true, message: "No reminder was sent: these teachers have no Task Mentor account yet.", data: { teachers: 0, unreachable: 2, subjects: 3 } });
    open();
    fireEvent.click(await screen.findByTestId("next-step-action"));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("No reminder was sent: these teachers have no Task Mentor account yet."));
    expect(screen.getByTestId("next-step-action")).toHaveTextContent("Remind 2 teachers");
  });

  it("shows missing marks by subject with the assessments behind them, then by teacher and by student", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench({ subjects: workbench().subjects.map((s) => ({ ...s, i_teach: false })) }) });
    api.remindMarks.mockResolvedValue({ success: true, message: "Reminder sent to 1 teacher.", data: { teachers: 1, unreachable: 0, subjects: 1 } });
    open();
    const row = await screen.findByTestId("subject-1");
    expect(row).toHaveTextContent("3 marks missing");
    expect(within(row).queryByText(LONG)).toBeNull();
    fireEvent.click(within(row).getByRole("button", { expanded: false }));
    expect(within(row).getByText(LONG)).toBeInTheDocument();
    expect(within(row).getByRole("img", { name: "1 of 3 entered, 2 missing" })).toBeInTheDocument();
    expect(within(row).getAllByRole("link", { name: "Enter marks" })[0]).toHaveAttribute("href", "/quizzes/11/grades");

    fireEvent.click(screen.getByTestId("marks-by-teacher"));
    const list = screen.getByTestId("marks-by-teacher-list");
    expect(list).toHaveTextContent("Mira Okafor");
    expect(list).toHaveTextContent("2 subjects · 1 not set up");
    fireEvent.click(within(list).getByRole("button", { name: "Remind Ruth Adeyemi" }));
    await waitFor(() => expect(api.remindMarks).toHaveBeenCalledWith(expect.objectContaining({ subject_ids: [2] })));

    fireEvent.click(screen.getByTestId("marks-by-student"));
    fireEvent.click(within(screen.getByTestId("marks-by-student-grid")).getByRole("button", { name: "Ben Achterberg" }));
    expect(await screen.findByTestId("preview-name")).toHaveTextContent("Ben Achterberg");
  });

  it("previews every card from the header and steps through the class", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench() });
    open("&lens=class");
    fireEvent.click(await screen.findByTestId("preview-cards"));
    expect(screen.getByTestId("preview-name")).toHaveTextContent("Nia Okoro");
    expect(screen.getByTestId("preview-pos")).toHaveTextContent("1/3");
    fireEvent.click(screen.getByText("next card"));
    expect(screen.getByTestId("preview-name")).toHaveTextContent("Ben Achterberg");
    fireEvent.click(screen.getByText("previous card"));
    fireEvent.click(screen.getByText("previous card"));
    expect(screen.getByTestId("preview-name")).toHaveTextContent("Lea Marchetti");
    expect(screen.getByTestId("preview-pos")).toHaveTextContent("3/3");
  });

  it("shows the class teacher's part as progress, and what waits for publishing", async () => {
    const data = workbench();
    data.students[0].has_comment = false;
    data.students[1].attendance_days = 0;
    data.release = {
      settings: { complete_marks_only: false, audience_student: true, audience_parent: false, audience_teacher: true, student_download: true },
      sources: { complete_marks_only: "school", audience_student: "school", audience_parent: "school", audience_teacher: "school", student_download: "school" },
    };
    api.workbench.mockResolvedValue({ success: true, data });
    open("&lens=class");
    fireEvent.click(within(await screen.findByTestId("flow-step-comments")).getByRole("tab"));
    const rings = screen.getByTestId("class-teacher-rings");
    expect(rings).toHaveTextContent("2 of 3 written");
    expect(rings).toHaveTextContent("3 of 3 rated");
    expect(rings).toHaveTextContent("2 of 3 recorded");
    fireEvent.click(within(screen.getByTestId("flow-step-publish")).getByRole("tab"));
    expect(screen.getByTestId("publish-audience-summary")).toHaveTextContent("StudentsParentsTeachers");
    // Nothing is approved yet, so there are no students to show for this step.
    expect(within(screen.getByTestId("flow-panel-publish")).queryByRole("button", { name: "Show these students" })).toBeNull();
    fireEvent.click(within(screen.getByTestId("flow-step-review")).getByRole("tab"));
    fireEvent.click(within(screen.getByTestId("flow-panel-review")).getByRole("button", { name: "Show these students" }));
    expect(await screen.findByTestId("workbench-matrix")).toBeInTheDocument();
  });
});

describe("class page for a subject teacher", () => {
  const asTeacher = () => workbench({ can: { review: false, approve: false, publish: false, edit_settings: false, comment: false } });

  it("opens on their own marks: how far, where to start, and who is missing", async () => {
    api.workbench.mockResolvedValue({ success: true, data: asTeacher() });
    open();
    const next = await screen.findByTestId("teacher-next");
    expect(next).toHaveTextContent("33%");
    expect(next).toHaveTextContent("Enter 3 marks");
    expect(next).toHaveTextContent("1 subject to set up");
    const start = screen.getByTestId("teacher-start");
    expect(start).toHaveTextContent("Start here · 2 marks");
    expect(start).toHaveAttribute("href", "/quizzes/11/grades");
    expect(within(start).getByText(LONG)).toHaveAttribute("title", LONG);
    expect(screen.queryByTestId("next-step")).toBeNull();

    const mine = screen.getByTestId("my-subject-1");
    fireEvent.click(within(mine).getByRole("button", { name: /Quiz 2: responsive.*2 missing/ }));
    expect(screen.getByTestId("gap-names-quiz:11")).toHaveTextContent("Nia OkoroBen Achterberg");
    expect(screen.getByTestId("my-subject-4")).toHaveTextContent("Not set up");
    expect(within(screen.getByTestId("my-subject-4")).getByRole("link", { name: /Set up/ })).toHaveAttribute("href", "/grades/subjects/4");
    expect(screen.getByTestId("teacher-class-strip")).toHaveTextContent("1/4 subjects submitted");
  });

  it("opens a student's card from the list of students with marks missing, and the sign-off from a subject", async () => {
    api.workbench.mockResolvedValue({ success: true, data: asTeacher() });
    open();
    const owing = await screen.findByTestId("teacher-owing");
    fireEvent.click(within(owing).getByRole("button", { name: /Nia Okoro/ }));
    expect(screen.getByTestId("preview-name")).toHaveTextContent("Nia Okoro");
    fireEvent.click(screen.getByTestId("my-open-1"));
    expect(screen.getByTestId("signoff-dialog")).toHaveTextContent("Web Design");
  });

  it("can switch to the whole class, and a reviewer who teaches can switch to their subjects", async () => {
    api.workbench.mockResolvedValue({ success: true, data: asTeacher() });
    const first = open();
    await screen.findByTestId("teacher-view");
    fireEvent.click(screen.getByTestId("lens-class"));
    expect(await screen.findByTestId("next-step")).toBeInTheDocument();
    // Their own next step, and no reminders from someone who can't review.
    expect(screen.getByTestId("next-step-action")).toHaveTextContent("Submit Web Design");
    first.unmount();

    api.workbench.mockResolvedValue({ success: true, data: workbench() });
    open();
    expect(await screen.findByTestId("next-step")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("lens-mine"));
    expect(await screen.findByTestId("teacher-view")).toBeInTheDocument();
  });
});

describe("class PDF: drafts", () => {
  const props = { isOpen: true, onClose: () => {}, classGroupId: 5, className: "Year 1 A", term: "Term 1", academicYear: "2026-2027", students: 3 };
  beforeEach(() => {
    globalThis.URL.createObjectURL = vi.fn(() => "blob:class-pdf");
    globalThis.URL.revokeObjectURL = vi.fn();
  });

  it("offers the draft copy when every card still has marks missing", async () => {
    api.classPdfWithInfo
      .mockRejectedValueOnce(Object.assign(new Error("Nothing to print. Every card here still has marks missing, and this class prints complete cards only."), { code: "NOTHING_TO_PRINT", skipped: { incomplete: 3 } }))
      .mockResolvedValueOnce({ blob: new Blob(["%PDF"]), cards: 3, skipped: { print_held: 0, incomplete: 0, not_released: 0 } });
    render(<ClassPdfPreview {...props} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Every card here still has marks missing");
    fireEvent.click(screen.getByTestId("class-pdf-include-drafts"));
    await waitFor(() => expect(api.classPdfWithInfo).toHaveBeenLastCalledWith(expect.objectContaining({ include_incomplete: true })));
    expect(await screen.findByTestId("class-pdf-frame")).toBeInTheDocument();
    expect(screen.getByTestId("class-pdf-drafts")).toHaveTextContent("marked PROVISIONAL");
  });

  it("offers the left-out drafts next to an official copy, and goes back to it", async () => {
    api.classPdfWithInfo.mockResolvedValue({ blob: new Blob(["%PDF"]), cards: 1, skipped: { print_held: 0, incomplete: 2, not_released: 0 } });
    render(<ClassPdfPreview {...props} />);
    expect(await screen.findByTestId("class-pdf-skipped")).toHaveTextContent("2 incomplete cards were not included");
    fireEvent.click(screen.getByTestId("class-pdf-include-drafts"));
    await waitFor(() => expect(api.classPdfWithInfo).toHaveBeenLastCalledWith(expect.objectContaining({ include_incomplete: true })));
    fireEvent.click(await screen.findByRole("button", { name: "Official copy only" }));
    await waitFor(() => expect(api.classPdfWithInfo).toHaveBeenLastCalledWith(expect.not.objectContaining({ include_incomplete: true })));
  });

  it("does not offer drafts for a print hold", async () => {
    api.classPdfWithInfo.mockRejectedValue(Object.assign(new Error("Nothing to print. All 3 cards are on a print hold."), { code: "NOTHING_TO_PRINT", skipped: { print_held: 3, incomplete: 0 } }));
    render(<ClassPdfPreview {...props} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("on a print hold");
    expect(screen.queryByTestId("class-pdf-include-drafts")).toBeNull();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeInTheDocument();
  });
});
