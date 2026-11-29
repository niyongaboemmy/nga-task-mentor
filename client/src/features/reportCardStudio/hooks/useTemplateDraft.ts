/**
 * Autosave (plan 4.2 / 8.3 / 8.5). Two channels: the draft (+ name) and the
 * school brand. Each change is saved 800 ms after the last edit with
 * If-Match; transient failures retry after 2, 5 and 15 s, then the change is
 * kept in IndexedDB ("Offline: changes kept on this device") and synced when
 * the browser is back online. A 409/412 opens the conflict dialog; a 403
 * turns the Studio read-only.
 *
 * Mount once (StudioShell). flush() saves now and resolves when both
 * channels are saved (publish calls it first).
 */
import { useCallback, useEffect, useRef } from "react";
import { useStore } from "react-redux";
import type { RootState } from "../../../store";
import { studioApi } from "../api/studioApi";
import { toStudioError, type StudioApiError } from "../api/errors";
import { studioActions as A, type SaveChannel, type StudioState } from "../store/studioSlice";
import { editDoc, fetchTheirs } from "../store/thunks";
import { applyPatches, diff } from "../store/patches";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { offlineQueue, pendingKey } from "./offlineQueue";
import { notify } from "../ui/notify";
import { STUDIO_STRINGS as T } from "../ui/strings";

export const AUTOSAVE_DEBOUNCE_MS = 800;
export const RETRY_DELAYS_MS = [2000, 5000, 15000];
const CHANNELS: SaveChannel[] = ["draft", "brand"];
const OFFLINE_TOAST = "rcs-offline";
const CONFLICT_TOAST = "rcs-conflict";

type Timers = Record<SaveChannel, ReturnType<typeof setTimeout> | null>;

export interface TemplateDraftApi {
  /** Save every pending change now; true when everything is saved. */
  flush: () => Promise<boolean>;
  /** Retry a failed or offline save immediately. */
  retryNow: () => void;
}

const chan = (s: StudioState, c: SaveChannel) => (c === "draft" ? s.save : s.brandSave);

export function useTemplateDraft(): TemplateDraftApi {
  const store = useStore<RootState>();
  const dispatch = useStudioDispatch();
  const get = useCallback(() => store.getState().studio, [store]);
  const debounce = useRef<Timers>({ draft: null, brand: null });
  const retry = useRef<Timers>({ draft: null, brand: null });
  const attempts = useRef<Record<SaveChannel, number>>({ draft: 0, brand: 0 });
  const inflight = useRef<Record<SaveChannel, Promise<boolean> | null>>({ draft: null, brand: null });

  const draftRev = useStudio((s) => s.save.rev);
  const brandRev = useStudio((s) => s.brandSave.rev);
  const templateId = useStudio((s) => s.templateId);
  const loaded = useStudio((s) => s.load.status === "ready");

  const handleFailure = useCallback(
    async (c: SaveChannel, err: StudioApiError, payload: { etag: string | null }) => {
      const st = get();
      if (err.isConflict && c === "draft") {
        const theirs = await dispatch(fetchTheirs());
        dispatch(A.conflictDetected({ channel: c, theirs }));
        notify.sticky(T.conflict.title, {
          id: CONFLICT_TOAST,
          kind: "warning",
          actionLabel: T.conflict.review,
          // The conflict dialog is already open; bring keyboard focus to its choices.
          onAction: () => document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${T.conflict.title}"] button`)?.focus(),
        });
        return;
      }
      if (err.isConflict && c === "brand") {
        // Someone changed the brand: re-apply our changes on top of theirs, then save again.
        try {
          const latest = await studioApi.getBrand();
          const ours = diff(st.savedDoc?.brand ?? {}, st.doc?.brand ?? {});
          dispatch(A.brandRebased({ theirs: latest.theme || {}, merged: applyPatches(latest.theme || {}, ours), etag: latest.etag }));
        } catch {
          dispatch(A.saveFailed({ channel: "brand", error: err.message }));
        }
        return;
      }
      if (err.status === 403) {
        dispatch(A.readOnlySet(true));
        dispatch(A.saveFailed({ channel: c, error: err.message }));
        notify.error(T.errors.forbidden, { sticky: true });
        return;
      }
      if (!err.transient) {
        dispatch(A.saveFailed({ channel: c, error: err.message }));
        const first = Array.isArray(err.details) ? (err.details[0] as { message?: string } | undefined)?.message : undefined;
        notify.error(err.code === "INVALID_DEFINITION" ? T.save.invalid : T.save.failed, { detail: first || err.message, actionLabel: T.save.retryNow, onAction: () => schedule(c, 0) });
        return;
      }
      // The browser says it is offline: retrying now cannot work, so keep the change on this device at once
      // (plan 8.5: "the draft keeps saving to IndexedDB, and a banner says ...") and sync on the "online" event.
      const browserOffline = err.code === "NETWORK" && typeof navigator !== "undefined" && navigator.onLine === false;
      const n = browserOffline ? RETRY_DELAYS_MS.length + 1 : ++attempts.current[c];
      if (n <= RETRY_DELAYS_MS.length) {
        dispatch(A.saveRetrying({ channel: c, attempt: n, error: err.message }));
        if (retry.current[c]) clearTimeout(retry.current[c]!);
        retry.current[c] = setTimeout(() => void save(c), RETRY_DELAYS_MS[n - 1]);
        return;
      }
      // Out of retries: keep the change on this device. Only a browser that is really offline is
      // "Offline" (and syncs on the "online" event); online, the server could not be reached, so say
      // that and leave Retry (a later edit saves again too).
      if (browserOffline) dispatch(A.saveOffline({ channel: c }));
      else dispatch(A.saveFailed({ channel: c, error: err.message }));
      const doc = get().doc;
      if (doc && st.templateId != null)
        await offlineQueue.put({
          key: pendingKey(st.templateId, c),
          templateId: st.templateId,
          channel: c,
          etag: payload.etag,
          definition: c === "draft" ? doc.draft : undefined,
          name: c === "draft" ? doc.name : undefined,
          theme: c === "brand" ? doc.brand : undefined,
          at: new Date().toISOString(),
        });
      notify.sticky(browserOffline ? T.save.offline : T.save.unreachable, { id: OFFLINE_TOAST, actionLabel: T.save.retryNow, onAction: () => retryAll() });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dispatch, get],
  );

  const save = useCallback(
    (c: SaveChannel): Promise<boolean> => {
      if (inflight.current[c]) return inflight.current[c]!;
      const st = get();
      const s = chan(st, c);
      if (!st.doc || st.templateId == null || st.readOnly || s.status === "conflict" || s.rev <= s.savedRev) return Promise.resolve(s.rev <= s.savedRev);
      const doc = st.doc;
      const rev = s.rev;
      const etag = c === "draft" ? st.draftEtag : st.brandEtag;
      const templateId = st.templateId;
      dispatch(A.saveStarted({ channel: c }));
      const p = (async () => {
        try {
          const res =
            c === "draft"
              ? await studioApi.saveDraft(templateId, { definition: doc.draft, name: doc.name }, etag)
              : await studioApi.patchBrand(doc.brand, etag);
          attempts.current[c] = 0;
          const at = ("draft_updated_at" in res && res.draft_updated_at) || new Date().toISOString();
          dispatch(A.saveSucceeded({ channel: c, rev, etag: res.etag, at, savedDoc: doc }));
          const key = pendingKey(templateId, c);
          if (await offlineQueue.get(key)) {
            await offlineQueue.remove(key);
            notify.dismiss(OFFLINE_TOAST);
            notify.success(T.save.synced);
          }
          return true;
        } catch (e) {
          await handleFailure(c, toStudioError(e), { etag });
          return false;
        } finally {
          inflight.current[c] = null;
        }
      })();
      inflight.current[c] = p;
      return p;
    },
    [dispatch, get, handleFailure],
  );

  const schedule = useCallback(
    (c: SaveChannel, delay = AUTOSAVE_DEBOUNCE_MS) => {
      if (debounce.current[c]) clearTimeout(debounce.current[c]!);
      debounce.current[c] = setTimeout(() => {
        debounce.current[c] = null;
        void save(c).then(() => {
          // Edits made while saving: save again.
          const s = chan(get(), c);
          if (s.rev > s.savedRev && (s.status === "idle" || s.status === "saved")) schedule(c);
        });
      }, delay);
    },
    [get, save],
  );

  const retryAll = useCallback(() => {
    for (const c of CHANNELS) {
      attempts.current[c] = 0;
      if (retry.current[c]) clearTimeout(retry.current[c]!);
      const s = chan(get(), c);
      if (s.rev > s.savedRev && s.status !== "conflict") schedule(c, 0);
    }
  }, [get, schedule]);

  // Debounced save after each edit.
  useEffect(() => {
    const s = get().save;
    if (s.rev > s.savedRev && s.status !== "retrying" && s.status !== "offline" && s.status !== "conflict") schedule("draft");
  }, [draftRev, get, schedule]);
  useEffect(() => {
    const s = get().brandSave;
    if (s.rev > s.savedRev && s.status !== "retrying" && s.status !== "offline" && s.status !== "conflict") schedule("brand");
  }, [brandRev, get, schedule]);

  // Back online: sync what was kept on this device.
  useEffect(() => {
    const on = () => retryAll();
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [retryAll]);

  // On open: restore a draft that was kept offline in an earlier session.
  useEffect(() => {
    if (!loaded || templateId == null) return;
    let live = true;
    void offlineQueue.get(pendingKey(templateId, "draft")).then((p) => {
      if (!live || !p || !p.definition) return;
      const st = get();
      dispatch(
        editDoc(T.save.synced, (doc) => {
          doc.draft = p.definition!;
          if (p.name) doc.name = p.name;
        }),
      );
      if (p.etag && st.draftEtag && p.etag !== st.draftEtag && st.template && st.savedDoc) {
        // The server moved on while this device was offline: let the person choose.
        dispatch(A.conflictDetected({ channel: "draft", theirs: { template: st.template, draft: st.savedDoc.draft, live: st.live, etag: st.draftEtag } }));
      }
    });
    return () => {
      live = false;
    };
  }, [loaded, templateId, dispatch, get]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      const st = get();
      if (st.save.rev > st.save.savedRev || st.brandSave.rev > st.brandSave.savedRev) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [get]);

  // Leaving the Studio (route change, back button): send what is still pending.
  useEffect(
    () => () => {
      for (const c of CHANNELS) {
        if (debounce.current[c]) clearTimeout(debounce.current[c]!);
        if (retry.current[c]) clearTimeout(retry.current[c]!);
        const s = chan(get(), c);
        if (s.rev > s.savedRev && s.status !== "conflict") void save(c);
      }
    },
    [get, save],
  );

  const flush = useCallback(async () => {
    for (const c of CHANNELS) if (debounce.current[c]) clearTimeout(debounce.current[c]!);
    const results = await Promise.all(CHANNELS.map((c) => save(c)));
    return results.every(Boolean);
  }, [save]);

  return { flush, retryNow: retryAll };
}

export { CONFLICT_TOAST, OFFLINE_TOAST };
