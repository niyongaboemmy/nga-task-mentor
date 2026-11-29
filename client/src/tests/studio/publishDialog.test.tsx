/**
 * Publish dialog (V18): saves first, the server check decides blockers,
 * blockers / no binding / long notes disable Publish, a save failure stops
 * it, success publishes with the note and the etag.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: 1, name: "Amani Keza" } }) }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn(), loading: vi.fn(), done: vi.fn(), fail: vi.fn(), progress: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts, StudioToaster: () => null, STUDIO_TOASTS: "rc-studio" }));
const mapi = vi.hoisted(() => ({ validate: vi.fn(), publish: vi.fn(), get: vi.fn(), dryRun: vi.fn() }));
vi.mock("../../features/reportCardStudio/manager/api", async (orig) => ({ ...(await orig<typeof import("../../features/reportCardStudio/manager/api")>()), managerApi: mapi }));
vi.mock("../../features/reportCardStudio/manager/directory", async (orig) => ({
  ...(await orig<typeof import("../../features/reportCardStudio/manager/directory")>()),
  useDirectory: () => ({ state: { status: "loading" }, refresh: vi.fn(), refreshing: false }),
}));
vi.mock("../../features/reportCardStudio/publish/DryRunPanel", () => ({ default: () => null }));
vi.mock("../../features/reportCardStudio/publish/ImpactNotice", () => ({ default: () => null }));

import PublishDialog from "../../features/reportCardStudio/publish/PublishDialog";
import { PUBLISH_STRINGS as P } from "../../features/reportCardStudio/publish/strings";
import { StudioResultProvider } from "../../features/reportCardStudio/shell/resultContext";
import { presetDefinition } from "../../vendor/report-card-engine";
import { loadedStore, makeDetail } from "./fixtures";
import { makeActions, renderStudio } from "./harness";

const blocker = { code: "V1_WEIGHTS_SUM", path: "structure.components", severity: "blocker", message: "Weights must add up to 100" };

function open({ bindings = [{ scope: "school", scope_id: null, card_kind: "any" }], flush = true } = {}) {
  const store = loadedStore(makeDetail({ template: { bindings: bindings as never, status: "active", current_version: 2, has_unpublished_edits: true } }));
  const actions = makeActions(store);
  (actions.flush as ReturnType<typeof vi.fn>).mockResolvedValue(flush);
  const onClose = vi.fn();
  const r = renderStudio(
    <StudioResultProvider>
      <PublishDialog onClose={onClose} autoDryRun={false} />
    </StudioResultProvider>,
    { store, actions },
  );
  return { ...r, onClose };
}
const publishBtn = () => screen.getByRole("button", { name: P.publishV(3) });

beforeEach(() => {
  for (const f of [...Object.values(mapi), ...Object.values(toasts)]) f.mockReset();
});

describe("PublishDialog", () => {
  it("saves first, then server blockers disable Publish", async () => {
    mapi.validate.mockResolvedValue({ valid: false, issues: [blocker] });
    const { actions } = open();
    await waitFor(() => expect(screen.getByText(P.blockers(1))).toBeInTheDocument());
    expect(actions.flush).toHaveBeenCalled();
    expect(screen.getByText("Weights must add up to 100")).toBeInTheDocument();
    expect(publishBtn()).toBeDisabled();
    fireEvent.click(publishBtn());
    expect(mapi.publish).not.toHaveBeenCalled();
  });

  it("no binding disables Publish and offers Choose where", async () => {
    mapi.validate.mockResolvedValue({ valid: true, issues: [] });
    open({ bindings: [] });
    await waitFor(() => expect(screen.getByText(P.noBinding)).toBeInTheDocument());
    expect(publishBtn()).toBeDisabled();
    expect(screen.getByRole("button", { name: P.chooseWhere })).toBeInTheDocument();
  });

  it("a note over 240 characters disables Publish", async () => {
    mapi.validate.mockResolvedValue({ valid: true, issues: [] });
    open();
    await waitFor(() => expect(publishBtn()).toBeEnabled());
    fireEvent.change(screen.getByLabelText(P.note), { target: { value: "x".repeat(241) } });
    expect(screen.getByText(P.noteTooLong)).toBeInTheDocument();
    expect(publishBtn()).toBeDisabled();
  });

  it("a failed save says why and does not publish", async () => {
    mapi.validate.mockResolvedValue({ valid: true, issues: [] });
    open({ flush: false });
    await waitFor(() => expect(screen.getByText(P.saveFailed)).toBeInTheDocument());
    expect(mapi.validate).not.toHaveBeenCalled();
  });

  it("publishes with the note and the draft etag; server BLOCKERS keep it open", async () => {
    mapi.validate.mockResolvedValue({ valid: true, issues: [] });
    const { StudioApiError } = await import("../../features/reportCardStudio/api/errors");
    mapi.publish.mockRejectedValueOnce(new StudioApiError("BLOCKERS", "Refused", 422, [blocker]));
    open();
    await waitFor(() => expect(publishBtn()).toBeEnabled());
    fireEvent.change(screen.getByLabelText(P.note), { target: { value: "  Comment per subject  " } });
    await act(async () => {
      fireEvent.click(publishBtn());
    });
    expect(mapi.publish).toHaveBeenCalledWith(7, "Comment per subject", "etag-1");
    await waitFor(() => expect(publishBtn()).toBeDisabled());
    expect(toasts.error).toHaveBeenCalledWith("Weights must add up to 100", expect.objectContaining({ actionLabel: P.showAll }));
  });

  it("success shows the new version", async () => {
    mapi.validate.mockResolvedValue({ valid: true, issues: [] });
    mapi.publish.mockResolvedValue({
      version: 3,
      unchanged: false,
      detail: { id: 7, name: "Hillside Academy termly card", preset_of: "normal", status: "active", draft: presetDefinition("normal"), etag: "etag-pub", draft_updated_at: null, draft_updated_by: null, draft_updated_by_name: null, draft_dirty: false, live: { version_id: 33, version: 3, definition: presetDefinition("normal"), note: null, engine_version: "2", published_at: "2026-11-29T08:00:00Z", published_by: 1, published_by_name: "Amani Keza" }, bindings: [{ scope: "school", scope_id: null, card_kind: "any" }], brand: { theme: {}, etag: null }, assets: {}, created_at: null, updated_at: null },
    });
    const { store } = open();
    await waitFor(() => expect(publishBtn()).toBeEnabled());
    await act(async () => {
      fireEvent.click(publishBtn());
    });
    expect(toasts.success).toHaveBeenCalledWith(P.published(3));
    expect(store.getState().studio.live?.version).toBe(3);
  });
});
