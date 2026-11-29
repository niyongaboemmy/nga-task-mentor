/**
 * Per-viewer UI state of the brand kit: which folds are open, the line the
 * person last clicked on the card (its fold opens and scrolls into view) and
 * the phone preview's theme. Fold and phone choices are remembered in
 * localStorage as a convenience only; every access is guarded.
 */
import { useSyncExternalStore } from "react";

export type PhoneTheme = "light" | "dark";

interface BrandUiState {
  folds: Record<string, boolean>;
  focusLine: { key: string; at: number } | null;
  phone: PhoneTheme;
  /** The viewer picked the phone theme; until then phone previews follow the app's theme. */
  phoneChosen: boolean;
}

const STORAGE_KEY = "rc-studio-brand-ui";
const DEFAULT_FOLDS: Record<string, boolean> = { assets: true, colours: true };

function readStored(): Partial<BrandUiState> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as Partial<BrandUiState>;
    return {
      folds: v.folds && typeof v.folds === "object" ? v.folds : undefined,
      phone: v.phone === "dark" || v.phone === "light" ? v.phone : undefined,
    };
  } catch {
    return {};
  }
}

const stored = typeof window === "undefined" ? {} : readStored();
let state: BrandUiState = {
  folds: { ...DEFAULT_FOLDS, ...(stored.folds || {}) },
  focusLine: null,
  phone: stored.phone || "light",
  phoneChosen: !!stored.phone,
};
const listeners = new Set<() => void>();

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ folds: state.folds, phone: state.phone }));
  } catch {
    /* private window or blocked storage: the defaults are fine */
  }
}

function update(patch: Partial<BrandUiState>) {
  state = { ...state, ...patch };
  persist();
  listeners.forEach((l) => l());
}

export const brandUi = {
  get: () => state,
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  setFold(id: string, open: boolean) {
    if (state.folds[id] === open) return;
    update({ folds: { ...state.folds, [id]: open } });
  },
  focusLine(key: string) {
    update({ focusLine: { key, at: Date.now() }, folds: { ...state.folds, lines: true } });
  },
  setPhone(phone: PhoneTheme) {
    update({ phone, phoneChosen: true });
  },
};

export function useBrandUi<T>(select: (s: BrandUiState) => T): T {
  return useSyncExternalStore(brandUi.subscribe, () => select(state), () => select(state));
}
