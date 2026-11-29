/**
 * Onboarding state as a small observable: loads once per session (server
 * merged with the browser copy), saves both copies on every change
 * (server writes debounced 600 ms), and reports a failed server write once.
 */
import { useSyncExternalStore } from "react";
import { notify } from "../../ui/notify";
import { GUIDE_STRINGS as G } from "../strings";
import { EMPTY_ONBOARDING, mergeOnboarding, onboardingApi, readLocalOnboarding, writeLocalOnboarding, type OnboardingState } from "./onboarding";

type Status = "idle" | "loading" | "ready";

let value: OnboardingState = { ...EMPTY_ONBOARDING };
let status: Status = "idle";
/** The server route answered at least once; when false we stay local-only. */
let serverOk = false;
let warned = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let loading: Promise<OnboardingState> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function loadOnboarding(): Promise<OnboardingState> {
  if (status === "ready") return Promise.resolve(value);
  if (loading) return loading;
  status = "loading";
  emit();
  const local = readLocalOnboarding();
  loading = onboardingApi
    .get()
    .then((remote) => {
      serverOk = true;
      return local ? mergeOnboarding(remote, local) : remote;
    })
    // No route yet (404) or offline: the browser copy is all we have.
    .catch(() => local ?? { ...EMPTY_ONBOARDING })
    .then((v) => {
      value = v;
      status = "ready";
      loading = null;
      emit();
      return v;
    });
  return loading;
}

function pushRemote() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    if (!serverOk) return;
    onboardingApi.put(value).catch((e: unknown) => {
      // Only a real server failure is worth telling; a missing route means local-only by design.
      const status = (e as { status?: number })?.status ?? 0;
      if (status === 404) {
        serverOk = false;
        return;
      }
      if (!warned) {
        warned = true;
        notify.info(G.persistFailed);
      }
    });
  }, 600);
}

/** Apply a change, keep it locally at once and on the server shortly after. */
export function updateOnboarding(recipe: (s: OnboardingState) => OnboardingState): OnboardingState {
  const next = recipe(value);
  value = { ...next, version: 1, updated_at: new Date().toISOString(), tour: { ...next.tour, furthest: Math.max(next.tour.furthest, value.tour.furthest) } };
  writeLocalOnboarding(value);
  emit();
  pushRemote();
  return value;
}

export function getOnboarding(): OnboardingState {
  return value;
}

export function useOnboarding(): { state: OnboardingState; status: Status } {
  const state = useSyncExternalStore(subscribe, () => value, () => value);
  const st = useSyncExternalStore(subscribe, () => status, () => status);
  return { state, status: st };
}
