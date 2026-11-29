/**
 * Offline draft queue on IndexedDB (native API, no library). One record per
 * (school, person, template, channel), so a shared browser never mixes
 * schools or people. Every call resolves (never throws): when IndexedDB is
 * unavailable (private mode, blocked storage) the queue is simply empty.
 */
import type { TemplateDefinition, Theme } from "../../../vendor/report-card-engine";
import { storageKey } from "../../../tenancy/storageKey";

const DB = "amashuri-rc-studio";
const STORE = "pending";

export interface PendingSave {
  key: string;
  templateId: number;
  channel: "draft" | "brand";
  etag: string | null;
  definition?: TemplateDefinition;
  name?: string;
  theme?: Partial<Theme>;
  at: string;
}

export const pendingKey = (templateId: number, channel: "draft" | "brand") =>
  storageKey(channel === "brand" ? "rcstudio.pending.brand" : `rcstudio.pending.t${templateId}`);

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | null): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      t.oncomplete = () => {
        resolve(req ? (req.result as T) : null);
        db.close();
      };
      t.onerror = () => {
        resolve(null);
        db.close();
      };
      t.onabort = () => {
        resolve(null);
        db.close();
      };
    } catch {
      resolve(null);
      db.close();
    }
  });
}

export const offlineQueue = {
  put: (p: PendingSave) => tx("readwrite", (s) => s.put(p)).then(() => undefined),
  get: (key: string) => tx<PendingSave | undefined>("readonly", (s) => s.get(key)).then((r) => r ?? null),
  remove: (key: string) => tx("readwrite", (s) => s.delete(key)).then(() => undefined),
};
