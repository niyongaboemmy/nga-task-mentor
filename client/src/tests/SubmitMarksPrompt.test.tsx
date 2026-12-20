import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SubmitMarksPrompt from "../components/ReportCard/submit/SubmitMarksPrompt";
import { popupKey, promptState, summaryLine } from "../components/ReportCard/submit/model";
import type { MySubmissionRow, MySubmissions } from "../services/reportCardWorkflowApi";

const mineMock = vi.fn();
const submitMock = vi.fn();
const toastOk = vi.fn();
const toastErr = vi.fn();

vi.mock("../services/reportCardWorkflowApi", () => ({
  ReportCardWorkflowApi: { mySubmissions: () => mineMock(), submitMyMarks: (b: unknown) => submitMock(b) },
}));
vi.mock("react-toastify", () => ({ toast: { success: (m: string) => toastOk(m), error: (m: string) => toastErr(m) } }));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: 7 } }) }));

// An in-memory localStorage (the test runner's one isn't usable here).
const store = new Map<string, string>();
Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
});

const row = (subject_id: number, name: string, status: MySubmissionRow["status"], over: Partial<MySubmissionRow> = {}): MySubmissionRow => ({
  class_group_id: 11,
  class_name: "Year 1 A",
  subject_id,
  subject_name: name,
  subject_code: `S${subject_id}`,
  students: 17,
  missing: status === "missing" ? 2 : 0,
  status,
  note: null,
  submitted_at: status === "submitted" ? "2031-02-03T09:00:00.000Z" : null,
  returned_reason: null,
  url: "/report-cards/11?term=Term+2&year=2030-2031&lens=mine",
  ...over,
});
const body = (rows: MySubmissionRow[]): MySubmissions => ({
  term: "Term 2",
  academic_year: "2030-2031",
  rows,
  totals: {
    all: rows.length,
    ready: rows.filter((r) => r.status === "ready").length,
    submitted: rows.filter((r) => r.status === "submitted").length,
    missing: rows.filter((r) => r.status === "missing").length,
    not_ready: rows.filter((r) => r.status === "not_ready").length,
  },
});
const open = () =>
  render(
    <MemoryRouter>
      <SubmitMarksPrompt />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe("submit marks prompt (teacher dashboard)", () => {
  it("knows when to show: ready, all submitted, or nothing to say", () => {
    expect(promptState(null)).toBe("hidden");
    expect(promptState(body([]))).toBe("hidden");
    expect(promptState(body([row(1, "Web", "missing")]))).toBe("hidden");
    expect(promptState(body([row(1, "Web", "ready"), row(2, "JS", "missing")]))).toBe("ready");
    expect(promptState(body([row(1, "Web", "submitted")]))).toBe("done");
    expect(promptState(body([row(1, "Web", "submitted"), row(2, "JS", "not_ready")]))).toBe("hidden");
    expect(summaryLine(body([row(1, "Web", "ready"), row(2, "JS", "missing"), row(3, "PHP", "submitted")]))).toBe("1 ready · 1 submitted · 1 with marks missing");
  });

  it("pops up once a day when marks are complete, and submits the ticked subjects in one press", async () => {
    const before = body([row(1, "Web user interface", "ready"), row(2, "JavaScript", "ready"), row(3, "Web3", "missing")]);
    mineMock.mockResolvedValue(before);
    submitMock.mockResolvedValue({ success: true, message: "Marks submitted for 1 subject.", data: body([row(1, "Web user interface", "submitted"), row(2, "JavaScript", "ready"), row(3, "Web3", "missing")]) });
    const first = open();
    expect(await screen.findByTestId("submit-marks-banner")).toHaveTextContent("Marks complete in 2 subjects. Submit them.");
    const dialog = await screen.findByTestId("submit-marks-dialog");
    expect(window.localStorage.getItem(popupKey(7, before))).toBe("1");
    expect(within(dialog).getByText("2 missing")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: /Fix/ })).toHaveAttribute("href", before.rows[2].url);
    // Leave JavaScript for later.
    fireEvent.click(within(dialog).getByLabelText("Submit JavaScript, Year 1 A"));
    fireEvent.click(screen.getByTestId("submit-marks-confirm"));
    await waitFor(() => expect(submitMock).toHaveBeenCalledWith({ term: "Term 2", academic_year: "2030-2031", items: [{ class_group_id: 11, subject_id: 1 }] }));
    expect(await within(dialog).findByText("1 subject submitted")).toBeInTheDocument();
    expect(toastOk).toHaveBeenCalledWith("Marks submitted for 1 subject.");
    first.unmount();

    // The same day: the banner stays, the dialog doesn't open by itself again.
    open();
    await screen.findByTestId("submit-marks-banner");
    expect(screen.queryByTestId("submit-marks-dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("submit-marks-open"));
    expect(await screen.findByTestId("submit-marks-dialog")).toBeInTheDocument();
  });

  it("says why when the server refuses, and shows what the server now says", async () => {
    mineMock.mockResolvedValue(body([row(1, "Web user interface", "ready")]));
    submitMock.mockRejectedValue({ response: { data: { code: "NOTHING_READY", message: "Nothing could be submitted: no subject has every mark in.", data: body([row(1, "Web user interface", "missing")]) } } });
    open();
    await screen.findByTestId("submit-marks-dialog");
    fireEvent.click(screen.getByTestId("submit-marks-confirm"));
    await waitFor(() => expect(toastErr).toHaveBeenCalledWith("Nothing could be submitted: no subject has every mark in."));
    expect(await screen.findByText("2 missing")).toBeInTheDocument();
    expect(screen.queryByTestId("submit-marks-confirm")).toBeNull();
  });

  it("stays quiet with marks missing or when it can't load, and confirms once everything is submitted", async () => {
    mineMock.mockResolvedValue(body([row(1, "Web", "missing")]));
    const a = open();
    await waitFor(() => expect(mineMock).toHaveBeenCalled());
    expect(a.container).toBeEmptyDOMElement();
    a.unmount();

    mineMock.mockRejectedValue(new Error("down"));
    const b = open();
    await waitFor(() => expect(mineMock).toHaveBeenCalledTimes(2));
    expect(b.container).toBeEmptyDOMElement();
    b.unmount();

    mineMock.mockResolvedValue(body([row(1, "Web", "submitted"), row(2, "JS", "submitted")]));
    open();
    expect(await screen.findByTestId("submit-marks-done")).toHaveTextContent("Marks submitted for all 2 subjects · Term 2");
    expect(screen.queryByTestId("submit-marks-dialog")).toBeNull();
  });
});
