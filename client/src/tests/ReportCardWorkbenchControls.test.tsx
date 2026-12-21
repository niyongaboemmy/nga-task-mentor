import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import type { CardHolds, WorkbenchData, WorkbenchStudent } from "../services/reportCardWorkflowApi";

// The class workbench's report card controls: leaving students out of a
// round, the chips and icons of held cards, the publish audience and what a
// class PDF left out. The rules themselves are the server's (reportCardRelease.ts).

const { api, controls, toast } = vi.hoisted(() => ({
  api: { workbench: vi.fn(), transition: vi.fn(), history: vi.fn(), diff: vi.fn(), classPdfWithInfo: vi.fn() },
  controls: { setHolds: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("../services/reportCardWorkflowApi", async () => {
  const actual = await vi.importActual<typeof import("../services/reportCardWorkflowApi")>("../services/reportCardWorkflowApi");
  return { ...actual, ReportCardWorkflowApi: { ...actual.ReportCardWorkflowApi, ...api } };
});
vi.mock("../services/reportCardControlsApi", async () => {
  const actual = await vi.importActual<typeof import("../services/reportCardControlsApi")>("../services/reportCardControlsApi");
  return { ...actual, ReportCardControlsApi: { ...actual.ReportCardControlsApi, ...controls } };
});
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, currentAcademicTerm: { name: "Term 2" }, currentAcademicYear: { name: "2025-2026" } } }),
}));
vi.mock("react-toastify", () => ({
  toast: { success: (...a: unknown[]) => toast.success(...a), error: (...a: unknown[]) => toast.error(...a), info: (...a: unknown[]) => toast.info(...a) },
}));
vi.mock("../components/ReportCard/ReportCardPreview", () => ({ default: () => <div data-testid="preview-modal" /> }));

import ReportCardWorkbenchPage from "../pages/ReportCardWorkbenchPage";
import { resultWords, selectionSummary, skippedPdfMessage } from "../components/ReportCard/controls/WorkbenchControls";

const holds = (over: Partial<CardHolds> = {}): CardHolds => ({ view: false, download: false, print: false, approval: false, reason: null, approval_reason: null, ...over });

const student = (id: number, name: string, status: WorkbenchStudent["card"]["status"], h: Partial<CardHolds> = {}, over: Partial<WorkbenchStudent> = {}): WorkbenchStudent => ({
  student_id: id,
  name,
  registration_number: `REG-${id}`,
  gender: "F",
  card: { id: 100 + id, uuid: `u${id}`, status, version: 0, reviewed_at: null, approved_at: null, published_at: null, publish_at: null, returned_reason: null, editable: status === "draft", holds: holds(h) },
  subjects: { 9: { total: 72, missing: 0 } },
  missing_marks: 0,
  counted: true,
  average: 72,
  has_comment: true,
  attributes_rated: 8,
  attendance_days: 60,
  attendance_source: "imported",
  blockers: [],
  warnings: [],
  changed_since_approval: 0,
  actions: [],
  ...over,
});

const workbench = (students: WorkbenchStudent[], over: Partial<WorkbenchData> = {}): WorkbenchData => ({
  class_group: { id: 5, name: "Senior 4 B", grade_name: "Senior 4", program_name: "Sciences" },
  release: {
    settings: { complete_marks_only: false, audience_student: true, audience_parent: false, audience_teacher: true, student_download: true },
    sources: { complete_marks_only: "school", audience_student: "school", audience_parent: "class_group", audience_teacher: "school", student_download: "school" },
  },
  term: "Term 2",
  academic_year: "2025-2026",
  cycle: { id: 1, marks_due_at: null, review_due_at: null, publish_at: null, next_term_begins_on: null },
  scheme: { attributes: Array.from({ length: 8 }, (_, i) => `A${i}`), pass_mark: 50, require_distinct_approver: false },
  subjects: [{ subject_id: 9, name: "Maths", teachers: ["T. Example"], i_teach: false, mapped_cards: students.length, missing_marks: 0, signoff: { status: "submitted", submitted_by: null, submitted_at: null, returned_reason: null } }],
  students,
  counts: {
    draft: students.filter((s) => s.card.status === "draft").length,
    reviewed: students.filter((s) => s.card.status === "reviewed").length,
    approved: students.filter((s) => s.card.status === "approved").length,
    published: students.filter((s) => s.card.status === "published").length,
    scheduled: 0,
    ready: 0,
    left_out: students.filter((s) => s.card.holds?.approval).length,
    print_held: students.filter((s) => s.card.holds?.print).length,
    view_held: students.filter((s) => s.card.holds?.view).length,
    download_held: students.filter((s) => s.card.holds?.download).length,
  },
  blockers: [],
  can: { review: true, approve: true, publish: true, edit_settings: true, manage_release: true, leave_out: true, export_pdf: true },
  roster_complete: true,
  ...over,
});

const renderWorkbench = () =>
  render(
    <MemoryRouter initialEntries={["/report-cards/5?term=Term%202&year=2025-2026&table=1"]}>
      <Routes>
        <Route path="/report-cards/:classGroupId" element={<ReportCardWorkbenchPage />} />
      </Routes>
    </MemoryRouter>,
  );

const holdsOk = (ids: number[]) => ({ success: true, message: "updated", data: { ok: ids.length, failed: 0, changed: ids.length, results: ids.map((id) => ({ report_card_id: id, student_id: id - 100, ok: true })) } });

beforeEach(() => {
  [...Object.values(api), ...Object.values(controls), ...Object.values(toast)].forEach((f) => f.mockReset());
});

describe("workbench: leaving students out of a round", () => {
  const rows = () => [
    student(1, "Nadia Example", "reviewed"),
    student(2, "Omar Sample", "reviewed"),
    student(3, "Pia Placeholder", "reviewed", { approval: true, approval_reason: "Waiting for a late exam paper" }),
  ];

  it("asks for a reason before leaving a student out, then saves the hold and offers Undo", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    controls.setHolds.mockResolvedValue(holdsOk([101]));
    renderWorkbench();
    fireEvent.click(await screen.findByTestId("leave-out-row-101"));
    expect(await screen.findByText(/Review, Approve and Publish will skip this student until you include them again/)).toBeInTheDocument();
    const confirm = screen.getByTestId("leave-out-confirm");
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByTestId("leave-out-reason"), { target: { value: "ab" } });
    expect(confirm).toBeDisabled();
    expect(controls.setHolds).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("leave-out-reason"), { target: { value: "  Fees query  " } });
    fireEvent.click(confirm);
    await waitFor(() => expect(controls.setHolds).toHaveBeenCalledWith({ card_ids: [101], holds: { approval: true }, reason: "Fees query" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() => expect(api.workbench).toHaveBeenCalledTimes(2));

    // The toast carries Undo, which includes the student again.
    const body = toast.success.mock.calls[0][0] as (p: { closeToast: () => void }) => ReactNode;
    const undo = render(<>{body({ closeToast: vi.fn() })}</>);
    expect(undo.container).toHaveTextContent("Nadia Example left out of this round");
    fireEvent.click(within(undo.container).getByTestId("toast-action"));
    await waitFor(() => expect(controls.setHolds).toHaveBeenLastCalledWith({ card_ids: [101], holds: { approval: false } }));
  });

  it("leaves the selected students out from the bulk bar", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    controls.setHolds.mockResolvedValue(holdsOk([101, 102]));
    renderWorkbench();
    fireEvent.click(await screen.findByLabelText("Select Nadia Example"));
    fireEvent.click(screen.getByLabelText("Select Omar Sample"));
    fireEvent.click(screen.getByTestId("bulk-leave-out"));
    fireEvent.change(await screen.findByTestId("leave-out-reason"), { target: { value: "Marks under query" } });
    fireEvent.click(screen.getByTestId("leave-out-confirm"));
    await waitFor(() => expect(controls.setHolds).toHaveBeenCalledWith({ card_ids: [101, 102], holds: { approval: true }, reason: "Marks under query" }));
  });

  it("says why when the server refuses", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    controls.setHolds.mockResolvedValue({ success: false, message: "0 of 1 report cards updated", data: { ok: 0, failed: 1, changed: 0, results: [{ report_card_id: 101, student_id: 1, ok: false, code: "FORBIDDEN", message: "You can't leave this student out of a round" }] } });
    renderWorkbench();
    fireEvent.click(await screen.findByTestId("leave-out-row-101"));
    fireEvent.change(await screen.findByTestId("leave-out-reason"), { target: { value: "Fees query" } });
    fireEvent.click(screen.getByTestId("leave-out-confirm"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You can't leave this student out of a round"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("includes a left-out student again", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    controls.setHolds.mockResolvedValue(holdsOk([103]));
    renderWorkbench();
    fireEvent.click(await screen.findByTestId("include-row-103"));
    await waitFor(() => expect(controls.setHolds).toHaveBeenCalledWith({ card_ids: [103], holds: { approval: false } }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("shows a Left out chip with its reason and a filter with its count", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    renderWorkbench();
    const chip = await screen.findByTestId("left-out-103");
    expect(chip).toHaveTextContent("Left out");
    expect(chip).toHaveTextContent("Waiting for a late exam paper");
    expect(screen.queryByTestId("left-out-101")).toBeNull();
    const tab = screen.getByTestId("view-left_out");
    expect(tab).toHaveTextContent("Left out 1");
    fireEvent.click(tab);
    const matrix = screen.getByTestId("workbench-matrix");
    expect(within(matrix).getByText("Pia Placeholder")).toBeInTheDocument();
    expect(within(matrix).queryByText("Nadia Example")).toBeNull();
  });

  it("hides leaving out from people who may not do it", async () => {
    const wb = workbench(rows());
    wb.can = { ...wb.can, leave_out: false };
    api.workbench.mockResolvedValue({ success: true, data: wb });
    renderWorkbench();
    await screen.findByTestId("left-out-103");
    expect(screen.queryByTestId("leave-out-row-101")).toBeNull();
    expect(screen.queryByTestId("include-row-103")).toBeNull();
  });

  it("says how many are skipped before a bulk approve, and approves only the others", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    api.transition.mockResolvedValue({ success: true, message: "2 report cards updated (approve)", data: { action: "approve", ok: 2, failed: 0, results: [] } });
    renderWorkbench();
    fireEvent.click(await screen.findByLabelText("Select all shown"));
    expect(screen.getByTestId("selection-summary")).toHaveTextContent("3 selected, 1 left out will be skipped");
    const bar = screen.getByTestId("bulk-actions");
    fireEvent.click(within(bar).getByRole("button", { name: /Approve \(2\)/ }));
    await waitFor(() => expect(api.transition).toHaveBeenCalledWith({ card_ids: [101, 102], action: "approve" }));
  });

  it("explains a card the server left out or found not ready", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench([student(1, "Nadia Example", "reviewed"), student(2, "Omar Sample", "reviewed")]) });
    api.transition.mockResolvedValue({
      success: false,
      message: "0 of 2 report cards updated",
      data: {
        action: "approve",
        ok: 0,
        failed: 2,
        results: [
          { report_card_id: 101, student_id: 1, ok: false, status: "reviewed", code: "LEFT_OUT", message: "Left out: Fees query" },
          { report_card_id: 102, student_id: 2, ok: false, status: "reviewed", code: "NOT_READY", message: "1 mark is missing since the review.", blockers: [{ code: "MISSING_MARKS", message: "1 mark is missing since the review." }] },
        ],
      },
    });
    renderWorkbench();
    fireEvent.click(await screen.findByLabelText("Select all shown"));
    fireEvent.click(within(screen.getByTestId("bulk-actions")).getByRole("button", { name: /Approve \(2\)/ }));
    const left = await screen.findByTestId("result-101");
    expect(left).toHaveTextContent("Left out");
    expect(left).toHaveTextContent("Fees query");
    expect(screen.getByTestId("result-102")).toHaveTextContent("Not ready");
    expect(screen.getByTestId("result-102")).toHaveTextContent("1 mark is missing since the review.");
  });
});

describe("workbench: who is counted and what is on hold", () => {
  it("marks a student with a missing mark as not counted when the class counts complete cards only", async () => {
    const wb = workbench([student(1, "Nadia Example", "draft"), student(2, "Omar Sample", "draft", {}, { counted: false, missing_marks: 1 })]);
    wb.release!.settings.complete_marks_only = true;
    api.workbench.mockResolvedValue({ success: true, data: wb });
    renderWorkbench();
    const chip = await screen.findByTestId("not-counted-102");
    expect(chip).toHaveTextContent("No position");
    // The row says marks are missing; the card itself is not held back.
    expect(screen.getByTestId("marks-missing-102")).toHaveTextContent("1 mark missing");
    expect(screen.queryByTestId("marks-missing-101")).toBeNull();
    expect(chip).toHaveAttribute("aria-label", expect.stringContaining("A mark is missing, so this student is left out of the class average and positions"));
    expect(screen.queryByTestId("not-counted-101")).toBeNull();
    expect(screen.getByTestId("counted-summary")).toHaveTextContent("1 of 2 counted");
  });

  it("shows no Not counted chip while every student with a mark counts", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench([student(2, "Omar Sample", "draft", {}, { counted: false, missing_marks: 1 })]) });
    renderWorkbench();
    await screen.findByTestId("workbench-matrix");
    expect(screen.queryByTestId("not-counted-102")).toBeNull();
    expect(screen.queryByTestId("counted-summary")).toBeNull();
    // Marks missing is still said on the row, with the switch off too.
    expect(screen.getByTestId("marks-missing-102")).toHaveTextContent("1 mark missing");
  });

  it("shows why a card won't print and links to where access is managed", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench([student(1, "Nadia Example", "published", { print: true, view: true, reason: "Fees query" }), student(2, "Omar Sample", "published")]) });
    renderWorkbench();
    expect(await screen.findByTestId("hold-print-101")).toHaveAttribute("aria-label", expect.stringContaining("Printing on hold: Fees query"));
    expect(screen.getByTestId("hold-view-101")).toHaveAttribute("aria-label", expect.stringContaining("Viewing on hold"));
    expect(screen.queryByTestId("hold-download-101")).toBeNull();
    expect(screen.queryByTestId("holds-102")).toBeNull();
    expect(screen.getByTestId("holds-summary")).toHaveTextContent("1 printing on hold");
    expect(screen.getByTestId("manage-access")).toHaveAttribute("href", "/report-cards/settings?class=5#access");
  });

  it("reads a server without report card controls as nothing held", async () => {
    const plain = student(1, "Nadia Example", "reviewed");
    delete plain.card.holds;
    delete plain.counted;
    const wb = workbench([plain]);
    delete wb.release;
    wb.can = { review: true, approve: true, publish: true, edit_settings: true };
    api.workbench.mockResolvedValue({ success: true, data: wb });
    renderWorkbench();
    await screen.findByTestId("workbench-matrix");
    expect(screen.queryByTestId("left-out-101")).toBeNull();
    expect(screen.queryByTestId("leave-out-row-101")).toBeNull();
    expect(screen.queryByTestId("holds-summary")).toBeNull();
    expect(screen.getByRole("button", { name: /Preview PDF/ })).toBeInTheDocument();
  });
});

describe("workbench: publish", () => {
  const rows = () => [student(1, "Nadia Example", "approved"), student(2, "Omar Sample", "approved", { approval: true, approval_reason: "Fees query" })];

  it("pre-fills who can see the cards from the class's settings and sends the audience", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    api.transition.mockResolvedValue({ success: true, message: "1 report card updated (publish)", data: { action: "publish", ok: 1, failed: 0, results: [] } });
    renderWorkbench();
    fireEvent.click(await screen.findByLabelText("Select all shown"));
    fireEvent.click(within(screen.getByTestId("bulk-actions")).getByRole("button", { name: /Publish \(1\)/ }));
    const box = await screen.findByTestId("publish-audience");
    expect(box).toHaveTextContent("Publishing makes the cards official. These switches decide who can open them. A switch you change here is saved for this class only. You can change them later in Report card settings.");
    expect(screen.getByText("1 student left out will be skipped.")).toBeInTheDocument();
    expect(screen.getByTestId("publish-audience-student")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("publish-audience-parent")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("publish-audience-teacher")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByTestId("publish-audience-parent"));
    fireEvent.click(screen.getByTestId("publish-audience-teacher"));
    fireEvent.click(screen.getByTestId("publish-now"));
    await waitFor(() => expect(api.transition).toHaveBeenCalledWith({ card_ids: [101], action: "publish", audience: { parent: true, teacher: false } }));
  });

  it("sends no audience when no switch was moved, or one was moved and moved back", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    api.transition.mockResolvedValue({ success: true, message: "1 report card updated (publish)", data: { action: "publish", ok: 1, failed: 0, results: [] } });
    renderWorkbench();
    fireEvent.click(await screen.findByLabelText("Select all shown"));
    fireEvent.click(within(screen.getByTestId("bulk-actions")).getByRole("button", { name: /Publish \(1\)/ }));
    fireEvent.click(await screen.findByTestId("publish-audience-parent"));
    fireEvent.click(screen.getByTestId("publish-audience-parent"));
    fireEvent.click(screen.getByTestId("publish-now"));
    await waitFor(() => expect(api.transition).toHaveBeenCalledWith({ card_ids: [101], action: "publish" }));
  });

  it("sends no audience from someone who may not manage the release", async () => {
    const wb = workbench(rows());
    wb.can = { ...wb.can, manage_release: false };
    api.workbench.mockResolvedValue({ success: true, data: wb });
    api.transition.mockResolvedValue({ success: true, message: "1 report card updated (publish)", data: { action: "publish", ok: 1, failed: 0, results: [] } });
    renderWorkbench();
    fireEvent.click(await screen.findByLabelText("Select Nadia Example"));
    fireEvent.click(within(screen.getByTestId("bulk-actions")).getByRole("button", { name: /Publish \(1\)/ }));
    expect(await screen.findByTestId("publish-audience-student")).toBeDisabled();
    fireEvent.click(screen.getByTestId("publish-now"));
    await waitFor(() => expect(api.transition).toHaveBeenCalledWith({ card_ids: [101], action: "publish" }));
  });
});

describe("workbench: class PDF", () => {
  const rows = () => [student(1, "Nadia Example", "published"), student(2, "Omar Sample", "published", { print: true })];

  it("says which cards the PDF left out", async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:class-pdf"), revokeObjectURL: vi.fn() });
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    api.classPdfWithInfo.mockResolvedValue({ blob: new Blob(["%PDF-1.3"], { type: "application/pdf" }), cards: 3, skipped: { print_held: 2, incomplete: 1, not_released: 0 } });
    renderWorkbench();
    fireEvent.click(await screen.findByRole("button", { name: /Preview PDF/ }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("2 cards on print hold and 1 incomplete card were not included."));
    expect(await screen.findByTestId("class-pdf-skipped")).toHaveTextContent("2 cards on print hold and 1 incomplete card were not included.");
  });

  it("prints only the chosen students", async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:class-pdf"), revokeObjectURL: vi.fn() });
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    api.classPdfWithInfo.mockResolvedValue({ blob: new Blob(["%PDF-1.3"]), cards: 1, skipped: { print_held: 0, incomplete: 0, not_released: 0 } });
    renderWorkbench();
    fireEvent.click(await screen.findByLabelText("Select Nadia Example"));
    fireEvent.click(screen.getByTestId("bulk-pdf"));
    await waitFor(() => expect(api.classPdfWithInfo).toHaveBeenCalledWith({ class_group_id: 5, term: "Term 2", academic_year: "2025-2026", card_ids: [101] }));
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("shows the server's words when nothing can be printed", async () => {
    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    api.classPdfWithInfo.mockRejectedValue(new Error("Nothing to print. All 2 cards are on a print hold."));
    renderWorkbench();
    fireEvent.click(await screen.findByRole("button", { name: /Preview PDF/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing to print. All 2 cards are on a print hold.");
    expect(toast.error).toHaveBeenCalledWith("Nothing to print. All 2 cards are on a print hold.");
  });

  it("offers no PDF to someone who may not export, and none of a card on print hold", async () => {
    const wb = workbench(rows());
    wb.can = { ...wb.can, export_pdf: false };
    api.workbench.mockResolvedValueOnce({ success: true, data: wb });
    const first = renderWorkbench();
    await screen.findByTestId("workbench-matrix");
    expect(screen.queryByRole("button", { name: /Preview PDF/ })).toBeNull();
    first.unmount();

    api.workbench.mockResolvedValue({ success: true, data: workbench(rows()) });
    api.history.mockResolvedValue({ success: true, data: { report_card_id: 102, status: "published", version: 1, returned_reason: null, publish_at: null, transitions: [], versions: [] } });
    api.diff.mockResolvedValue({ success: true, data: { frozen: false, changes: [] } });
    renderWorkbench();
    fireEvent.click(await screen.findByRole("button", { name: "History of Omar Sample" }));
    const held = await screen.findByTestId("drawer-print-held");
    expect(within(held).getByRole("button", { name: /Download PDF/ })).toBeDisabled();
    expect(held).toHaveTextContent("Printing on hold");
  });

  it("keeps the PDF of a card on print hold for an admin", async () => {
    const wb = workbench(rows());
    wb.can = { ...wb.can, full_access: true };
    api.workbench.mockResolvedValue({ success: true, data: wb });
    api.history.mockResolvedValue({ success: true, data: { report_card_id: 102, status: "published", version: 1, returned_reason: null, publish_at: null, transitions: [], versions: [] } });
    api.diff.mockResolvedValue({ success: true, data: { frozen: false, changes: [] } });
    renderWorkbench();
    fireEvent.click(await screen.findByRole("button", { name: "History of Omar Sample" }));
    expect(await screen.findByRole("button", { name: /Download PDF/ })).toBeEnabled();
    expect(screen.queryByTestId("drawer-print-held")).toBeNull();
  });
});

describe("workbench control helpers", () => {
  it("words the selection, the skipped cards and the refusal codes", () => {
    expect(selectionSummary(3, 1)).toBe("3 selected, 1 left out will be skipped");
    expect(selectionSummary(2, 0)).toBe("2 selected");
    expect(skippedPdfMessage({ print_held: 2, incomplete: 1, not_released: 0 })).toBe("2 cards on print hold and 1 incomplete card were not included");
    expect(skippedPdfMessage({ print_held: 1, incomplete: 0, not_released: 0 })).toBe("1 card on print hold was not included");
    expect(skippedPdfMessage({ print_held: 0, incomplete: 0, not_released: 0 })).toBeNull();
    expect(resultWords({ code: "LEFT_OUT" }).label).toBe("Left out");
    expect(resultWords({ code: "MISSING_MARKS" }).label).toBe("Marks missing");
    expect(resultWords({ code: "FORBIDDEN", message: "No" })).toEqual({ label: null, detail: "No" });
  });
});
