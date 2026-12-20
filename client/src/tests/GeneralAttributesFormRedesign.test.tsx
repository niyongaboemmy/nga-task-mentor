import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import GeneralAttributesForm, { type StudentRow } from "../components/ReportCard/GeneralAttributesForm";
import * as reportCardApi from "../services/reportCardApi";
import { equalScoreColumns } from "../components/ReportCard/blocks/fitTables";

/**
 * The redesigned entry page: full screen, the comment marker on each student,
 * the "No comment" filter, set-all buttons, the entry history drawer and the
 * AI-draft mark sent with the save. Plus the report card's even score columns.
 */

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../services/reportCardApi", () => ({
  ReportCardApiService: { saveAttributes: vi.fn(), draftComment: vi.fn(), getEntryHistory: vi.fn() },
}));
vi.mock("../services/reportCardWorkflowApi", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../services/reportCardWorkflowApi")>();
  return { ...orig, ReportCardWorkflowApi: { ...orig.ReportCardWorkflowApi, scheme: vi.fn() } };
});

const api = reportCardApi.ReportCardApiService as unknown as Record<string, ReturnType<typeof vi.fn>>;
const STUDENTS: StudentRow[] = [
  { id: 1, name: "Keza Uwimana" },
  { id: 2, name: "Ganza Mugabo" },
];
const LIST = { students: STUDENTS, term: "Term 1", academicYear: "2026-2027", attributes: ["Punctuality", "Obedience"] };
const PROPS = { ...LIST, defaultView: "grid" as const };
const row = (id: number) => screen.getByTestId(`student-row-${id}`);

beforeEach(() => vi.clearAllMocks());

describe("entry page redesign", () => {
  it("goes full screen and back, also with Esc", () => {
    render(<GeneralAttributesForm {...PROPS} />);
    const form = screen.getByTestId("attributes-form");
    const toggle = screen.getByTestId("fullscreen-toggle");
    expect(form).not.toHaveAttribute("data-fullscreen");
    fireEvent.click(toggle);
    expect(form).toHaveAttribute("data-fullscreen", "true");
    expect(form.className).toContain("fixed inset-0");
    expect(toggle).toHaveTextContent("Exit full screen");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(form).not.toHaveAttribute("data-fullscreen");
  });

  it("marks each student with or without a comment, and the marker takes you to the comment box", () => {
    render(<GeneralAttributesForm {...PROPS} initialData={{ 1: { attributes: {}, comment: "Reads widely." } }} />);
    expect(screen.getByTestId("comment-marker-1")).toHaveTextContent("Comment");
    expect(screen.getByTestId("comment-marker-1")).toHaveAccessibleName("Edit the comment for Keza Uwimana");
    const empty = screen.getByTestId("comment-marker-2");
    expect(empty).toHaveTextContent("Add comment");
    fireEvent.click(empty);
    expect(within(row(2)).getByLabelText("Comment for Ganza Mugabo")).toHaveFocus();
    // Typing turns the marker over.
    fireEvent.change(within(row(2)).getByLabelText("Comment for Ganza Mugabo"), { target: { value: "Listens well." } });
    expect(screen.getByTestId("comment-marker-2")).toHaveTextContent("Comment");
  });

  it("filters to the students with no comment yet", () => {
    render(<GeneralAttributesForm {...PROPS} initialData={{ 1: { attributes: {}, comment: "Reads widely." } }} />);
    const chip = screen.getByTestId("show-nocomment");
    expect(chip).toHaveTextContent("No comment1");
    fireEvent.click(chip);
    expect(screen.queryByTestId("student-row-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("student-row-2")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("show-all"));
    expect(screen.getByTestId("student-row-1")).toBeInTheDocument();
  });

  it("rates on one line with E / VG / G and sets a whole column at once", () => {
    render(<GeneralAttributesForm {...PROPS} />);
    const radios = within(row(1)).getAllByRole("radio", { name: "V.Good" });
    expect(radios).toHaveLength(2);
    expect(within(row(1)).getAllByText("VG")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Set Punctuality to Excellent for all visible students" }));
    for (const id of [1, 2]) expect(within(row(id)).getAllByRole("radio", { name: "Excellent" })[0]).toBeChecked();
    expect(within(row(1)).getByText("1/2 rated")).toBeInTheDocument();
  });

  it("opens the entry history of a student: who, when, from what to what", async () => {
    api.getEntryHistory.mockResolvedValue({
      success: true,
      data: {
        report_card_id: 9,
        entries: [
          { id: 2, at: "2026-12-18T13:30:00Z", actor_name: "Mahoro Teacher", source: "teacher", changes: [{ key: "class_teacher_comment", label: "Class teacher's comment", before: "Good.", after: "Good, and improving.", source: "ai_draft" }] },
        ],
      },
    });
    render(<GeneralAttributesForm {...PROPS} />);
    fireEvent.click(screen.getByRole("button", { name: "History of entries for Keza Uwimana" }));
    const panel = await screen.findByTestId("entry-history");
    await waitFor(() => expect(within(panel).getByText("Mahoro Teacher")).toBeInTheDocument());
    expect(api.getEntryHistory).toHaveBeenCalledWith(1, { term: "Term 1", academic_year: "2026-2027" });
    expect(within(panel).getByText("Good.")).toBeInTheDocument();
    expect(within(panel).getByText("Good, and improving.")).toBeInTheDocument();
    expect(within(panel).getByText("AI draft")).toBeInTheDocument();
  });

  it("says a comment started from an AI draft when it saves it, and not for a typed one", async () => {
    api.draftComment.mockResolvedValue({ success: true, data: { comment: "[NAME] has had a strong term." } });
    api.saveAttributes.mockImplementation(async (p: { student_id: number }) => ({ success: true, message: "ok", data: { report_card_id: p.student_id, status: "draft", class_teacher_comment: null, attendance: {}, attributes: [] } }));
    render(<GeneralAttributesForm {...PROPS} />);
    fireEvent.click(screen.getByRole("button", { name: "Set Punctuality to Good for all visible students" }));
    fireEvent.click(within(row(1)).getByRole("button", { name: "Draft a comment for Keza Uwimana with AI" }));
    await waitFor(() => expect(within(row(1)).getByLabelText("Comment for Keza Uwimana")).toHaveValue("Keza has had a strong term."));
    expect(within(row(1)).getByText(/Started from an AI draft/)).toBeInTheDocument();
    fireEvent.change(within(row(2)).getByLabelText("Comment for Ganza Mugabo"), { target: { value: "Typed by hand." } });
    fireEvent.click(screen.getByTestId("save-all-button"));
    await waitFor(() => expect(api.saveAttributes).toHaveBeenCalledTimes(2));
    const sent = Object.fromEntries(api.saveAttributes.mock.calls.map(([p]) => [p.student_id, p]));
    expect(sent[1].comment_source).toBe("ai_draft");
    expect(sent[2].comment_source).toBeUndefined();
  });
});

describe("minimal list and the edit popup", () => {
  const saved = async (p: { student_id: number }) => ({ success: true, message: "ok", data: { report_card_id: p.student_id, status: "draft", class_teacher_comment: null, attendance: {}, attributes: [] } });

  it("shows one light line per student and keeps the tools and the grid out of the way", () => {
    render(<GeneralAttributesForm {...LIST} initialData={{ 1: { attributes: { Punctuality: "Good" }, comment: "Reads widely.", present: 45, absent: 5 } }} />);
    expect(screen.getByTestId("students-list")).toBeInTheDocument();
    expect(screen.queryByTestId("attributes-table")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tools-panel")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Comment for/ })).not.toBeInTheDocument();
    const first = screen.getByTestId("student-line-1");
    expect(first).toHaveTextContent("Keza Uwimana");
    expect(first).toHaveTextContent("90%");
    expect(first).toHaveTextContent("Comment");
    expect(screen.getByTestId("student-line-2")).toHaveTextContent("Add comment");
    fireEvent.click(screen.getByTestId("tools-toggle"));
    expect(screen.getByTestId("tools-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("view-grid"));
    expect(screen.getByTestId("attributes-table")).toBeInTheDocument();
  });

  it("opens a short popup on click, with the comment focused, and saves that student", async () => {
    api.saveAttributes.mockImplementation(saved);
    render(<GeneralAttributesForm {...LIST} />);
    fireEvent.click(screen.getByTestId("student-line-1"));
    const popup = screen.getByTestId("student-edit-popup");
    expect(popup).toHaveAccessibleName("Edit Keza Uwimana");
    const comment = within(popup).getByLabelText("Comment for Keza Uwimana");
    expect(comment).toHaveFocus();
    fireEvent.change(comment, { target: { value: "Calm and focused." } });
    fireEvent.click(within(popup).getAllByRole("radio", { name: "Excellent" })[0]);
    fireEvent.change(within(popup).getByLabelText("Present days for Keza Uwimana"), { target: { value: "50" } });
    fireEvent.click(within(popup).getByTestId("popup-save"));
    await waitFor(() => expect(api.saveAttributes).toHaveBeenCalledTimes(1));
    expect(api.saveAttributes.mock.calls[0][0]).toMatchObject({ student_id: 1, class_teacher_comment: "Calm and focused.", attendance_present: 50, attributes: [{ attribute_name: "Punctuality", rating: "Excellent" }] });
    // The line behind the popup now says so.
    await waitFor(() => expect(screen.getByTestId("student-line-1")).toHaveTextContent("Comment"));
  });

  it("Save & next moves to the next student; Esc closes without leaving full screen", async () => {
    api.saveAttributes.mockImplementation(saved);
    render(<GeneralAttributesForm {...LIST} />);
    fireEvent.click(screen.getByTestId("fullscreen-toggle"));
    fireEvent.click(screen.getByTestId("student-line-1"));
    fireEvent.click(within(screen.getByTestId("student-edit-popup")).getAllByRole("radio", { name: "Good" })[0]);
    fireEvent.click(screen.getByTestId("popup-save-next"));
    await waitFor(() => expect(screen.getByTestId("student-edit-popup")).toHaveAccessibleName("Edit Ganza Mugabo"));
    expect(screen.queryByTestId("popup-save-next")).not.toBeInTheDocument(); // the last student
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("student-edit-popup")).not.toBeInTheDocument();
    expect(screen.getByTestId("attributes-form")).toHaveAttribute("data-fullscreen", "true");
  });

  it("a locked student opens read-only, with nothing to save", () => {
    render(<GeneralAttributesForm {...LIST} lockedStudentIds={new Set([2])} />);
    fireEvent.click(screen.getByTestId("student-line-2"));
    const popup = screen.getByTestId("student-edit-popup");
    expect(within(popup).getByLabelText("Comment for Ganza Mugabo")).toHaveAttribute("readonly");
    expect(within(popup).queryByTestId("popup-save")).not.toBeInTheDocument();
  });
});

describe("report card score columns", () => {
  it("gives FA, IA, CA and TO the same share of the table, and leaves the other columns alone", () => {
    document.body.innerHTML = `<table class="res"><thead>
      <tr><th class="subj" rowspan="2">Modules</th><th rowspan="2" data-col="leading:0">W</th><th colspan="4" class="grp">Term 1</th><th rowspan="2" data-col="trailing:0" class="cmt">Comment</th></tr>
      <tr><th data-col="t1:fa">FA</th><th data-col="t1:ia">IA</th><th data-col="t1:ca">CA</th><th data-col="t1:to">TO</th></tr>
    </thead></table>`;
    const t = document.querySelector("table") as HTMLTableElement;
    const widths: Record<string, number> = { "t1:fa": 200, "t1:ia": 60, "t1:ca": 80, "t1:to": 140 };
    t.getBoundingClientRect = () => ({ width: 800 }) as DOMRect;
    t.querySelectorAll<HTMLTableCellElement>("th").forEach((th) => {
      th.getBoundingClientRect = () => ({ width: widths[th.dataset.col || ""] ?? 100 }) as DOMRect;
    });
    equalScoreColumns(t);
    const of = (col: string) => (t.querySelector(`th[data-col="${col}"]`) as HTMLElement).style.width;
    // (200 + 60 + 80 + 140) / 4 = 120 of 800 = 15%
    for (const col of Object.keys(widths)) expect(parseFloat(of(col))).toBeCloseTo(15, 3);
    expect(of("leading:0")).toBe("");
    expect(of("trailing:0")).toBe("");
  });
});
