/**
 * "Learn more" hook: the help centre (Phase 10) registers a handler that
 * opens an article in the guide panel. Until one is registered, Learn more
 * links are hidden.
 */
import { useSyncExternalStore } from "react";

type Handler = (article: string, term: string) => void;

let handler: Handler | null = null;
const listeners = new Set<() => void>();

export function setLearnMoreHandler(next: Handler | null): () => void {
  handler = next;
  listeners.forEach((l) => l());
  return () => {
    if (handler === next) {
      handler = null;
      listeners.forEach((l) => l());
    }
  };
}

export function openLearnMore(article: string, term: string): boolean {
  if (!handler) return false;
  handler(article, term);
  return true;
}

export function useLearnMoreAvailable(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => handler !== null,
    () => false,
  );
}
