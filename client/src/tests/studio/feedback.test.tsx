/**
 * Loading + feedback primitives: useDelayedFlag (150 ms delay, 300 ms
 * minimum), the Studio notify helpers on their own toast container, the
 * InfoTip for every glossary term with Learn more → help article.
 */
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));

import { useDelayedFlag } from "../../features/reportCardStudio/hooks/useDelayedFlag";
import { notify, StudioToaster } from "../../features/reportCardStudio/ui/notify";
import InfoTip from "../../features/reportCardStudio/ui/InfoTip";
import { GLOSSARY, GLOSSARY_KEYS, glossaryEntry } from "../../features/reportCardStudio/glossary/studioGlossary";
import { openLearnMore, setLearnMoreHandler } from "../../features/reportCardStudio/glossary/learnMore";
import { STUDIO_STRINGS as T } from "../../features/reportCardStudio/ui/strings";
import { loadLibrary, resolveTarget } from "../../features/reportCardStudio/guide/help/library";
import "./harness";

describe("useDelayedFlag", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("never shows for a response faster than 150 ms", () => {
    const { result, rerender } = renderHook(({ on }) => useDelayedFlag(on), { initialProps: { on: true } });
    act(() => void vi.advanceTimersByTime(140));
    rerender({ on: false });
    act(() => void vi.advanceTimersByTime(500));
    expect(result.current).toBe(false);
  });

  it("shows after 150 ms and stays at least 300 ms", () => {
    const { result, rerender } = renderHook(({ on }) => useDelayedFlag(on), { initialProps: { on: true } });
    act(() => void vi.advanceTimersByTime(149));
    expect(result.current).toBe(false);
    act(() => void vi.advanceTimersByTime(2));
    expect(result.current).toBe(true);
    act(() => void vi.advanceTimersByTime(50));
    rerender({ on: false });
    act(() => void vi.advanceTimersByTime(240));
    expect(result.current).toBe(true); // 290 ms shown so far
    act(() => void vi.advanceTimersByTime(20));
    expect(result.current).toBe(false);
  });

  it("hides at once when it was shown longer than the minimum", () => {
    const { result, rerender } = renderHook(({ on }) => useDelayedFlag(on), { initialProps: { on: true } });
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current).toBe(true);
    rerender({ on: false });
    act(() => void vi.advanceTimersByTime(0));
    expect(result.current).toBe(false);
  });

  it("honours custom delay and minimum", () => {
    const { result, rerender } = renderHook(({ on }) => useDelayedFlag(on, 50, 100), { initialProps: { on: true } });
    act(() => void vi.advanceTimersByTime(51));
    expect(result.current).toBe(true);
    rerender({ on: false });
    act(() => void vi.advanceTimersByTime(90));
    expect(result.current).toBe(true);
    act(() => void vi.advanceTimersByTime(10));
    expect(result.current).toBe(false);
  });
});

describe("notify helpers", () => {
  afterEach(() => {
    act(() => notify.dismiss());
  });

  it("success with Undo calls the undo function", async () => {
    render(<StudioToaster />);
    const undo = vi.fn();
    act(() => void notify.success("Block hidden", { undo }));
    const btn = await screen.findByRole("button", { name: "Undo" });
    expect(screen.getByText("Block hidden")).toBeInTheDocument();
    fireEvent.click(btn);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("undo() is the short edit toast with Undo", async () => {
    render(<StudioToaster />);
    const undo = vi.fn();
    act(() => void notify.undo("Columns changed", undo));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalled();
  });

  it("errors name what failed and offer a recovery action", async () => {
    render(<StudioToaster />);
    const retry = vi.fn();
    act(() => void notify.error("Could not load the class", { detail: "Network down", actionLabel: "Retry", onAction: retry }));
    expect(await screen.findByText("Could not load the class")).toBeInTheDocument();
    expect(screen.getByText("Network down")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalled();
  });

  it("sticky toasts stay until dismissed", async () => {
    vi.useFakeTimers();
    try {
      render(<StudioToaster />);
      act(() => {
        notify.sticky("Offline: changes kept on this device", { id: "sticky-1" });
        notify.info("Saved", { id: "info-1" });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(screen.getByText("Offline: changes kept on this device")).toBeInTheDocument();
      expect(screen.getByText("Saved")).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(screen.getByText("Offline: changes kept on this device")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("an error marked sticky does not auto close", async () => {
    vi.useFakeTimers();
    try {
      render(<StudioToaster />);
      act(() => void notify.error("You can no longer edit", { sticky: true }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(screen.getByText("You can no longer edit")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("loading → done updates the same toast", async () => {
    render(<StudioToaster />);
    let id: ReturnType<typeof notify.loading> = "";
    act(() => void (id = notify.loading("Preparing 32 cards…")));
    expect(await screen.findByText("Preparing 32 cards…")).toBeInTheDocument();
    act(() => notify.done(id, "32 cards ready"));
    expect(await screen.findByText("32 cards ready")).toBeInTheDocument();
    expect(screen.queryByText("Preparing 32 cards…")).not.toBeInTheDocument();
  });
});

describe("InfoTip and the glossary", () => {
  afterEach(() => {
    setLearnMoreHandler(null);
  });

  it("has an entry with a term and text for every key", () => {
    expect(GLOSSARY_KEYS.length).toBeGreaterThan(20);
    for (const k of GLOSSARY_KEYS) {
      const e = glossaryEntry(k)!;
      expect(e.term.length, k).toBeGreaterThan(0);
      expect(e.text.length, k).toBeGreaterThan(10);
    }
    expect(glossaryEntry("nope")).toBeUndefined();
  });

  it.each(GLOSSARY_KEYS)("renders the info icon and its explanation for %s", (key) => {
    const entry = GLOSSARY[key];
    render(<InfoTip term={key} />);
    const btn = screen.getByRole("button", { name: T.info(entry.term) });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    fireEvent.focus(btn);
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent(entry.term);
    expect(tip).toHaveTextContent(entry.text);
    expect(btn).toHaveAttribute("aria-describedby", tip.id);
  });

  it("renders nothing for an unknown term", () => {
    const { container } = render(<InfoTip term="not_a_term" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("hides Learn more until a help handler is registered, then opens the article", () => {
    render(<InfoTip term="sum_of_terms" />);
    const btn = screen.getByRole("button", { name: T.info(GLOSSARY.sum_of_terms.term) });
    fireEvent.click(btn);
    expect(screen.queryByRole("button", { name: T.learnMore })).not.toBeInTheDocument();
    const handler = vi.fn();
    act(() => void setLearnMoreHandler(handler));
    fireEvent.click(screen.getByRole("button", { name: T.learnMore }));
    expect(handler).toHaveBeenCalledWith("marks/year", "sum_of_terms");
  });

  it("Esc dismisses a bubble opened by keyboard focus (WCAG 1.4.13)", async () => {
    render(<InfoTip term="class_average" />);
    const btn = screen.getByRole("button", { name: T.info(GLOSSARY.class_average.term) });
    act(() => btn.focus());
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    expect(btn).toHaveFocus();
  });

  it("click pins the bubble; Esc closes it and returns focus", async () => {
    render(<InfoTip term="position" />);
    const btn = screen.getByRole("button", { name: T.info(GLOSSARY.position.term) });
    act(() => btn.focus());
    fireEvent.click(btn);
    fireEvent.mouseLeave(btn);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    expect(btn).toHaveFocus();
  });

  it("openLearnMore returns false without a handler and the unregister only removes its own handler", () => {
    expect(openLearnMore("marks/year", "x")).toBe(false);
    const a = vi.fn();
    const b = vi.fn();
    const offA = setLearnMoreHandler(a);
    setLearnMoreHandler(b);
    offA(); // a is no longer the handler: b stays
    expect(openLearnMore("marks/year", "x")).toBe(true);
    expect(b).toHaveBeenCalled();
    expect(a).not.toHaveBeenCalled();
  });

  it("every glossary article resolves to a help article", async () => {
    const lib = await loadLibrary();
    const missing = GLOSSARY_KEYS.filter((k) => {
      const art = (GLOSSARY as Record<string, { article?: string }>)[k].article;
      return art && !resolveTarget(lib, art);
    });
    expect(missing).toEqual([]);
  });
});
