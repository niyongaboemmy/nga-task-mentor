/**
 * Client-only session state of the guided steps, kept outside Redux because
 * it is never saved as part of the card: the reference example (the
 * template's stored example with its signed URL, or a local object URL while
 * an upload runs or after it failed), whether it shows beside the card, the
 * last smart start and the learners looked at (the publish checklist asks
 * for three). Reset when another template opens, unless the new card's
 * example was primed just before it opened (New card dialog).
 */
import { useSyncExternalStore } from "react";

export interface ReferencePhoto {
  url: string;
  name: string;
  /** image/png, image/jpeg, image/webp ... or application/pdf. */
  mime?: string;
  /** The stored asset (server copy); null while only on this device. */
  assetId?: number | null;
  /** The url is an object URL this session made (revoked when replaced). */
  local?: boolean;
}

export const isPdfReference = (r: Pick<ReferencePhoto, "mime" | "name"> | null | undefined) =>
  !!r && (r.mime === "application/pdf" || (!r.mime && /\.pdf$/i.test(r.name)));

export interface SmartStartResult {
  text: string;
  did: string[];
}

/** What AI built from the example (shown in the "Built from your example" panel until dismissed). */
export interface AiBuildReport {
  built: string[];
  check: string[];
  provider: string;
  model: string;
  ms: number;
}

export interface StudioSession {
  templateId: number | null;
  reference: ReferencePhoto | null;
  compare: boolean;
  opacity: number;
  smart: SmartStartResult | null;
  /** String(studentId) of every learner shown on the canvas. */
  seen: string[];
  /** The last AI build of this card from its example. */
  aiBuild: AiBuildReport | null;
  /** Why the last AI build didn't happen (the panel then offers Retry build). */
  aiBuildFailed: string | null;
  /** Puts back the draft from before the last build (one Undo), while it can. */
  aiUndo: (() => void) | null;
}

const revoke = (r: ReferencePhoto | null) => {
  if (r?.local !== false && r?.url.startsWith("blob:")) URL.revokeObjectURL(r.url);
};

const EMPTY: StudioSession = { templateId: null, reference: null, compare: false, opacity: 1, smart: null, seen: [], aiBuild: null, aiBuildFailed: null, aiUndo: null };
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
    revoke(state.reference);
    set({ ...EMPTY, templateId });
  },
  /** Open the next template with this example beside the card (New card dialog, before navigating). */
  prime(templateId: number, file: Blob, name: string, assetId: number | null) {
    revoke(state.reference);
    set({ ...EMPTY, templateId, reference: { url: URL.createObjectURL(file), name, mime: file.type, assetId, local: true }, compare: true });
  },
  /** A file picked on this device (shown at once; assetId follows when the upload lands). */
  setReference(file: Blob, name: string, assetId: number | null = null) {
    revoke(state.reference);
    set({ reference: { url: URL.createObjectURL(file), name, mime: file.type, assetId, local: true }, compare: true });
  },
  /** The upload of the current local example landed. */
  setReferenceAsset(assetId: number | null) {
    if (state.reference) set({ reference: { ...state.reference, assetId } });
  },
  /** The template's stored example (GET /:id). Keeps a local copy of the same asset (no flash). */
  setStoredReference(templateId: number, ref: { asset_id: number; url: string; mime: string; name: string } | null) {
    if (state.templateId !== templateId) return;
    if (!ref) {
      if (state.reference && state.reference.assetId != null) {
        revoke(state.reference);
        set({ reference: null, compare: false });
      }
      return;
    }
    if (state.reference && (state.reference.assetId === ref.asset_id || state.reference.assetId == null)) return;
    revoke(state.reference);
    set({ reference: { url: ref.url, name: ref.name, mime: ref.mime, assetId: ref.asset_id, local: false } });
  },
  clearReference() {
    revoke(state.reference);
    set({ reference: null, compare: false });
  },
  setCompare: (compare: boolean) => set({ compare }),
  /** A finished build for this template (clears an earlier failure). */
  setAiBuild(templateId: number, report: AiBuildReport | null, undo: (() => void) | null = null) {
    if (state.templateId !== templateId) return;
    set({ aiBuild: report, aiBuildFailed: null, aiUndo: undo });
  },
  /** The build failed or was stopped; the panel offers Retry build. */
  setAiBuildFailed(templateId: number, message: string | null) {
    if (state.templateId !== templateId) return;
    set({ aiBuildFailed: message });
  },
  dismissAiBuild: () => set({ aiBuild: null, aiBuildFailed: null }),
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
