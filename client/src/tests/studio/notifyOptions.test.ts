/**
 * The options each notify helper hands to react-toastify (plan 8.4): own
 * container, 2.6 s results, 6 s errors, sticky = no auto close.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const t = vi.hoisted(() => {
  const fn = Object.assign(vi.fn(() => "id"), {
    success: vi.fn(() => "id"),
    info: vi.fn(() => "id"),
    error: vi.fn(() => "id"),
    warning: vi.fn(() => "id"),
    loading: vi.fn(() => "id"),
    update: vi.fn(),
    dismiss: vi.fn(),
  });
  return fn;
});
vi.mock("react-toastify", () => ({ toast: t, ToastContainer: () => null }));
vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));

import { notify, STUDIO_TOASTS } from "../../features/reportCardStudio/ui/notify";

const opts = (f: { mock: { calls: unknown[][] } }) => f.mock.calls[f.mock.calls.length - 1][1] as Record<string, unknown>;

describe("notify options", () => {
  beforeEach(() => vi.clearAllMocks());

  it("success: own container, short; with undo 2.6 s", () => {
    notify.success("Saved");
    expect(opts(t.success)).toMatchObject({ containerId: STUDIO_TOASTS });
    notify.success("Hidden", { undo: () => undefined, id: "x" });
    expect(opts(t.success)).toMatchObject({ containerId: STUDIO_TOASTS, autoClose: 2600, toastId: "x" });
  });

  it("info closes after 2.6 s, error after 6 s, sticky error never", () => {
    notify.info("Hi");
    expect(opts(t.info)).toMatchObject({ autoClose: 2600, containerId: STUDIO_TOASTS });
    notify.error("Bad");
    expect(opts(t.error)).toMatchObject({ autoClose: 6000 });
    notify.error("Bad", { sticky: true });
    expect(opts(t.error)).toMatchObject({ autoClose: false });
  });

  it("sticky warnings never close and ignore clicks", () => {
    notify.sticky("Offline");
    expect(opts(t.warning)).toMatchObject({ autoClose: false, closeOnClick: false, containerId: STUDIO_TOASTS });
    notify.sticky("Conflict", { kind: "error" });
    expect(opts(t.error)).toMatchObject({ autoClose: false });
    notify.sticky("Resume", { kind: "info" });
    expect(opts(t.info)).toMatchObject({ autoClose: false });
  });

  it("done / fail turn a loading toast into a result", () => {
    notify.done("id", "Ready");
    expect(t.update).toHaveBeenLastCalledWith("id", expect.objectContaining({ type: "success", isLoading: false, autoClose: 2600 }));
    notify.fail("id", "Failed");
    expect(t.update).toHaveBeenLastCalledWith("id", expect.objectContaining({ type: "error", isLoading: false, autoClose: 6000 }));
  });

  it("dismiss() without an id only clears the Studio container", () => {
    notify.dismiss();
    expect(t.dismiss).toHaveBeenLastCalledWith({ containerId: STUDIO_TOASTS });
    notify.dismiss("abc");
    expect(t.dismiss).toHaveBeenLastCalledWith("abc");
  });
});
