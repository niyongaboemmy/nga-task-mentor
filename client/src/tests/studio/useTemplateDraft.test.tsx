/**
 * Autosave state machine (plan 4.2 / 8.5): 800 ms debounce, If-Match etag,
 * retries after 2 / 5 / 15 s, offline queue, back-online sync, 409 conflict,
 * 403 read-only, flush. The API, the offline queue and the toasts are mocked
 * at module level (never axios).
 */
import { act, render, renderHook, screen, fireEvent } from "@testing-library/react";
import { Provider } from "react-redux";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  saveDraft: vi.fn(),
  patchBrand: vi.fn(),
  get: vi.fn(),
  getBrand: vi.fn(),
}));
vi.mock("../../features/reportCardStudio/api/studioApi", () => ({ studioApi: api }));

const queue = vi.hoisted(() => ({ put: vi.fn(), get: vi.fn(), remove: vi.fn() }));
vi.mock("../../features/reportCardStudio/hooks/offlineQueue", () => ({
  offlineQueue: queue,
  pendingKey: (id: number, c: string) => (c === "brand" ? "pending.brand" : `pending.t${id}`),
}));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts }));

import { StudioApiError } from "../../features/reportCardStudio/api/errors";
import { AUTOSAVE_DEBOUNCE_MS, RETRY_DELAYS_MS, useTemplateDraft } from "../../features/reportCardStudio/hooks/useTemplateDraft";
import { editDoc } from "../../features/reportCardStudio/store/thunks";
import { studioActions as A } from "../../features/reportCardStudio/store/studioSlice";
import ConflictDialog from "../../features/reportCardStudio/ui/ConflictDialog";
import { STUDIO_STRINGS as T } from "../../features/reportCardStudio/ui/strings";
import { loadedStore, makeDetail, type TestStore } from "./fixtures";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));

const network = () => new StudioApiError("NETWORK", "Network down");
const conflict = () => new StudioApiError("CONFLICT", "Someone saved", 409);

function setup(store: TestStore = loadedStore()) {
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
  const hook = renderHook(() => useTemplateDraft(), { wrapper });
  return { store, hook };
}

const rename = (store: TestStore, name: string) =>
  act(() => {
    store.dispatch(editDoc("Rename", (d) => void (d.name = name)));
  });

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-29T08:00:00Z") });
  for (const f of [...Object.values(api), ...Object.values(queue), ...Object.values(toasts)]) f.mockReset();
  queue.get.mockResolvedValue(null);
  queue.put.mockResolvedValue(undefined);
  queue.remove.mockResolvedValue(undefined);
  api.saveDraft.mockResolvedValue({ etag: "etag-2", draft_updated_at: "2026-11-29T08:00:01Z" });
  api.patchBrand.mockResolvedValue({ etag: "brand-2", theme: {} });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useTemplateDraft debounce and If-Match", () => {
  it("saves 800 ms after the last edit, once, with the draft etag", async () => {
    const { store } = setup();
    rename(store, "Hillside A");
    await advance(AUTOSAVE_DEBOUNCE_MS - 100);
    rename(store, "Hillside B");
    await advance(AUTOSAVE_DEBOUNCE_MS - 100);
    expect(api.saveDraft).not.toHaveBeenCalled();
    await advance(150);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    const [id, body, etag] = api.saveDraft.mock.calls[0];
    expect(id).toBe(7);
    expect(body.name).toBe("Hillside B");
    expect(body.definition).toEqual(store.getState().studio.doc!.draft);
    expect(etag).toBe("etag-1");
    const s = store.getState().studio;
    expect(s.save.status).toBe("saved");
    expect(s.draftEtag).toBe("etag-2");
  });

  it("the next save sends the etag returned by the previous one", async () => {
    const { store } = setup();
    rename(store, "One");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    rename(store, "Two");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.saveDraft.mock.calls[1][2]).toBe("etag-2");
  });

  it("brand edits save on their own channel with the brand etag", async () => {
    const { store } = setup();
    act(() => {
      store.dispatch(editDoc("Accent", (d) => void (d.brand.accent = "#1e40af")));
    });
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.patchBrand).toHaveBeenCalledWith(expect.objectContaining({ accent: "#1e40af" }), "brand-1");
    expect(store.getState().studio.brandEtag).toBe("brand-2");
  });

  it("an edit made while saving is saved right after", async () => {
    let release!: (v: unknown) => void;
    api.saveDraft.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const { store } = setup();
    rename(store, "First");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(store.getState().studio.save.status).toBe("saving");
    rename(store, "Second");
    await act(async () => {
      release({ etag: "etag-2", draft_updated_at: "2026-11-29T08:00:01Z" });
    });
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.saveDraft.mock.calls[1][1].name).toBe("Second");
    expect(store.getState().studio.save.status).toBe("saved");
  });
});

describe("useTemplateDraft retries and offline", () => {
  // navigator.onLine as the browser reports it (jsdom says online by default).
  const setOnline = (on: boolean) => Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => on });
  afterEach(() => setOnline(true));

  it("retries after 2, 5 and 15 s, then keeps the change on this device and says the server can't be reached", async () => {
    api.saveDraft.mockRejectedValue(network());
    const { store } = setup();
    rename(store, "Offline edit");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    expect(store.getState().studio.save).toMatchObject({ status: "retrying", attempt: 1 });

    await advance(RETRY_DELAYS_MS[0] - 50);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    await advance(60);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(store.getState().studio.save.attempt).toBe(2);

    await advance(RETRY_DELAYS_MS[1] + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(3);
    await advance(RETRY_DELAYS_MS[2] + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(4);

    // The browser is online, so this is not "Offline": the server could not be reached (e.g. a CORS
    // preflight refused). The change is still kept on this device, and Retry is offered.
    expect(store.getState().studio.save.status).toBe("error");
    expect(queue.put).toHaveBeenCalledWith(
      expect.objectContaining({ key: "pending.t7", templateId: 7, channel: "draft", name: "Offline edit", etag: "etag-1" }),
    );
    expect(toasts.sticky).toHaveBeenCalledWith(T.save.unreachable, expect.objectContaining({ actionLabel: T.save.retryNow }));
    expect(toasts.sticky).not.toHaveBeenCalledWith(T.save.offline, expect.anything());
    // no more automatic attempts until the user retries or edits again
    await advance(60_000);
    expect(api.saveDraft).toHaveBeenCalledTimes(4);
  });

  it("a browser that is really offline keeps the change at once and says Offline", async () => {
    setOnline(false);
    api.saveDraft.mockRejectedValue(network());
    const { store } = setup();
    rename(store, "Kept offline");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    expect(store.getState().studio.save.status).toBe("offline");
    expect(queue.put).toHaveBeenCalledWith(expect.objectContaining({ key: "pending.t7", name: "Kept offline" }));
    expect(toasts.sticky).toHaveBeenCalledWith(T.save.offline, expect.objectContaining({ actionLabel: T.save.retryNow }));
  });

  it("edits while retrying do not reset the backoff", async () => {
    api.saveDraft.mockRejectedValue(network());
    const { store } = setup();
    rename(store, "A");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    rename(store, "B");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    await advance(RETRY_DELAYS_MS[0]);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.saveDraft.mock.calls[1][1].name).toBe("B");
  });

  it("back online: syncs what was kept, clears the queue and says so", async () => {
    setOnline(false);
    api.saveDraft.mockRejectedValue(network());
    const { store } = setup();
    rename(store, "Kept");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(store.getState().studio.save.status).toBe("offline");
    setOnline(true);

    api.saveDraft.mockReset();
    api.saveDraft.mockResolvedValue({ etag: "etag-9", draft_updated_at: "2026-11-29T08:10:00Z" });
    queue.get.mockResolvedValue({ key: "pending.t7" });
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await advance(10);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    expect(store.getState().studio.save.status).toBe("saved");
    expect(queue.remove).toHaveBeenCalledWith("pending.t7");
    expect(toasts.dismiss).toHaveBeenCalled();
    expect(toasts.success).toHaveBeenCalledWith(T.save.synced);
  });

  it("retryNow() saves at once after a failure", async () => {
    api.saveDraft.mockRejectedValueOnce(new StudioApiError("INVALID_DEFINITION", "Bad", 422, [{ message: "Weights must add to 100" }]));
    const { store, hook } = setup();
    rename(store, "Bad");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(store.getState().studio.save.status).toBe("error");
    expect(toasts.error).toHaveBeenCalledWith(T.save.invalid, expect.objectContaining({ detail: "Weights must add to 100", actionLabel: T.save.retryNow }));
    act(() => hook.result.current.retryNow());
    await advance(10);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(store.getState().studio.save.status).toBe("saved");
  });

  it("restores a draft kept offline in an earlier session", async () => {
    const store = loadedStore();
    const kept = { ...store.getState().studio.doc!.draft, name: "kept" };
    queue.get.mockImplementation(async (k: string) => (k === "pending.t7" ? { key: k, templateId: 7, channel: "draft", etag: "etag-1", definition: kept, name: "Kept offline", at: "" } : null));
    setup(store);
    await advance(10);
    expect(store.getState().studio.doc!.name).toBe("Kept offline");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
  });
});

describe("useTemplateDraft conflicts and permissions", () => {
  it("409 fetches their version, opens the conflict and stops autosaving", async () => {
    api.saveDraft.mockRejectedValueOnce(conflict());
    const theirs = makeDetail({ template: { name: "Their name", draft_updated_by: { id: 2, name: "Teta Ineza" } }, etag: "etag-theirs" });
    api.get.mockResolvedValue(theirs);
    const { store } = setup();
    rename(store, "Mine");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    const s = store.getState().studio;
    expect(s.save.status).toBe("conflict");
    expect(s.conflict?.theirs.etag).toBe("etag-theirs");
    expect(toasts.sticky).toHaveBeenCalledWith(T.conflict.title, expect.objectContaining({ actionLabel: T.conflict.review }));
    rename(store, "Mine again");
    await advance(AUTOSAVE_DEBOUNCE_MS * 3);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);

    // Keep mine: the next save goes on top of theirs.
    act(() => {
      store.dispatch(A.conflictKeepMine());
    });
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.saveDraft.mock.calls[1][2]).toBe("etag-theirs");
    expect(api.saveDraft.mock.calls[1][1].name).toBe("Mine again");
  });

  it("a brand conflict re-applies our changes on the latest brand and saves again", async () => {
    api.patchBrand.mockRejectedValueOnce(new StudioApiError("CONFLICT", "x", 412));
    api.getBrand.mockResolvedValue({ theme: { ink: "#111111" }, etag: "brand-9" });
    const { store } = setup();
    act(() => {
      store.dispatch(editDoc("Accent", (d) => void (d.brand.accent = "#1e40af")));
    });
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(api.patchBrand).toHaveBeenCalledTimes(2);
    expect(api.patchBrand.mock.calls[1]).toEqual([expect.objectContaining({ ink: "#111111", accent: "#1e40af" }), "brand-9"]);
  });

  it("403 turns the Studio read-only with a sticky error", async () => {
    api.saveDraft.mockRejectedValueOnce(new StudioApiError("FORBIDDEN", "No", 403));
    const { store } = setup();
    rename(store, "X");
    await advance(AUTOSAVE_DEBOUNCE_MS + 10);
    expect(store.getState().studio.readOnly).toBe(true);
    expect(toasts.error).toHaveBeenCalledWith(T.errors.forbidden, { sticky: true });
  });

  it("flush() saves now and resolves true when everything is saved", async () => {
    const { store, hook } = setup();
    rename(store, "Publish me");
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.flush();
    });
    expect(ok).toBe(true);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    await advance(AUTOSAVE_DEBOUNCE_MS * 2);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
  });

  it("flush() resolves false when the save fails", async () => {
    api.saveDraft.mockRejectedValueOnce(new StudioApiError("BAD", "Refused", 400));
    const { store, hook } = setup();
    rename(store, "X");
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.flush();
    });
    expect(ok).toBe(false);
  });
});

describe("ConflictDialog", () => {
  it("names who changed it, the changed areas, and offers the three choices", async () => {
    const theirs = makeDetail({ template: { draft_updated_by: { id: 2, name: "Teta Ineza" } } });
    const mine = JSON.parse(JSON.stringify(theirs.draft));
    mine.layout.blocks[0].hidden = true;
    const onChoose = vi.fn().mockResolvedValue(undefined);
    render(<ConflictDialog theirs={theirs} mine={mine} onChoose={onChoose} />);
    expect(screen.getByRole("dialog", { name: T.conflict.title })).toBeInTheDocument();
    expect(screen.getByText(/Changed by Teta Ineza/)).toBeInTheDocument();
    expect(screen.getByText("Blocks")).toBeInTheDocument();
    for (const [label, choice] of [
      [T.conflict.keepMine, "keep_mine"],
      [T.conflict.useTheirs, "use_theirs"],
      [T.conflict.copyMine, "copy_mine"],
    ] as const) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: label }));
      });
      expect(onChoose).toHaveBeenLastCalledWith(choice);
    }
  });

  it("disables every choice while one is running", async () => {
    let release!: () => void;
    const onChoose = vi.fn(() => new Promise<void>((r) => (release = r)));
    const theirs = makeDetail();
    render(<ConflictDialog theirs={theirs} mine={theirs.draft} onChoose={onChoose} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: T.conflict.useTheirs }));
    });
    expect(screen.getByRole("button", { name: T.conflict.keepMine })).toBeDisabled();
    await act(async () => release());
    expect(screen.getByRole("button", { name: T.conflict.keepMine })).toBeEnabled();
  });
});
