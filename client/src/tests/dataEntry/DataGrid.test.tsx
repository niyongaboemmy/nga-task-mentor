/**
 * "Data to complete" grid: spreadsheet keyboard (arrows, Tab, Enter, F2,
 * Esc, type to replace), V22 messages in the editor, paste TSV → preview
 * plan, fill down, per-cell save states, completeness ring numbers; the
 * paste preview and waiver dialogs.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
const api = vi.hoisted(() => ({ requirements: vi.fn(), patchInputs: vi.fn(), waive: vi.fn(), unwaive: vi.fn(), aiDraft: vi.fn() }));
vi.mock("../../features/reportCardDataEntry/api/dataEntryApi", () => ({ dataEntryApi: api }));
const fb = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), loading: vi.fn(() => "t"), progress: vi.fn(), done: vi.fn(), fail: vi.fn(), dismiss: vi.fn() }));
vi.mock("../../features/reportCardDataEntry/ui/feedback", () => ({ feedback: fb, DataEntryToaster: () => null }));

import DataGrid, { type PastePlan } from "../../features/reportCardDataEntry/components/DataGrid";
import PastePreviewDialog from "../../features/reportCardDataEntry/components/PastePreviewDialog";
import WaiverDialog from "../../features/reportCardDataEntry/components/WaiverDialog";
import { DataEntryContext } from "../../features/reportCardDataEntry/state/context";
import { useDataEntry, type DataEntryController } from "../../features/reportCardDataEntry/state/useDataEntry";
import { DE_STRINGS as T } from "../../features/reportCardDataEntry/strings";
import { makeMatrix } from "./fixtures";
import "../studio/harness";

let ctrl: DataEntryController;
const onPastePlan = vi.fn();
const onOpenDrawer = vi.fn();

function Host() {
  const entry = useDataEntry(5);
  ctrl = entry;
  if (entry.status !== "ready") return <p>loading</p>;
  return (
    <DataEntryContext.Provider value={entry}>
      <DataGrid
        rows={entry.rows}
        cols={entry.columns}
        duplicates={new Set()}
        missingByCol={new Map()}
        aiAllowed={false}
        onOpenDrawer={onOpenDrawer}
        onPastePlan={onPastePlan}
        onApplyAll={vi.fn()}
        onAiDraftColumn={vi.fn()}
      />
    </DataEntryContext.Provider>
  );
}

async function renderGrid() {
  api.requirements.mockResolvedValue(makeMatrix());
  render(<Host />);
  const grid = await screen.findByRole("grid");
  act(() => grid.focus());
  return grid;
}
const activeId = (grid: HTMLElement) => grid.getAttribute("aria-activedescendant");
const key = (grid: HTMLElement, k: string, o: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(grid, { key: k, ...o });
// column order: 0 Maths comment, 1 English comment, 2 class comment, 3 conduct, 4 decision, 5 clubs, 6 marks
const CONDUCT = 3;
const CLUBS = 5;

beforeEach(() => {
  for (const f of [...Object.values(api), ...Object.values(fb)]) f.mockReset();
  fb.loading.mockReturnValue("t");
  onPastePlan.mockReset();
  onOpenDrawer.mockReset();
  api.patchInputs.mockImplementation(async (id: number) => ({ report_card_id: id, etag: `e${id}-2`, saved: [], errors: [], cells: {}, complete: 0, required: 0, missing: 0 }));
});
afterEach(() => vi.useRealTimers());

describe("grid keyboard", () => {
  it("arrows move and clamp at the edges; ⌘arrows jump to the end", async () => {
    const grid = await renderGrid();
    expect(activeId(grid)).toBe("de-cell-0-0");
    key(grid, "ArrowRight");
    key(grid, "ArrowDown");
    expect(activeId(grid)).toBe("de-cell-1-1");
    key(grid, "ArrowUp");
    key(grid, "ArrowUp");
    expect(activeId(grid)).toBe("de-cell-0-1");
    key(grid, "ArrowRight", { metaKey: true });
    expect(activeId(grid)).toBe("de-cell-0-6");
    key(grid, "ArrowDown", { ctrlKey: true });
    expect(activeId(grid)).toBe("de-cell-2-6");
    key(grid, "Home", { ctrlKey: true });
    expect(activeId(grid)).toBe("de-cell-0-0");
  });

  it("Tab moves right and wraps to the next row; Shift+Tab goes back", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < 6; i++) key(grid, "Tab");
    expect(activeId(grid)).toBe("de-cell-0-6");
    key(grid, "Tab");
    expect(activeId(grid)).toBe("de-cell-1-0");
    key(grid, "Tab", { shiftKey: true });
    expect(activeId(grid)).toBe("de-cell-0-6");
  });

  it("Shift+arrows select a range (aria-selected), Esc clears it", async () => {
    const grid = await renderGrid();
    key(grid, "ArrowDown", { shiftKey: true });
    key(grid, "ArrowRight", { shiftKey: true });
    const selected = grid.querySelectorAll("[role='gridcell'][aria-selected='true']");
    expect(selected).toHaveLength(4);
    key(grid, "Escape");
    expect(grid.querySelectorAll("[role='gridcell'][aria-selected='true']")).toHaveLength(1);
  });

  it("Enter opens the editor with the value; Esc cancels without saving", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CLUBS; i++) key(grid, "ArrowRight");
    key(grid, "ArrowDown", { ctrlKey: true }); // Gisa: clubs = 4
    key(grid, "Enter");
    const input = screen.getByLabelText("Club hours");
    expect(input).toHaveValue("4");
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByLabelText("Club hours")).not.toBeInTheDocument();
    expect(ctrl.rows[2].cells["field:clubs"].value).toBe(4);
    expect(grid).toHaveFocus();
  });

  it("typing replaces the value; Enter commits and moves down", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CLUBS; i++) key(grid, "ArrowRight");
    key(grid, "7");
    const input = screen.getByLabelText("Club hours");
    expect(input).toHaveValue("7");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ctrl.rows[0].cells["field:clubs"].value).toBe(7);
    expect(activeId(grid)).toBe(`de-cell-1-${CLUBS}`);
  });

  it("F2 edits; Tab commits and moves right; invalid values show the V22 message", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CLUBS; i++) key(grid, "ArrowRight");
    key(grid, "F2");
    const input = screen.getByLabelText("Club hours");
    fireEvent.change(input, { target: { value: "55" } });
    expect(screen.getByText("At most 40.")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(input, { target: { value: "abc" } });
    expect(screen.getByText("Enter a number.")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    // unparseable text keeps the editor open
    expect(screen.getByLabelText("Club hours")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(ctrl.rows[0].cells["field:clubs"].value).toBe(12);
    expect(activeId(grid)).toBe(`de-cell-0-${CLUBS + 1}`);
  });

  it("type to replace on a select picks the first option starting with the letter", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CONDUCT; i++) key(grid, "ArrowRight");
    key(grid, "f");
    const select = screen.getByLabelText("Conduct");
    expect(select).toHaveValue("Fair");
  });

  it("Enter on a yes/no cell toggles it straight away", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < 4; i++) key(grid, "ArrowRight");
    key(grid, "Enter");
    expect(ctrl.rows[0].cells.decision.value).toBe(false);
  });

  it("read-only and other people's cells do not open an editor", async () => {
    const grid = await renderGrid();
    key(grid, "ArrowRight"); // English comment (someone else)
    key(grid, "Enter");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(fb.info).toHaveBeenCalledWith(T.grid.notYours, expect.anything());
  });

  it("Enter with Shift on a comment opens the comment drawer", async () => {
    const grid = await renderGrid();
    key(grid, "Enter", { shiftKey: true });
    expect(onOpenDrawer).toHaveBeenCalledWith(101, "subject_comment:11");
  });
});

describe("paste, fill down, clear", () => {
  it("paste TSV builds a preview plan: changes, invalid values and skipped cells", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CONDUCT; i++) key(grid, "ArrowRight");
    const text = "Excellent\t\t5\nSuperb\tyes\t50\nGood\tno\t2";
    fireEvent.paste(grid, { clipboardData: { getData: () => text } });
    expect(onPastePlan).toHaveBeenCalledTimes(1);
    const plan: PastePlan = onPastePlan.mock.calls[0][0];
    // row 0: conduct Good→Excellent, decision true→"" (clear), clubs → 5
    expect(plan.changes.map((c) => `${c.cardId}:${c.colId}=${JSON.stringify(c.to)}`)).toEqual([
      "101:conduct=\"Excellent\"",
      "101:decision=null",
      "101:field:clubs=5",
      "102:decision=true",
      "103:conduct=\"Good\"",
      "103:decision=false",
      "103:field:clubs=2",
    ]);
    // V22 in the preview: "Superb" is not an option and 50 is over the maximum of 40.
    expect(plan.invalid.map((x) => x.text)).toEqual(["Superb", "50"]);
    expect(plan.invalid[0].error).toMatch(/Excellent/);
    expect(plan.invalid[1].error).toBe("At most 40.");
    expect(plan.changes.some((c) => c.to === 50)).toBe(false);
  });

  it("pasting into someone else's column skips the cells", async () => {
    const grid = await renderGrid();
    key(grid, "ArrowRight");
    fireEvent.paste(grid, { clipboardData: { getData: () => "Good\nGood" } });
    const plan: PastePlan = onPastePlan.mock.calls[0][0];
    expect(plan.skipped).toBe(2);
    expect(plan.changes).toEqual([]);
  });

  it("one value over a selected range fills the range", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CONDUCT; i++) key(grid, "ArrowRight");
    key(grid, "ArrowDown", { shiftKey: true });
    key(grid, "ArrowDown", { shiftKey: true });
    fireEvent.paste(grid, { clipboardData: { getData: () => "fair\n" } });
    const plan: PastePlan = onPastePlan.mock.calls[0][0];
    expect(plan.changes.map((c) => [c.cardId, c.to])).toEqual([
      [101, "Fair"],
      [102, "Fair"],
      [103, "Fair"],
    ]);
  });

  it("⌘D fills the top value down the selection, saved in one go with Undo", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CONDUCT; i++) key(grid, "ArrowRight");
    key(grid, "ArrowDown", { shiftKey: true });
    key(grid, "ArrowDown", { shiftKey: true });
    await act(async () => {
      key(grid, "d", { metaKey: true });
    });
    expect(ctrl.rows.map((r) => r.cells.conduct.value)).toEqual(["Good", "Good", "Good"]);
    expect(api.patchInputs).toHaveBeenCalledTimes(2);
    expect(fb.done).toHaveBeenCalledWith("t", T.bulk.filled(2), expect.objectContaining({ undo: expect.any(Function) }));
  });

  it("⌘D on one cell copies the cell above", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CONDUCT; i++) key(grid, "ArrowRight");
    key(grid, "ArrowDown", { ctrlKey: true });
    await act(async () => {
      key(grid, "d", { ctrlKey: true });
    });
    expect(ctrl.rows[2].cells.conduct.value).toBe("Very good");
  });

  it("Delete clears the editable cells of the selection", async () => {
    const grid = await renderGrid();
    for (let i = 0; i < CONDUCT; i++) key(grid, "ArrowRight");
    await act(async () => {
      key(grid, "Delete");
    });
    expect(ctrl.rows[0].cells.conduct.value).toBeNull();
    expect(ctrl.rows[0].cells.conduct.state).toBe("missing");
  });
});

describe("cell faces and save states", () => {
  it("missing required cells show Add; saving dot then saved tick", async () => {
    const grid = await renderGrid();
    const cell = grid.querySelector<HTMLElement>(`#de-cell-1-${CONDUCT - 1}`)!; // Teta class comment: missing
    expect(within(cell).getByText(/Add/)).toBeInTheDocument();
    let release!: (v: unknown) => void;
    api.patchInputs.mockImplementationOnce(() => new Promise((r) => (release = r)));
    await act(async () => void ctrl.setValue(102, "conduct", "Good", { immediate: true }));
    expect(api.patchInputs).toHaveBeenCalledTimes(1);
    const conduct = grid.querySelector<HTMLElement>(`#de-cell-1-${CONDUCT}`)!;
    expect(within(conduct).getByLabelText(T.states.saving)).toBeInTheDocument();
    await act(async () => release({ report_card_id: 102, etag: "e2", saved: [], errors: [], cells: {}, complete: 0, required: 0, missing: 0 }));
    expect(within(conduct).getByLabelText(T.states.saved)).toBeInTheDocument();
  });

  it("an error cell offers Retry", async () => {
    const grid = await renderGrid();
    api.patchInputs.mockResolvedValueOnce({ report_card_id: 102, etag: "e2", saved: [], errors: [{ key: "conduct", subject_id: null, code: "INVALID", message: "Not allowed" }], cells: {}, complete: 0, required: 0, missing: 0 });
    await act(async () => {
      ctrl.setValue(102, "conduct", "Good", { immediate: true });
    });
    const conduct = grid.querySelector<HTMLElement>(`#de-cell-1-${CONDUCT}`)!;
    const retry = await within(conduct).findByRole("button", { name: T.grid.retry });
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(api.patchInputs).toHaveBeenCalledTimes(2);
  });

  it("each learner row shows its completeness ring numbers", async () => {
    await renderGrid();
    expect(screen.getAllByRole("img", { name: T.completeness.ring(5, 6) })).toHaveLength(1);
    expect(screen.getByText(new RegExp(`HA-002 · ${T.completeness.ring(2, 6)}`))).toBeInTheDocument();
  });

  it("cells carry an accessible name with learner, column and value or state", async () => {
    const grid = await renderGrid();
    expect(grid.querySelector(`#de-cell-1-${CONDUCT}`)).toHaveAttribute("aria-label", "Teta Ineza, Conduct: Very good");
    expect(grid.querySelector(`#de-cell-1-2`)).toHaveAttribute("aria-label", "Teta Ineza, Class teacher comment: Missing");
    expect(grid.querySelector(`#de-cell-0-6`)).toHaveAttribute("aria-readonly", "true");
  });
});

describe("paste preview and waiver dialogs", () => {
  const plan: PastePlan = {
    changes: [{ cardId: 101, colId: "conduct", name: "Amani Keza", label: "Conduct", from: "Good", to: "Excellent", toText: "Excellent" }],
    invalid: [{ name: "Teta Ineza", label: "Conduct", text: "Superb", error: "Pick one of the options." }],
    skipped: 2,
  };

  it("paste preview lists the changes, invalid values and skipped cells; Apply sends the plan", async () => {
    const onApply = vi.fn(async () => undefined);
    render(<PastePreviewDialog plan={plan} onApply={onApply} onClose={vi.fn()} />);
    expect(screen.getByText(T.paste.title(1))).toBeInTheDocument();
    expect(screen.getByText("Amani Keza")).toBeInTheDocument();
    expect(screen.getByText(T.paste.skipped(2), { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText(T.paste.invalid(1), { exact: false }).length).toBeGreaterThan(0);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: T.paste.apply(1) }));
    });
    expect(onApply).toHaveBeenCalledWith(plan);
  });

  it("paste preview with nothing to change disables Apply", () => {
    render(<PastePreviewDialog plan={{ changes: [], invalid: [], skipped: 0 }} onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(T.paste.nothing)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: T.paste.apply(0) })).toBeDisabled();
  });

  function WaiverHost({ onConfirm }: { onConfirm: (r: string) => Promise<boolean> }) {
    const [target, setTarget] = useState<{ label: string; name: string } | null>({ label: "Promoted", name: "Teta Ineza" });
    return <WaiverDialog target={target} onConfirm={onConfirm} onClose={() => setTarget(null)} />;
  }

  it("the waiver dialog requires a reason of 3 to 240 characters", async () => {
    const onConfirm = vi.fn(async () => true);
    render(<WaiverHost onConfirm={onConfirm} />);
    expect(screen.getByText(T.waiver.title("Promoted", "Teta Ineza"))).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: T.waiver.confirm });
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(onConfirm).not.toHaveBeenCalled();
    const box = screen.getByRole("textbox");
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: T.waiver.confirm })).toBeDisabled();
    fireEvent.change(box, { target: { value: "  ok  " } });
    expect(screen.getByRole("button", { name: T.waiver.confirm })).toBeDisabled();
    fireEvent.change(box, { target: { value: "x".repeat(241) } });
    expect(screen.getByRole("button", { name: T.waiver.confirm })).toBeDisabled();
    fireEvent.change(box, { target: { value: "  Joined in week 9  " } });
    expect(box).toHaveAttribute("aria-invalid", "false");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: T.waiver.confirm }));
    });
    expect(onConfirm).toHaveBeenCalledWith("Joined in week 9");
    await waitFor(() => expect(screen.queryByText(T.waiver.title("Promoted", "Teta Ineza"))).not.toBeInTheDocument());
  });

  it("a refused waiver keeps the dialog open", async () => {
    const onConfirm = vi.fn(async () => false);
    render(<WaiverHost onConfirm={onConfirm} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Joined in week 9" } });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", metaKey: true });
    });
    expect(onConfirm).toHaveBeenCalled();
    expect(screen.getByText(T.waiver.title("Promoted", "Teta Ineza"))).toBeInTheDocument();
  });
});
