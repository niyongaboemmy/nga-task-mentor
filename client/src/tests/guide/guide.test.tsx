/**
 * User guide: welcome choices persist (browser copy + server), the tour
 * advances / skips missing targets / Esc ends it, the help library and
 * the help drawer search, "Learn more" opens the right article.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn(), loading: vi.fn(), done: vi.fn(), fail: vi.fn(), progress: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts, StudioToaster: () => null, STUDIO_TOASTS: "rc-studio" }));
const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock("../../utils/axiosConfig", async () => {
  const axios = await import("axios");
  return { default: http, isAxiosError: axios.isAxiosError, API_BASE_URL: "/api" };
});

import StudioWelcome from "../../features/reportCardStudio/guide/welcome/StudioWelcome";
import StudioTour from "../../features/reportCardStudio/guide/tour/StudioTour";
import StudioHelp from "../../features/reportCardStudio/guide/help/StudioHelp";
import { TOUR_STOPS } from "../../features/reportCardStudio/guide/tour/stops";
import { guideStore } from "../../features/reportCardStudio/guide/guideStore";
import { useGuideHost } from "../../features/reportCardStudio/guide/useGuideHost";
import { getOnboarding, loadOnboarding } from "../../features/reportCardStudio/guide/onboarding/useOnboarding";
import { EMPTY_ONBOARDING, mergeOnboarding, normalizeOnboarding, readLocalOnboarding } from "../../features/reportCardStudio/guide/onboarding/onboarding";
import { loadLibrary, resolveTarget, searchLibrary } from "../../features/reportCardStudio/guide/help/library";
import { openLearnMore } from "../../features/reportCardStudio/glossary/learnMore";
import { GUIDE_STRINGS as G } from "../../features/reportCardStudio/guide/strings";
import { makeActions, renderStudio } from "../studio/harness";
import { loadedStore } from "../studio/fixtures";
import { renderHook } from "@testing-library/react";

// A working Storage for this file (Node's own webstorage can shadow jsdom's and drop writes).
const memory = new Map<string, string>();
Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (memory.has(k) ? memory.get(k)! : null),
    setItem: (k: string, v: string) => void memory.set(k, String(v)),
    removeItem: (k: string) => void memory.delete(k),
    clear: () => memory.clear(),
    key: (i: number) => [...memory.keys()][i] ?? null,
    get length() {
      return memory.size;
    },
  },
});

const notFound = Object.assign(new Error("404"), { isAxiosError: true, response: { status: 404, data: {} } });

beforeEach(() => {
  for (const f of [...Object.values(toasts), ...Object.values(http)]) f.mockReset();
  http.get.mockRejectedValue(notFound);
  http.put.mockImplementation(async (_u: string, body: unknown) => ({ data: { onboarding: body } }));
  guideStore.endTour();
  guideStore.closeHelp();
  guideStore.showWelcome(false);
});

describe("onboarding state", () => {
  it("normalize rejects bad input and merge keeps sticky answers", () => {
    expect(normalizeOnboarding(null)).toEqual(EMPTY_ONBOARDING);
    expect(normalizeOnboarding({ welcomed: "yes", tour: { status: "flying", stop: 500 } }).tour).toEqual({ status: "never", stop: 0, furthest: 0 });
    const a = { ...EMPTY_ONBOARDING, welcomed: true, tour: { status: "ended" as const, stop: 3, furthest: 5 }, updated_at: "2026-11-01T00:00:00Z" };
    const b = { ...EMPTY_ONBOARDING, welcomed: false, tour: { status: "active" as const, stop: 1, furthest: 2 }, updated_at: "2026-11-02T00:00:00Z" };
    expect(mergeOnboarding(a, b)).toMatchObject({ welcomed: true, tour: { status: "active", stop: 1, furthest: 5 } });
  });
});

describe("welcome", () => {
  it("Skip records the answer on this device and closes", async () => {
    await act(async () => void (await loadOnboarding()));
    vi.useFakeTimers();
    try {
      guideStore.showWelcome(true);
      const store = loadedStore();
      renderStudio(<StudioWelcome actions={makeActions(store)} />, { store });
      expect(screen.getByRole("dialog", { name: G.welcome.label })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(G.welcome.tour) })).toHaveFocus();
      fireEvent.click(screen.getByRole("button", { name: G.welcome.skip }));
      expect(getOnboarding().welcomed).toBe(true);
      expect(readLocalOnboarding()?.welcomed).toBe(true);
      expect(guideStore.get().welcome).toBe(false);
      expect(toasts.info).toHaveBeenCalledWith(G.welcome.skipped);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Take the tour starts the tour at stop 1", () => {
    memory.clear();
    const store = loadedStore();
    renderStudio(<StudioWelcome actions={makeActions(store)} />, { store });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(G.welcome.tour) }));
    expect(guideStore.get().tour).toEqual({ active: true, index: 0 });
    expect(readLocalOnboarding()?.welcomed).toBe(true);
  });

  it("Start from a ready card goes to the Start step", () => {
    const store = loadedStore();
    const actions = makeActions(store);
    renderStudio(<StudioWelcome actions={actions} />, { store, actions });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(G.welcome.ready) }));
    expect(toasts.info).toHaveBeenCalledWith(G.welcome.readyToast);
    expect(guideStore.get().welcome).toBe(false);
    expect(actions.goStep).toHaveBeenCalledWith(1);
  });

  it("the server copy is written (debounced) once the route answers", async () => {
    vi.resetModules();
    http.get.mockResolvedValue({ data: { onboarding: { welcomed: false, tour: { status: "never", stop: 0, furthest: 0 }, updated_at: "2026-01-01T00:00:00Z" } } });
    const mod = await import("../../features/reportCardStudio/guide/onboarding/useOnboarding");
    vi.useFakeTimers();
    try {
      await mod.loadOnboarding();
      mod.updateOnboarding((s) => ({ ...s, welcomed: true }));
      expect(http.put).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(650);
      expect(http.put).toHaveBeenCalledWith("/report-card-templates/onboarding", expect.objectContaining({ welcomed: true }));
    } finally {
      vi.useRealTimers();
    }
  });
});

// ── tour ──────────────────────────────────────────────────────────────────────

/** A visible element for a selector (jsdom has no layout: give it a box). */
function target(html: string, parent: HTMLElement = document.body): HTMLElement {
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  const el = wrap.firstElementChild as HTMLElement;
  parent.appendChild(el);
  const box = (n: Element) => ((n as HTMLElement).getBoundingClientRect = () => ({ top: 100, left: 100, width: 200, height: 40, right: 300, bottom: 140, x: 100, y: 100, toJSON() {} }) as DOMRect);
  box(el);
  el.querySelectorAll("*").forEach(box);
  return el;
}

describe("tour", () => {
  let added: HTMLElement[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    added = [];
  });
  afterEach(() => {
    vi.useRealTimers();
    added.forEach((e) => e.remove());
  });
  const step = async (ms = 50) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const title = () => screen.getByRole("dialog", { name: /./ }).querySelector("h2")?.textContent;

  it("advances with Next / Back and the arrow keys", async () => {
    added.push(target(`<div class="rcs-top"><div class="rcs-steps">steps</div></div>`));
    added.push(target(`<div id="rcs-guide-scroll"><div class="rcs-tiles">tiles</div></div>`));
    guideStore.startTour(0);
    renderStudio(<StudioTour />);
    await step();
    expect(title()).toBe(TOUR_STOPS[0].title);
    expect(screen.getByText(G.tour.of(1, TOUR_STOPS.length), { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: G.tour.next }));
    await step();
    expect(guideStore.get().tour.index).toBe(1);
    expect(title()).toBe(TOUR_STOPS[1].title);
    fireEvent.click(screen.getByRole("button", { name: G.tour.back }));
    await step();
    expect(guideStore.get().tour.index).toBe(0);
    // ← → while the card has focus
    act(() => screen.getByRole("dialog", { name: /./ }).focus());
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await step();
    expect(guideStore.get().tour.index).toBe(1);
    expect(getOnboarding().tour).toMatchObject({ status: "active", stop: 1 });
  });

  it("skips a stop whose target never shows, and says so", async () => {
    added.push(target(`<div class="rcs-top"><div class="rcs-steps">steps</div></div>`));
    // stop 2 (presets) has no target; stop 3 (card) neither, the properties pane does
    added.push(target(`<aside class="rcs-insp">props</aside>`));
    guideStore.startTour(0);
    renderStudio(<StudioTour />);
    await step();
    fireEvent.click(screen.getByRole("button", { name: G.tour.next }));
    for (let i = 0; i < 12; i++) await step(500);
    expect(toasts.info).toHaveBeenCalledWith(G.tour.skippedStop, expect.anything());
    const props = TOUR_STOPS.findIndex((s) => s.id === "properties");
    expect(guideStore.get().tour.index).toBe(props);
    expect(title()).toBe(TOUR_STOPS[props].title);
  });

  it("Esc ends the tour, remembers where, and offers Resume", async () => {
    added.push(target(`<div class="rcs-top"><div class="rcs-steps">steps</div></div>`));
    added.push(target(`<div id="rcs-guide-scroll"><div class="rcs-tiles">tiles</div></div>`));
    guideStore.startTour(1);
    renderStudio(<StudioTour />);
    await step();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(guideStore.get().tour.active).toBe(false);
    expect(getOnboarding().tour).toMatchObject({ status: "ended", stop: 1 });
    expect(toasts.info).toHaveBeenCalledWith(G.tour.ended(2, TOUR_STOPS.length), expect.objectContaining({ actionLabel: G.tour.resume }));
    act(() => toasts.info.mock.calls.at(-1)![1].onAction());
    expect(guideStore.get().tour).toEqual({ active: true, index: 1 });
  });

  it("Finish on the last stop completes the tour", async () => {
    added.push(target(`<div class="rcs-top"><div class="rcs-actions"><button class="rcs-btn pri">Publish</button></div></div>`));
    guideStore.startTour(TOUR_STOPS.length - 1);
    renderStudio(<StudioTour />);
    await step();
    fireEvent.click(screen.getByRole("button", { name: G.tour.finish }));
    expect(guideStore.get().tour.active).toBe(false);
    expect(getOnboarding().tour.status).toBe("done");
    expect(toasts.success).toHaveBeenCalledWith(G.tour.finished);
  });

  it("an interactive stop waits for the action; Do it for me completes it", async () => {
    const i = TOUR_STOPS.findIndex((s) => s.id === "card");
    added.push(target(`<div id="rcs-canvas-scroll"><div role="document"><div data-block="b2" data-block-type="title">Report</div></div></div>`));
    guideStore.startTour(i);
    const { store } = renderStudio(<StudioTour />);
    await step();
    expect(screen.getByText(G.tour.waiting)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: G.tour.doIt }));
    expect(store.getState().studio.selection).toEqual({ type: "block", id: "b2" });
    expect(screen.getByText(G.tour.done)).toBeInTheDocument();
  });
});

// ── help ──────────────────────────────────────────────────────────────────────

describe("help library and drawer", () => {
  it("search needs every word; title and keywords rank first", async () => {
    const lib = await loadLibrary();
    expect(lib.articles.length).toBeGreaterThan(5);
    const hits = searchLibrary(lib, "weights");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].score).toBeGreaterThanOrEqual(hits[hits.length - 1].score);
    expect(searchLibrary(lib, "qr verification").length).toBeGreaterThan(0);
    expect(searchLibrary(lib, "zzzqqq")).toEqual([]);
    expect(searchLibrary(lib, "  ")).toEqual([]);
  });

  it("resolves ids, id#anchor and glossary keys; unknown is null", async () => {
    const lib = await loadLibrary();
    const first = lib.articles[0];
    expect(resolveTarget(lib, first.id)).toEqual({ id: first.id, anchor: undefined });
    expect(resolveTarget(lib, `${first.id}#x`)).toEqual({ id: first.id, anchor: "x" });
    expect(resolveTarget(lib, "marks/year")).not.toBeNull();
    expect(resolveTarget(lib, "nope/nothing")).toBeNull();
  });

  it("the drawer searches as you type and opens an article", async () => {
    await loadLibrary();
    renderStudio(<StudioHelp actions={null} />);
    act(() => guideStore.openHelp(null));
    const box = await screen.findByLabelText(G.help.search);
    fireEvent.change(box, { target: { value: "logo" } });
    const status = await screen.findByText(/articles?$/);
    expect(status.textContent).toMatch(/^\d+ articles?$/);
    const first = screen.getAllByRole("button").find((b) => b.classList.contains("rcg-art"))!;
    fireEvent.click(first);
    expect(await screen.findByRole("article")).toBeInTheDocument();
    fireEvent.change(screen.queryByLabelText(G.help.search) ?? document.createElement("input"), { target: { value: "" } });
  });

  it("no match says so", async () => {
    await loadLibrary();
    renderStudio(<StudioHelp actions={null} />);
    act(() => guideStore.openHelp(null));
    fireEvent.change(await screen.findByLabelText(G.help.search), { target: { value: "zzzqqq" } });
    expect(await screen.findByText(G.help.noResults("zzzqqq"))).toBeInTheDocument();
  });

  it("Learn more (through a guide host) opens help at the glossary article; ? toggles help", async () => {
    await loadLibrary();
    renderHook(() => useGuideHost());
    renderStudio(<StudioHelp actions={null} />);
    act(() => void openLearnMore("marks/year", "sum_of_terms"));
    expect(guideStore.get().help).toMatchObject({ open: true, target: "marks/year" });
    expect(await screen.findByRole("article")).toBeInTheDocument();
    act(() => void fireEvent.keyDown(window, { key: "?" }));
    expect(guideStore.get().help.open).toBe(false);
    act(() => void fireEvent.keyDown(window, { key: "?" }));
    expect(guideStore.get().help.open).toBe(true);
    await waitFor(() => expect(screen.getByRole("dialog", { name: G.help.label })).toBeInTheDocument());
  });
});
