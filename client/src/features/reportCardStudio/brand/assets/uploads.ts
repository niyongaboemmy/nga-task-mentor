/**
 * Image uploads for the brand kit, shared by the rail and the canvas click
 * handler: pick → check and resize → upload with progress → "checking" while
 * the server processes → set "asset:<id>" in the current brand scope as one
 * undoable edit (the shell's toast offers Undo). Progress lives in a small
 * external store so the asset rows show a ring wherever the upload started.
 */
import { useSyncExternalStore } from "react";
import type { StudioActions } from "../../shell/actionsContext";
import type { StudioDoc } from "../../store/studioSlice";
import { toStudioError, type StudioApiError } from "../../api/errors";
import { notify } from "../../ui/notify";
import { BRAND_STRINGS as B } from "../strings";
import { scopeTheme, writeAssetRef, type BrandScope } from "../scope";
import { assetApi } from "./assetApi";
import { assetName, kindOf } from "./assetKeys";
import { closeAssetEditor, openAssetEditor } from "./editorStore";
import { ACCEPT, PrepareError, prepareImage } from "./prepareImage";

export type UploadPhase = "preparing" | "uploading" | "processing" | "error";

export interface UploadState {
  phase: UploadPhase;
  pct: number;
  message?: string;
  /** Kept so "Try again" can resend the same file. */
  file?: File;
  retryable?: boolean;
}

const uploads = new Map<string, UploadState>();
const listeners = new Set<() => void>();
let version = 0;

function put(key: string, s: UploadState | null) {
  if (s) uploads.set(key, s);
  else uploads.delete(key);
  version++;
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export function useUpload(key: string): UploadState | null {
  useSyncExternalStore(subscribe, () => version, () => version);
  return uploads.get(key) ?? null;
}

export function clearUploadError(key: string) {
  if (uploads.get(key)?.phase === "error") put(key, null);
}

export interface UploadDeps {
  actions: StudioActions;
  scope: BrandScope;
  readOnly: boolean;
}

/** Write an image reference (or remove it with null) in the scope, with any change that goes with it, as one undoable edit. */
export function setAssetRef(actions: StudioActions, scope: BrandScope, key: string, ref: string | null, label: string, also?: (doc: StudioDoc) => void): boolean {
  return actions.edit(label, (doc: StudioDoc) => {
    writeAssetRef(scopeTheme(doc, scope, true), key, ref);
    also?.(doc);
    // An accreditation logo only prints in the header layout that has room for it.
    if (key === "accreditation_logo" && ref) {
      const h = doc.draft.layout.blocks.find((b) => b.type === "header");
      if (h) {
        h.accreditation = true;
        h.variant = "crest_contacts_accreditation";
      }
    }
  });
}

function messageFor(err: StudioApiError): { message: string; retryable: boolean } {
  const E = B.assets.errors;
  switch (err.code) {
    case "UNSUPPORTED_TYPE":
      return { message: E.type, retryable: false };
    case "TOO_LARGE":
      return { message: /px/i.test(err.message) ? E.tooManyPixels : E.tooLarge, retryable: false };
    case "UNSAFE_SVG":
      return { message: E.svgUnsafe, retryable: false };
    case "RATE_LIMITED":
      return { message: E.rateLimited, retryable: true };
    case "FORBIDDEN":
      return { message: E.forbidden, retryable: false };
    case "NETWORK":
    case "TIMEOUT":
      return { message: E.network, retryable: true };
    case "UPLOAD_FAILED":
      return { message: E.failed, retryable: true };
    case "VALIDATION":
      return { message: err.message || E.generic, retryable: false };
    default:
      if (err.status === 403) return { message: E.forbidden, retryable: false };
      return { message: err.status >= 500 ? E.failed : err.message || E.generic, retryable: err.status >= 500 || err.status === 0 };
  }
}

const inflight = new Set<string>();

export async function uploadAsset(key: string, file: File, deps: UploadDeps, also?: (doc: StudioDoc) => void): Promise<boolean> {
  const name = assetName(key);
  if (deps.readOnly) {
    notify.error(B.assets.readOnly);
    return false;
  }
  if (inflight.has(key)) return false;
  inflight.add(key);
  const retry = () => void uploadAsset(key, file, deps, also).then((ok) => ok && closeAssetEditor());
  const pickAgain = () => pickAssetFile(key, deps);
  try {
    put(key, { phase: "preparing", pct: 0, file });
    let prepared;
    try {
      prepared = await prepareImage(file);
    } catch (e) {
      const code = e instanceof PrepareError ? e.code : "read";
      const message = B.assets.errors[code];
      put(key, { phase: "error", pct: 0, message, file, retryable: false });
      notify.error(`${name}: ${message}`, { actionLabel: B.assets.chooseAnother, onAction: pickAgain });
      return false;
    }
    put(key, { phase: "uploading", pct: 0, file });
    const { kind, role } = kindOf(key);
    const out = await assetApi.upload({ kind, role, blob: prepared.blob, name: prepared.name }, (pct) =>
      put(key, { phase: pct >= 100 ? "processing" : "uploading", pct, file }),
    );
    put(key, null);
    const label = out.deduped ? B.assets.reused(name) : B.assets.updated(name);
    setAssetRef(deps.actions, deps.scope, key, out.asset.ref, label, also);
    return true;
  } catch (e) {
    const err = toStudioError(e);
    const { message, retryable } = messageFor(err);
    put(key, { phase: "error", pct: 0, message, file, retryable });
    notify.error(`${name}: ${message}`, retryable ? { actionLabel: B.assets.retry, onAction: retry } : { actionLabel: B.assets.chooseAnother, onAction: pickAgain });
    return false;
  } finally {
    inflight.delete(key);
  }
}

export function retryUpload(key: string, deps: UploadDeps) {
  const s = uploads.get(key);
  if (s?.file) void uploadAsset(key, s.file, deps);
  else pickAssetFile(key, deps);
}

/** An image that is set opens in the Image Studio; an empty slot asks for a file. */
export function editOrPickAsset(key: string, isSet: boolean, deps: UploadDeps) {
  if (isSet && !deps.readOnly) openAssetEditor(key);
  else pickAssetFile(key, deps);
}

/** Open the system file picker for an asset key; the upload starts when a file is chosen. */
export function pickAssetFile(key: string, deps: UploadDeps) {
  if (deps.readOnly) {
    notify.error(B.assets.readOnly);
    return;
  }
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ACCEPT;
  input.style.display = "none";
  input.addEventListener("change", () => {
    const f = input.files?.[0];
    input.remove();
    if (f) void uploadAsset(key, f, deps);
  });
  input.addEventListener("cancel", () => input.remove());
  document.body.appendChild(input);
  input.click();
}
