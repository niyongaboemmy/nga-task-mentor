import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const api = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn(), restore: vi.fn() }));
vi.mock("../services/marksCleanupApi", () => ({ MarksCleanupApi: api }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock("react-toastify", () => ({ toast }));

import MarksCleanupPage from "../pages/MarksCleanupPage";

const item = (over: Record<string, unknown>) => ({
  kind: "quiz",
  id: 1,
  title: "Unit test 1",
  subject_id: 10,
  subject_name: "Embedded Systems",
  subject_code: "EMB301",
  class_groups: ["Year 1 A"],
  teachers: ["Teacher One"],
  created_by: "Teacher One",
  created_at: "2026-10-01T08:00:00.000Z",
  at: "2026-10-05T08:00:00.000Z",
  closed: true,
  category: "FA",
  expected: 19,
  submissions: 0,
  locked: false,
  url: "/quizzes/1/submissions",
  ...over,
});

const listOf = (items: unknown[], removed: unknown[] = []) => ({
  term: "Term 1",
  academic_year: "2026-2027",
  items,
  removed,
  totals: { empty: items.length, marks_expected: 39, subjects: 2, locked: 1, with_submissions: 1 },
});

const three = () => [
  item({}),
  item({ kind: "assignment", id: 2, title: "Lab report", subject_id: 11, subject_name: "3D Models", subject_code: null, expected: 10, submissions: 4, category: null, url: "/assignments/2" }),
  item({ kind: "manual", id: 3, title: "Oral exam", expected: 10, locked: true, url: "/grades/subjects/10" }),
  item({ id: 4, title: "Next week's quiz", closed: false, expected: 0, state: "draft" }),
];

const open = () =>
  render(
    <MemoryRouter>
      <MarksCleanupPage />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe("empty assessments page", () => {
  it("shows a skeleton, then the empty assessments with what they cost", async () => {
    api.list.mockResolvedValue(listOf(three()));
    open();
    expect(screen.getByTestId("cleanup-loading")).toBeInTheDocument();
    const row = await screen.findByTestId("row-assignment-2");
    expect(row).toHaveTextContent("Lab report");
    expect(row).toHaveTextContent("10 missing");
    expect(row).toHaveTextContent("4 handed in, not marked");
    // A draft that still sits on the cards says so.
    expect(screen.getByTestId("row-quiz-1")).not.toHaveTextContent("still on cards");
    expect(screen.getByTestId("row-quiz-4")).toHaveTextContent("Draft, still on cards");
    expect(screen.getByTestId("figure-marks")).toHaveTextContent("39");
    expect(screen.getByTestId("kind-quiz")).toHaveTextContent("2");
    // A locked one can't be picked; "select all" leaves it out, and the quiz that is not due yet.
    expect(within(screen.getByTestId("row-manual-3")).getByRole("checkbox")).toBeDisabled();
    expect(screen.getByTestId("cleanup-list")).toHaveTextContent("Select all 2");
  });

  it("filters by kind and by search", async () => {
    api.list.mockResolvedValue(listOf(three()));
    open();
    await screen.findByTestId("row-quiz-1");
    fireEvent.click(screen.getByTestId("kind-assignment"));
    expect(screen.queryByTestId("row-quiz-1")).toBeNull();
    expect(screen.getByTestId("row-assignment-2")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("kind-all"));
    fireEvent.change(screen.getByLabelText("Find an assessment, subject or teacher"), { target: { value: "oral" } });
    expect(screen.queryByTestId("row-quiz-1")).toBeNull();
    expect(screen.getByTestId("row-manual-3")).toBeInTheDocument();
  });

  it("removes the picked ones after a confirmation, and says what was refused", async () => {
    api.list.mockResolvedValue(listOf(three()));
    api.remove.mockResolvedValue({ done: [{ kind: "quiz", id: 1, title: "Unit test 1" }], refused: [{ kind: "assignment", id: 2, title: "Lab report", reason: "It has marks now." }] });
    open();
    await screen.findByTestId("row-quiz-1");
    expect(screen.queryByTestId("cleanup-bar")).toBeNull();
    fireEvent.click(screen.getByTestId("pick-all"));
    expect(screen.getByTestId("cleanup-bar")).toHaveTextContent("2 selected");
    expect(screen.getByTestId("cleanup-bar")).toHaveTextContent("29 missing marks cleared");
    fireEvent.click(screen.getByTestId("cleanup-remove"));
    expect(api.remove).not.toHaveBeenCalled();
    expect(screen.getByText("Remove 2 assessments?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith([{ kind: "quiz", id: 1 }, { kind: "assignment", id: 2 }]));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("Lab report"));
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("puts a removed assessment back from the Removed tab", async () => {
    api.list.mockResolvedValue(listOf([], [{ kind: "quiz", id: 9, title: "Old quiz", subject_id: 10, subject_name: "Embedded Systems", removed_by_name: "Admin One", removed_at: "2026-12-01T08:00:00.000Z" }]));
    api.restore.mockResolvedValue({ done: [{ kind: "quiz", id: 9, title: "Old quiz" }], refused: [] });
    open();
    expect(await screen.findByText("Nothing to clean up")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("cleanup-tab-removed"));
    expect(screen.getByTestId("removed-quiz-9")).toHaveTextContent("removed by Admin One");
    fireEvent.click(screen.getByTestId("restore-quiz-9"));
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith([{ kind: "quiz", id: 9 }]));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("put back")));
  });

  it("explains a failed load and retries", async () => {
    api.list.mockRejectedValueOnce({ response: { data: { message: "Only a super admin can clean up empty assessments." } } });
    api.list.mockResolvedValue(listOf([]));
    open();
    expect(await screen.findByText("Only a super admin can clean up empty assessments.")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Nothing to clean up")).toBeInTheDocument();
  });
});
