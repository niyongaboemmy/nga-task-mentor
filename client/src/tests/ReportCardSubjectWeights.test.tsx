import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "react-toastify";
import SampleWeightsSection from "../components/ReportCard/templates/SampleWeightsSection";
import { sampleNormalDocument, sampleOverall, sampleTvetDocument } from "../components/ReportCard/templates/sampleDocuments";
import { parseWeight, stepWeight, weightProblem, weightShares, weightedAverage } from "../components/ReportCard/templates/subjectWeights";
import { toastWithUndo } from "../components/ui/UndoToast";
import { ReportCardControlsApi, type SubjectWeights, type WeightSubject } from "../services/reportCardControlsApi";
import { ReportCardWorkflowApi } from "../services/reportCardWorkflowApi";

/** Subject weights on the sample card: the average rule, the class picker and the on-card editor. */

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../components/ui/UndoToast", () => ({ toastWithUndo: vi.fn() }));
vi.mock("../hooks/useTermYearSelector", () => ({
  useTermYearSelector: () => ({ years: [], terms: [], loading: false, academicYear: "2025-2026", term: "Term 2", setAcademicYear: vi.fn(), setTerm: vi.fn() }),
}));
vi.mock("../services/reportCardWorkflowApi", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../services/reportCardWorkflowApi")>();
  return { ...orig, ReportCardWorkflowApi: { ...orig.ReportCardWorkflowApi, cycles: vi.fn() } };
});
vi.mock("../services/reportCardControlsApi", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../services/reportCardControlsApi")>();
  return { ...orig, ReportCardControlsApi: { ...orig.ReportCardControlsApi, subjectWeights: vi.fn(), saveSubjectWeight: vi.fn(), saveModuleWeight: vi.fn() } };
});

const subject = (over: Partial<WeightSubject> & Pick<WeightSubject, "subject_id" | "name">): WeightSubject => ({ code: null, category: null, weight: 1, source: "default", mis_weight: null, override: null, ...over });

const NORMAL: SubjectWeights = {
  builder: "normal",
  class_group_id: 7,
  class_name: "Senior 4 A",
  default_weight: 1,
  limits: { min: 0.01, max: 1000, step: 0.5 },
  subjects: [
    subject({ subject_id: 11, name: "Mathematics", code: "MAT" }),
    subject({ subject_id: 12, name: "Physics", code: "PHY", weight: 2, source: "school", override: 2 }),
    subject({ subject_id: 13, name: "History", code: "HIS" }),
  ],
};
const TVET: SubjectWeights = {
  builder: "tvet",
  class_group_id: 7,
  class_name: "Level 3 A",
  default_weight: 100,
  limits: { min: 1, max: 1000, step: 1 },
  subjects: [
    subject({ subject_id: 21, name: "Develop a website", code: "SPEWB301", category: "specific", weight: 80, source: "mis", mis_weight: 80 }),
    subject({ subject_id: 22, name: "Workplace English", code: "GENEN301", category: "general", weight: 100, source: "default" }),
  ],
};

const refusal = (status: number, message: string) => Object.assign(new Error("Request failed"), { response: { status, data: { message } } });

async function pickClass(name = "Senior 4 A") {
  fireEvent.click(await screen.findByRole("combobox"));
  fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name }));
}
const chip = (id: number) => screen.getByTestId(`weight-chip-${id}`);
const input = () => screen.getByTestId("weight-input") as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ReportCardWorkflowApi.cycles).mockResolvedValue({
    success: true,
    data: { term: "Term 2", academic_year: "2025-2026", classes: [{ class_group_id: 7, name: "Senior 4 A", grade_name: null, program_name: null } as never], can: {} as never },
  });
  vi.mocked(ReportCardControlsApi.subjectWeights).mockResolvedValue(structuredClone(NORMAL));
  vi.mocked(ReportCardControlsApi.saveSubjectWeight).mockImplementation(async (id, weight) => ({ subject_id: id, weight: weight ?? 1 }));
  vi.mocked(ReportCardControlsApi.saveModuleWeight).mockImplementation(async (id, weight) => ({ id, weight: weight ?? 100, source: weight != null ? "mis" : "default", override_removed: null }));
});

describe("The overall average with subject weights", () => {
  it("is the plain mean when every weight is the default", () => {
    expect(weightedAverage([{ total: 60, weight: 1 }, { total: 70, weight: 1 }, { total: 81, weight: 1 }])).toBe(70.33);
    // Equal weights of any size change nothing.
    expect(weightedAverage([{ total: 60, weight: 4 }, { total: 70, weight: 4 }, { total: 81, weight: 4 }])).toBe(70.33);
  });

  it("counts each subject by its weight", () => {
    expect(weightedAverage([{ total: 60, weight: 1 }, { total: 90, weight: 2 }])).toBe(80);
    expect(weightedAverage([{ total: 50, weight: 0.5 }, { total: 100, weight: 1.5 }])).toBe(87.5);
  });

  it("skips subjects with no total, and has no average when none has one", () => {
    expect(weightedAverage([{ total: 60, weight: 1 }, { total: null, weight: 5 }, { total: 80, weight: 1 }])).toBe(70);
    expect(weightedAverage([{ total: null, weight: 1 }])).toBeNull();
    expect(weightedAverage([])).toBeNull();
  });

  it("counts a weight that isn't a positive number as 1, like the server", () => {
    expect(weightedAverage([{ total: 60, weight: 0 }, { total: 80, weight: null }, { total: 100, weight: Number.NaN }])).toBe(80);
  });

  it("counts a TVET module by its weight and the components assessed", () => {
    // 50% of 100 over 2 components and 100% of 50 over 4: (100 + 200) of (200 + 200).
    expect(weightedAverage([{ total: 50, weight: 100, parts: 2 }, { total: 100, weight: 50, parts: 4 }])).toBe(75);
  });

  it("checks a typed weight in plain words, and steps inside the limits", () => {
    const normal = NORMAL.limits;
    const tvet = TVET.limits;
    expect(weightProblem("", normal, false)).toBe("Type a weight.");
    expect(weightProblem("abc", normal, false)).toBe("The weight must be a number.");
    expect(weightProblem("0", normal, false)).toBe("The weight must be from 0.01 to 1000.");
    expect(weightProblem("1001", tvet, true)).toBe("The weight must be from 1 to 1000.");
    expect(weightProblem("1.234", normal, false)).toBe("Use at most two decimals.");
    expect(weightProblem("80.5", tvet, true)).toBe("The weight must be a whole number.");
    expect(weightProblem("1,5", normal, false)).toBeNull();
    expect(parseWeight("1,5", normal, false)).toBe(1.5);
    expect(parseWeight("x", normal, false)).toBeNull();
    expect(stepWeight("1", 1, normal)).toBe(1.5);
    expect(stepWeight("0.2", -1, normal)).toBe(0.01);
    expect(stepWeight("1000", 1, tvet)).toBe(1000);
    expect(stepWeight("80", -1, tvet)).toBe(79);
  });

  it("works out each subject's share of the weights, biggest first", () => {
    const shares = weightShares(NORMAL.subjects);
    expect(shares.map((s) => [s.code, s.share])).toEqual([
      ["PHY", 50],
      ["HIS", 25],
      ["MAT", 25],
    ]);
  });

  it("lists real subjects on the sample with invented marks that never change, weighted like a real card", () => {
    const a = sampleNormalDocument(NORMAL.subjects);
    const b = sampleNormalDocument(NORMAL.subjects);
    const rows = a.groups.flatMap((g) => g.subjects);
    expect(rows.map((s) => s.name)).toEqual(["Mathematics", "Physics", "History"]);
    expect(rows.map((s) => s.total)).toEqual(b.groups.flatMap((g) => g.subjects).map((s) => s.total));
    expect(a.student.name).toBe(sampleNormalDocument().student.name);
    expect(a.summary.average).toBe(weightedAverage(rows.map((s, i) => ({ total: s.total, weight: NORMAL.subjects[i].weight }))));
    // The example card is unchanged: a plain mean.
    const example = sampleNormalDocument();
    const ex = example.groups.flatMap((g) => g.subjects);
    expect(example.summary.average).toBe(weightedAverage(ex.map((s) => ({ total: s.total, weight: 1 }))));

    const t = sampleTvetDocument(true, TVET.subjects);
    const mods = t.groups.flatMap((g) => g.subjects);
    const parts = (s: (typeof mods)[number]) => s.tvet!.terms.reduce((n, c) => n + [c?.fa, c?.ia, c?.ca].filter((x) => x != null).length, 0);
    const byRule = weightedAverage(mods.map((s) => ({ total: s.tvet!.annual!.pct, weight: s.tvet!.weight, parts: parts(s) })))!;
    expect(Math.abs(sampleOverall(t)! - byRule)).toBeLessThan(0.02);
    expect(mods.find((s) => s.subject_id === 22)!.tvet!.weight_source).toBe("default");
  });
});

describe("Subject weights on the sample card", () => {
  it("shows the example card first, with weights that can't be changed until a class is picked", async () => {
    render(<SampleWeightsSection builder="normal" />);
    expect(await screen.findByRole("combobox")).toHaveTextContent("Example subjects");
    expect(ReportCardControlsApi.subjectWeights).not.toHaveBeenCalled();
    const c = chip(1);
    expect(c.tagName).toBe("SPAN");
    expect(c).toHaveAttribute("title", expect.stringContaining("Pick a class"));
    fireEvent.click(c);
    expect(screen.queryByTestId("weight-popover")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What is a weight?" })).toBeInTheDocument();
  });

  it("lists a picked class's real subjects on the sample, with a sample learner", async () => {
    let done: (d: SubjectWeights) => void = () => {};
    vi.mocked(ReportCardControlsApi.subjectWeights).mockReturnValue(new Promise((r) => (done = r)));
    render(<SampleWeightsSection builder="normal" />);
    await pickClass();
    expect(ReportCardWorkflowApi.cycles).toHaveBeenCalledWith({ term: "Term 2", academic_year: "2025-2026" });
    expect(ReportCardControlsApi.subjectWeights).toHaveBeenCalledWith(7);
    expect(screen.getByTestId("sample-weights-skeleton")).toBeInTheDocument();
    done(structuredClone(NORMAL));
    const card = await screen.findByTestId("sample-weights-card");
    expect(within(card).getByTestId("module-11")).toHaveTextContent("Mathematics");
    expect(within(card).getByTestId("module-12")).toHaveTextContent("Physics");
    expect(card).toHaveTextContent("Senior 4 A");
    expect(card).toHaveTextContent(sampleNormalDocument().student.name);
    expect(chip(12)).toHaveTextContent("×2");
    expect(chip(11)).toHaveTextContent("×1");
    // Weights at a glance: Physics counts for half.
    expect(screen.getByTestId("weight-share-12")).toHaveTextContent("50%");
    expect(within(screen.getByTestId("weights-glance")).getAllByRole("listitem")[0]).toHaveTextContent("PHY");
  });

  it("opens an editor on the chip: steps, checks the weight and shows what it does to the average", async () => {
    render(<SampleWeightsSection builder="normal" />);
    await pickClass();
    fireEvent.click(await screen.findByTestId("weight-chip-12"));
    const pop = screen.getByTestId("weight-popover");
    expect(pop).toHaveAttribute("role", "dialog");
    expect(screen.getByTestId("weight-source")).toHaveTextContent("Set by your school");
    // The chip opens its editor only, not the subject's details behind it.
    expect(screen.getByTestId("module-12")).toHaveAttribute("aria-expanded", "false");
    expect(input().value).toBe("2");
    expect(screen.getByTestId("weight-save")).toBeDisabled(); // nothing changed yet

    const was = sampleOverall(sampleNormalDocument(NORMAL.subjects))!;
    fireEvent.click(screen.getByTestId("weight-plus"));
    expect(input().value).toBe("2.5");
    const now = sampleOverall(sampleNormalDocument(NORMAL.subjects.map((s) => (s.subject_id === 12 ? { ...s, weight: 2.5 } : s))))!;
    expect(screen.getByTestId("weight-preview")).toHaveTextContent(`Overall average with this weight: ${now}%`);
    if (now !== was) expect(screen.getByTestId("weight-preview")).toHaveTextContent(`(was ${was}%)`);
    // The card and the glance follow while the weight is being tried.
    expect(chip(12)).toHaveTextContent("×2.5");
    expect(screen.getByTestId("sample-overall")).toHaveTextContent(`${now}%`);
    expect(screen.getByTestId("weight-save")).toBeEnabled();

    fireEvent.click(screen.getByTestId("weight-minus"));
    fireEvent.click(screen.getByTestId("weight-minus"));
    expect(input().value).toBe("1.5");
    fireEvent.click(screen.getByTestId("weight-preset-3"));
    expect(input().value).toBe("3");

    fireEvent.change(input(), { target: { value: "0" } });
    expect(screen.getByTestId("weight-problem")).toHaveTextContent("The weight must be from 0.01 to 1000.");
    expect(screen.getByTestId("weight-save")).toBeDisabled();
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(ReportCardControlsApi.saveSubjectWeight).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { value: "two" } });
    expect(screen.getByTestId("weight-problem")).toHaveTextContent("The weight must be a number.");
    expect(chip(12)).toHaveTextContent("×2"); // an invalid weight changes nothing on the card

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("weight-popover")).not.toBeInTheDocument();
    expect(chip(12)).toHaveTextContent("×2");
  });

  it("saves a Normal subject's weight with Enter, at once on the card, and Undo puts the old one back", async () => {
    let finish: () => void = () => {};
    vi.mocked(ReportCardControlsApi.saveSubjectWeight).mockImplementationOnce((id, weight) => new Promise((r) => (finish = () => r({ subject_id: id, weight: weight ?? 1 }))));
    render(<SampleWeightsSection builder="normal" />);
    await pickClass();
    fireEvent.click(await screen.findByTestId("weight-chip-12"));
    fireEvent.change(input(), { target: { value: "3" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(ReportCardControlsApi.saveSubjectWeight).toHaveBeenCalledWith(12, 3);
    expect(ReportCardControlsApi.saveModuleWeight).not.toHaveBeenCalled();
    // Optimistic: closed, shown, busy until the server answers.
    expect(screen.queryByTestId("weight-popover")).not.toBeInTheDocument();
    expect(chip(12)).toHaveTextContent("×3");
    expect(chip(12)).toHaveAttribute("aria-busy", "true");
    finish();
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("PHY: weight 3 saved.", expect.any(Function)));
    expect(chip(12)).not.toHaveAttribute("aria-busy");

    vi.mocked(toastWithUndo).mock.calls[0][1]();
    await waitFor(() => expect(ReportCardControlsApi.saveSubjectWeight).toHaveBeenLastCalledWith(12, 2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("PHY: weight back to 2."));
    expect(chip(12)).toHaveTextContent("×2");
    expect(toastWithUndo).toHaveBeenCalledTimes(1);
  });

  it("resets to the default by sending no weight, and Undo of a default sends none either", async () => {
    render(<SampleWeightsSection builder="normal" />);
    await pickClass();
    fireEvent.click(await screen.findByTestId("weight-chip-11"));
    expect(screen.getByTestId("weight-source")).toHaveTextContent("Default");
    expect(screen.getByTestId("weight-reset")).toBeDisabled(); // already the default
    fireEvent.click(screen.getByTestId("weight-cancel"));

    fireEvent.click(chip(12));
    fireEvent.click(screen.getByTestId("weight-reset"));
    expect(ReportCardControlsApi.saveSubjectWeight).toHaveBeenCalledWith(12, null);
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("PHY: back to the default weight (1).", expect.any(Function)));
    expect(chip(12)).toHaveTextContent("×1");

    // A subject on the default: saving 1.5, then Undo, goes back to "no weight".
    fireEvent.click(chip(11));
    fireEvent.change(input(), { target: { value: "1.5" } });
    fireEvent.click(screen.getByTestId("weight-save"));
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledTimes(2));
    vi.mocked(toastWithUndo).mock.calls[1][1]();
    await waitFor(() => expect(ReportCardControlsApi.saveSubjectWeight).toHaveBeenLastCalledWith(11, null));
  });

  it("rolls back and says why when the save fails", async () => {
    vi.mocked(ReportCardControlsApi.saveSubjectWeight).mockRejectedValueOnce(refusal(400, "The weight is at most 1000"));
    render(<SampleWeightsSection builder="normal" />);
    await pickClass();
    fireEvent.click(await screen.findByTestId("weight-chip-12"));
    fireEvent.change(input(), { target: { value: "4" } });
    fireEvent.click(screen.getByTestId("weight-save"));
    expect(chip(12)).toHaveTextContent("×4");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The weight is at most 1000"));
    expect(chip(12)).toHaveTextContent("×2");
    expect(toastWithUndo).not.toHaveBeenCalled();
    expect(chip(12).tagName).toBe("BUTTON"); // still editable
  });

  it("saves a TVET module's weight in Amashuri as a whole number; a refusal makes the weights read-only", async () => {
    vi.mocked(ReportCardControlsApi.subjectWeights).mockResolvedValue(structuredClone(TVET));
    vi.mocked(ReportCardWorkflowApi.cycles).mockResolvedValue({
      success: true,
      data: { term: "Term 2", academic_year: "2025-2026", classes: [{ class_group_id: 7, name: "Level 3 A", grade_name: null, program_name: null } as never], can: {} as never },
    });
    render(<SampleWeightsSection builder="tvet" />);
    await pickClass("Level 3 A");
    // The weight column's own cell is the editor.
    const cell = await screen.findByTestId("weight-chip-21");
    expect(within(screen.getByTestId("tvet-row-21")).getByTestId("weight-chip-21")).toHaveTextContent("80");
    fireEvent.click(cell);
    expect(screen.getByTestId("tvet-row-21")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("weight-source")).toHaveTextContent("From Amashuri");
    fireEvent.change(input(), { target: { value: "80.5" } });
    expect(screen.getByTestId("weight-problem")).toHaveTextContent("The weight must be a whole number.");
    fireEvent.click(screen.getByTestId("weight-plus"));
    expect(input().value).toBe("81.5");
    fireEvent.change(input(), { target: { value: "120" } });
    expect(screen.getByTestId("weight-preview")).toHaveTextContent("Overall percentage with this weight:");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(ReportCardControlsApi.saveModuleWeight).toHaveBeenCalledWith(21, 120);
    expect(ReportCardControlsApi.saveSubjectWeight).not.toHaveBeenCalled();
    await waitFor(() => expect(toastWithUndo).toHaveBeenCalledWith("SPEWB301: weight 120 saved in Amashuri.", expect.any(Function)));
    expect(chip(21)).toHaveTextContent("120");

    vi.mocked(ReportCardControlsApi.saveModuleWeight).mockRejectedValueOnce(refusal(403, "You need the right to manage modules in Amashuri."));
    fireEvent.click(chip(22));
    fireEvent.change(input(), { target: { value: "60" } });
    fireEvent.click(screen.getByTestId("weight-save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You need the right to manage modules in Amashuri."));
    expect(chip(22)).toHaveTextContent("100");
    expect(chip(22).tagName).toBe("SPAN");
    expect(chip(22)).toHaveAttribute("title", "You don't have permission to change weights");
    expect(screen.getByTestId("weights-readonly")).toBeInTheDocument();
    fireEvent.click(chip(21));
    expect(screen.queryByTestId("weight-popover")).not.toBeInTheDocument();
  });

  it("is read-only from the start when the page knows the user can't edit, and reports a failed load", async () => {
    const { unmount } = render(<SampleWeightsSection builder="normal" canEdit={false} />);
    await pickClass();
    expect((await screen.findByTestId("weight-chip-12")).tagName).toBe("SPAN");
    unmount();

    vi.mocked(ReportCardControlsApi.subjectWeights).mockRejectedValueOnce(refusal(404, "This class is not in your school's list."));
    render(<SampleWeightsSection builder="normal" />);
    await pickClass();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This class is not in your school's list."));
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
