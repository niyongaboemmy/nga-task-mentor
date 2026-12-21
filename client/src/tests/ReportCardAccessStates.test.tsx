import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReportCardAccess, ReportCardData, ReportCardDocument } from "../services/reportCardApi";

/**
 * What students and staff see once release rules and holds exist: one friendly
 * notice per refusal code, no download where it is closed, a refused PDF shown
 * as a message (never saved as a file), and "Not ranked" for an incomplete card.
 */

vi.mock("qrcode.react", () => ({ QRCodeSVG: () => <svg data-testid="qr" /> }));
vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 48, first_name: "Amina", last_name: "Testa", currentAcademicYear: { name: "2026 - 2027" }, currentAcademicTerm: { name: "Term 1" } },
  }),
}));
vi.mock("../hooks/useReportCardStructure", () => ({ useReportCardStructure: () => ({ categories: ["CW", "HW", "MD", "EOT"] }) }));
// The issued-card renderer is not under test here.
vi.mock("../components/ReportCard/ReportCardDocumentView", () => ({ ReportCardDocumentView: () => <div data-testid="card-document" /> }));

const getCard = vi.fn();
const getPreview = vi.fn();
const generatePdf = vi.fn();
const generateAnnualPdf = vi.fn();
const getAnnual = vi.fn();
vi.mock("../services/reportCardApi", async (orig) => {
  const actual = await orig<typeof import("../services/reportCardApi")>();
  return {
    ...actual,
    ReportCardApiService: {
      ...actual.ReportCardApiService,
      getStudentReportCard: (...a: unknown[]) => getCard(...a),
      getReportCardPreview: (...a: unknown[]) => getPreview(...a),
      generatePdf: (...a: unknown[]) => generatePdf(...a),
      generateAnnualPdf: (...a: unknown[]) => generateAnnualPdf(...a),
      getAnnualReportCard: (...a: unknown[]) => getAnnual(...a),
    },
  };
});

import { toast } from "react-toastify";
import AccessNotice from "../components/ReportCard/controls/AccessNotice";
import ReportCardPanel from "../components/Dashboard/student/ReportCardPanel";
import ReportCardPreview from "../components/ReportCard/ReportCardPreview";
import AnnualReportCardPreview from "../components/ReportCard/AnnualReportCardPreview";
import StudentReportCardDashboard from "../components/ReportCard/StudentReportCardDashboard";

const HOLD_REASON = "Unpaid school fees";

const card = (extra: Partial<ReportCardData> = {}): ReportCardData => ({
  report_card: {
    id: 7, uuid: "abcdef12-0000", student_id: 48, term: "Term 1", academic_year: "2026 - 2027", status: "published", version: 1,
    published_at: "2026-12-01T08:00:00Z", class_teacher_comment: null, attendance: { present: 1, absent: 0, late: 0, total_days: 1 },
  },
  grades: [{ subject_id: 1, total_score: 71, categories: { CW: { scaled_score: 11, weight: 15, avg_percentage: 73, assessments: [] } } }],
  attributes: [],
  subject_names: { 1: "Mathematics" },
  raw_assessments: [],
  ...extra,
});

const access = (over: Partial<ReportCardAccess> = {}): ReportCardAccess => ({
  audience: "student", can_download: true, download_code: null, download_message: null, ...over,
});

/** A document reduced to what these screens read from it. */
const docWith = (completeness: ReportCardDocument["completeness"]) => ({ completeness }) as unknown as ReportCardDocument;

/** The server's refusal of a card (JSON body). */
const refusal = (status: number, code: string, message: string) => ({
  response: { status, data: { success: false, code, message, hold_reason: HOLD_REASON, reason: HOLD_REASON } },
});

/** The server's refusal of a PDF: the JSON arrives as a blob because the call asked for one. */
const blobRefusal = (code: string, message: string) => ({
  response: { status: 403, data: new Blob([JSON.stringify({ success: false, code, message })], { type: "application/json" }) },
});

const pdf = () => new Blob(["%PDF-1.4"], { type: "application/pdf" });

let createUrl: ReturnType<typeof vi.fn>;
let anchorClick: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  [getCard, getPreview, generatePdf, generateAnnualPdf, getAnnual].forEach((f) => f.mockReset());
  getPreview.mockRejectedValue(new Error("no preview"));
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  createUrl = vi.fn(() => "blob:test");
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createUrl });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  anchorClick.mockRestore();
});

const nothingSaved = () => {
  expect(createUrl).not.toHaveBeenCalled();
  expect(anchorClick).not.toHaveBeenCalled();
};

describe("AccessNotice", () => {
  it("says each refusal in the student's words", () => {
    const cases: Array<[Parameters<typeof AccessNotice>[0]["code"], RegExp]> = [
      ["NOT_PUBLISHED", /Your report card is not ready yet.*Your school will publish it when marks are final\./],
      ["AUDIENCE_OFF", /Not released yet.*Your report card is ready, but your school has not opened it to students yet\./],
      ["VIEW_HELD", /Access restricted.*outstanding fees\. Kindly clear the balance to access your results\./],
      ["DOWNLOAD_OFF", /You can read your card here\. Downloading is not available\./],
      ["DOWNLOAD_HELD", /You can read your card here\. Downloading is not available\./],
      ["PRINT_HELD", /Printing is on hold for this card/],
    ];
    for (const [code, words] of cases) {
      const { unmount } = render(<AccessNotice code={code} audience="student" />);
      expect(screen.getByTestId(`access-notice-${code}`)).toHaveTextContent(words);
      // A student is never sent to the settings.
      expect(screen.queryByTestId("access-notice-settings")).toBeNull();
      unmount();
    }
  });

  it("does not speak to a parent or a teacher as if they were the student", () => {
    const { unmount } = render(<AccessNotice code="AUDIENCE_OFF" audience="parent" />);
    expect(screen.getByTestId("access-notice-AUDIENCE_OFF")).toHaveTextContent("The report card is ready, but the school has not opened it to parents yet.");
    unmount();
    const held = render(<AccessNotice code="VIEW_HELD" audience="parent" />);
    expect(screen.getByTestId("access-notice-VIEW_HELD")).toHaveTextContent(/Kindly clear the balance to access your child's results\./);
    held.unmount();
    render(<AccessNotice code="AUDIENCE_OFF" audience="teacher" />);
    expect(screen.getByTestId("access-notice-AUDIENCE_OFF")).toHaveTextContent(/has not opened published cards to teachers yet/);
    expect(screen.getByTestId("access-notice-AUDIENCE_OFF")).not.toHaveTextContent(/your/i);
  });

  it("links the staff who manage cards to Report card settings on a print hold", () => {
    render(
      <MemoryRouter>
        <AccessNotice code="PRINT_HELD" audience="manager" variant="inline" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Report card settings" })).toHaveAttribute("href", "/report-cards/settings");
  });
});

describe("student dashboard panel", () => {
  it("shows a skeleton while the card is checked", () => {
    getCard.mockReturnValue(new Promise(() => {}));
    render(<ReportCardPanel />);
    expect(screen.getByTestId("report-card-panel-skeleton")).toBeInTheDocument();
  });

  it.each([
    [404, "NOT_PUBLISHED", "Your report card is not ready yet"],
    [403, "AUDIENCE_OFF", "Your report card is ready, but your school has not opened it to students yet."],
    [403, "VIEW_HELD", "School requirements not yet met due to outstanding fees. Kindly clear the balance to access your results."],
  ])("shows the notice for %s %s and never the hold reason", async (status, code, words) => {
    getCard.mockRejectedValue(refusal(status, code, `Internal: ${HOLD_REASON}`));
    render(<ReportCardPanel />);
    expect(await screen.findByTestId(`access-notice-${code}`)).toHaveTextContent(words);
    expect(screen.queryByText(new RegExp(HOLD_REASON, "i"))).toBeNull();
    expect(screen.queryByRole("button", { name: "View" })).toBeNull();
    expect(screen.queryByTestId("report-card-download")).toBeNull();
  });

  it("offers a retry, not a 'not ready' state, when the check itself fails", async () => {
    getCard.mockRejectedValueOnce({ response: { status: 500, data: { message: "boom" } } });
    getCard.mockResolvedValueOnce({ success: true, data: card() });
    render(<ReportCardPanel />);
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(await screen.findByTestId("report-card-download")).toBeInTheDocument();
  });

  it("hides Download when the server says the reader cannot download", async () => {
    getCard.mockResolvedValue({ success: true, data: card({ access: access({ can_download: false, download_code: "DOWNLOAD_OFF", download_message: "x" }) }) });
    render(<ReportCardPanel />);
    expect(await screen.findByRole("button", { name: "View" })).toBeInTheDocument();
    expect(screen.queryByTestId("report-card-download")).toBeNull();
    expect(screen.getByTestId("access-notice-DOWNLOAD_OFF")).toHaveTextContent("You can read your card here. Downloading is not available.");
  });

  it("shows Download when an older server sends no access block", async () => {
    getCard.mockResolvedValue({ success: true, data: card() });
    generatePdf.mockResolvedValue(pdf());
    render(<ReportCardPanel />);
    fireEvent.click(await screen.findByTestId("report-card-download"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Report card downloaded."));
    expect(anchorClick).toHaveBeenCalledTimes(1);
  });

  it("toasts the server's message from a refused PDF and saves no file", async () => {
    getCard.mockResolvedValue({ success: true, data: card({ access: access() }) });
    generatePdf.mockRejectedValue(blobRefusal("DOWNLOAD_HELD", "Downloading this report card is on hold. Ask the school office."));
    render(<ReportCardPanel />);
    fireEvent.click(await screen.findByTestId("report-card-download"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Downloading this report card is on hold. Ask the school office."));
    nothingSaved();
    // The button gives way to the note, so it is not offered again.
    await waitFor(() => expect(screen.queryByTestId("report-card-download")).toBeNull());
    expect(screen.getByTestId("access-notice-DOWNLOAD_HELD")).toBeInTheDocument();
  });

  it("never saves a JSON answer as a .pdf, even when the call 'succeeds'", async () => {
    getCard.mockResolvedValue({ success: true, data: card() });
    generatePdf.mockResolvedValue(new Blob([JSON.stringify({ success: false, code: "PRINT_HELD", message: "Printing this report card is on hold. Ask the school office." })], { type: "application/json" }));
    render(<ReportCardPanel />);
    fireEvent.click(await screen.findByTestId("report-card-download"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Printing this report card is on hold. Ask the school office."));
    nothingSaved();
  });

  it("says 'Not ranked' when a missing mark keeps the student out of the ranking", async () => {
    getCard.mockResolvedValue({
      success: true,
      data: card({ access: access(), document: docWith({ complete_marks_only: true, missing_marks: 1, counted: false }) }),
    });
    render(<ReportCardPanel />);
    expect(await screen.findByTestId("not-ranked")).toHaveTextContent("Not ranked: a mark is missing");
  });
});

describe("report card preview", () => {
  const open = (props: Partial<Parameters<typeof ReportCardPreview>[0]> = {}) =>
    render(
      <MemoryRouter>
        <ReportCardPreview studentId={48} studentName="Amina Testa" term="Term 1" academicYear="2026 - 2027" onClose={() => {}} {...props} />
      </MemoryRouter>,
    );

  it("disables Print and Download on a print-held card for staff, with the reason and the way to settings", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    getCard.mockResolvedValue({
      success: true,
      data: card({ access: access({ audience: "manager", can_download: false, download_code: "PRINT_HELD", download_message: "Printing this report card is on hold. Ask the school office." }) }),
    });
    open();
    await waitFor(() => expect(screen.getByTestId("preview-print")).toHaveAttribute("aria-disabled", "true"));
    const printBtn = screen.getByTestId("preview-print");
    // The reason is one hover or focus away.
    fireEvent.focus(printBtn);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Printing is on hold for this card");
    expect(screen.getByTestId("preview-download")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("access-notice-PRINT_HELD")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Report card settings" })).toHaveAttribute("href", "/report-cards/settings");

    fireEvent.click(printBtn);
    fireEvent.click(screen.getByTestId("preview-download"));
    expect(print).not.toHaveBeenCalled();
    expect(generatePdf).not.toHaveBeenCalled();
    print.mockRestore();
  });

  it("keeps Print and Download open when access is absent (older server)", async () => {
    getCard.mockResolvedValue({ success: true, data: card() });
    open();
    await waitFor(() => expect(screen.getByTestId("preview-print")).toHaveAttribute("aria-disabled", "false"));
    expect(screen.getByTestId("preview-download")).toHaveAttribute("aria-disabled", "false");
    expect(screen.queryByTestId("not-ranked")).toBeNull();
  });

  it("shows the server's message when the PDF is refused anyway, and saves nothing", async () => {
    getCard.mockResolvedValue({ success: true, data: card({ access: access({ audience: "teacher" }) }) });
    generatePdf.mockRejectedValue(blobRefusal("PRINT_HELD", "Printing this report card is on hold. Ask the school office."));
    open();
    await waitFor(() => expect(screen.getByTestId("preview-download")).toHaveAttribute("aria-disabled", "false"));
    fireEvent.click(screen.getByTestId("preview-download"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Printing this report card is on hold. Ask the school office."));
    nothingSaved();
    await waitFor(() => expect(screen.getByTestId("preview-print")).toHaveAttribute("aria-disabled", "true"));
  });

  it("shows the notice, not a broken card, when the card is closed to the reader", async () => {
    getCard.mockRejectedValue(refusal(403, "VIEW_HELD", `Held: ${HOLD_REASON}`));
    open({ audience: "student" });
    expect(await screen.findByTestId("access-notice-VIEW_HELD")).toHaveTextContent("Access restricted");
    expect(screen.queryByText(new RegExp(HOLD_REASON, "i"))).toBeNull();
    expect(screen.queryByRole("button", { name: /Retry/ })).toBeNull();
  });

  it("tells a teacher the published card is not open to teachers", async () => {
    getCard.mockRejectedValue(refusal(403, "AUDIENCE_OFF", "The school has not opened published report cards to teachers for this class."));
    open({ audience: "teacher" });
    expect(await screen.findByTestId("access-notice-AUDIENCE_OFF")).toHaveTextContent(/has not opened published cards to teachers yet/);
  });

  it("says 'Not ranked' when the card is not counted", async () => {
    getCard.mockResolvedValue({
      success: true,
      data: card({ access: access({ audience: "manager" }), document: docWith({ complete_marks_only: true, missing_marks: 2, counted: false }) }),
    });
    open();
    expect(await screen.findByTestId("not-ranked")).toHaveTextContent("Not ranked: a mark is missing");
  });
});

describe("annual summary", () => {
  it("toasts the server's message when the annual PDF is refused, and saves nothing", async () => {
    getAnnual.mockResolvedValue({
      success: true,
      data: {
        student_id: 48, academic_year: "2026 - 2027", subject_names: { 1: "Mathematics" }, missing_terms: [],
        annual_grades: [{ subject_id: 1, annual_score: 70, contributing_terms: [{ term: "Term 1", total_score: 70 }] }],
        per_term: [{ term: "Term 1", status: "published", attendance: { present: 1, absent: 0, late: 0 }, attributes: [], grades: [] }],
      },
    });
    generateAnnualPdf.mockRejectedValue(blobRefusal("DOWNLOAD_OFF", "Downloading is not available for this class. You can read the card on screen."));
    render(<AnnualReportCardPreview isOpen onClose={() => {}} studentId={48} studentName="Amina Testa" academicYear="2026 - 2027" audience="student" />);
    fireEvent.click(await screen.findByTestId("annual-download"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Downloading is not available for this class. You can read the card on screen."));
    nothingSaved();
    expect(await screen.findByTestId("access-notice-DOWNLOAD_OFF")).toHaveTextContent("You can read your card here. Downloading is not available.");
    expect(screen.getByTestId("annual-download")).toHaveAttribute("aria-disabled", "true");
  });
});

describe("staff view of one student's card", () => {
  it("explains a published card closed to teachers instead of a generic error", async () => {
    getCard.mockRejectedValue(refusal(403, "AUDIENCE_OFF", "The school has not opened published report cards to teachers for this class."));
    render(<StudentReportCardDashboard studentId={48} studentName="Amina Testa" />);
    expect(await screen.findByTestId("access-notice-AUDIENCE_OFF")).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says 'Not ranked' and flags a print hold on the summary", async () => {
    getCard.mockResolvedValue({
      success: true,
      data: card({
        access: access({ audience: "manager", can_download: false, download_code: "PRINT_HELD", download_message: "x" }),
        document: docWith({ complete_marks_only: true, missing_marks: 1, counted: false }),
      }),
    });
    render(<StudentReportCardDashboard studentId={48} studentName="Amina Testa" />);
    expect(await screen.findByTestId("not-ranked")).toHaveTextContent("Not ranked: a mark is missing");
    expect(screen.getByTestId("output-blocked")).toHaveTextContent("Printing on hold");
  });
});
