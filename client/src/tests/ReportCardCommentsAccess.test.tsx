import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { WorkbenchData, WorkbenchStudent } from "../services/reportCardWorkflowApi";

// Comments on the class page: the step counts the comments written (ratings
// keep it open), each part leads to the entry page filtered to what is
// missing, and every student and every class card has a way in.

const { api } = vi.hoisted(() => ({ api: { workbench: vi.fn(), cycles: vi.fn(), scheme: vi.fn() } }));
vi.mock("../services/reportCardWorkflowApi", async () => {
  const actual = await vi.importActual<typeof import("../services/reportCardWorkflowApi")>("../services/reportCardWorkflowApi");
  return { ...actual, ReportCardWorkflowApi: { ...actual.ReportCardWorkflowApi, ...api } };
});
vi.mock("../services/reportCardApi", async () => {
  const actual = await vi.importActual<typeof import("../services/reportCardApi")>("../services/reportCardApi");
  return { ...actual, ReportCardApiService: { saveAttributes: vi.fn(), draftComment: vi.fn(), getEntryHistory: vi.fn() } };
});
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, currentAcademicTerm: { name: "Term 1" }, currentAcademicYear: { name: "2026-2027" } } }),
}));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

import ReportCardWorkbenchPage from "../pages/ReportCardWorkbenchPage";
import ReportCardsPage from "../pages/ReportCardsPage";
import GeneralAttributesForm from "../components/ReportCard/GeneralAttributesForm";

const student = (id: number, name: string, over: Partial<WorkbenchStudent> = {}): WorkbenchStudent => ({
  student_id: id,
  name,
  registration_number: `REG-${id}`,
  gender: null,
  card: { id: 100 + id, uuid: `u${id}`, status: "draft", version: 0, reviewed_at: null, approved_at: null, published_at: null, publish_at: null, returned_reason: null, editable: true },
  subjects: { 1: { total: 70, missing: 0 } },
  average: 70,
  has_comment: true,
  attributes_rated: 0,
  attendance_days: 0,
  attendance_source: "manual",
  blockers: [{ code: "ATTRIBUTES_INCOMPLETE", message: "0 of 2 attributes rated" }],
  warnings: [],
  changed_since_approval: 0,
  actions: [],
  ...over,
});

const workbench = (students: WorkbenchStudent[], comment = true): WorkbenchData =>
  ({
    class_group: { id: 5, name: "Year 1 A", grade_name: "Year 1", program_name: "SPES" },
    term: "Term 1",
    academic_year: "2026-2027",
    cycle: { id: 1, marks_due_at: null, review_due_at: null, publish_at: null, next_term_begins_on: null },
    scheme: { attributes: ["Respect", "Effort"], pass_mark: 50, require_distinct_approver: false },
    subjects: [
      { subject_id: 1, name: "Maths", code: null, teachers: ["Mira Okafor"], i_teach: false, mapped_cards: 2, total_cards: 2, missing_marks: 0, signoff: { status: "submitted", submitted_by: "Mira Okafor", submitted_at: null, returned_reason: null } },
    ],
    students,
    counts: { draft: students.length, reviewed: 0, approved: 0, published: 0, scheduled: 0, ready: 0 },
    blockers: [{ code: "ATTRIBUTES_INCOMPLETE", students: students.length, example: "0 of 2 attributes rated" }],
    can: { review: true, approve: true, publish: true, edit_settings: true, comment },
    roster_complete: true,
  }) as WorkbenchData;

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
}
const open = () =>
  render(
    <MemoryRouter initialEntries={["/report-cards/5?term=Term%201&year=2026-2027&lens=class"]}>
      <Routes>
        <Route path="/report-cards/:classGroupId" element={<ReportCardWorkbenchPage />} />
        <Route path="/report-cards/:classGroupId/comments" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
const BASE = "/report-cards/5/comments?term=Term%201&year=2026-2027";

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));

describe("comments on the class page", () => {
  it("counts the comments that are written, and says ratings are what is left", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench([student(1, "Keza Uwimana"), student(2, "Ganza Mugabo")]) });
    open();
    const step = await screen.findByTestId("flow-step-comments");
    expect(step).toHaveTextContent("2 of 2");
    expect(screen.getByTestId("flow-step-note-comments")).toHaveTextContent("Ratings left");
    // Still the step in progress: the ratings are not in.
    expect(step).toHaveAttribute("aria-current", "step");
    const panel = screen.getByTestId("flow-panel-comments");
    expect(panel).toHaveTextContent("Every comment is written. 2 cards still need behaviour ratings.");
    fireEvent.click(screen.getByTestId("next-step-action"));
    expect(await screen.findByTestId("where")).toHaveTextContent(`${BASE}&show=norating`);
  });

  it("sends each part to the entry page filtered to what is missing", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench([student(1, "Keza Uwimana"), student(2, "Ganza Mugabo", { has_comment: false })]) });
    open();
    const step = await screen.findByTestId("flow-step-comments");
    expect(step).toHaveTextContent("1 of 2");
    expect(screen.queryByTestId("flow-step-note-comments")).toBeNull();
    const tile = within(screen.getByTestId("ring-nocomment")).getByRole("button", { name: "Write comments for 1 student" });
    expect(tile).toHaveTextContent("Write 1");
    fireEvent.click(tile);
    expect(await screen.findByTestId("where")).toHaveTextContent(`${BASE}&show=nocomment`);
  });

  it("opens one student's comment from the students table and from the page header", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench([student(1, "Keza Uwimana"), student(2, "Ganza Mugabo", { has_comment: false })]) });
    open();
    expect(await screen.findByTestId("open-comments")).toHaveTextContent("Comments");
    fireEvent.click(screen.getByTestId("students-toggle"));
    const add = await screen.findByTestId("comment-2");
    expect(add).toHaveTextContent("Add");
    expect(screen.getByTestId("comment-1")).toHaveAccessibleName("Edit comment for Keza Uwimana");
    fireEvent.click(add);
    expect(await screen.findByTestId("where")).toHaveTextContent(`${BASE}&student=2`);
  });

  it("shows no way in to someone who may not write comments", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench([student(1, "Keza Uwimana")], false) });
    open();
    await screen.findByTestId("flow-step-comments");
    expect(screen.queryByTestId("open-comments")).toBeNull();
    expect(within(screen.getByTestId("ring-nocomment")).queryByRole("button")).toBeNull();
  });
});

describe("comments on the classes list", () => {
  const cls = (id: number, written: number) => ({
    class_group_id: id,
    name: `Year 1 ${id}`,
    grade_name: "Year 1",
    program_name: "SPES",
    students: 4,
    counts: { draft: 4, reviewed: 0, approved: 0, published: 0, not_started: 0 },
    subjects_total: 2,
    subjects_submitted: 2,
    waiting_subjects: [],
    comments_written: written,
    i_teach: true,
    cycle: null,
  });
  const list = (comment: boolean) => {
    api.cycles.mockResolvedValue({
      success: true,
      data: { term: "Term 1", academic_year: "2026-2027", can: { review: false, approve: false, publish: false, edit_settings: false, comment }, classes: [cls(5, 1), cls(6, 4)] },
    });
    render(
      <MemoryRouter>
        <ReportCardsPage />
      </MemoryRouter>,
    );
  };

  it("puts a comments shortcut with the count on every class card", async () => {
    list(true);
    const todo = await screen.findByTestId("comments-5");
    expect(todo).toHaveTextContent("Continue comments");
    expect(todo).toHaveTextContent("1/4");
    expect(todo).toHaveAttribute("href", "/report-cards/5/comments?term=Term%201&year=2026-2027&show=nocomment");
    const done = screen.getByTestId("comments-6");
    expect(done).toHaveTextContent("Comments written");
    expect(done).toHaveAttribute("href", "/report-cards/6/comments?term=Term%201&year=2026-2027");
  });

  it("leaves the shortcut out for someone who may not write comments", async () => {
    list(false);
    await screen.findByTestId("class-5");
    expect(screen.queryByTestId("comments-5")).toBeNull();
  });
});

describe("entry page: what is left", () => {
  const PROPS = {
    students: [
      { id: 1, name: "Keza Uwimana" },
      { id: 2, name: "Ganza Mugabo" },
    ],
    term: "Term 1",
    academicYear: "2026-2027",
    attributes: ["Respect", "Effort"],
    initialData: {
      1: { comment: "Reads widely.", attributes: { Respect: "Excellent" as const, Effort: "Good" as const }, present: 40 },
      2: { comment: "Listens well.", attributes: {} },
    },
  };

  it("measures comments, ratings and attendance from what is on the cards", () => {
    render(<GeneralAttributesForm {...PROPS} />);
    expect(screen.getByTestId("meter-nocomment")).toHaveTextContent("Comments2/2");
    expect(screen.getByTestId("meter-norating")).toHaveTextContent("1/21 left");
    expect(screen.getByTestId("meter-noattendance")).toHaveTextContent("1/21 left");
    // Nothing was typed in this visit, so nothing waits to be saved.
    expect(screen.queryByTestId("show-unsaved")).toBeNull();
    fireEvent.click(screen.getByTestId("meter-norating"));
    expect(screen.queryByText("Keza Uwimana")).toBeNull();
    expect(screen.getByText("Ganza Mugabo")).toBeInTheDocument();
  });

  it("starts on the filter and the student named in the link", () => {
    render(<GeneralAttributesForm {...PROPS} initialShow="noattendance" openStudentId={2} />);
    expect(screen.getByTestId("show-noattendance")).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByTestId("student-edit-popup")).getByText("Ganza Mugabo")).toBeInTheDocument();
  });
});
