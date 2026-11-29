/**
 * Data-entry controller: loading, 600 ms autosave with the card etag,
 * per-cell saving / saved / error, V22 refusals that are never sent,
 * partial server errors, retries, conflicts, locked cards, bulk edits with
 * undo, row undo and waivers. dataEntryApi and the toasts are mocked.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ requirements: vi.fn(), patchInputs: vi.fn(), waive: vi.fn(), unwaive: vi.fn(), aiDraft: vi.fn() }));
vi.mock("../../features/reportCardDataEntry/api/dataEntryApi", () => ({ dataEntryApi: api }));
const fb = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), loading: vi.fn(() => "t"), progress: vi.fn(), done: vi.fn(), fail: vi.fn(), dismiss: vi.fn() }));
vi.mock("../../features/reportCardDataEntry/ui/feedback", () => ({ feedback: fb, DataEntryToaster: () => null }));

import { StudioApiError } from "../../features/reportCardStudio/api/errors";
import { RETRY_DELAYS_MS, SAVE_DEBOUNCE_MS, useDataEntry } from "../../features/reportCardDataEntry/state/useDataEntry";
import type { Cell, PatchResult } from "../../features/reportCardDataEntry/api/types";
import { DE_STRINGS as T } from "../../features/reportCardDataEntry/strings";
import { makeMatrix } from "./fixtures";

const ok = (cardId: number, etag: string, cells: Record<string, Partial<Cell>> = {}, errors: PatchResult["errors"] = []): PatchResult => ({
  report_card_id: cardId,
  etag,
  saved: [],
  errors,
  cells: cells as Record<string, Cell>,
  complete: 0,
  required: 0,
  missing: 0,
});

async function setup() {
  api.requirements.mockResolvedValue(makeMatrix());
  const hook = renderHook(() => useDataEntry(5, 9));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  return hook;
}
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const row = (h: Awaited<ReturnType<typeof setup>>, id: number) => h.result.current.rows.find((r) => r.report_card_id === id)!;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-29T08:00:00Z") });
  for (const f of [...Object.values(api), ...Object.values(fb)]) f.mockReset();
  fb.loading.mockReturnValue("t");
  api.patchInputs.mockImplementation(async (id: number) => ok(id, `e${id}-2`));
});
afterEach(() => vi.useRealTimers());

describe("loading", () => {
  it("loads the matrix for the cycle and class", async () => {
    const h = await setup();
    expect(api.requirements).toHaveBeenCalledWith(5, 9);
    expect(h.result.current.status).toBe("ready");
    expect(h.result.current.columns.length).toBe(7);
    expect(h.result.current.totals.missing).toBe(9);
  });

  it("FEATURE_DISABLED → disabled; other failures → error", async () => {
    api.requirements.mockRejectedValueOnce(new StudioApiError("FEATURE_DISABLED", "Off", 403));
    const a = renderHook(() => useDataEntry(5));
    await advance(0);
    expect(a.result.current.status).toBe("disabled");
    api.requirements.mockRejectedValueOnce(new StudioApiError("NETWORK", "Network down"));
    const b = renderHook(() => useDataEntry(6));
    await advance(0);
    expect(b.result.current.status).toBe("error");
    expect(b.result.current.error?.message).toBe("Network down");
  });
});

describe("autosave", () => {
  it("saves 600 ms after the last edit, one PATCH per card with its etag; saving → saved → cleared", async () => {
    const h = await setup();
    act(() => void h.result.current.setValue(102, "conduct", "Good"));
    act(() => void h.result.current.setValue(102, "class_teacher_comment", "Always helpful."));
    expect(row(h, 102).cells.conduct).toMatchObject({ value: "Good", state: "complete" });
    expect(row(h, 102).complete).toBe(3);
    await advance(SAVE_DEBOUNCE_MS - 10);
    expect(api.patchInputs).not.toHaveBeenCalled();
    let release!: (v: PatchResult) => void;
    api.patchInputs.mockImplementationOnce(() => new Promise((r) => (release = r)));
    await advance(20);
    expect(api.patchInputs).toHaveBeenCalledWith(
      102,
      [
        { key: "conduct", subject_id: null, value: "Good", approve: undefined },
        { key: "class_teacher_comment", subject_id: null, value: "Always helpful.", approve: undefined },
      ],
      "e102",
    );
    expect(h.result.current.cellUi["102|conduct"]).toEqual({ status: "saving" });
    await act(async () => release(ok(102, "e102-2")));
    expect(h.result.current.cellUi["102|conduct"]).toEqual({ status: "saved" });
    expect(row(h, 102).etag).toBe("e102-2");
    await advance(1000);
    expect(h.result.current.cellUi["102|conduct"]).toBeUndefined();
    // the next save sends the new etag
    act(() => void h.result.current.setValue(102, "conduct", "Fair"));
    await advance(SAVE_DEBOUNCE_MS + 10);
    expect(api.patchInputs.mock.calls[1][2]).toBe("e102-2");
  });

  it("an invalid value stays on screen with its message and is never sent", async () => {
    const h = await setup();
    let msg: string | null = null;
    act(() => void (msg = h.result.current.setValue(103, "field:clubs", 99)));
    expect(msg).toBe("At most 40.");
    expect(row(h, 103).cells["field:clubs"]).toMatchObject({ value: 99, state: "invalid", error: "At most 40." });
    expect(h.result.current.cellUi["103|field:clubs"]).toMatchObject({ status: "error", message: T.save.invalidNotSent("At most 40.") });
    await advance(SAVE_DEBOUNCE_MS * 3);
    expect(api.patchInputs).not.toHaveBeenCalled();
  });

  it("cells the user cannot edit are refused", async () => {
    const h = await setup();
    let msg: string | null = null;
    act(() => void (msg = h.result.current.setValue(101, "subject_comment:12", "Good work")));
    expect(msg).toBe(T.grid.notYours);
  });

  it("per-cell server errors mark the cell invalid with Retry; the others save", async () => {
    api.patchInputs.mockResolvedValueOnce(ok(102, "e102-2", {}, [{ key: "conduct", subject_id: null, code: "INVALID", message: "Not an option" }]));
    const h = await setup();
    act(() => void h.result.current.setValue(102, "conduct", "Good"));
    act(() => void h.result.current.setValue(102, "class_teacher_comment", "Kind."));
    await advance(SAVE_DEBOUNCE_MS + 10);
    expect(h.result.current.cellUi["102|conduct"]).toMatchObject({ status: "error", message: "Not an option", retry: { key: "conduct", value: "Good" } });
    expect(h.result.current.cellUi["102|class_teacher_comment"]).toEqual({ status: "saved" });
    expect(row(h, 102).cells.conduct.state).toBe("invalid");
    expect(fb.error).toHaveBeenCalledWith(T.save.rowErrors("Teta Ineza", 1), expect.anything());
    // Retry resends the value
    act(() => h.result.current.retryCell(102, "conduct"));
    await advance(10);
    expect(api.patchInputs).toHaveBeenLastCalledWith(102, [{ key: "conduct", subject_id: null, value: "Good" }], "e102-2");
  });

  it("transient failures retry after 2, 5 and 15 s, then ask to Retry", async () => {
    api.patchInputs.mockRejectedValue(new StudioApiError("NETWORK", "down"));
    const h = await setup();
    act(() => void h.result.current.setValue(102, "conduct", "Good"));
    await advance(SAVE_DEBOUNCE_MS + 10);
    expect(api.patchInputs).toHaveBeenCalledTimes(1);
    expect(h.result.current.cellUi["102|conduct"]).toMatchObject({ status: "saving", message: T.save.retrying });
    for (const [i, d] of RETRY_DELAYS_MS.entries()) {
      await advance(d - 30);
      expect(api.patchInputs).toHaveBeenCalledTimes(i + 1);
      await advance(30);
      expect(api.patchInputs).toHaveBeenCalledTimes(i + 2);
    }
    expect(h.result.current.cellUi["102|conduct"]).toMatchObject({ status: "error", message: T.save.offline });
    expect(fb.error).toHaveBeenCalledWith(T.save.offline, expect.objectContaining({ actionLabel: T.grid.retry }));
    await advance(60_000);
    expect(api.patchInputs).toHaveBeenCalledTimes(4);
    api.patchInputs.mockReset();
    api.patchInputs.mockResolvedValue(ok(102, "e102-3"));
    act(() => h.result.current.retryAll());
    await advance(10);
    expect(api.patchInputs).toHaveBeenCalledTimes(1);
    expect(h.result.current.cellUi["102|conduct"]).toEqual({ status: "saved" });
  });

  it("conflict: what they changed is shown with Retry, what they did not touch is resent", async () => {
    const theirs = { conduct: { key: "conduct", requirement: "conduct", subject_id: null, value: "Excellent", state: "complete", required: true, editable: true }, class_teacher_comment: { key: "class_teacher_comment", requirement: "class_teacher_comment", subject_id: null, value: null, state: "missing", required: true, editable: true } };
    api.patchInputs.mockRejectedValueOnce(new StudioApiError("CONFLICT", "Changed", 409, { etag: "e102-x", cells: theirs }));
    api.patchInputs.mockResolvedValueOnce(ok(102, "e102-y"));
    const h = await setup();
    act(() => void h.result.current.setValue(102, "conduct", "Good"));
    act(() => void h.result.current.setValue(102, "class_teacher_comment", "Kind."));
    await advance(SAVE_DEBOUNCE_MS + 10);
    await advance(10);
    expect(api.patchInputs).toHaveBeenCalledTimes(2);
    expect(api.patchInputs.mock.calls[1]).toEqual([102, [{ key: "class_teacher_comment", subject_id: null, value: "Kind.", approve: undefined }], "e102-x"]);
    expect(row(h, 102).cells.conduct.value).toBe("Excellent");
    expect(h.result.current.cellUi["102|conduct"]).toMatchObject({ status: "error", message: T.save.conflict, retry: { value: "Good" } });
    expect(fb.warn).toHaveBeenCalledWith(T.save.conflict, expect.anything());
  });

  it("a card locked while editing turns read-only", async () => {
    api.patchInputs.mockRejectedValueOnce(new StudioApiError("CARD_LOCKED", "Locked", 409));
    const h = await setup();
    act(() => void h.result.current.setValue(102, "conduct", "Good"));
    await advance(SAVE_DEBOUNCE_MS + 10);
    expect(Object.values(row(h, 102).cells).every((c) => c.editable === false)).toBe(true);
    expect(h.result.current.cellUi["102|conduct"]).toMatchObject({ status: "error", message: T.save.locked });
  });
});

describe("bulk edits and undo", () => {
  it("setMany saves once per card and its undo puts the old values back", async () => {
    const h = await setup();
    let out!: Awaited<ReturnType<typeof h.result.current.setMany>>;
    await act(async () => {
      out = await h.result.current.setMany([
        { cardId: 101, colId: "conduct", value: "Fair" },
        { cardId: 102, colId: "conduct", value: "Fair" },
        { cardId: 102, colId: "field:clubs", value: 3 },
      ]);
    });
    expect(out.saved).toBe(3);
    expect(out.errors).toEqual([]);
    expect(api.patchInputs).toHaveBeenCalledTimes(2);
    expect(api.patchInputs.mock.calls.find((c) => c[0] === 102)![1]).toHaveLength(2);
    api.patchInputs.mockClear();
    await act(async () => {
      await out.undo();
    });
    expect(row(h, 101).cells.conduct.value).toBe("Good");
    expect(row(h, 102).cells.conduct.value).toBe("Very good");
    expect(row(h, 102).cells["field:clubs"].value).toBeNull();
  });

  it("a bulk edit with an invalid value: undo never clears the cell's saved value", async () => {
    const h = await setup();
    let out!: Awaited<ReturnType<typeof h.result.current.setMany>>;
    await act(async () => {
      out = await h.result.current.setMany([
        { cardId: 102, colId: "conduct", value: "Superb" }, // not an option: refused, never sent
        { cardId: 102, colId: "class_teacher_comment", value: "Kind and curious." },
      ]);
    });
    expect(out.saved).toBe(1);
    expect(out.errors).toHaveLength(1);
    expect(api.patchInputs).toHaveBeenCalledTimes(1);
    expect(api.patchInputs.mock.calls[0][1]).toEqual([{ key: "class_teacher_comment", subject_id: null, value: "Kind and curious.", approve: undefined }]);
    // Row undo (⌘Z) must restore "Very good" on screen and must not send conduct = null.
    api.patchInputs.mockClear();
    act(() => void h.result.current.undoRow(102));
    await advance(10);
    expect(row(h, 102).cells.conduct.value).toBe("Very good");
    expect(row(h, 102).cells.class_teacher_comment.value).toBeNull();
    const sent = api.patchInputs.mock.calls.flatMap((c) => c[1] as Array<{ key: string; value: unknown }>);
    expect(sent.find((c) => c.key === "conduct" && c.value == null)).toBeUndefined();
  });

  it("row undo reverts the last change of that row (typing merges within 3 s)", async () => {
    const h = await setup();
    act(() => void h.result.current.setValue(103, "conduct", "G"));
    act(() => void h.result.current.setValue(103, "conduct", "Good"));
    expect(h.result.current.canUndoRow(103)).toBe(true);
    act(() => void h.result.current.undoRow(103));
    expect(row(h, 103).cells.conduct.value).toBeNull();
    expect(fb.info).toHaveBeenCalledWith(T.bulk.rowUndone("Gisa Mugabo"), expect.anything());
    act(() => void h.result.current.undoRow(103));
    expect(fb.info).toHaveBeenCalledWith(T.bulk.nothingToUndo, expect.anything());
  });

  it("hasUnsaved / flushAll", async () => {
    const h = await setup();
    act(() => void h.result.current.setValue(102, "conduct", "Good"));
    expect(h.result.current.hasUnsaved()).toBe(true);
    await act(async () => {
      await h.result.current.flushAll();
    });
    expect(api.patchInputs).toHaveBeenCalledTimes(1);
    expect(h.result.current.hasUnsaved()).toBe(false);
  });
});

describe("waivers", () => {
  it("waive marks the cell waived (complete for the count); unwaive puts it back to missing", async () => {
    api.waive.mockResolvedValue({ id: 77, report_card_id: 102, requirement_key: "decision", reason: "Joined in week 9", created_by: 5, created_at: "2026-11-29T08:00:00Z" });
    api.unwaive.mockResolvedValue({ id: 77, removed: true });
    const h = await setup();
    const before = row(h, 102).complete;
    await act(async () => {
      await h.result.current.waive(102, "decision", "Joined in week 9");
    });
    expect(api.waive).toHaveBeenCalledWith(102, { requirement_key: "decision", subject_id: null, reason: "Joined in week 9" });
    expect(row(h, 102).cells.decision).toMatchObject({ state: "waived", waiver: { id: 77, reason: "Joined in week 9" } });
    expect(row(h, 102).complete).toBe(before + 1);
    await act(async () => {
      await h.result.current.unwaive(102, "decision");
    });
    expect(api.unwaive).toHaveBeenCalledWith(102, 77);
    expect(row(h, 102).cells.decision).toMatchObject({ state: "missing", waiver: null });
  });
});

void waitFor;
