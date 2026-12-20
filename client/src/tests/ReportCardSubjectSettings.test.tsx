import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import ReportCardSettingsPage from "../pages/ReportCardSettingsPage";
import SubjectTermsPanel from "../components/ReportCard/settings/SubjectTermsPanel";
import SubjectWeightsList from "../components/ReportCard/settings/SubjectWeightsList";
import { ReportCardWorkflowApi } from "../services/reportCardWorkflowApi";
import { ReportCardControlsApi, type SubjectTerms, type SubjectWeights, type TermSubject, type WeightSubject } from "../services/reportCardControlsApi";
import { CourseApiService } from "../services/courseApi";
import { CardLogoApi } from "../services/cardLogoApi";
import { toastWithUndo } from "../components/ui/UndoToast";

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("../components/ui/UndoToast", () => ({ toastWithUndo: vi.fn() }));
vi.mock("../services/reportCardWorkflowApi", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../services/reportCardWorkflowApi")>();
  return { ...orig, ReportCardWorkflowApi: { scheme: vi.fn(), saveScheme: vi.fn(), saveBands: vi.fn() } };
});
vi.mock("../services/reportCardControlsApi", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../services/reportCardControlsApi")>();
  return {
    ...orig,
    ReportCardControlsApi: {
      overview: vi.fn(async () => ({
        term: "Term 1",
        academic_year: "2030-2031",
        fields: ["complete_marks_only", "audience_student", "audience_parent", "audience_teacher", "student_download"],
        school: { complete_marks_only: false, audience_student: true, audience_parent: true, audience_teacher: true, student_download: true },
        grades: [],
        classes: [],
        can: { complete_marks_only: true, audience_student: true, audience_parent: true, audience_teacher: true, student_download: true },
        can_hold: true,
      })),
      saveRelease: vi.fn(),
      classAccess: vi.fn(),
      setHolds: vi.fn(),
      events: vi.fn(async () => []),
      subjectTerms: vi.fn(),
      saveSubjectTerms: vi.fn(),
      subjectWeights: vi.fn(),
      saveSubjectWeight: vi.fn(),
      saveModuleWeight: vi.fn(),
    },
  };
});
vi.mock("../services/courseApi", () => ({ CourseApiService: { getCourses: vi.fn() } }));
vi.mock("../services/cardLogoApi", () => ({ CardLogoApi: { get: vi.fn(), save: vi.fn(), saveToSchool: vi.fn() } }));
vi.mock("../components/imageStudio", () => ({ default: () => null }));
vi.mock("../hooks/useTermYearSelector", () => ({
  useTermYearSelector: () => ({
    years: [{ academic_year_id: 1, name: "2030-2031" }],
    terms: [
      { academic_term_id: 1, name: "Term 1" },
      { academic_term_id: 2, name: "Term 2" },
      { academic_term_id: 3, name: "Term 3" },
    ],
    loading: false,
    academicYear: "2030-2031",
    term: "Term 1",
    setAcademicYear: vi.fn(),
    setTerm: vi.fn(),
  }),
}));

const TERMS = ["Term 1", "Term 2", "Term 3"];
const subject = (id: number, name: string, extra: Partial<TermSubject> = {}): TermSubject => ({
  subject_id: id,
  name,
  code: null,
  category: null,
  classes: 2,
  weight: 1,
  weight_source: "default",
  off_terms: [],
  mapped: {},
  ...extra,
});
/** Robotics is not taught in Term 1 and already has 2 assessments mapped there. */
const subjectTerms = (builder: "normal" | "tvet" = "normal"): SubjectTerms => ({
  academic_year: "2030-2031",
  builder,
  terms: TERMS.map((term) => ({ term, off: term === "Term 1" ? 1 : 0, frozen_cards: 0 })),
  subjects: [
    subject(11, "Mathematics", { category: "general" }),
    subject(12, "English", { category: "general" }),
    subject(13, "Robotics", { category: "specific", off_terms: ["Term 1"], mapped: { "Term 1": 2 } }),
  ],
});
const weight = (id: number, name: string, extra: Partial<WeightSubject> = {}): WeightSubject => ({ subject_id: id, name, code: null, category: null, weight: 1, source: "default", mis_weight: null, override: null, ...extra });
const normalWeights = (): SubjectWeights => ({
  builder: "normal",
  class_group_id: null,
  class_name: null,
  default_weight: 1,
  limits: { min: 0.01, max: 1000, step: 0.5 },
  subjects: [weight(11, "Mathematics", { weight: 2, source: "school", override: 2 }), weight(12, "English")],
});
/** Each module carries its own weight: one from Amashuri, one with none (the default applies). */
const tvetWeights = (): SubjectWeights => ({
  builder: "tvet",
  class_group_id: null,
  class_name: null,
  default_weight: 100,
  limits: { min: 1, max: 1000, step: 1 },
  subjects: [weight(21, "Web development", { weight: 70, source: "mis", mis_weight: 70, category: "specific" }), weight(22, "Ikinyarwanda", { weight: 100, category: "general" })],
});

const SCHEME = {
  category_weights: { CW: 15, HW: 10, MD: 25, EOT: 50 },
  pass_mark: 50,
  attributes: ["Punctuality"],
  subject_groups: [],
  show_position: true,
  show_class_average: true,
  show_subject_teacher: false,
  head_title: "",
  require_distinct_approver: false,
};
const BANDS = [
  { letter: "A", min_percent: 70, remark: "Very good" },
  { letter: "F", min_percent: 0, remark: "Fail" },
];
const schemeAnswer = (extra: Record<string, unknown> = {}) => ({ success: true, data: { scheme: { ...structuredClone(SCHEME), ...extra }, bands: structuredClone(BANDS) } }) as unknown as Awaited<ReturnType<typeof ReportCardWorkflowApi.scheme>>;

const renderPage = (url = "/report-cards/settings") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <ReportCardSettingsPage />
    </MemoryRouter>,
  );
const sw = (id: number, term: number) => screen.getByTestId(`subject-switch-${id}-${term}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ReportCardControlsApi.subjectTerms).mockImplementation(async () => subjectTerms());
  vi.mocked(ReportCardControlsApi.saveSubjectTerms).mockImplementation(async (body) => ({ changed: body.subject_ids.length, off: [], frozen_cards: 0, message: `Saved for ${body.term}.` }) as never);
  vi.mocked(ReportCardControlsApi.subjectWeights).mockImplementation(async () => normalWeights());
  vi.mocked(ReportCardControlsApi.saveSubjectWeight).mockImplementation(async (id, w) => ({ subject_id: id, weight: w ?? 1 }));
  vi.mocked(ReportCardControlsApi.saveModuleWeight).mockImplementation(async (id, w) => ({ id, weight: w ?? 100, source: w == null ? "default" : "mis", override_removed: null }));
  vi.mocked(ReportCardWorkflowApi.scheme).mockImplementation(async () => schemeAnswer());
  vi.mocked(ReportCardWorkflowApi.saveScheme).mockImplementation(async (scheme) => ({ success: true, data: { scheme } }) as never);
  vi.mocked(CourseApiService.getCourses).mockResolvedValue({ success: true, count: 0, data: [] });
  vi.mocked(CardLogoApi.get).mockResolvedValue({ source: "none", url: null, logo_height: 64, logo_max_width: 200, etag: "e", can_edit: false, school: { name: "Sample School", logo_url: null, has_documents_logo: false, can_edit: false } });
});

describe("subjects on the report card, term by term", () => {
  it("shows a skeleton, then one switch per subject and term", async () => {
    let done: (v: SubjectTerms) => void = () => {};
    vi.mocked(ReportCardControlsApi.subjectTerms).mockReturnValueOnce(new Promise((r) => (done = r)));
    render(<SubjectTermsPanel />);
    expect(screen.getByTestId("subject-terms-skeleton")).toBeInTheDocument();
    done(subjectTerms());
    await screen.findByTestId("subject-grid");
    expect(ReportCardControlsApi.subjectTerms).toHaveBeenCalledWith({ academic_year: "2030-2031", terms: TERMS });
    expect(sw(11, 0)).toHaveAttribute("aria-checked", "true");
    expect(sw(13, 0)).toHaveAttribute("aria-checked", "false");
    expect(sw(13, 1)).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("term-card-0")).toHaveTextContent("2 of 3");
    expect(screen.getByTestId("term-card-1")).toHaveTextContent("3 of 3");
    // Marks already entered are kept, and the page says how many assessments wait.
    expect(screen.getByTestId("subject-paused-13")).toHaveTextContent("2 paused");
  });

  it("switches a subject off for one term only, at once, with an undo", async () => {
    const onSummary = vi.fn();
    render(<SubjectTermsPanel onSummary={onSummary} />);
    await screen.findByTestId("subject-grid");
    fireEvent.click(sw(12, 1));
    expect(sw(12, 1)).toHaveAttribute("aria-checked", "false");
    expect(sw(12, 0)).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(ReportCardControlsApi.saveSubjectTerms).toHaveBeenCalledWith({ academic_year: "2030-2031", term: "Term 2", subject_ids: [12], enabled: false }));
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("Saved for Term 2.", expect.any(Function)));
    expect(screen.getByTestId("term-card-1")).toHaveTextContent("2 of 3");
    expect(onSummary).toHaveBeenLastCalledWith({ on: 2, total: 3, term: "Term 1" });

    // Undo sends the opposite change.
    vi.mocked(toastWithUndo).mock.calls[0][1]();
    await waitFor(() => expect(ReportCardControlsApi.saveSubjectTerms).toHaveBeenLastCalledWith({ academic_year: "2030-2031", term: "Term 2", subject_ids: [12], enabled: true }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Undone. Saved for Term 2."));
    expect(sw(12, 1)).toHaveAttribute("aria-checked", "true");
  });

  it("puts the switch back and says why when the save is refused", async () => {
    vi.mocked(ReportCardControlsApi.saveSubjectTerms).mockRejectedValueOnce({ response: { status: 403, data: { message: "You may not change this." } } });
    render(<SubjectTermsPanel />);
    await screen.findByTestId("subject-grid");
    fireEvent.click(sw(11, 0));
    expect(sw(11, 0)).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You may not change this."));
    expect(sw(11, 0)).toHaveAttribute("aria-checked", "true");
    expect(toastWithUndo).not.toHaveBeenCalled();
  });

  it("warns that approved cards keep the subject until they are approved again", async () => {
    vi.mocked(ReportCardControlsApi.saveSubjectTerms).mockResolvedValueOnce({ changed: 1, off: [11], frozen_cards: 4, message: "Mathematics switched off for Term 1." } as never);
    render(<SubjectTermsPanel />);
    await screen.findByTestId("subject-grid");
    fireEvent.click(sw(11, 0));
    await waitFor(() => expect(toast.warn).toHaveBeenCalledWith(expect.stringContaining("4 approved or published cards of Term 1 keep what they showed")));
  });

  it("finds a subject by name and filters by on or off", async () => {
    render(<SubjectTermsPanel />);
    await screen.findByTestId("subject-grid");
    fireEvent.click(screen.getByTestId("subjects-filter-off"));
    expect(screen.getByTestId("subject-row-13")).toBeInTheDocument();
    expect(screen.queryByTestId("subject-row-11")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("subjects-filter-all"));
    fireEvent.change(screen.getByTestId("subjects-search"), { target: { value: "engl" } });
    expect(screen.getByTestId("subject-row-12")).toBeInTheDocument();
    expect(screen.queryByTestId("subject-row-13")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("subjects-search"), { target: { value: "zzz" } });
    expect(screen.queryByTestId("subject-row-12")).not.toBeInTheDocument();
  });

  it("groups TVET modules and switches a whole group for the selected term", async () => {
    vi.mocked(ReportCardControlsApi.subjectTerms).mockImplementation(async () => subjectTerms("tvet"));
    render(<SubjectTermsPanel />);
    await screen.findByTestId("subject-grid");
    expect(screen.getByTestId("group-toggle-general")).toHaveTextContent("All off");
    // Robotics is the only specific module and it is off: the button offers to switch it on.
    expect(screen.getByTestId("group-toggle-specific")).toHaveTextContent("All on");
    fireEvent.click(screen.getByTestId("group-toggle-general"));
    await waitFor(() => expect(ReportCardControlsApi.saveSubjectTerms).toHaveBeenCalledWith({ academic_year: "2030-2031", term: "Term 1", subject_ids: [11, 12], enabled: false }));
    expect(sw(11, 0)).toHaveAttribute("aria-checked", "false");
    expect(sw(12, 0)).toHaveAttribute("aria-checked", "false");
  });

  it("shows an error with a retry, and an empty state", async () => {
    vi.mocked(ReportCardControlsApi.subjectTerms).mockRejectedValueOnce({ response: { data: { message: "Amashuri did not answer." } } });
    render(<SubjectTermsPanel />);
    expect(await screen.findByTestId("subject-terms-error")).toHaveTextContent("Amashuri did not answer.");
    expect(toast.error).toHaveBeenCalledWith("Amashuri did not answer.");
    vi.mocked(ReportCardControlsApi.subjectTerms).mockResolvedValueOnce({ ...subjectTerms(), subjects: [] });
    fireEvent.click(within(screen.getByTestId("subject-terms-error")).getByRole("button"));
    expect(await screen.findByTestId("subject-terms-empty")).toBeInTheDocument();
  });
});

describe("each subject's own weight", () => {
  it("lists every subject with its weight and where it comes from", async () => {
    const onSummary = vi.fn();
    render(<SubjectWeightsList onSummary={onSummary} />);
    expect(screen.getByTestId("weights-skeleton")).toBeInTheDocument();
    await screen.findByTestId("weights-list");
    expect(screen.getByTestId("weight-input-11")).toHaveValue(2);
    expect(screen.getByTestId("weight-source-11")).toHaveTextContent("Set by your school");
    expect(screen.getByTestId("weight-input-12")).toHaveValue(1);
    expect(screen.getByTestId("weight-source-12")).toHaveTextContent("Default");
    expect(screen.queryByTestId("weight-reset-12")).not.toBeInTheDocument();
    expect(onSummary).toHaveBeenLastCalledWith({ own: 1, total: 2 });
  });

  it("saves a Normal card weight on Enter and resets it to the default", async () => {
    render(<SubjectWeightsList />);
    await screen.findByTestId("weights-list");
    const input = screen.getByTestId("weight-input-12");
    fireEvent.change(input, { target: { value: "1.5" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(ReportCardControlsApi.saveSubjectWeight).toHaveBeenCalledWith(12, 1.5));
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("English: weight 1.5 saved.", expect.any(Function)));
    expect(screen.getByTestId("weight-source-12")).toHaveTextContent("Set by your school");

    fireEvent.click(screen.getByTestId("weight-reset-11"));
    await waitFor(() => expect(ReportCardControlsApi.saveSubjectWeight).toHaveBeenCalledWith(11, null));
    await waitFor(() => expect(screen.getByTestId("weight-source-11")).toHaveTextContent("Default"));
    expect(screen.getByTestId("weight-input-11")).toHaveValue(1);
  });

  it("refuses a wrong weight without calling the server", async () => {
    render(<SubjectWeightsList />);
    await screen.findByTestId("weights-list");
    const input = screen.getByTestId("weight-input-12");
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.blur(input);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(within(screen.getByTestId("weight-row-12")).getByRole("alert")).toBeInTheDocument();
    expect(ReportCardControlsApi.saveSubjectWeight).not.toHaveBeenCalled();
    // Escape gives the saved value back.
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue(1);
  });

  it("saves a TVET module's own weight to Amashuri", async () => {
    vi.mocked(ReportCardControlsApi.subjectWeights).mockImplementation(async () => tvetWeights());
    render(<SubjectWeightsList />);
    await screen.findByTestId("weights-list");
    expect(screen.getByTestId("weight-input-21")).toHaveValue(70);
    expect(screen.getByTestId("weight-source-21")).toHaveTextContent("From Amashuri");
    expect(screen.getByTestId("weight-source-22")).toHaveTextContent("Default");
    const input = screen.getByTestId("weight-input-22");
    fireEvent.change(input, { target: { value: "40" } });
    fireEvent.blur(input);
    await waitFor(() => expect(ReportCardControlsApi.saveModuleWeight).toHaveBeenCalledWith(22, 40));
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("Ikinyarwanda: weight 40 saved in Amashuri.", expect.any(Function)));
    expect(screen.getByTestId("weight-source-22")).toHaveTextContent("From Amashuri");
    expect(ReportCardControlsApi.saveSubjectWeight).not.toHaveBeenCalled();
  });

  it("puts the weight back when the save fails", async () => {
    vi.mocked(ReportCardControlsApi.saveSubjectWeight).mockRejectedValueOnce({ response: { data: { message: "The weight was not saved." } } });
    render(<SubjectWeightsList />);
    await screen.findByTestId("weights-list");
    const input = screen.getByTestId("weight-input-12");
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The weight was not saved."));
    expect(screen.getByTestId("weight-input-12")).toHaveValue(1);
    expect(screen.getByTestId("weight-source-12")).toHaveTextContent("Default");
  });

  it("shows an error with a retry when the weights can't load", async () => {
    vi.mocked(ReportCardControlsApi.subjectWeights).mockRejectedValueOnce({ response: { data: { message: "No answer." } } });
    render(<SubjectWeightsList />);
    expect(await screen.findByTestId("weights-error")).toHaveTextContent("No answer.");
    fireEvent.click(within(screen.getByTestId("weights-error")).getByRole("button"));
    await screen.findByTestId("weights-list");
  });
});

describe("the settings page in sections", () => {
  it("opens on Subjects and loads each section's data only when it is opened", async () => {
    renderPage();
    await screen.findByTestId("subject-grid");
    expect(ReportCardControlsApi.subjectWeights).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("settings-tab-marks"));
    await screen.findByTestId("weights-list");
    expect(ReportCardControlsApi.subjectWeights).toHaveBeenCalledTimes(1);
    // Going back and forth does not load again.
    fireEvent.click(screen.getByTestId("settings-tab-subjects"));
    fireEvent.click(screen.getByTestId("settings-tab-marks"));
    expect(ReportCardControlsApi.subjectWeights).toHaveBeenCalledTimes(1);
    expect(ReportCardControlsApi.subjectTerms).toHaveBeenCalledTimes(1);
  });

  it("opens the section named in the link, old links included", async () => {
    const first = renderPage("/report-cards/settings?tab=marks");
    await screen.findByTestId("weights-list");
    expect(screen.getByTestId("settings-tab-marks")).toHaveAttribute("aria-current", "page");
    expect(ReportCardControlsApi.subjectTerms).not.toHaveBeenCalled();
    first.unmount();
    renderPage("/report-cards/settings?class=12#access");
    await screen.findByTestId("settings-tabs");
    expect(screen.getByTestId("settings-tab-access")).toHaveAttribute("aria-current", "page");
  });

  it("shows the Normal card's four shares and no module default", async () => {
    renderPage("/report-cards/settings?tab=marks");
    await screen.findByTestId("weights-list");
    expect(screen.getByTestId("settings-builder")).toHaveTextContent("Normal");
    expect(screen.getByTestId("weight-total")).toHaveTextContent("Total: 100 / 100");
    expect(screen.queryByTestId("tvet-formula")).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: "Default module weight" })).not.toBeInTheDocument();
  });

  it("follows the TVET template: the module formula, each module's weight and the default for the rest", async () => {
    vi.mocked(ReportCardWorkflowApi.scheme).mockImplementation(async () => schemeAnswer({ builder: "tvet", tvet: { default_module_weight: 100, module_weights: {} } }));
    vi.mocked(ReportCardControlsApi.subjectWeights).mockImplementation(async () => tvetWeights());
    renderPage("/report-cards/settings?tab=marks");
    await screen.findByTestId("weights-list");
    expect(screen.getByTestId("settings-builder")).toHaveTextContent("TVET");
    expect(screen.getByTestId("tvet-formula")).toBeInTheDocument();
    expect(screen.queryByTestId("weight-total")).not.toBeInTheDocument();
    expect(screen.getByTestId("weight-input-21")).toHaveValue(70);

    // The default only covers modules without a weight of their own; it is checked before saving.
    const box = screen.getByRole("spinbutton", { name: "Default module weight" });
    fireEvent.change(box, { target: { value: "2000" } });
    expect(screen.getByTestId("scheme-errors")).toBeInTheDocument();
    expect(screen.getByTestId("save-scheme")).toBeDisabled();
    fireEvent.change(box, { target: { value: "80" } });
    fireEvent.click(screen.getByTestId("save-scheme"));
    await waitFor(() => expect(ReportCardWorkflowApi.saveScheme).toHaveBeenCalledWith(expect.objectContaining({ tvet: { default_module_weight: 80 } })));
  });
});
