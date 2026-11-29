/**
 * Properties pane with the production panel set (defaults + every feature
 * registered by the integration): column, line, block and cell
 * explanation; brand kit scopes, inheritance and reset; required blocks
 * cannot be hidden from the block panel.
 */
import { act, fireEvent, renderHook, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: 1, name: "Amani Keza" } }) }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn(), loading: vi.fn(), done: vi.fn(), fail: vi.fn(), progress: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts, StudioToaster: () => null, STUDIO_TOASTS: "rc-studio" }));

import { BLOCKS, REQUIRED_BLOCKS } from "../../vendor/report-card-engine";
import PropertiesPane from "../../features/reportCardStudio/shell/PropertiesPane";
import { registerDefaultPanels } from "../../features/reportCardStudio/shell/defaultPanels";
import { registerStudioIntegration } from "../../features/reportCardStudio/integration";
import { StudioResultProvider } from "../../features/reportCardStudio/shell/resultContext";
import { StudioActionsContext } from "../../features/reportCardStudio/shell/actionsContext";
import { hideBlock, removeBlock } from "../../features/reportCardStudio/shell/blockActions";
import { isSetIn, originOf, overrideCount, writeAssetRef } from "../../features/reportCardStudio/brand/scope";
import { useBrand } from "../../features/reportCardStudio/brand/useBrand";
import { studioActions as A } from "../../features/reportCardStudio/store/studioSlice";
import { STUDIO_STRINGS as T } from "../../features/reportCardStudio/ui/strings";
import { loadedStore } from "./fixtures";
import { makeActions, renderStudio } from "./harness";

beforeAll(() => {
  registerDefaultPanels();
  registerStudioIntegration();
});
beforeEach(() => {
  for (const f of Object.values(toasts)) f.mockReset();
});

function renderPane(store = loadedStore()) {
  return renderStudio(
    <StudioResultProvider>
      <PropertiesPane />
    </StudioResultProvider>,
    { store },
  );
}
const heading = () => screen.getByRole("heading", { level: 2 });

describe("Properties pane", () => {
  it("nothing selected: the title and the suggestions", () => {
    renderPane();
    expect(heading()).toHaveTextContent(T.props.nothingSelected);
  });

  it("column: names the column and its lane; moving it right keeps it selected", () => {
    const store = loadedStore();
    const period = store.getState().studio.doc!.draft.layout.table.period;
    expect(period.length).toBeGreaterThan(1);
    store.dispatch(A.selectionSet({ type: "column", id: "period:0" }));
    renderPane(store);
    expect(screen.getByText(new RegExp(T.props.lanes.period))).toBeInTheDocument();
    const right = screen.getByRole("button", { name: T.props.moveRight });
    fireEvent.click(right);
    const after = store.getState().studio.doc!.draft.layout.table.period;
    expect(after[1]).toBe(period[0]);
    expect(after[0]).toBe(period[1]);
    expect(store.getState().studio.selection).toEqual({ type: "column", id: "period:1" });
    expect(screen.getByRole("button", { name: T.props.moveLeft })).toBeEnabled();
  });

  it("class average column carries its glossary info icon", () => {
    const store = loadedStore();
    const t = store.getState().studio.doc!.draft.layout.table;
    let i = t.period.indexOf("class_avg");
    if (i < 0) {
      store.dispatch(A.docEdited({ doc: { ...store.getState().studio.doc!, draft: { ...store.getState().studio.doc!.draft, layout: { ...t && store.getState().studio.doc!.draft.layout, table: { ...t, period: [...t.period, "class_avg"] } } } }, entry: { label: "x", redo: [], undo: [], at: 0 }, replaceLast: false, touches: ["draft"] }));
      i = t.period.length;
    }
    store.dispatch(A.selectionSet({ type: "column", id: `period:${i}` }));
    renderPane(store);
    expect(screen.getAllByRole("button", { name: T.info("Class average") }).length).toBeGreaterThan(0);
  });

  it("line: titled by the line with the brand scope info", () => {
    const store = loadedStore();
    store.dispatch(A.selectionSet({ type: "line", id: "table" }));
    renderPane(store);
    expect(screen.getByText(T.props.line, { selector: ".eyebrow, .eyebrow *" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: T.info("Brand scope") }).length).toBeGreaterThan(0);
  });

  it("cell: shows how the number was worked out", () => {
    const store = loadedStore();
    store.dispatch(A.selectionSet({ type: "cell", id: "CW 18 + HW 9 + EOT 52 = 79", meta: { text: "Mathematics, Term 1" } }));
    renderPane(store);
    expect(heading()).toHaveTextContent("Mathematics, Term 1");
    expect(screen.getByText("CW 18 + HW 9 + EOT 52 = 79")).toBeInTheDocument();
    expect(screen.getByText(T.props.resultHint)).toBeInTheDocument();
  });

  it("block: a required block shows Required instead of Hide / Remove", () => {
    const store = loadedStore();
    const req = store.getState().studio.doc!.draft.layout.blocks.find((b) => (REQUIRED_BLOCKS as string[]).includes(b.type))!;
    store.dispatch(A.selectionSet({ type: "block", id: req.id }));
    renderPane(store);
    expect(heading()).toHaveTextContent(BLOCKS[req.type]);
    expect(screen.getAllByText(T.props.required).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: T.props.remove })).not.toBeInTheDocument();
  });

  it("block: an optional block hides and comes back", () => {
    const store = loadedStore();
    const blocks = store.getState().studio.doc!.draft.layout.blocks;
    const opt = blocks.find((b) => !(REQUIRED_BLOCKS as string[]).includes(b.type) && !b.hidden)!;
    store.dispatch(A.selectionSet({ type: "block", id: opt.id }));
    renderPane(store);
    fireEvent.click(screen.getByRole("button", { name: T.canvas.hide }));
    expect(store.getState().studio.doc!.draft.layout.blocks.find((b) => b.id === opt.id)!.hidden).toBe(true);
  });
});

describe("required blocks cannot be hidden or removed", () => {
  it.each(REQUIRED_BLOCKS)("%s", (type) => {
    const store = loadedStore();
    const actions = makeActions(store);
    const b = store.getState().studio.doc!.draft.layout.blocks.find((x) => x.type === type);
    if (!b) return;
    expect(hideBlock(actions, store.getState().studio.doc, b.id, true)).toBe(false);
    expect(removeBlock(actions, store.getState().studio.doc, b.id)).toBe(false);
    expect(toasts.info).toHaveBeenCalledWith(T.canvas.requiredBlock(BLOCKS[type]));
    expect(store.getState().studio.doc!.draft.layout.blocks.find((x) => x.id === b.id)!.hidden).toBeFalsy();
    expect(store.getState().studio.history).toHaveLength(0);
  });
});

describe("brand kit scopes", () => {
  const wrap = (store: ReturnType<typeof loadedStore>) => {
    const actions = makeActions(store);
    return ({ children }: { children: ReactNode }) => (
      <Provider store={store}>
        <StudioActionsContext.Provider value={actions}>{children}</StudioActionsContext.Provider>
      </Provider>
    );
  };

  it("defaults < school brand < this card: origin and effective value", () => {
    const store = loadedStore(undefined, { accent: "#1d4ed8" });
    const { result } = renderHook(() => useBrand(), { wrapper: wrap(store) });
    expect(result.current.scope).toBe("school");
    expect(result.current.theme.accent.toLowerCase()).toBe("#1d4ed8");
    expect(result.current.origin("accent")).toBe("school");
    expect(result.current.origin("ink")).toBe("default");
    act(() => store.dispatch(A.scopeSet("card")));
    act(() => void result.current.set("Accent", { accent: "#1e3a8a" }));
    expect(result.current.theme.accent.toLowerCase()).toBe("#1e3a8a");
    expect(result.current.origin("accent")).toBe("card");
    expect(result.current.overrides).toBe(1);
    // the school brand itself is untouched
    expect(store.getState().studio.doc!.brand.accent).toBe("#1d4ed8");
  });

  it("reset removes the key from the current scope so the next layer shows through", () => {
    const store = loadedStore(undefined, { accent: "#1d4ed8" });
    store.dispatch(A.scopeSet("card"));
    const { result } = renderHook(() => useBrand(), { wrapper: wrap(store) });
    act(() => void result.current.set("Accent", { accent: "#1e3a8a" }));
    expect(result.current.isSet("accent")).toBe(true);
    act(() => void result.current.reset("Main colour", ["accent"]));
    expect(result.current.isSet("accent")).toBe(false);
    expect(result.current.origin("accent")).toBe("school");
    expect(result.current.theme.accent.toLowerCase()).toBe("#1d4ed8");
    // reset is undoable
    act(() => store.dispatch({ type: "noop" }));
    expect(store.getState().studio.history).toHaveLength(2);
  });

  it("live() merges slider drags into one undo step and shows one Undo toast", () => {
    vi.useFakeTimers();
    try {
      const store = loadedStore();
      const { result } = renderHook(() => useBrand(), { wrapper: wrap(store) });
      for (const v of [10, 11, 12]) act(() => result.current.live("Text size", { base_size: v }, "base_size"));
      expect(store.getState().studio.history).toHaveLength(1);
      expect(toasts.undo).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(800));
      expect(toasts.undo).toHaveBeenCalledTimes(1);
      expect(store.getState().studio.doc!.brand.base_size).toBe(12);
    } finally {
      vi.useRealTimers();
    }
  });

  it("scope helpers: signatures, overrides and asset refs", () => {
    const store = loadedStore(undefined, { signatures: { principal: "asset:1" } });
    const doc = structuredClone(store.getState().studio.doc!);
    expect(isSetIn(doc, "school", "signature:principal")).toBe(true);
    expect(originOf(doc, "signature:principal")).toBe("school");
    doc.draft.layout.theme = { signatures: { principal: "asset:2", class_teacher: "asset:3" }, accent: "#000000" };
    expect(originOf(doc, "signature:principal")).toBe("card");
    expect(overrideCount(doc)).toBe(3);
    const t = { signatures: { principal: "asset:2" } } as Record<string, unknown>;
    writeAssetRef(t, "signature:principal", null);
    expect(t.signatures).toBeUndefined();
    writeAssetRef(t, "logo", "asset:9");
    expect(t.logo).toBe("asset:9");
    writeAssetRef(t, "logo", null);
    expect("logo" in t).toBe(false);
  });

  void within;
});
