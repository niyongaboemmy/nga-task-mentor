/**
 * Studio slice + edit pipeline: draft edits, history / future undo-redo,
 * coalescing, selection, scope, save status per channel, conflicts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import reducer, { HISTORY_LIMIT, initialStudioState, studioActions as A } from "../../features/reportCardStudio/store/studioSlice";
import { COALESCE_MS, editDoc, editTheme, redo, undo } from "../../features/reportCardStudio/store/thunks";
import { applyPatches, changedAreas, diff, touchedRoots } from "../../features/reportCardStudio/store/patches";
import { hasUnsaved, overallSave, previewVersion } from "../../features/reportCardStudio/store/selectors";
import { loadedStore, makeDetail, makeStore, makeSummary } from "./fixtures";

describe("patches", () => {
  it("diff + applyPatches round-trip objects, arrays and removals", () => {
    const a = { x: 1, y: { z: [1, 2, 3] }, gone: "yes" };
    const b = { x: 2, y: { z: [1, 5, 3] }, added: { k: true } };
    const p = diff(a, b);
    expect(applyPatches(a, p)).toEqual(b);
    expect(applyPatches(b, diff(b, a))).toEqual(a);
    // unchanged branches keep identity (structural sharing)
    const c = { keep: { deep: 1 }, change: 1 };
    const out = applyPatches(c, diff(c, { keep: c.keep, change: 2 }));
    expect(out.keep).toBe(c.keep);
  });

  it("arrays of different length are replaced whole", () => {
    expect(diff({ a: [1, 2] }, { a: [1, 2, 3] })).toEqual([{ path: ["a"], value: [1, 2, 3] }]);
  });

  it("touchedRoots and changedAreas name the areas", () => {
    expect([...touchedRoots([{ path: ["draft", "layout"], value: 1 }, { path: ["brand", "accent"], value: "#000" }])]).toEqual(["draft", "brand"]);
    const d = makeDetail().draft;
    const e = JSON.parse(JSON.stringify(d));
    e.layout.blocks[0].hidden = true;
    e.calculation.decimals = 3;
    expect(changedAreas(d, e)).toEqual(expect.arrayContaining(["Blocks", "How marks are worked out"]));
  });
});

describe("studio slice reducers", () => {
  it("templateLoaded resets history, selection and save state", () => {
    const store = makeStore();
    store.dispatch(A.selectionSet({ type: "block", id: "b1" }));
    store.dispatch(A.templateLoaded({ detail: makeDetail(), brand: {}, brandEtag: null, step: 3 }));
    const s = store.getState().studio;
    expect(s.doc?.name).toBe("Hillside Academy termly card");
    expect(s.selection).toBeNull();
    expect(s.history).toEqual([]);
    expect(s.save.status).toBe("saved");
    expect(s.step).toBe(3);
    expect(s.load.status).toBe("ready");
    expect(s.draftEtag).toBe("etag-1");
  });

  it("templateLoading for another template clears the old document but keeps view and scope", () => {
    const store = loadedStore();
    store.dispatch(A.scopeSet("card"));
    store.dispatch(A.viewChanged({ device: "phone" }));
    store.dispatch(A.templateLoading({ templateId: 99 }));
    const s = store.getState().studio;
    expect(s.doc).toBeNull();
    expect(s.templateId).toBe(99);
    expect(s.scope).toBe("card");
    expect(s.view.device).toBe("phone");
    expect(s.load.status).toBe("loading");
  });

  it("selection, view, step and scope", () => {
    let s = reducer(initialStudioState, A.selectionSet({ type: "column", id: "period:0" }));
    expect(s.selection).toEqual({ type: "column", id: "period:0" });
    s = reducer(s, A.viewChanged({ mode: "preview" }));
    expect(s.selection).toBeNull(); // preview clears the selection
    s = reducer(s, A.stepSet(0));
    expect(s.step).toBe(1);
    s = reducer(s, A.stepSet(2.6));
    expect(s.step).toBe(3);
    s = reducer(s, A.scopeSet("card"));
    expect(s.scope).toBe("card");
    s = reducer(s, A.uiSet({ publishOpen: true }));
    expect(s.ui.publishOpen).toBe(true);
  });

  it("save status per channel: saving → saved, edits during the save stay idle", () => {
    const store = loadedStore();
    store.dispatch(editDoc("Rename", (d) => void (d.name = "Hillside new")));
    expect(store.getState().studio.save.rev).toBe(1);
    store.dispatch(A.saveStarted({ channel: "draft" }));
    expect(store.getState().studio.save.status).toBe("saving");
    const doc = store.getState().studio.doc!;
    store.dispatch(editDoc("Rename again", (d) => void (d.name = "Hillside newer")));
    store.dispatch(A.saveSucceeded({ channel: "draft", rev: 1, etag: "etag-2", at: "2026-11-21T00:00:00Z", savedDoc: doc }));
    let s = store.getState().studio;
    expect(s.save.status).toBe("idle"); // rev 2 still unsaved
    expect(s.draftEtag).toBe("etag-2");
    expect(hasUnsaved(s)).toBe(true);
    store.dispatch(A.saveSucceeded({ channel: "draft", rev: 2, etag: "etag-3", at: "2026-11-21T00:00:01Z", savedDoc: s.doc! }));
    s = store.getState().studio;
    expect(s.save.status).toBe("saved");
    expect(hasUnsaved(s)).toBe(false);
    expect(s.savedDoc?.name).toBe("Hillside newer");
  });

  it("retrying / offline / error / conflict and the overall worst status", () => {
    let s = reducer(initialStudioState, A.saveRetrying({ channel: "brand", attempt: 2, error: "down" }));
    expect(s.brandSave).toMatchObject({ status: "retrying", attempt: 2, error: "down" });
    expect(overallSave(s).status).toBe("retrying");
    s = reducer(s, A.saveOffline({ channel: "draft" }));
    expect(overallSave(s).status).toBe("offline");
    s = reducer(s, A.saveFailed({ channel: "brand", error: "bad" }));
    expect(overallSave(s).status).toBe("error");
    s = reducer(s, A.conflictDetected({ channel: "draft", theirs: null }));
    expect(overallSave(s).status).toBe("conflict");
    expect(s.conflict).toBeNull(); // no server copy, no dialog data
  });

  it("conflict: Keep mine adopts their etag and saves again; Use theirs replaces the draft and clears history", () => {
    const store = loadedStore();
    store.dispatch(editDoc("Rename", (d) => void (d.name = "Mine")));
    const theirs = makeDetail({ template: { name: "Theirs" }, etag: "etag-theirs" });
    store.dispatch(A.conflictDetected({ channel: "draft", theirs }));
    expect(store.getState().studio.conflict?.theirs.etag).toBe("etag-theirs");
    const rev = store.getState().studio.save.rev;
    store.dispatch(A.conflictKeepMine());
    let s = store.getState().studio;
    expect(s.draftEtag).toBe("etag-theirs");
    expect(s.save.status).toBe("idle");
    expect(s.save.rev).toBe(rev + 1);
    expect(s.doc?.name).toBe("Mine");
    expect(s.conflict).toBeNull();

    store.dispatch(A.conflictDetected({ channel: "draft", theirs }));
    store.dispatch(A.conflictUseTheirs());
    s = store.getState().studio;
    expect(s.doc?.name).toBe("Theirs");
    expect(s.history).toEqual([]);
    expect(s.save.status).toBe("saved");
    expect(hasUnsaved(s)).toBe(false);
  });

  it("previewVersion is the next version while there are unpublished edits", () => {
    expect(previewVersion({ template: makeSummary({ status: "draft", current_version: null }) })).toBe(1);
    expect(previewVersion({ template: makeSummary({ status: "active", current_version: 3, has_unpublished_edits: false }) })).toBe(3);
    expect(previewVersion({ template: makeSummary({ status: "active", current_version: 3, has_unpublished_edits: true }) })).toBe(4);
  });
});

describe("edit pipeline, undo / redo", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-11-29T08:00:00Z") }));
  afterEach(() => vi.useRealTimers());

  it("an edit pushes one history entry and clears the future; undo / redo walk it", () => {
    const store = loadedStore();
    const before = store.getState().studio.doc!;
    const entry = store.dispatch(editDoc("Hide first block", (d) => void (d.draft.layout.blocks[0].hidden = true)));
    expect(entry?.label).toBe("Hide first block");
    let s = store.getState().studio;
    expect(s.history).toHaveLength(1);
    expect(s.doc!.draft.layout.blocks[0].hidden).toBe(true);
    expect(store.dispatch(undo())).toBe("Hide first block");
    s = store.getState().studio;
    expect(s.doc).toEqual(before);
    expect(s.future).toHaveLength(1);
    expect(store.dispatch(redo())).toBe("Hide first block");
    expect(store.getState().studio.doc!.draft.layout.blocks[0].hidden).toBe(true);
    // a new edit after undo drops the future
    store.dispatch(undo());
    store.dispatch(editDoc("Rename", (d) => void (d.name = "X")));
    expect(store.getState().studio.future).toEqual([]);
    expect(store.dispatch(redo())).toBeNull();
  });

  it("no-op edits and read-only Studios record nothing", () => {
    const store = loadedStore();
    expect(store.dispatch(editDoc("Nothing", () => undefined))).toBeNull();
    store.dispatch(A.readOnlySet(true));
    expect(store.dispatch(editDoc("Rename", (d) => void (d.name = "X")))).toBeNull();
    expect(store.getState().studio.history).toHaveLength(0);
    expect(store.dispatch(undo())).toBeNull();
  });

  it("undo / redo bump the revision of the channel they touch", () => {
    const store = loadedStore();
    store.dispatch(editDoc("Brand", (d) => void (d.brand.accent = "#1e40af")));
    expect(store.getState().studio.brandSave.rev).toBe(1);
    expect(store.getState().studio.save.rev).toBe(0);
    store.dispatch(undo());
    expect(store.getState().studio.brandSave.rev).toBe(2);
    store.dispatch(redo());
    expect(store.getState().studio.brandSave.rev).toBe(3);
    expect(store.getState().studio.save.rev).toBe(0);
  });

  it("edits with the same key within the coalesce window merge into one undo step", () => {
    const store = loadedStore();
    const start = store.getState().studio.doc!.draft.structure;
    store.dispatch(editDoc("Decimals", (d) => void (d.draft.structure.components[0].weight = 1), { key: "dec" }));
    vi.advanceTimersByTime(COALESCE_MS - 200);
    store.dispatch(editDoc("Decimals", (d) => void (d.draft.structure.components[0].weight = 2), { key: "dec" }));
    expect(store.getState().studio.history).toHaveLength(1);
    store.dispatch(undo());
    expect(store.getState().studio.doc!.draft.structure).toEqual(start);
    // after the window a new step starts
    store.dispatch(redo());
    vi.advanceTimersByTime(COALESCE_MS + 10);
    store.dispatch(editDoc("Decimals", (d) => void (d.draft.structure.components[0].weight = 0), { key: "dec" }));
    expect(store.getState().studio.history).toHaveLength(2);
  });

  it("history is capped at HISTORY_LIMIT", () => {
    const store = loadedStore();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) store.dispatch(editDoc(`n${i}`, (d) => void (d.name = `Name ${i}`)));
    const s = store.getState().studio;
    expect(s.history).toHaveLength(HISTORY_LIMIT);
    expect(s.history[0].label).toBe("n5");
  });

  it("editTheme writes to the school brand or to this card's overrides by scope", () => {
    const store = loadedStore();
    store.dispatch(editTheme("Accent", (t) => void (t.accent = "#1e3a8a")));
    expect(store.getState().studio.doc!.brand.accent).toBe("#1e3a8a");
    expect(store.getState().studio.doc!.draft.layout.theme?.accent).toBeUndefined();
    store.dispatch(A.scopeSet("card"));
    store.dispatch(editTheme("Accent", (t) => void (t.accent = "#2563eb")));
    expect(store.getState().studio.doc!.draft.layout.theme?.accent).toBe("#2563eb");
    expect(store.getState().studio.doc!.brand.accent).toBe("#1e3a8a");
    expect(store.getState().studio.save.rev).toBe(1);
    expect(store.getState().studio.brandSave.rev).toBe(1);
  });
});
