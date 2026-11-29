/**
 * Renders Studio parts inside a store + StudioActionsContext like the shell
 * does, with spy actions whose edits go through the real edit pipeline.
 */
import type { ReactElement, ReactNode } from "react";
import { configure, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { StudioActionsContext, type StudioActions } from "../../features/reportCardStudio/shell/actionsContext";
import { studioActions as A } from "../../features/reportCardStudio/store/studioSlice";
import { applyEngineFix, applyEngineFixes, editDoc, editTheme, redo, undo } from "../../features/reportCardStudio/store/thunks";
import { loadedStore, type TestStore } from "./fixtures";

// The suites share the machine with other runs: give async queries more room than the 1 s default.
configure({ asyncUtilTimeout: 5000 });

// jsdom gaps the Studio relies on.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function scrollIntoView() {};
if (typeof window !== "undefined" && !window.matchMedia)
  window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
if (typeof window !== "undefined" && !("ResizeObserver" in window))
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

export function makeActions(store: TestStore): StudioActions {
  const a: StudioActions = {
    edit: vi.fn((label, recipe, opts = {}) => !!store.dispatch(editDoc(label, recipe, opts))),
    editTheme: vi.fn((label, recipe, opts = {}) => !!store.dispatch(editTheme(label, recipe, opts))),
    undo: vi.fn(() => void store.dispatch(undo())),
    redo: vi.fn(() => void store.dispatch(redo())),
    applyFix: vi.fn((fix) => !!store.dispatch(applyEngineFix(fix))),
    applyFixes: vi.fn((fixes) => store.dispatch(applyEngineFixes(fixes, "all")).applied),
    goStep: vi.fn((n) => void store.dispatch(A.stepSet(n))),
    nextStep: vi.fn(() => void store.dispatch(A.stepSet(store.getState().studio.step + 1))),
    prevStep: vi.fn(() => void store.dispatch(A.stepSet(store.getState().studio.step - 1))),
    select: vi.fn((sel) => void store.dispatch(A.selectionSet(sel))),
    setMode: vi.fn((mode) => void store.dispatch(A.viewChanged({ mode }))),
    setDevice: vi.fn((device) => void store.dispatch(A.viewChanged({ device }))),
    setCard: vi.fn((card) => void store.dispatch(A.viewChanged({ card }))),
    stepLearner: vi.fn(),
    setZoom: vi.fn((zoom) => void store.dispatch(A.viewChanged({ zoom }))),
    toggleProblems: vi.fn(() => void store.dispatch(A.viewChanged({ problems: !store.getState().studio.view.problems }))),
    setScope: vi.fn((scope) => void store.dispatch(A.scopeSet(scope))),
    openPalette: vi.fn(),
    openKeyboardMap: vi.fn(),
    openPublish: vi.fn(() => void store.dispatch(A.uiSet({ publishOpen: true }))),
    openFullScreen: vi.fn(),
    closeFullScreen: vi.fn(),
    openGuide: vi.fn(),
    openProperties: vi.fn(),
    closeOverlays: vi.fn(),
    goTemplates: vi.fn(),
    retrySample: vi.fn(),
    chooseClass: vi.fn(),
    flush: vi.fn(async () => true),
    retrySave: vi.fn(),
    showExplain: vi.fn(),
  };
  return a;
}

export function renderStudio(ui: ReactElement, { store = loadedStore(), actions }: { store?: TestStore; actions?: StudioActions } = {}) {
  const acts = actions ?? makeActions(store);
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>
      <MemoryRouter>
        <StudioActionsContext.Provider value={acts}>{children}</StudioActionsContext.Provider>
      </MemoryRouter>
    </Provider>
  );
  const view = render(ui, { wrapper: Wrapper });
  return { ...view, store, actions: acts };
}
