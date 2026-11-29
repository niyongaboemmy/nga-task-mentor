/**
 * Client-only session state of the guided steps, kept outside Redux because
 * it is never saved: the reference photo (an object URL that never leaves
 * the device), whether it shows beside the card, the last smart start and
 * the learners looked at (the publish checklist asks for three).
 * Reset when another template opens.
 */
import { useSyncExternalStore } from "react";

export interface ReferencePhoto {
  url: string;
  name: string;
}

export interface SmartStartResult {
  text: string;
  did: string[];
}

export interface StudioSession {
  templateId: number | null;
  reference: ReferencePhoto | null;
  compare: boolean;
  opacity: number;
  smart: SmartStartResult | null;
  /** String(studentId) of every learner shown on the canvas. */
  seen: string[];
}

const EMPTY: StudioSession = { templateId: null, reference: null, compare: false, opacity: 1, smart: null, seen: [] };
let state: StudioSession = EMPTY;
const listeners = new Set<() => void>();

function set(next: Partial<StudioSession>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const studioSession = {
  get: () => state,
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  /** Start a fresh session when another template opens. */
  forTemplate(templateId: number | null) {
    if (state.templateId === templateId) return;
    if (state.reference) URL.revokeObjectURL(state.reference.url);
    set({ ...EMPTY, templateId });
  },
  setReference(file: Blob, name: string) {
    if (state.reference) URL.revokeObjectURL(state.reference.url);
    set({ reference: { url: URL.createObjectURL(file), name }, compare: true });
  },
  clearReference() {
    if (state.reference) URL.revokeObjectURL(state.reference.url);
    set({ reference: null, compare: false });
  },
  setCompare: (compare: boolean) => set({ compare }),
  setOpacity: (opacity: number) => set({ opacity: Math.max(0.2, Math.min(1, opacity)) }),
  setSmart: (smart: SmartStartResult | null) => set({ smart }),
  markSeen(id: string | number | null | undefined) {
    if (id == null) return;
    const k = String(id);
    if (!state.seen.includes(k)) set({ seen: [...state.seen, k] });
  },
};

export function useStudioSession<T>(select: (s: StudioSession) => T): T {
  return useSyncExternalStore(
    studioSession.subscribe,
    () => select(state),
    () => select(state),
  );
}
