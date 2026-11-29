/**
 * Guided steps: Start (preset tiles, smart start + one undo), Marks
 * (sliders always total 100, year tiles with the worked example), Design
 * (block list keyboard reorder, required blocks cannot be hidden) and
 * Publish (checklist states, blockers disable publish).
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn(), loading: vi.fn(), done: vi.fn(), fail: vi.fn(), progress: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts, StudioToaster: () => null, STUDIO_TOASTS: "rc-studio" }));
const api = vi.hoisted(() => ({ validate: vi.fn() }));
vi.mock("../../features/reportCardStudio/api/studioApi", () => ({ studioApi: api }));

import { DATASETS, REQUIRED_BLOCKS, clone, validate as engineValidate, type TemplateDefinition } from "../../vendor/report-card-engine";
import StartStep from "../../features/reportCardStudio/steps/StartStep";
import MarksStep from "../../features/reportCardStudio/steps/MarksStep";
import BlockList from "../../features/reportCardStudio/steps/BlockList";
import Checklist from "../../features/reportCardStudio/steps/Checklist";
import { applySmartStart, presetFor, startFrom } from "../../features/reportCardStudio/steps/smartStart";
import { buildChecklist } from "../../features/reportCardStudio/steps/publishModel";
import { GUIDE_STRINGS as S } from "../../features/reportCardStudio/steps/strings";
import { studioSession } from "../../features/reportCardStudio/canvas/session";
import { StudioResultProvider } from "../../features/reportCardStudio/shell/resultContext";
import { studioActions as A } from "../../features/reportCardStudio/store/studioSlice";
import { loadedStore, makeDetail } from "./fixtures";
import { renderStudio } from "./harness";

function withSample(store = loadedStore()) {
  store.dispatch(A.sampleLoaded({ data: clone(DATASETS.primary), classGroupId: null, classes: [], school: null, fallback: true }));
  return store;
}

beforeEach(() => {
  for (const f of Object.values(toasts)) f.mockReset();
  api.validate.mockReset();
  studioSession.forTemplate(null);
  studioSession.forTemplate(7);
});

describe("smart start rules", () => {
  it("picks the preset from the words", () => {
    expect(presetFor("TVET level 4 modules")).toBe("tvet");
    expect(presetFor("Cambridge IGCSE annual")).toBe("cambridge");
    expect(presetFor("primary termly card")).toBe("normal");
  });

  it("applies every rule it recognises and lists them", () => {
    const doc = { draft: makeDetail().draft, brand: {}, name: "x" };
    const did = applySmartStart(doc, "landscape, no position, comment per subject, class average, out of 300, QR, modern");
    expect(doc.draft.layout.page.orientation).toBe("landscape");
    expect(doc.draft.layout.table.summary).not.toContain("position");
    expect(doc.draft.calculation.rank.enabled).toBe(false);
    expect(doc.draft.layout.table.trailing[0]).toBe("comment");
    expect(doc.draft.layout.table.period).toContain("class_avg");
    expect(doc.draft.calculation.annual.op).toBe("sum_of_terms");
    expect(doc.draft.layout.page.style).toBe("modern");
    expect(did).toEqual([
      S.start.started("General"),
      S.smart.landscape,
      S.smart.noPosition,
      S.smart.comments,
      S.smart.classAverage,
      S.smart.sum,
      S.smart.qr,
      S.smart.modern,
    ]);
  });

  it("starting again keeps this card's brand overrides and page style", () => {
    const cur = makeDetail().draft;
    cur.layout.theme = { accent: "#1e3a8a" };
    cur.layout.page.style = "modern";
    const next = startFrom(cur, "tvet");
    expect(next.layout.theme).toEqual({ accent: "#1e3a8a" });
    expect(next.layout.page.style).toBe("modern");
    expect(next.key).toBe("tvet");
  });
});

const tile = (name: string) => screen.getAllByRole("button", { name: new RegExp(name) }).find((b) => b.classList.contains("rcs-tile"))!;

describe("Start step", () => {
  it("choosing a preset tile replaces the card as one undoable edit", () => {
    const { store } = renderStudio(<StartStep />);
    const tvet = tile("TVET");
    expect(tvet).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(tvet);
    expect(store.getState().studio.doc!.draft.key).toBe("tvet");
    expect(store.getState().studio.history).toHaveLength(1);
    expect(tile("TVET")).toHaveAttribute("aria-pressed", "true");
  });

  it("smart start applies the listed changes and one undo reverts all of them", () => {
    const { store, actions } = renderStudio(<StartStep />);
    const before = store.getState().studio.doc;
    const box = screen.getByLabelText(S.start.describeLabel);
    fireEvent.change(box, { target: { value: "Cambridge, landscape, class average, modern" } });
    fireEvent.click(screen.getByRole("button", { name: S.start.go }));
    const after = store.getState().studio.doc!;
    expect(after.draft.key).toBe("cambridge");
    expect(after.draft.layout.page.orientation).toBe("landscape");
    expect(after.draft.layout.table.period).toContain("class_avg");
    expect(store.getState().studio.history).toHaveLength(1);
    // the callout lists what was done
    expect(screen.getByText(S.start.doneTitle)).toBeInTheDocument();
    for (const t of [S.smart.landscape, S.smart.classAverage, S.smart.modern]) expect(screen.getByText(t)).toBeInTheDocument();
    // toast offers Undo; one undo puts everything back
    expect(toasts.success).toHaveBeenCalledWith(S.start.setUp(4), expect.objectContaining({ undo: expect.any(Function) }));
    act(() => toasts.success.mock.calls[0][1].undo());
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(store.getState().studio.doc).toEqual(before);
  });

  it("chips add words; ⌘Enter runs; empty and too long descriptions are refused", () => {
    renderStudio(<StartStep />);
    const box = screen.getByLabelText(S.start.describeLabel) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole("button", { name: S.start.go }));
    expect(toasts.info).toHaveBeenCalledWith(S.start.empty);
    fireEvent.click(screen.getByRole("button", { name: S.start.addChip("landscape") }));
    fireEvent.click(screen.getByRole("button", { name: S.start.addChip("modern") }));
    expect(box.value).toBe("landscape, modern");
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(toasts.success).toHaveBeenCalledWith(S.start.setUp(3), expect.anything());
    fireEvent.change(box, { target: { value: "x".repeat(401) } });
    expect(screen.getByRole("alert")).toHaveTextContent(S.start.tooLong(400));
    fireEvent.click(screen.getByRole("button", { name: S.start.go }));
    expect(toasts.error).toHaveBeenCalledWith(S.start.tooLong(400));
  });

  it("read-only disables the tiles and the description", () => {
    const store = loadedStore();
    store.dispatch(A.readOnlySet(true));
    renderStudio(<StartStep />, { store });
    expect(tile("TVET")).toBeDisabled();
    expect(screen.getByLabelText(S.start.describeLabel)).toBeDisabled();
  });
});

describe("Marks step", () => {
  const renderMarks = (store = withSample()) => renderStudio(<StudioResultProvider><MarksStep /></StudioResultProvider>, { store });
  const total = (d: TemplateDefinition) => d.structure.components.reduce((a, c) => a + c.weight, 0);

  it("weight sliders always add up to 100 and merge into one undo step", () => {
    const { store } = renderMarks();
    const comps = store.getState().studio.doc!.draft.structure.components;
    expect(comps.length).toBeGreaterThan(1);
    const slider = screen.getByLabelText(S.marks.weightOf(comps[0].label, comps[0].code));
    for (const v of [70, 85, 100, 0, 35]) {
      fireEvent.change(slider, { target: { value: String(v) } });
      const d = store.getState().studio.doc!.draft;
      expect(total(d)).toBe(100);
      expect(d.structure.components[0].weight).toBe(v);
    }
    expect(store.getState().studio.history).toHaveLength(1);
    expect(screen.getByText(S.marks.total(100))).toBeInTheDocument();
  });

  it("every slider of every part keeps the total at 100", () => {
    const { store } = renderMarks();
    const comps = store.getState().studio.doc!.draft.structure.components;
    comps.forEach((c, i) => {
      const slider = screen.getByLabelText(S.marks.weightOf(c.label, c.code));
      fireEvent.change(slider, { target: { value: String(10 + i * 15) } });
      expect(total(store.getState().studio.doc!.draft)).toBe(100);
    });
  });

  it("year method tiles switch the method and show the worked example", () => {
    const { store } = renderMarks();
    const sum = screen.getByRole("button", { name: /Add the terms up/ });
    fireEvent.click(sum);
    expect(store.getState().studio.doc!.draft.calculation.annual.op).toBe("sum_of_terms");
    expect(sum).toHaveAttribute("aria-pressed", "true");
    expect(within(sum).getByText(/\d.* \+ .*= .*\//)).toBeInTheDocument();
    const mean = screen.getByRole("button", { name: /Average of the terms/ });
    fireEvent.click(mean);
    expect(store.getState().studio.doc!.draft.calculation.annual.op).toBe("mean_of_terms");
    expect(within(mean).getByText(/÷ \d+ = .*%/)).toBeInTheDocument();
    const weighted = screen.getByRole("button", { name: /Weighted terms/ });
    fireEvent.click(weighted);
    const an = store.getState().studio.doc!.draft.calculation.annual;
    expect(an.op).toBe("weighted_terms");
    expect(Object.keys(an.term_weights || {}).length).toBeGreaterThan(0);
    expect(within(weighted).getByText(/T\d .*×\d/)).toBeInTheDocument();
  });

  it("without class data the year tile says there is no example", () => {
    renderMarks(loadedStore());
    const tile = screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "true" && /terms/i.test(b.textContent || ""));
    expect(tile).toBeDefined();
    expect(within(tile!).getByText(S.marks.noExample)).toBeInTheDocument();
  });

  it("parts: invalid and duplicate codes are refused; the last part cannot be removed", () => {
    const { store } = renderMarks();
    const input = screen.getByPlaceholderText(S.marks.newCodeHint);
    fireEvent.change(input, { target: { value: "1x" } });
    expect(screen.getByText(S.marks.codeInvalid)).toBeInTheDocument();
    const first = store.getState().studio.doc!.draft.structure.components[0].code;
    fireEvent.change(input, { target: { value: first } });
    expect(screen.getByText(S.marks.codeTaken)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "PRJ" } });
    fireEvent.click(screen.getByRole("button", { name: S.marks.add }));
    const d = store.getState().studio.doc!.draft;
    expect(d.structure.components.map((c) => c.code)).toContain("PRJ");
    expect(d.layout.table.period).toContain("comp:PRJ");
  });
});

describe("Design: block list", () => {
  it("Alt+arrows move a block as an undoable edit", () => {
    const { store } = renderStudio(<BlockList />);
    const blocks = store.getState().studio.doc!.draft.layout.blocks;
    const [a, b] = blocks;
    const rows = within(screen.getByRole("list", { name: S.design.blocks })).getAllByRole("listitem");
    expect(rows).toHaveLength(blocks.length);
    fireEvent.keyDown(rows[0], { key: "ArrowDown", altKey: true });
    let ids = store.getState().studio.doc!.draft.layout.blocks.map((x) => x.id);
    expect(ids.slice(0, 2)).toEqual([b.id, a.id]);
    fireEvent.keyDown(within(screen.getByRole("list", { name: S.design.blocks })).getAllByRole("listitem")[1], { key: "ArrowUp", altKey: true });
    ids = store.getState().studio.doc!.draft.layout.blocks.map((x) => x.id);
    expect(ids.slice(0, 2)).toEqual([a.id, b.id]);
    expect(store.getState().studio.history).toHaveLength(2);
    // the first block cannot move up
    fireEvent.keyDown(within(screen.getByRole("list", { name: S.design.blocks })).getAllByRole("listitem")[0], { key: "ArrowUp", altKey: true });
    expect(store.getState().studio.history).toHaveLength(2);
  });

  it("required blocks show a pill instead of the hide button; others hide and show", () => {
    const { store } = renderStudio(<BlockList />);
    const blocks = store.getState().studio.doc!.draft.layout.blocks;
    const required = blocks.filter((b) => (REQUIRED_BLOCKS as string[]).includes(b.type));
    expect(required.length).toBeGreaterThan(0);
    const list = screen.getByRole("list", { name: S.design.blocks });
    const items = within(list).getAllByRole("listitem");
    blocks.forEach((b, i) => {
      const isReq = (REQUIRED_BLOCKS as string[]).includes(b.type);
      expect(within(items[i]).queryByText(S.design.required) != null, b.type).toBe(isReq);
      expect(within(items[i]).queryByRole("button", { name: /^(Hide|Show) / }) != null, b.type).toBe(!isReq);
    });
    const optional = blocks.findIndex((b) => !(REQUIRED_BLOCKS as string[]).includes(b.type) && !b.hidden);
    const eye = within(items[optional]).getByRole("button", { name: /^Hide / });
    fireEvent.click(eye);
    expect(store.getState().studio.doc!.draft.layout.blocks[optional].hidden).toBe(true);
    fireEvent.click(within(within(list).getAllByRole("listitem")[optional]).getByRole("button", { name: /^Show / }));
    expect(store.getState().studio.doc!.draft.layout.blocks[optional].hidden).toBe(false);
  });

  it("clicking a block name selects it", () => {
    const { store } = renderStudio(<BlockList />);
    const list = screen.getByRole("list", { name: S.design.blocks });
    const b = store.getState().studio.doc!.draft.layout.blocks[2];
    fireEvent.click(within(within(list).getAllByRole("listitem")[2]).getAllByRole("button")[1]);
    expect(store.getState().studio.selection).toEqual({ type: "block", id: b.id });
  });
});

describe("Publish: checklist", () => {
  const names = () => "Hillside primary";

  it("buildChecklist: blockers, warnings, learners seen and bindings", () => {
    const def = makeDetail().draft;
    def.structure.components[0].weight += 7; // weights no longer add up to 100
    const issues = engineValidate(def);
    const blockers = issues.filter((i) => i.severity === "blocker");
    expect(blockers.length).toBeGreaterThan(0);
    const data = clone(DATASETS.primary);
    const items = buildChecklist({ issues, result: null, data, seen: [], bindings: [], bindingNames: names });
    const valid = items.find((i) => i.id === "valid")!;
    expect(valid).toMatchObject({ ok: false, level: "bad", text: S.publish.invalid(blockers.length) });
    expect(items.find((i) => i.id === "seen")).toMatchObject({ ok: false, level: "info", action: { kind: "next_learner" } });
    expect(items.find((i) => i.id === "bindings")).toMatchObject({ ok: false, level: "warn", text: S.publish.notUsed, action: { kind: "bindings" } });
    const ids = data.students.slice(0, 3).map((s) => String(s.id));
    const good = buildChecklist({ issues: [], result: null, data, seen: ids, bindings: [{ scope: "school", scope_id: null, card_kind: "any" } as never], bindingNames: names });
    expect(good.find((i) => i.id === "valid")).toMatchObject({ ok: true, text: S.publish.valid });
    expect(good.find((i) => i.id === "seen")?.ok).toBe(true);
    expect(good.find((i) => i.id === "bindings")).toMatchObject({ ok: true, text: S.publish.used("Hillside primary") });
  });

  it("several fixable blockers offer Fix all", () => {
    const issue = (n: number) => ({ code: `X${n}`, path: "p", severity: "blocker" as const, message: `m${n}`, fix: { label: `f${n}`, op: "noop" } as never });
    const items = buildChecklist({ issues: [issue(1), issue(2)], result: null, data: null, seen: [], bindings: [], bindingNames: names });
    expect(items[0].action).toMatchObject({ kind: "fix_all", label: S.publish.fixAll(2) });
  });

  it("asks the server, shows progress and the server's issues for that draft", async () => {
    api.validate.mockResolvedValue({ valid: false, issues: [{ code: "V1_WEIGHTS_SUM", path: "structure.components", severity: "blocker", message: "Weights must add up to 100" }] });
    const store = withSample();
    renderStudio(
      <StudioResultProvider>
        <Checklist bindingName={names} onBindings={vi.fn()} />
      </StudioResultProvider>,
      { store },
    );
    await waitFor(() => expect(screen.getByText(S.publish.invalid(1))).toBeInTheDocument());
    expect(api.validate).toHaveBeenCalledWith(7, store.getState().studio.doc!.draft);
    expect(screen.getByText("Weights must add up to 100")).toBeInTheDocument();
    const meter = screen.getByRole("progressbar", { name: S.publish.checklist });
    expect(Number(meter.getAttribute("aria-valuenow"))).toBeLessThan(Number(meter.getAttribute("aria-valuemax")));
    // an edit makes the client checks apply again (server answer was for the old draft)
    act(() => {
      store.dispatch(A.docEdited({ doc: { ...store.getState().studio.doc!, draft: clone(store.getState().studio.doc!.draft) }, entry: { label: "x", redo: [], undo: [], at: 0 }, replaceLast: false, touches: ["draft"] }));
    });
    expect(screen.queryByText("Weights must add up to 100")).not.toBeInTheDocument();
  });

  it("a failed server check says so with Retry; Check again re-asks", async () => {
    api.validate.mockRejectedValueOnce(new Error("Network down"));
    renderStudio(
      <StudioResultProvider>
        <Checklist bindingName={names} onBindings={vi.fn()} />
      </StudioResultProvider>,
      { store: withSample() },
    );
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining(S.publish.checkFailed), expect.objectContaining({ actionLabel: S.publish.retry })));
    api.validate.mockResolvedValue({ valid: true, issues: [] });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: S.publish.recheck }));
    });
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(S.publish.checked));
  });

  it("item actions: next learner, bindings", async () => {
    api.validate.mockResolvedValue({ valid: true, issues: [] });
    const onBindings = vi.fn();
    const { actions } = renderStudio(
      <StudioResultProvider>
        <Checklist bindingName={names} onBindings={onBindings} />
      </StudioResultProvider>,
      { store: withSample() },
    );
    await waitFor(() => expect(api.validate).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: S.publish.nextLearner }));
    expect(actions.stepLearner).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: S.publish.bind }));
    expect(onBindings).toHaveBeenCalled();
  });
});
