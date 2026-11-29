/**
 * API clients: If-Match on writes (Studio draft autosave, data-entry PATCH),
 * etag cleaning, and the StudioApiError mapping (transient / conflict).
 * The app's axios instance module is mocked, not axios internals.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock("../../utils/axiosConfig", async () => {
  const axios = await import("axios");
  return { default: http, isAxiosError: axios.isAxiosError, API_BASE_URL: "/api" };
});

import { studioApi } from "../../features/reportCardStudio/api/studioApi";
import { StudioApiError, toStudioError } from "../../features/reportCardStudio/api/errors";
import { dataEntryApi } from "../../features/reportCardDataEntry/api/dataEntryApi";

const httpError = (status: number | null, data: unknown = {}, code?: string) => {
  const cfg = { headers: new AxiosHeaders() } as never;
  return new AxiosError("x", code, cfg, {}, status == null ? undefined : ({ status, data, statusText: "", headers: {}, config: cfg } as never));
};

beforeEach(() => {
  for (const f of Object.values(http)) f.mockReset();
});

describe("Studio API", () => {
  it("saveDraft sends If-Match with the quoted etag and cleans the returned etag", async () => {
    http.patch.mockResolvedValue({ data: { etag: 'W/"abc"', saved_at: "2026-11-29T08:00:00Z" }, headers: {} });
    const res = await studioApi.saveDraft(7, { definition: {} as never, name: "Hillside" }, "etag-1");
    expect(http.patch).toHaveBeenCalledWith("/report-card-templates/7/draft", { definition: {}, name: "Hillside" }, { headers: { "If-Match": '"etag-1"' } });
    expect(res).toEqual({ etag: "abc", draft_updated_at: "2026-11-29T08:00:00Z" });
  });

  it("no etag, no If-Match", async () => {
    http.patch.mockResolvedValue({ data: {}, headers: { etag: '"h"' } });
    const res = await studioApi.saveDraft(7, { definition: {} as never }, null);
    expect(http.patch.mock.calls[0][2]).toEqual({});
    expect(res.etag).toBe("h");
  });

  it("errors become StudioApiError with the right flags", async () => {
    http.patch.mockRejectedValue(httpError(409, { code: "CONFLICT", message: "Someone saved" }));
    const e = await studioApi.saveDraft(7, { definition: {} as never }, "x").catch((x) => x);
    expect(e).toBeInstanceOf(StudioApiError);
    expect(e.isConflict).toBe(true);
    expect(e.transient).toBe(false);
  });
});

describe("toStudioError", () => {
  it("maps network, timeout, 5xx, 429, 403, 404, 412 and named 409s", () => {
    expect(toStudioError(httpError(null)).code).toBe("NETWORK");
    expect(toStudioError(httpError(null)).transient).toBe(true);
    expect(toStudioError(httpError(null, {}, "ECONNABORTED")).code).toBe("TIMEOUT");
    expect(toStudioError(httpError(503)).transient).toBe(true);
    expect(toStudioError(httpError(429)).transient).toBe(true);
    expect(toStudioError(httpError(403)).code).toBe("FORBIDDEN");
    expect(toStudioError(httpError(404)).code).toBe("NOT_FOUND");
    expect(toStudioError(httpError(412)).isConflict).toBe(true);
    const named = toStudioError(httpError(409, { code: "NAME_TAKEN", message: "Name taken" }));
    expect(named.isConflict).toBe(false);
    expect(named.message).toBe("Name taken");
    expect(toStudioError(new Error("boom")).code).toBe("UNKNOWN");
    const same = new StudioApiError("X", "y");
    expect(toStudioError(same)).toBe(same);
  });
});

describe("Data-entry API", () => {
  it("patchInputs sends the etag in the body and as If-Match", async () => {
    http.patch.mockResolvedValue({ data: { etag: "e2" } });
    await dataEntryApi.patchInputs(41, [{ key: "conduct", value: "Good" }], "e1");
    expect(http.patch).toHaveBeenCalledWith("/report-cards/41/inputs", { changes: [{ key: "conduct", value: "Good" }], etag: "e1" }, { headers: { "If-Match": '"e1"' } });
  });

  it("requirements passes the class filter only when given", async () => {
    http.get.mockResolvedValue({ data: {} });
    await dataEntryApi.requirements(5, 12);
    expect(http.get).toHaveBeenLastCalledWith("/report-cycles/5/requirements", { params: { class_group_id: 12 } });
    await dataEntryApi.requirements(5);
    expect(http.get).toHaveBeenLastCalledWith("/report-cycles/5/requirements", { params: {} });
  });

  it("export reads the filename from Content-Disposition", async () => {
    http.get.mockResolvedValue({ data: new Blob(["x"]), headers: { "content-disposition": "attachment; filename*=UTF-8''P4%20Blue.xlsx" } });
    const out = await dataEntryApi.exportInputs(5, "fallback.xlsx");
    expect(out.filename).toBe("P4 Blue.xlsx");
    http.get.mockResolvedValue({ data: new Blob(["x"]), headers: {} });
    expect((await dataEntryApi.exportInputs(5, "fallback.xlsx")).filename).toBe("fallback.xlsx");
  });

  it("import sends dry_run=1 for the preview", async () => {
    http.post.mockResolvedValue({ data: { dry_run: true } });
    await dataEntryApi.importInputs(5, new File(["x"], "data.xlsx"), true);
    expect(http.post.mock.calls[0][2]).toEqual({ params: { dry_run: 1 } });
    await dataEntryApi.importInputs(5, new File(["x"], "data.xlsx"), false);
    expect(http.post.mock.calls[1][2]).toEqual({ params: {} });
  });
});
