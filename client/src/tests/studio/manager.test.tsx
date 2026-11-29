/**
 * Templates manager list states (skeleton after 150 ms, empty, error with
 * retry, the list) and the version history: restore with Undo.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: 1, name: "Amani Keza" } }) }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn(), loading: vi.fn(), done: vi.fn(), fail: vi.fn(), progress: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts, StudioToaster: () => null, STUDIO_TOASTS: "rc-studio" }));
const mapi = vi.hoisted(() => ({
  flags: vi.fn(),
  list: vi.fn(),
  brand: vi.fn(),
  get: vi.fn(),
  versions: vi.fn(),
  version: vi.fn(),
  restore: vi.fn(),
  saveDraft: vi.fn(),
  coverage: vi.fn(),
  cycles: vi.fn(),
}));
vi.mock("../../features/reportCardStudio/manager/api", async (orig) => ({ ...(await orig<typeof import("../../features/reportCardStudio/manager/api")>()), managerApi: mapi }));
vi.mock("../../features/reportCardStudio/manager/directory", async (orig) => ({
  ...(await orig<typeof import("../../features/reportCardStudio/manager/directory")>()),
  useDirectory: () => ({ state: { status: "loading" }, refresh: vi.fn(), refreshing: false }),
}));
vi.mock("../../features/reportCardStudio/manager/CoverageBoard", () => ({ default: () => null }));

import { presetDefinition } from "../../vendor/report-card-engine";
import TemplatesManagerPage from "../../features/reportCardStudio/manager/TemplatesManagerPage";
import VersionsDrawer from "../../features/reportCardStudio/manager/VersionsDrawer";
import { MANAGER_STRINGS as M } from "../../features/reportCardStudio/manager/strings";
import type { ManagerTemplate, WireDetail } from "../../features/reportCardStudio/manager/types";
import { makeStore } from "./fixtures";
import "./harness";

const tpl = (id: number, name: string): ManagerTemplate => ({
  id,
  name,
  preset_of: "normal",
  status: "active",
  liveVersion: 2,
  liveVersionId: 20 + id,
  publishedAt: "2026-11-10T08:00:00Z",
  dirty: false,
  bindings: [],
  updatedAt: "2026-11-10T08:00:00Z",
  draftUpdatedAt: "2026-11-10T08:00:00Z",
  draftUpdatedByName: "Teta Ineza",
  thumbnailDef: presetDefinition("normal"),
  thumbnail: null,
});

const detail = (over: Partial<WireDetail> = {}): WireDetail => ({
  id: 7,
  name: "Hillside Academy termly card",
  preset_of: "normal",
  status: "active",
  draft: presetDefinition("normal"),
  etag: "etag-r",
  draft_updated_at: null,
  draft_updated_by: null,
  draft_updated_by_name: null,
  draft_dirty: true,
  live: null,
  bindings: [],
  brand: { theme: {}, etag: null },
  assets: {},
  created_at: null,
  updated_at: null,
  ...over,
});

function renderManager() {
  return render(
    <Provider store={makeStore()}>
      <MemoryRouter>
        <TemplatesManagerPage canManage />
      </MemoryRouter>
    </Provider>,
  );
}

beforeEach(() => {
  for (const f of [...Object.values(mapi), ...Object.values(toasts)]) f.mockReset();
  mapi.brand.mockResolvedValue({ theme: {}, assets: {} });
  try {
    localStorage.clear();
  } catch {
    /* ignore */
  }
});
afterEach(() => vi.useRealTimers());

describe("Templates manager list states", () => {
  it("shows the skeleton only when loading takes longer than 150 ms, then the list", async () => {
    let release!: (v: ManagerTemplate[]) => void;
    mapi.list.mockReturnValue(new Promise((r) => (release = r)));
    const { container } = renderManager();
    const busy = container.querySelector("[aria-busy]")!;
    expect(busy).toHaveAttribute("aria-busy", "true");
    // no flash for fast answers
    expect(container.querySelector(".rcs-mgrid[aria-hidden='true']")).toBeNull();
    await waitFor(() => expect(container.querySelector(".rcs-mgrid[aria-hidden='true']")).not.toBeNull());
    await act(async () => {
      release([tpl(1, "Hillside General"), tpl(2, "Hillside TVET")]);
    });
    // the skeleton stays at least 300 ms, then the list
    expect(await screen.findByText("Hillside General", {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByText("Hillside TVET")).toBeInTheDocument();
    expect(busy).toHaveAttribute("aria-busy", "false");
    expect(container.querySelector(".rcs-mgrid[aria-hidden='true']")).toBeNull();
  });

  it("empty state offers New card", async () => {
    mapi.list.mockResolvedValue([]);
    renderManager();
    expect(await screen.findByText(M.empty)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: M.newCard }).length).toBeGreaterThan(0);
  });

  it("error shows the message with Retry, and Retry loads again", async () => {
    mapi.list.mockRejectedValueOnce(new Error("Network down"));
    renderManager();
    expect(await screen.findByText(M.loadError)).toBeInTheDocument();
    expect(toasts.error).toHaveBeenCalledWith(M.loadError, expect.objectContaining({ actionLabel: M.errors.retry }));
    mapi.list.mockResolvedValue([tpl(3, "Hillside Cambridge")]);
    fireEvent.click(screen.getByRole("button", { name: M.errors.retry }));
    expect(await screen.findByText("Hillside Cambridge")).toBeInTheDocument();
    expect(mapi.list).toHaveBeenCalledTimes(2);
  });
});

/** Click "Restore vN" once the list has settled (re-query so the click never lands on a replaced node). */
async function clickRestore(v: number) {
  await screen.findByRole("button", { name: M.versions.restore(v) });
  await waitFor(() => expect(screen.getByRole("button", { name: M.versions.restore(v) })).toBeEnabled());
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: M.versions.restore(v) }));
  });
}

describe("Version history: restore with Undo", () => {
  const versions = [
    { id: 21, version: 1, note: "First", engine_version: "2", sha256: null, published_by_name: "Teta Ineza", published_at: "2026-10-01T08:00:00Z", live: false },
    { id: 22, version: 2, note: "Comments", engine_version: "2", sha256: null, published_by_name: "Teta Ineza", published_at: "2026-11-01T08:00:00Z", live: true },
  ];

  it("restores a version into the draft, then Undo puts the previous draft back", async () => {
    mapi.versions.mockResolvedValue(versions);
    const prev = presetDefinition("tvet");
    mapi.restore.mockResolvedValue({ etag: "etag-after", previous: { definition: prev, etag: "etag-before" }, detail: detail() });
    mapi.saveDraft.mockResolvedValue({ etag: "etag-undo" });
    mapi.get.mockResolvedValue(detail({ draft: prev, etag: "etag-undo" }));
    const onDraftReplaced = vi.fn();
    const beforeRestore = vi.fn(async () => true);
    render(<VersionsDrawer templateId={7} name="Hillside" canManage etag={() => "etag-now"} beforeRestore={beforeRestore} onDraftReplaced={onDraftReplaced} onClose={vi.fn()} />);
    await clickRestore(1);
    await waitFor(() => expect(toasts.success).toHaveBeenCalled());
    expect(beforeRestore).toHaveBeenCalled();
    expect(mapi.restore).toHaveBeenCalledWith(7, 1, "etag-now");
    expect(onDraftReplaced).toHaveBeenCalledWith(expect.objectContaining({ etag: "etag-r" }));
    expect(toasts.success).toHaveBeenCalledWith(M.versions.restored(1), expect.objectContaining({ undo: expect.any(Function) }));
    await act(async () => {
      toasts.success.mock.calls[0][1].undo();
    });
    await waitFor(() => expect(toasts.info).toHaveBeenCalledWith(M.toasts.undone));
    expect(mapi.saveDraft).toHaveBeenCalledWith(7, prev, "etag-after");
    expect(onDraftReplaced).toHaveBeenLastCalledWith(expect.objectContaining({ etag: "etag-undo" }));
  });

  it("is blocked while the Studio has unsaved edits", async () => {
    mapi.versions.mockResolvedValue(versions);
    render(<VersionsDrawer templateId={7} name="Hillside" canManage guard={() => M.unsavedElsewhere} onClose={vi.fn()} />);
    await clickRestore(1);
    expect(mapi.restore).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith(M.versions.restoreBlocked, { detail: M.unsavedElsewhere });
  });

  it("a failed restore offers Retry; a failed load shows the error", async () => {
    mapi.versions.mockResolvedValue(versions);
    mapi.restore.mockRejectedValue(new Error("Server down"));
    render(<VersionsDrawer templateId={7} name="Hillside" canManage onClose={vi.fn()} />);
    await clickRestore(1);
    expect(toasts.error).toHaveBeenCalledWith(M.versions.restoreFailed(1), expect.objectContaining({ actionLabel: M.errors.retry }));
    expect(screen.getByRole("button", { name: M.versions.restore(1) })).toBeEnabled();
  });

  it("history load error offers Retry", async () => {
    mapi.versions.mockRejectedValueOnce(new Error("Network down"));
    render(<VersionsDrawer templateId={7} name="Hillside" canManage onClose={vi.fn()} />);
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(M.versions.loadError, expect.objectContaining({ actionLabel: M.errors.retry })));
    mapi.versions.mockResolvedValue(versions);
    act(() => toasts.error.mock.calls[0][1].onAction());
    expect(await screen.findByRole("button", { name: M.versions.restore(1) })).toBeInTheDocument();
  });
});
