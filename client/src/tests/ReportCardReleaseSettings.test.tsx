import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ReportCardSettingsPage from "../pages/ReportCardSettingsPage";
import { ReportCardWorkflowApi } from "../services/reportCardWorkflowApi";
import { ReportCardControlsApi, type AccessStudent, type ClassAccess, type ControlEvent, type ReleaseOverview } from "../services/reportCardControlsApi";
import { CourseApiService } from "../services/courseApi";
import { CardLogoApi } from "../services/cardLogoApi";
import { toastWithUndo } from "../components/ui/UndoToast";
import { toast } from "react-toastify";
import { pickOption } from "./helpers/select";

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("../components/ui/UndoToast", () => ({ toastWithUndo: vi.fn() }));
vi.mock("../services/reportCardWorkflowApi", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../services/reportCardWorkflowApi")>();
  return { ...orig, ReportCardWorkflowApi: { scheme: vi.fn(), saveScheme: vi.fn(), saveBands: vi.fn() } };
});
vi.mock("../services/reportCardControlsApi", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../services/reportCardControlsApi")>();
  return { ...orig, ReportCardControlsApi: { overview: vi.fn(), saveRelease: vi.fn(), classAccess: vi.fn(), setHolds: vi.fn(), setStudentsOnCard: vi.fn(), events: vi.fn(), subjectTerms: vi.fn(async () => ({ academic_year: "2030-2031", builder: "normal", terms: [{ term: "Term 1", off: 0, frozen_cards: 0 }], subjects: [] })), saveSubjectTerms: vi.fn(), subjectWeights: vi.fn(async () => ({ builder: "normal", class_group_id: null, class_name: null, default_weight: 1, limits: { min: 0.01, max: 1000, step: 0.5 }, subjects: [] })), saveSubjectWeight: vi.fn(), saveModuleWeight: vi.fn() } };
});
vi.mock("../services/courseApi", () => ({ CourseApiService: { getCourses: vi.fn() } }));
vi.mock("../services/cardLogoApi", () => ({ CardLogoApi: { get: vi.fn(), save: vi.fn(), saveToSchool: vi.fn() } }));
vi.mock("../components/imageStudio", () => ({ default: () => null }));
vi.mock("../hooks/useTermYearSelector", () => ({
  useTermYearSelector: () => ({
    years: [{ academic_year_id: 1, name: "2030-2031" }],
    terms: [{ academic_term_id: 1, name: "Term 1" }],
    loading: false,
    academicYear: "2030-2031",
    term: "Term 1",
    setAcademicYear: vi.fn(),
    setTerm: vi.fn(),
  }),
}));

const PERIOD = { term: "Term 1", academic_year: "2030-2031" };
const SCHOOL = { complete_marks_only: false, audience_student: true, audience_parent: true, audience_teacher: true, student_download: true };
const NONE = { complete_marks_only: null, audience_student: null, audience_parent: null, audience_teacher: null, student_download: null };
const FROM_SCHOOL = { complete_marks_only: "school", audience_student: "school", audience_parent: "school", audience_teacher: "school", student_download: "school" } as const;
const ALL = { complete_marks_only: true, audience_student: true, audience_parent: true, audience_teacher: true, student_download: true };
const counts = (published: number, print_held = 0) => ({ students: 3, cards: 3, published, approved: 0, view_held: 0, download_held: 0, print_held, left_out: 0 });

/** Grade 10 turns parents off; Alpha (published) follows it; Beta (nothing published) has its own completeness rule. */
const overview = (): ReleaseOverview => ({
  ...PERIOD,
  fields: ["complete_marks_only", "audience_student", "audience_parent", "audience_teacher", "student_download"],
  school: { ...SCHOOL },
  grades: [
    {
      grade_id: 10,
      name: "Grade Ten",
      own: { ...NONE, audience_parent: false },
      effective: { ...SCHOOL, audience_parent: false },
      sources: { ...FROM_SCHOOL, audience_parent: "grade" },
      class_group_ids: [1, 2],
      published: 3,
    },
  ],
  classes: [
    {
      class_group_id: 1,
      name: "Alpha",
      grade_id: 10,
      grade_name: "Grade Ten",
      program_name: null,
      own: { ...NONE },
      effective: { ...SCHOOL, audience_parent: false },
      sources: { ...FROM_SCHOOL, audience_parent: "grade" },
      counts: counts(3, 2),
    },
    {
      class_group_id: 2,
      name: "Beta",
      grade_id: 10,
      grade_name: "Grade Ten",
      program_name: null,
      own: { ...NONE, complete_marks_only: true },
      effective: { ...SCHOOL, audience_parent: false, complete_marks_only: true },
      sources: { ...FROM_SCHOOL, audience_parent: "grade", complete_marks_only: "class_group" },
      counts: counts(0),
    },
  ],
  can: { ...ALL },
  can_hold: true,
});

const holds = (over: Partial<NonNullable<AccessStudent["card"]>["holds"]> = {}) => ({ view: false, download: false, print: false, approval: false, reason: null, approval_reason: null, ...over });
const access = (): ClassAccess => ({
  class_group: { id: 1, name: "Alpha", grade_id: 10, grade_name: "Grade Ten" },
  ...PERIOD,
  can_hold: true,
  students: [
    { student_id: 101, name: "Avo Lindqvist", registration_number: "R-101", card: { id: 501, status: "published", version: 1, published_at: null, holds: holds() } },
    { student_id: 102, name: "Bexley Okoro", registration_number: "R-102", card: { id: 502, status: "published", version: 1, published_at: null, holds: holds({ view: true, reason: "Fees to clear" }) } },
    { student_id: 103, name: "Cirro Vantongeren", registration_number: "R-103", card: null },
  ],
});

const EVENTS: ControlEvent[] = [
  { id: 3, scope: "card", scope_id: null, class_group_id: 1, report_card_id: 502, student_id: 102, student_name: "Bexley Okoro", field: "print_hold", old_value: "off", new_value: "on", reason: "Fees to clear", actor_name: "Dara Mbeki", at: new Date().toISOString() },
  { id: 2, scope: "class_group", scope_id: 1, class_group_id: 1, report_card_id: null, student_id: null, student_name: null, field: "audience_student", old_value: "inherited", new_value: "off", reason: null, actor_name: "Dara Mbeki", at: "2020-01-05T10:00:00.000Z" },
  { id: 1, scope: "grade", scope_id: 10, class_group_id: null, report_card_id: null, student_id: null, student_name: null, field: "audience_parent", old_value: "off", new_value: "inherited", reason: null, actor_name: null, at: "2020-01-04T10:00:00.000Z" },
];

const renderPage = (url = "/report-cards/settings") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <ReportCardSettingsPage />
    </MemoryRouter>,
  );

const sw = (field: string) => screen.getByTestId(`release-switch-${field}`);
const ready = async () => {
  await screen.findByTestId("release-switch-audience_student");
};
const pickScope = (scope: "grade" | "class_group", name: string) => {
  fireEvent.click(screen.getByTestId(`scope-${scope}`));
  pickOption(within(screen.getByTestId("scope-bar")).getByLabelText(scope === "grade" ? "Grade" : "Class"), name);
};

describe("report card settings: release, access and history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(CardLogoApi.get).mockResolvedValue({ source: "none", url: null, logo_height: 64, logo_max_width: 200, etag: "e", can_edit: false, school: { name: "Sample School", logo_url: null, has_documents_logo: false, can_edit: false } });
    vi.mocked(ReportCardWorkflowApi.scheme).mockResolvedValue({
      success: true,
      data: {
        scheme: { category_weights: { CW: 15, HW: 10, MD: 25, EOT: 50 }, pass_mark: 50, attributes: ["Punctuality"], subject_groups: [], show_position: true, show_class_average: true, show_subject_teacher: false, head_title: "", require_distinct_approver: false },
        bands: [{ min: 0, letter: "A", remark: "" }],
      },
    });
    vi.mocked(CourseApiService.getCourses).mockResolvedValue({ success: true, count: 0, data: [] });
    vi.mocked(ReportCardControlsApi.overview).mockImplementation(async () => overview());
    vi.mocked(ReportCardControlsApi.saveRelease).mockResolvedValue({ scope: "school", effective: SCHOOL });
    vi.mocked(ReportCardControlsApi.classAccess).mockImplementation(async () => access());
    vi.mocked(ReportCardControlsApi.events).mockResolvedValue(EVENTS);
    // Answers with the changed flags only; the grid merges them into the card's holds.
    vi.mocked(ReportCardControlsApi.setHolds).mockImplementation(async (body) => ({
      success: true,
      message: "updated",
      data: { ok: body.card_ids.length, failed: 0, changed: body.card_ids.length, results: body.card_ids.map((id) => ({ report_card_id: id, student_id: id - 400, ok: true, holds: { ...body.holds, reason: body.reason ?? null } as ReturnType<typeof holds> })) },
    }));
  });

  it("shows the school default first, with the live counts and the holds badge", async () => {
    renderPage();
    await ready();
    expect(ReportCardControlsApi.overview).toHaveBeenCalledWith(PERIOD);
    expect(sw("audience_parent")).toHaveAttribute("aria-checked", "true");
    expect(sw("complete_marks_only")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByTestId("release-source-audience_parent")).not.toBeInTheDocument();
    expect(screen.getByTestId("complete-count")).toHaveTextContent("1 of 2 classes count only students with all marks.");
    expect(screen.getByTestId("override-count")).toHaveTextContent("1 grade or class has their own setting.");
    expect(await screen.findByTestId("nav-count-access")).toHaveTextContent("2");
    // The explanation sits behind the "?" beside the title, not in a paragraph.
    expect(screen.getByRole("button", { name: "About Release and audiences", hidden: true })).toBeInTheDocument();
  });

  it("shows where each value comes from when the level changes", async () => {
    renderPage();
    await ready();
    pickScope("grade", "Grade Ten");
    expect(screen.getByTestId("release-source-audience_parent")).toHaveTextContent("Own setting");
    expect(screen.getByTestId("release-source-audience_student")).toHaveTextContent("From the school");
    expect(sw("audience_parent")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("release-reset-audience_parent")).toBeInTheDocument();
    expect(screen.queryByTestId("release-reset-audience_student")).not.toBeInTheDocument();

    pickScope("class_group", "Alpha");
    expect(screen.getByTestId("release-source-audience_parent")).toHaveTextContent("From the grade");
    expect(screen.getByTestId("release-source-complete_marks_only")).toHaveTextContent("From the school");
    expect(sw("audience_parent")).toHaveAttribute("aria-checked", "false");
  });

  it("saves a class switch at once: busy, then a toast with Undo that sends the old value back", async () => {
    let done: () => void = () => {};
    vi.mocked(ReportCardControlsApi.saveRelease).mockImplementationOnce(() => new Promise((r) => (done = () => r({ scope: "class_group", effective: SCHOOL }))));
    renderPage();
    await ready();
    pickScope("class_group", "Alpha");
    fireEvent.click(sw("audience_student"));
    expect(ReportCardControlsApi.saveRelease).toHaveBeenCalledWith({ scope: "class_group", scope_id: 1, ...PERIOD, settings: { audience_student: false } });
    // Shown at once, and the switch waits for the answer.
    expect(sw("audience_student")).toHaveAttribute("aria-checked", "false");
    expect(sw("audience_student")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("release-source-audience_student")).toHaveTextContent("Own setting");
    done();
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith('"Students can see their card" turned off for Alpha.', expect.any(Function)));
    expect(sw("audience_student")).not.toHaveAttribute("aria-busy");
    await waitFor(() => expect(ReportCardControlsApi.events).toHaveBeenCalledTimes(2)); // the history is fetched again

    // Undo: the class had no own value before, so it goes back to inherited.
    vi.mocked(toastWithUndo).mock.calls[0][1]();
    await waitFor(() => expect(ReportCardControlsApi.saveRelease).toHaveBeenLastCalledWith({ scope: "class_group", scope_id: 1, ...PERIOD, settings: { audience_student: null } }));
    await waitFor(() => expect(screen.getByTestId("release-source-audience_student")).toHaveTextContent("From the school"));
    expect(sw("audience_student")).toHaveAttribute("aria-checked", "true");
  });

  it("closes students' access for the whole school this term, and every class without its own value follows", async () => {
    vi.mocked(ReportCardControlsApi.saveRelease).mockResolvedValue({ scope: "term", effective: SCHOOL });
    renderPage();
    await ready();
    fireEvent.click(screen.getByTestId("scope-term"));
    expect(screen.getByTestId("release-source-audience_student")).toHaveTextContent("From the school default");
    expect(screen.getByTestId("period-note")).toHaveTextContent(`Applies to ${PERIOD.term} of ${PERIOD.academic_year} only.`);
    // No published card is needed: the school decides for the term in advance.
    expect(sw("audience_student")).not.toBeDisabled();
    fireEvent.click(sw("audience_student"));
    expect(ReportCardControlsApi.saveRelease).toHaveBeenCalledWith({ scope: "term", ...PERIOD, settings: { audience_student: false } });
    expect(sw("audience_student")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("release-source-audience_student")).toHaveTextContent("Own setting");
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith(`"Students can see their card" turned off for the whole school in ${PERIOD.term}.`, expect.any(Function)));

    // The year is untouched; the grade follows the term.
    fireEvent.click(screen.getByTestId("scope-year"));
    expect(sw("audience_student")).toHaveAttribute("aria-checked", "true");
    pickScope("grade", "Grade Ten");
    expect(screen.getByTestId("release-source-audience_student")).toHaveTextContent("From this term");
    expect(sw("audience_student")).toHaveAttribute("aria-checked", "false");

    // Reset at the term: it follows the level above again.
    fireEvent.click(screen.getByTestId("scope-term"));
    fireEvent.click(screen.getByTestId("release-reset-audience_student"));
    await waitFor(() => expect(ReportCardControlsApi.saveRelease).toHaveBeenLastCalledWith({ scope: "term", ...PERIOD, settings: { audience_student: null } }));
    expect(sw("audience_student")).toHaveAttribute("aria-checked", "true");
  });

  it("resets an own value by sending null", async () => {
    renderPage();
    await ready();
    pickScope("grade", "Grade Ten");
    fireEvent.click(screen.getByTestId("release-reset-audience_parent"));
    expect(ReportCardControlsApi.saveRelease).toHaveBeenCalledWith({ scope: "grade", scope_id: 10, ...PERIOD, settings: { audience_parent: null } });
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalled());
    expect(screen.getByTestId("release-source-audience_parent")).toHaveTextContent("From the school");
    expect(sw("audience_parent")).toHaveAttribute("aria-checked", "true");
    // The grade's classes follow.
    pickScope("class_group", "Alpha");
    expect(screen.getByTestId("release-source-audience_parent")).toHaveTextContent("From the school");
  });

  it("keeps the audience switches off limits until a card of the class is published; the school default stays open", async () => {
    renderPage();
    await ready();
    for (const f of ["audience_student", "audience_parent", "audience_teacher", "student_download"]) expect(sw(f)).toBeEnabled();
    pickScope("class_group", "Beta");
    for (const f of ["audience_student", "audience_parent", "audience_teacher", "student_download"]) {
      expect(sw(f)).toBeDisabled();
      expect(sw(f)).toHaveAttribute("title", "Available once a report card of this class is published");
    }
    expect(screen.getByTestId("release-waiting")).toBeInTheDocument();
    // The completeness rule does not wait for publishing.
    expect(sw("complete_marks_only")).toBeEnabled();
    expect(sw("complete_marks_only")).toHaveAttribute("aria-checked", "true");
    pickScope("class_group", "Alpha");
    expect(sw("audience_student")).toBeEnabled();
    expect(screen.queryByTestId("release-waiting")).not.toBeInTheDocument();
  });

  it("rolls back and shows the server's message when the change is refused", async () => {
    const { toast } = await import("react-toastify");
    vi.mocked(ReportCardControlsApi.saveRelease).mockRejectedValueOnce({ response: { status: 409, data: { code: "NOTHING_PUBLISHED", message: "No report card of this class is published yet." } } });
    renderPage();
    await ready();
    pickScope("class_group", "Alpha");
    fireEvent.click(sw("audience_teacher"));
    expect(sw("audience_teacher")).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No report card of this class is published yet."));
    expect(sw("audience_teacher")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("release-source-audience_teacher")).toHaveTextContent("From the school");
    expect(toastWithUndo).not.toHaveBeenCalled();
  });

  it("locks a switch the person may not change", async () => {
    vi.mocked(ReportCardControlsApi.overview).mockImplementation(async () => ({ ...overview(), can: { ...ALL, audience_student: false } }));
    renderPage();
    await ready();
    expect(sw("audience_student")).toBeDisabled();
    expect(sw("audience_student")).toHaveAttribute("title", "You don't have permission to change this");
    expect(sw("audience_parent")).toBeEnabled();
  });

  it("preselects the class of ?class= for the switches and the student grid", async () => {
    renderPage("/report-cards/settings?class=1#access");
    await ready();
    expect(screen.getByTestId("scope-class_group")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("release-source-audience_parent")).toHaveTextContent("From the grade");
    await screen.findByTestId("access-row-101");
    expect(ReportCardControlsApi.classAccess).toHaveBeenCalledWith({ class_group_id: 1, ...PERIOD });
  });

  it("asks for a class before showing students", async () => {
    renderPage();
    await ready();
    expect(screen.getByTestId("access-pick")).toBeInTheDocument();
    expect(ReportCardControlsApi.classAccess).not.toHaveBeenCalled();
    pickOption(screen.getByLabelText("Class to manage"), "Alpha");
    await screen.findByTestId("access-row-101");
  });

  it("turning 'Can be printed' off puts the card on print hold (and Undo lifts it)", async () => {
    renderPage("/report-cards/settings?class=1");
    await screen.findByTestId("access-row-101");
    // On = allowed: nothing held for the first student, viewing held for the second.
    expect(screen.getByTestId("access-print-101")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("access-view-102")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("access-reason-102")).toHaveTextContent("Fees to clear");

    fireEvent.change(screen.getByTestId("access-reason"), { target: { value: "Lost book" } });
    fireEvent.click(screen.getByTestId("access-print-101"));
    expect(ReportCardControlsApi.setHolds).toHaveBeenCalledWith({ card_ids: [501], holds: { print: true }, reason: "Lost book" });
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("Avo Lindqvist: printing on hold.", expect.any(Function)));
    expect(screen.getByTestId("access-print-101")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("access-reason-101")).toHaveTextContent("Lost book");

    // Turning "Can view" back on lifts the hold.
    fireEvent.click(screen.getByTestId("access-view-102"));
    expect(ReportCardControlsApi.setHolds).toHaveBeenLastCalledWith({ card_ids: [502], holds: { view: false }, reason: "Lost book" });
    await waitFor(() => expect(screen.getByTestId("access-view-102")).toHaveAttribute("aria-checked", "true"));

    vi.mocked(toastWithUndo).mock.calls[0][1]();
    await waitFor(() => expect(ReportCardControlsApi.setHolds).toHaveBeenLastCalledWith({ card_ids: [501], holds: { print: false }, reason: "Lost book" }));
  });

  it("puts the switch back when the server refuses the hold", async () => {
    const { toast } = await import("react-toastify");
    vi.mocked(ReportCardControlsApi.setHolds).mockResolvedValueOnce({
      success: false,
      message: "0 of 1 report cards updated",
      data: { ok: 0, failed: 1, changed: 0, results: [{ report_card_id: 501, student_id: 101, ok: false, code: "FORBIDDEN", message: "Only people who publish report cards can hold or release a student's card" }] },
    });
    renderPage("/report-cards/settings?class=1");
    fireEvent.click(await screen.findByTestId("access-download-101"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only people who publish report cards can hold or release a student's card"));
    expect(screen.getByTestId("access-download-101")).toHaveAttribute("aria-checked", "true");
  });

  it("holds viewing for every selected student at once, skipping the ones already held", async () => {
    renderPage("/report-cards/settings?class=1");
    await screen.findByTestId("access-row-101");
    expect(screen.queryByTestId("access-bulk")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("access-select-all"));
    expect(within(screen.getByTestId("access-bulk")).getByText("3 selected")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bulk-hold-print"));
    expect(ReportCardControlsApi.setHolds).toHaveBeenCalledWith({ card_ids: [501, 502], holds: { print: true } });
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("2 students: printing on hold.", expect.any(Function)));
    expect(screen.getByTestId("access-print-102")).toHaveAttribute("aria-checked", "false");

    // Bexley's viewing is already held: only Avo's card is sent.
    await waitFor(() => expect(screen.getByTestId("bulk-hold-view")).toBeEnabled());
    fireEvent.click(screen.getByTestId("bulk-hold-view"));
    expect(ReportCardControlsApi.setHolds).toHaveBeenLastCalledWith({ card_ids: [501], holds: { view: true } });
  });

  it("leaves a student off the term's report cards, and puts them back with Undo", async () => {
    vi.mocked(ReportCardControlsApi.setStudentsOnCard).mockImplementation(async (body) => ({
      success: true,
      message: "ok",
      data: { changed: body.student_ids, refused: [], students: body.student_ids.map((id) => ({ student_id: id, on_card: body.on_card })) },
    }));
    renderPage("/report-cards/settings?class=1");
    await screen.findByTestId("access-row-103");
    // A published card is taken back first.
    expect(screen.getByTestId("access-card-101")).toBeDisabled();
    expect(screen.getByTestId("access-card-101")).toHaveAttribute("title", "Published. Unpublish the card first");
    expect(screen.getByTestId("access-filter-off")).toHaveTextContent("No card (0)");
    expect(screen.getByTestId("access-card-103")).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByTestId("access-card-103"));
    expect(ReportCardControlsApi.setStudentsOnCard).toHaveBeenCalledWith({ ...PERIOD, class_group_id: 1, student_ids: [103], on_card: false });
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith(expect.stringContaining("no report card this term"), expect.any(Function)));
    expect(screen.getByTestId("access-card-103")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("access-row-103")).toHaveAttribute("data-on-card", "false");
    expect(screen.getByTestId("access-off-103")).toHaveTextContent("No report card");
    // Nothing to hold on a card that is not issued.
    for (const k of ["view", "download", "print"]) {
      expect(screen.getByTestId(`access-${k}-103`)).toBeDisabled();
      expect(screen.getByTestId(`access-${k}-103`)).toHaveAttribute("title", "No report card this term");
    }
    expect(screen.getByTestId("access-filter-off")).toHaveTextContent("No card (1)");
    fireEvent.click(screen.getByTestId("access-filter-off"));
    expect(screen.getByTestId("access-row-103")).toBeInTheDocument();
    expect(screen.queryByTestId("access-row-102")).not.toBeInTheDocument();

    const undo = vi.mocked(toastWithUndo).mock.calls.at(-1)![1] as () => void;
    undo();
    await waitFor(() => expect(ReportCardControlsApi.setStudentsOnCard).toHaveBeenLastCalledWith({ ...PERIOD, class_group_id: 1, student_ids: [103], on_card: true }));
    await waitFor(() => expect(screen.getByTestId("access-filter-off")).toHaveTextContent("No card (0)"));
  });

  it("puts the switch back when the server refuses, and leaves several students off at once", async () => {
    vi.mocked(ReportCardControlsApi.setStudentsOnCard).mockResolvedValueOnce({
      success: false,
      message: "This student's report card is published. Unpublish it first.",
      code: "PUBLISHED",
      data: { changed: [], refused: [{ student_id: 101, code: "PUBLISHED", message: "This student's report card is published. Unpublish it first." }], students: [{ student_id: 101, on_card: true }] },
    });
    renderPage("/report-cards/settings?class=1");
    await screen.findByTestId("access-row-103");
    fireEvent.click(screen.getByTestId("access-card-103"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This student's report card is published. Unpublish it first."));
    expect(screen.getByTestId("access-card-103")).toHaveAttribute("aria-checked", "true");

    vi.mocked(ReportCardControlsApi.setStudentsOnCard).mockImplementation(async (body) => ({
      success: true,
      message: "ok",
      data: { changed: body.student_ids, refused: [], students: body.student_ids.map((id) => ({ student_id: id, on_card: body.on_card })) },
    }));
    fireEvent.click(screen.getByTestId("access-select-all"));
    fireEvent.click(screen.getByTestId("bulk-card-off"));
    const sent = vi.mocked(ReportCardControlsApi.setStudentsOnCard).mock.calls.at(-1)![0];
    expect(sent.on_card).toBe(false);
    expect(sent.student_ids.length).toBeGreaterThanOrEqual(2);
    expect(sent.student_ids).toContain(103);
    await waitFor(() => expect(screen.getByTestId("access-card-103")).toHaveAttribute("aria-checked", "false"));
  });

  it("disables a student with no card, and filters by search and by hold", async () => {
    renderPage("/report-cards/settings?class=1");
    const row = await screen.findByTestId("access-row-103");
    expect(within(row).getByText("No card yet")).toBeInTheDocument();
    for (const k of ["view", "download", "print"]) {
      expect(screen.getByTestId(`access-${k}-103`)).toBeDisabled();
      expect(screen.getByTestId(`access-${k}-103`)).toHaveAttribute("title", "No card yet");
    }
    // No card yet, but he can still be picked: to be left off the term's cards.
    expect(screen.getByTestId("access-select-103")).toBeEnabled();

    fireEvent.click(screen.getByTestId("access-filter-held"));
    expect(screen.getByTestId("access-row-102")).toBeInTheDocument();
    expect(screen.queryByTestId("access-row-101")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("access-filter-all"));
    fireEvent.change(screen.getByTestId("access-search"), { target: { value: "cirro" } });
    expect(screen.getByTestId("access-row-103")).toBeInTheDocument();
    expect(screen.queryByTestId("access-row-102")).not.toBeInTheDocument();
  });

  it("makes the grid read-only for someone who can't hold cards", async () => {
    vi.mocked(ReportCardControlsApi.classAccess).mockImplementation(async () => ({ ...access(), can_hold: false }));
    renderPage("/report-cards/settings?class=1");
    await screen.findByTestId("access-row-101");
    expect(screen.getByTestId("access-print-101")).toBeDisabled();
    expect(screen.getByTestId("access-readonly")).toBeInTheDocument();
    expect(screen.queryByTestId("access-select-all")).not.toBeInTheDocument();
  });

  it("shows an empty class and an empty history in words", async () => {
    vi.mocked(ReportCardControlsApi.classAccess).mockImplementation(async () => ({ ...access(), students: [] }));
    vi.mocked(ReportCardControlsApi.events).mockResolvedValue([]);
    renderPage("/report-cards/settings?class=1");
    expect(await screen.findByTestId("access-empty")).toBeInTheDocument();
    expect(await screen.findByTestId("history-empty")).toBeInTheDocument();
  });

  it("tells the history in plain sentences and filters it by class", async () => {
    renderPage();
    await ready();
    expect(await screen.findByTestId("history-event-3")).toHaveTextContent("Dara Mbeki put Bexley Okoro's card on print hold: Fees to clear");
    expect(screen.getByTestId("history-event-3")).toHaveTextContent("just now");
    expect(screen.getByTestId("history-event-2")).toHaveTextContent("Dara Mbeki turned off 'Students can see their card' for Alpha");
    expect(screen.getByTestId("history-event-1")).toHaveTextContent("Someone reset 'Parents can see their child's card' for Grade Ten, so it follows the level above again");
    expect(within(screen.getByTestId("history-event-2")).getByText(/2020/)).toHaveAttribute("title");
    expect(ReportCardControlsApi.events).toHaveBeenCalledWith({ ...PERIOD, class_group_id: null, limit: 30 });

    pickOption(screen.getByLabelText("History of"), "Alpha");
    await waitFor(() => expect(ReportCardControlsApi.events).toHaveBeenLastCalledWith({ ...PERIOD, class_group_id: 1, limit: 30 }));
  });

  it("offers more history when the page is full", async () => {
    vi.mocked(ReportCardControlsApi.events).mockResolvedValue(Array.from({ length: 30 }, (_, i) => ({ ...EVENTS[1], id: 100 + i })));
    renderPage();
    fireEvent.click(await screen.findByTestId("history-more"));
    await waitFor(() => expect(ReportCardControlsApi.events).toHaveBeenLastCalledWith({ ...PERIOD, class_group_id: null, limit: 60 }));
  });

  it("explains the existing settings with tips", async () => {
    renderPage();
    await ready();
    for (const name of ["About Pass mark", "About Show position in class", "About Approver must differ from reviewer", "About Subject groups", "About Competent from", "About Class work (CW)", "About: Count only students with all marks"]) {
      expect(screen.getByRole("button", { name, hidden: true })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByTestId("settings-tab-card"));
    fireEvent.click(screen.getByRole("button", { name: "About Approver must differ from reviewer" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("two different people must check every card");
  });
});
