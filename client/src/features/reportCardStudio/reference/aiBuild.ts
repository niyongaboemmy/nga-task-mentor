/**
 * Running "build the card from my example" (POST /:id/reference/build): one
 * build at a time per page, its progress shared by every place that shows
 * it (the New card dialog, the Studio's Start step and the canvas panel),
 * error messages and the provider names people read.
 */
import { useCallback, useSyncExternalStore } from "react";
import { StudioApiError, toStudioError } from "../api/errors";
import { startApi } from "../manager/api";
import type { AiBuildEvent, AiBuildResult, AiBuildStage } from "../manager/types";
import { REFERENCE_STRINGS } from "./strings";

const B = REFERENCE_STRINGS.build;

export interface BuildProgressState {
  templateId: number;
  stage: Exclude<AiBuildStage, "error">;
  provider: string | null;
  /** Providers that were tried before the current one. */
  tried: string[];
  message: string | null;
  startedAt: number;
}

let progress: BuildProgressState | null = null;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();
const emit = (next: BuildProgressState | null) => {
  progress = next;
  listeners.forEach((l) => l());
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/** "gemini" -> "Gemini"; unknown names are shown as sent. */
export function providerName(p: string | null | undefined): string {
  if (!p) return "";
  return B.providers[p.toLowerCase()] ?? p;
}

/** The next progress after one stream event. */
export function advance(p: BuildProgressState, e: AiBuildEvent): BuildProgressState {
  if (e.stage === "error") return { ...p, message: e.message ?? p.message };
  const switched = !!(e.provider && p.provider && e.provider !== p.provider && !p.tried.includes(p.provider));
  return {
    ...p,
    stage: e.stage,
    provider: e.provider ?? p.provider,
    tried: switched ? [...p.tried, p.provider!] : p.tried,
    message: e.message ?? null,
  };
}

export const isAborted = (e: unknown) => e instanceof StudioApiError && e.code === "ABORTED";

/** Names of the providers a failed build tried (details.tried: strings or { provider }). */
export function triedOf(details: unknown): string[] {
  const list = details && typeof details === "object" ? (details as { tried?: unknown }).tried : null;
  if (!Array.isArray(list)) return [];
  return list
    .map((t) =>
      typeof t === "string" ? t : t && typeof t === "object" ? String((t as { provider?: unknown; name?: unknown }).provider ?? (t as { name?: unknown }).name ?? "") : "",
    )
    .filter(Boolean)
    .map(providerName);
}

/** Message + detail of a failed build, for the toast and the panel. */
export function buildErrorText(e: unknown): {
  message: string;
  detail?: string;
} {
  const err = toStudioError(e);
  const tried = triedOf(err.details);
  const triedText = tried.length ? B.tried(tried.join(", ")) : undefined;
  if (err.code === "AI_UNAVAILABLE") {
    const extra = err.message && err.message !== B.unavailable && !/^AI_/.test(err.message) ? err.message : undefined;
    return {
      message: tried.length ? B.failed : B.unavailable,
      detail: [extra, triedText].filter(Boolean).join(" ") || undefined,
    };
  }
  if (err.code === "AI_NEEDS_IMAGE") return { message: REFERENCE_STRINGS.aiNeedsImage };
  if (err.code === "NO_REFERENCE" || err.code === "REFERENCE_MISSING") return { message: B.noExample };
  if (err.code === "AI_DISABLED" || err.code === "AI_NOT_ALLOWED" || err.code === "FORBIDDEN") return { message: B.unavailable, detail: err.message || undefined };
  return {
    message: B.failed,
    detail: [err.message, triedText].filter(Boolean).join(" ") || undefined,
  };
}

/** Start a build; progress goes to every useBuildProgress() reader. */
export async function runBuild(templateId: number): Promise<AiBuildResult> {
  if (progress) throw new StudioApiError("BUSY", B.busy);
  const c = new AbortController();
  controller = c;
  emit({
    templateId,
    stage: "reading",
    provider: null,
    tried: [],
    message: null,
    startedAt: Date.now(),
  });
  try {
    return await startApi.build(templateId, {
      signal: c.signal,
      onEvent: (e) => {
        if (controller === c && progress) emit(advance(progress, e));
      },
    });
  } finally {
    if (controller === c) {
      controller = null;
      emit(null);
    }
  }
}

/** Stop the running build (the page stops waiting; the result, if any, is ignored). */
export function cancelBuild() {
  controller?.abort();
}

export function useBuildProgress(): BuildProgressState | null {
  return useSyncExternalStore(
    subscribe,
    () => progress,
    () => progress,
  );
}

/** The running build with stable run / cancel. */
export function useAiBuild() {
  const state = useBuildProgress();
  const run = useCallback((templateId: number) => runBuild(templateId), []);
  const cancel = useCallback(() => cancelBuild(), []);
  return { progress: state, run, cancel };
}

/** Test helper: forget a build left running. */
export function resetAiBuild() {
  controller?.abort();
  controller = null;
  emit(null);
}
