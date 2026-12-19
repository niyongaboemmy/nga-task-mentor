/**
 * The weight editor on the Studio canvas: click a subject's weight on the
 * card, try a value (the card recalculates), save it as the school's weight.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { DATASETS, clone } from "../../vendor/report-card-engine";
import type { SubjectWeights } from "../../services/reportCardControlsApi";

const { api, toast } = vi.hoisted(() => ({
  api: { subjectWeights: vi.fn(), saveSubjectWeight: vi.fn(), saveModuleWeight: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), undo: vi.fn() },
}));
vi.mock("../../services/reportCardControlsApi", async () => {
  const actual = await vi.importActual<typeof import("../../services/reportCardControlsApi")>("../../services/reportCardControlsApi");
  return { ...actual, ReportCardControlsApi: { ...actual.ReportCardControlsApi, ...api } };
});
vi.mock("../../features/reportCardStudio/ui/notify", () => ({
  notify: { success: (...a: unknown[]) => toast.success(...a), error: (...a: unknown[]) => toast.error(...a), info: (...a: unknown[]) => toast.info(...a), undo: (...a: unknown[]) => toast.undo(...a) },
  STUDIO_TOASTS: "rc-studio",
  StudioToaster: () => null,
}));
vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));

import CardCanvas from "../../features/reportCardStudio/shell/CardCanvas";
import { StudioResultProvider } from "../../features/reportCardStudio/shell/resultContext";
import SubjectWeightHost, { matchSubject, overallOf } from "../../features/reportCardStudio/canvas/SubjectWeightHost";
import { withSubjectWeights } from "../../features/reportCardStudio/hooks/useStudioResult";
import { subjectWeightClickHandler, subjectWeightUi } from "../../features/reportCardStudio/canvas/subjectWeightUi";
import { registerCanvasClickHandler } from "../../features/reportCardStudio/shell/canvasRegistry";
import { studioActions as A } from "../../features/reportCardStudio/store/studioSlice";
import { presetDefinition, type PresetKey } from "../../vendor/report-card-engine";
import { loadedStore, makeDetail } from "./fixtures";
import { renderStudio } from "./harness";

const CLASS_ID = 5;

function weightsFor(kind: "tvet" | "normal", codes: Array<{ code: string; name: string; weight?: number | null }>): SubjectWeights {
  const tvet = kind === "tvet";
  return {
    builder: kind,
    class_group_id: CLASS_ID,
    class_name: "Level Four Alpha",
    default_weight: tvet ? 10 : 1,
    limits: tvet ? { min: 1, max: 1000, step: 1 } : { min: 0.01, max: 1000, step: 0.5 },
    subjects: codes.map((s, i) => ({
      subject_id: 100 + i,
      name: s.name,
      code: s.code,
      category: null,
      weight: s.weight ?? (tvet ? 10 : 1),
      source: tvet && s.weight != null ? "mis" : "default",
      mis_weight: tvet ? (s.weight ?? null) : null,
      override: null,
    })),
  };
}

function setup(preset: PresetKey, dataset: "tvet" | "primary", opts: { fallback?: boolean } = {}) {
  const store = loadedStore(makeDetail({ preset }));
  const data = clone(DATASETS[dataset]);
  store.dispatch(A.sampleLoaded({ data, classGroupId: opts.fallback ? null : CLASS_ID, classes: [], school: null, fallback: !!opts.fallback }));
  const off = registerCanvasClickHandler(subjectWeightClickHandler);
  const view = renderStudio(
    <StudioResultProvider>
      <div className="rcs-stage-test">
        <CardCanvas />
      </div>
      <SubjectWeightHost />
    </StudioResultProvider>,
    { store },
  );
  return { ...view, data, off };
}

const weightCell = (code: string) => [...document.querySelectorAll<HTMLElement>("[data-weight]")].find((el) => el.dataset.weight === code)!;
const nameCell = (code: string) => [...document.querySelectorAll<HTMLElement>("[data-subject]")].find((el) => el.dataset.subject === code)!;
/** A click in the middle of a cell (a click within 4 px of its edge selects the table's line instead). */
const clickCell = (el: HTMLElement) => fireEvent.click(el, { clientX: 50, clientY: 15 });
const field = () => screen.getByTestId("weight-input") as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no layout: give every element a box so the canvas can tell a cell's middle from its edge.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 30, width: 100, height: 30, toJSON: () => ({}) } as DOMRect);
  act(() => subjectWeightUi.close());
});

describe("Studio canvas weight editor", () => {
  it("opens on a click on a module's weight, tries the value on the card and saves it in Amashuri", async () => {
    const { store, data, off } = setup("tvet", "tvet");
    const first = data.subjects[0];
    api.subjectWeights.mockResolvedValue(weightsFor("tvet", data.subjects.map((s) => ({ code: s.code, name: s.name, weight: s.weight ?? null }))));
    api.saveModuleWeight.mockResolvedValue({ id: 100, weight: 42, source: "mis", override_removed: null });

    clickCell(weightCell(first.code));
    await waitFor(() => expect(field()).toBeInTheDocument());
    expect(api.subjectWeights).toHaveBeenCalledWith(CLASS_ID);
    expect(field().value).toBe(String(first.weight));

    fireEvent.change(field(), { target: { value: "42" } });
    // The card shows the tried weight before anything is saved.
    await waitFor(() => expect(weightCell(first.code).textContent).toBe("42"));
    expect(api.saveModuleWeight).not.toHaveBeenCalled();
    // The field keeps what was typed while the card redraws.
    expect(field().value).toBe("42");

    fireEvent.click(screen.getByTestId("weight-save"));
    await waitFor(() => expect(api.saveModuleWeight).toHaveBeenCalledWith(100, 42));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(String(toast.success.mock.calls[0][0])).toMatch(/42 saved in Amashuri/);
    expect(store.getState().studio.sample.data!.subjects[0].weight).toBe(42);
    expect(screen.queryByTestId("weight-input")).not.toBeInTheDocument();
    off();
  });

  it("puts the card back when the editor is cancelled", async () => {
    const { store, data, off } = setup("tvet", "tvet");
    const first = data.subjects[0];
    api.subjectWeights.mockResolvedValue(weightsFor("tvet", data.subjects.map((s) => ({ code: s.code, name: s.name, weight: s.weight ?? null }))));
    clickCell(weightCell(first.code));
    await waitFor(() => expect(field()).toBeInTheDocument());
    fireEvent.change(field(), { target: { value: "77" } });
    await waitFor(() => expect(store.getState().studio.sample.data!.subjects[0].weight).toBe(77));
    fireEvent.click(screen.getByTestId("weight-cancel"));
    await waitFor(() => expect(screen.queryByTestId("weight-input")).not.toBeInTheDocument());
    expect(store.getState().studio.sample.data!.subjects[0].weight).toBe(first.weight);
    expect(api.saveModuleWeight).not.toHaveBeenCalled();
    off();
  });

  it("refuses a weight outside the limits and keeps Save off", async () => {
    const { data, off } = setup("tvet", "tvet");
    api.subjectWeights.mockResolvedValue(weightsFor("tvet", data.subjects.map((s) => ({ code: s.code, name: s.name, weight: s.weight ?? null }))));
    clickCell(weightCell(data.subjects[0].code));
    await waitFor(() => expect(field()).toBeInTheDocument());
    fireEvent.change(field(), { target: { value: "0" } });
    expect(screen.getByTestId("weight-save")).toBeDisabled();
    fireEvent.change(field(), { target: { value: "2.5" } });
    expect(screen.getByTestId("weight-save")).toBeDisabled();
    off();
  });

  it("gives the old weight back and says why when the save is refused", async () => {
    const { store, data, off } = setup("tvet", "tvet");
    const first = data.subjects[0];
    api.subjectWeights.mockResolvedValue(weightsFor("tvet", data.subjects.map((s) => ({ code: s.code, name: s.name, weight: s.weight ?? null }))));
    api.saveModuleWeight.mockRejectedValue({ response: { status: 403, data: { message: "Only people who manage modules can change a weight" } } });
    clickCell(weightCell(first.code));
    await waitFor(() => expect(field()).toBeInTheDocument());
    fireEvent.change(field(), { target: { value: "55" } });
    fireEvent.click(screen.getByTestId("weight-save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only people who manage modules can change a weight"));
    expect(store.getState().studio.sample.data!.subjects[0].weight).toBe(first.weight);
    off();
  });

  it("on a card with no weight column, a click on the subject's name edits its weight in the average", async () => {
    const { store, data, off } = setup("normal", "primary");
    const first = data.subjects[0];
    expect(document.querySelector("[data-weight]")).toBeNull();
    api.subjectWeights.mockResolvedValue(weightsFor("normal", data.subjects.map((s) => ({ code: s.code, name: s.name }))));
    api.saveSubjectWeight.mockResolvedValue({ subject_id: 100, weight: 2.5 });
    clickCell(nameCell(first.code));
    await waitFor(() => expect(field()).toBeInTheDocument());
    expect(field().value).toBe("1");
    fireEvent.change(field(), { target: { value: "2.5" } });
    fireEvent.click(screen.getByTestId("weight-save"));
    await waitFor(() => expect(api.saveSubjectWeight).toHaveBeenCalledWith(100, 2.5));
    await waitFor(() => expect(store.getState().studio.sample.data!.subjects[0].weight).toBe(2.5));
    expect(api.saveModuleWeight).not.toHaveBeenCalled();
    off();
  });

  it("asks for a real class when the made-up sample is showing", async () => {
    const { data, off } = setup("tvet", "tvet", { fallback: true });
    clickCell(weightCell(data.subjects[0].code));
    await waitFor(() => expect(toast.info).toHaveBeenCalled());
    expect(String(toast.info.mock.calls[0][0])).toMatch(/Pick a preview class/);
    expect(api.subjectWeights).not.toHaveBeenCalled();
    expect(screen.queryByTestId("weight-input")).not.toBeInTheDocument();
    off();
  });

  it("does nothing in preview mode", async () => {
    const { store, data, off } = setup("tvet", "tvet");
    act(() => void store.dispatch(A.viewChanged({ mode: "preview" })));
    clickCell(weightCell(data.subjects[0].code));
    expect(subjectWeightUi.current()).toBeNull();
    expect(api.subjectWeights).not.toHaveBeenCalled();
    off();
  });
});

describe("weight editor helpers", () => {
  const w = weightsFor("normal", [
    { code: "MAT", name: "Mathematics" },
    { code: "ENG", name: "English" },
  ]);
  it("matches a card subject by code, or by the S<id> key of a subject without a unique code", () => {
    expect(matchSubject(w, "ENG")?.subject_id).toBe(101);
    expect(matchSubject(w, "S100")?.name).toBe("Mathematics");
    expect(matchSubject(w, "ZZZ")).toBeNull();
  });
  it("a heavier subject pulls the overall figure towards its mark", () => {
    const def = presetDefinition("normal");
    const data = clone(DATASETS.primary);
    const view = { kind: "term", term: data.terms[0] } as never;
    const sid = data.students[0].id;
    const plain = overallOf(def, data, view, sid);
    const heavy = overallOf(def, { ...data, subjects: data.subjects.map((s, i) => (i === 0 ? { ...s, weight: 50 } : { ...s, weight: 1 })) }, view, sid);
    expect(plain).not.toBeNull();
    expect(heavy).not.toBeNull();
    expect(heavy).not.toBe(plain);
  });
  it("only a card that takes the plain mean, with a weight that is not 1, becomes weighted; module weights are left alone", () => {
    const normal = presetDefinition("normal");
    const data = clone(DATASETS.primary);
    expect(withSubjectWeights(normal, data)).toBe(normal);
    const weighted = { ...data, subjects: data.subjects.map((s, i) => (i === 0 ? { ...s, weight: 2 } : s)) };
    expect(withSubjectWeights(normal, weighted).calculation.overall.weighting).toBe("by_weight");
    const tvet = presetDefinition("tvet");
    expect(withSubjectWeights(tvet, clone(DATASETS.tvet))).toBe(tvet);
  });
});
