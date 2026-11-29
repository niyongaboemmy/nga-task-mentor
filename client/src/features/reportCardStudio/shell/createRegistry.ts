/**
 * A tiny observable registry keyed by id: the extension points (steps,
 * inspector panels, commands, canvas handlers) are built on it, so other
 * Studio features register items without editing the shell. Registering an
 * existing id replaces it; the returned function unregisters.
 */
import { useSyncExternalStore } from "react";

export interface Registry<T extends { id: string }> {
  register(item: T): () => void;
  unregister(id: string): void;
  get(id: string): T | undefined;
  list(): T[];
  subscribe(cb: () => void): () => void;
  useItems(): T[];
}

export function createRegistry<T extends { id: string }>(sort?: (a: T, b: T) => number): Registry<T> {
  const items = new Map<string, T>();
  const listeners = new Set<() => void>();
  let snapshot: T[] = [];
  const emit = () => {
    snapshot = Array.from(items.values());
    if (sort) snapshot.sort(sort);
    listeners.forEach((l) => l());
  };
  const reg: Registry<T> = {
    register(item) {
      items.set(item.id, item);
      emit();
      return () => {
        if (items.get(item.id) === item) {
          items.delete(item.id);
          emit();
        }
      };
    },
    unregister(id) {
      if (items.delete(id)) emit();
    },
    get: (id) => items.get(id),
    list: () => snapshot,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    useItems() {
      return useSyncExternalStore(reg.subscribe, reg.list, reg.list);
    },
  };
  return reg;
}
