/**
 * ⌘K command registry and palette: providers, replacement by id, broken
 * providers, word matching, keyboard (arrows, Enter, Esc), disabled
 * commands, and the built-in commands acting on the document.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));

import { collectCommands, commandRegistry, matchCommands, registerCommands, type StudioCommand } from "../../features/reportCardStudio/commands/registry";
import CommandPalette from "../../features/reportCardStudio/commands/CommandPalette";
import { registerDefaultCommands } from "../../features/reportCardStudio/commands/defaultCommands";
import { STUDIO_STRINGS as T } from "../../features/reportCardStudio/ui/strings";
import { loadedStore } from "./fixtures";
import { makeActions, renderStudio } from "./harness";

const cmd = (id: string, name: string, extra: Partial<StudioCommand> = {}): StudioCommand => ({ id, name, run: vi.fn(), ...extra });
const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

describe("command registry", () => {
  it("collects providers in order; a broken provider is skipped", () => {
    const store = loadedStore();
    const actions = makeActions(store);
    cleanups.push(registerCommands("t.b", () => [cmd("b", "Bravo")], 200));
    cleanups.push(registerCommands("t.a", () => [cmd("a", "Alpha")], 150));
    cleanups.push(
      registerCommands("t.broken", () => {
        throw new Error("boom");
      }, 160),
    );
    const names = collectCommands({ state: store.getState().studio, actions }).map((c) => c.name);
    expect(names.indexOf("Alpha")).toBeLessThan(names.indexOf("Bravo"));
    expect(names).not.toContain(undefined);
  });

  it("registering the same id replaces the provider; unregister of the old one keeps the new", () => {
    const off1 = registerCommands("t.same", () => [cmd("x", "Old")]);
    const off2 = registerCommands("t.same", () => [cmd("x", "New")]);
    cleanups.push(off2);
    off1();
    expect(commandRegistry.get("t.same")).toBeDefined();
    const store = loadedStore();
    const names = collectCommands({ state: store.getState().studio, actions: makeActions(store) }).map((c) => c.name);
    expect(names).toContain("New");
    expect(names).not.toContain("Old");
  });

  it("matchCommands: every word must appear in name, hint, group or keywords", () => {
    const list = [cmd("1", "Show position", { group: "Card", keywords: ["rank"] }), cmd("2", "Landscape page", { hint: "Page" }), cmd("3", "Hide comments")];
    expect(matchCommands(list, "").length).toBe(3);
    expect(matchCommands(list, "  POS ").map((c) => c.id)).toEqual(["1"]);
    expect(matchCommands(list, "rank card").map((c) => c.id)).toEqual(["1"]);
    expect(matchCommands(list, "page land").map((c) => c.id)).toEqual(["2"]);
    expect(matchCommands(list, "show page")).toEqual([]);
  });
});

describe("CommandPalette", () => {
  function open() {
    const store = loadedStore();
    const run1 = vi.fn();
    const run2 = vi.fn();
    const run3 = vi.fn();
    cleanups.push(
      registerCommands(
        "t.palette",
        () => [cmd("p1", "Zeta landscape", { run: run1 }), cmd("p2", "Zeta portrait", { run: run2 }), cmd("p3", "Zeta disabled", { run: run3, disabled: true })],
        1,
      ),
    );
    const onClose = vi.fn();
    const r = renderStudio(<CommandPalette actions={makeActions(store)} onClose={onClose} />, { store });
    const input = screen.getByRole("combobox", { name: T.searchActions });
    return { ...r, input, onClose, run1, run2, run3 };
  }

  it("focuses the search, filters as you type and hides disabled commands", () => {
    const { input } = open();
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "zeta" } });
    const opts = screen.getAllByRole("option");
    expect(opts.map((o) => o.textContent)).toEqual([expect.stringContaining("Zeta landscape"), expect.stringContaining("Zeta portrait")]);
    expect(opts[0]).toHaveAttribute("aria-selected", "true");
    expect(input).toHaveAttribute("aria-activedescendant", opts[0].id);
  });

  it("arrows move the selection (clamped) and Enter runs it and closes", () => {
    const { input, onClose, run2, run1 } = open();
    fireEvent.change(input, { target: { value: "zeta" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onClose).toHaveBeenCalled();
    expect(run2).toHaveBeenCalled();
    expect(run1).not.toHaveBeenCalled();
  });

  it("typing resets the selection to the first match", () => {
    const { input } = open();
    fireEvent.change(input, { target: { value: "zeta" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.change(input, { target: { value: "zeta p" } });
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  });

  it("no match says so; Esc closes without running anything", () => {
    const { input, onClose, run1 } = open();
    fireEvent.change(input, { target: { value: "qqqq" } });
    expect(screen.getByText(T.noActionMatches("qqqq"))).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(run1).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("clicking an option runs it", () => {
    const { input, run1 } = open();
    fireEvent.change(input, { target: { value: "landscape zeta" } });
    fireEvent.click(screen.getByRole("option", { name: /Zeta landscape/ }));
    expect(run1).toHaveBeenCalled();
  });
});

describe("built-in commands", () => {
  it("toggle position / orientation / year method as undoable edits; none when read-only", async () => {
    registerDefaultCommands();
    const store = loadedStore();
    const actions = makeActions(store);
    const find = (re: RegExp) => collectCommands({ state: store.getState().studio, actions }).find((c) => re.test(c.name));
    const hadPos = store.getState().studio.doc!.draft.layout.table.summary.includes("position");
    const pos = find(/position/i)!;
    expect(pos).toBeDefined();
    await act(async () => void (await pos.run()));
    const s = store.getState().studio;
    expect(s.doc!.draft.layout.table.summary.includes("position")).toBe(!hadPos);
    expect(s.doc!.draft.calculation.rank.enabled).toBe(!hadPos);
    expect(s.history).toHaveLength(1);

    const orient = store.getState().studio.doc!.draft.layout.page.orientation;
    await act(async () => void (await find(orient === "portrait" ? /landscape/i : /portrait/i)!.run()));
    expect(store.getState().studio.doc!.draft.layout.page.orientation).not.toBe(orient);

    store.dispatch({ type: "studio/readOnlySet", payload: true });
    const ro = collectCommands({ state: store.getState().studio, actions });
    expect(ro.some((c) => c.id === "position")).toBe(false);
    expect(ro.find((c) => c.id === "publish")?.disabled).toBe(true);
  });
});
