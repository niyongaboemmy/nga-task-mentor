/**
 * UI state of the user guide (help drawer, tour, welcome), shared by the
 * host components, the command provider, the inspector panels and the
 * "Learn more" handler without touching the Studio's Redux slice.
 */
import { useSyncExternalStore } from "react";
import type { HelpTarget } from "./help/types";

export interface GuideUiState {
  help: { open: boolean; target: HelpTarget | string | null; nonce: number };
  tour: { active: boolean; index: number };
  welcome: boolean;
  /** Number of mounted guide hosts (the Studio shell host or the manager section). */
  hosts: number;
}

let state: GuideUiState = { help: { open: false, target: null, nonce: 0 }, tour: { active: false, index: 0 }, welcome: false, hosts: 0 };
const listeners = new Set<() => void>();

function set(next: Partial<GuideUiState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const guideStore = {
  get: () => state,
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  /** Open help at an article id, "id#anchor", a glossary article key, or the list (null). */
  openHelp(target: HelpTarget | string | null = null) {
    set({ help: { open: true, target, nonce: state.help.nonce + 1 }, welcome: false });
  },
  closeHelp() {
    if (state.help.open) set({ help: { ...state.help, open: false } });
  },
  toggleHelp() {
    if (state.help.open) guideStore.closeHelp();
    else guideStore.openHelp(null);
  },
  startTour(index = 0) {
    set({ tour: { active: true, index }, help: { ...state.help, open: false }, welcome: false });
  },
  setTourIndex(index: number) {
    set({ tour: { ...state.tour, index } });
  },
  endTour() {
    if (state.tour.active) set({ tour: { ...state.tour, active: false } });
  },
  showWelcome(on: boolean) {
    if (state.welcome !== on) set({ welcome: on });
  },
  addHost(): () => void {
    set({ hosts: state.hosts + 1 });
    return () => set({ hosts: Math.max(0, state.hosts - 1), ...(state.hosts <= 1 ? { tour: { ...state.tour, active: false }, welcome: false } : {}) });
  },
};

export function useGuideUi<T>(select: (s: GuideUiState) => T): T {
  return useSyncExternalStore(
    guideStore.subscribe,
    () => select(state),
    () => select(state),
  );
}
