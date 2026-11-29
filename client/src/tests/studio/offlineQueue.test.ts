/**
 * The offline queue never throws: without IndexedDB (private mode, blocked
 * storage, this test environment) every call resolves and the queue is empty.
 * Keys separate templates and channels.
 */
import { describe, expect, it } from "vitest";
import { offlineQueue, pendingKey } from "../../features/reportCardStudio/hooks/offlineQueue";

describe("offline queue", () => {
  it("resolves without IndexedDB", async () => {
    expect(typeof indexedDB).toBe("undefined");
    await expect(offlineQueue.put({ key: "k", templateId: 1, channel: "draft", etag: null, at: "" })).resolves.toBeUndefined();
    await expect(offlineQueue.get("k")).resolves.toBeNull();
    await expect(offlineQueue.remove("k")).resolves.toBeUndefined();
  });

  it("keys per template for drafts, one key for the school brand", () => {
    expect(pendingKey(7, "draft")).not.toBe(pendingKey(8, "draft"));
    expect(pendingKey(7, "brand")).toBe(pendingKey(8, "brand"));
    expect(pendingKey(7, "draft")).toContain("rcstudio.pending.t7");
  });
});
