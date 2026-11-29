/**
 * Studio thunks: loading, the undoable edit pipeline, undo / redo, fixes and
 * publishing. They never show toasts; the UI layer (hooks/useStudioActions)
 * turns their results into notifications.
 */
import type { ThunkAction, UnknownAction } from "@reduxjs/toolkit";
import { DATASETS, SCHOOL, applyFix, clone } from "../../../vendor/report-card-engine";
import type { Fix, Theme } from "../../../vendor/report-card-engine";
import type { RootState } from "../../../store";
import { studioApi } from "../api/studioApi";
import { toStudioError, type StudioApiError } from "../api/errors";
import type { SampleQuery, TemplateDetail } from "../api/types";
import { diff, applyPatches, touchedRoots } from "./patches";
import { studioActions as A, type HistoryEntry, type SaveChannel, type StudioDoc } from "./studioSlice";

export type StudioThunk<R = void> = ThunkAction<R, RootState, unknown, UnknownAction>;

/** Edits with the same key closer than this merge into one undo step. */
export const COALESCE_MS = 1200;

const touchesOf = (roots: Set<string>): SaveChannel[] => {
  const out: SaveChannel[] = [];
  if (roots.has("draft") || roots.has("name")) out.push("draft");
  if (roots.has("brand")) out.push("brand");
  return out;
};

/** Open a template: detail + brand in parallel, then the preview class. */
export const loadTemplate =
  (templateId: number, opts: { step?: number } = {}): StudioThunk<Promise<boolean>> =>
  async (dispatch, getState) => {
    dispatch(A.templateLoading({ templateId }));
    try {
      const [detail, brand] = await Promise.all([
        studioApi.get(templateId),
        studioApi.getBrand().catch((e: unknown) => {
          // A missing brand row is not fatal: the card falls back to the defaults.
          const err = toStudioError(e);
          if (err.status === 404) return { theme: {}, etag: "" };
          throw err;
        }),
      ]);
      const step = opts.step ?? (detail.template.status === "draft" && detail.template.current_version == null ? 1 : getState().studio.step);
      dispatch(A.templateLoaded({ detail, brand: brand.theme || {}, brandEtag: brand.etag || null, step }));
      void dispatch(loadSample({}));
      return true;
    } catch (e) {
      const err = toStudioError(e);
      dispatch(A.templateLoadFailed({ error: err.message, code: err.code }));
      if (err.status === 403) dispatch(A.readOnlySet(true));
      return false;
    }
  };

/**
 * Load the preview class. With no class data the invented engine sample of
 * the template's dataset is shown instead (and flagged), so the Studio
 * still works for a new school.
 */
export const loadSample =
  (q: SampleQuery): StudioThunk<Promise<StudioApiError | null>> =>
  async (dispatch, getState) => {
    const st = getState().studio;
    const id = st.templateId;
    if (id == null) return null;
    const hadData = !!st.sample.data;
    dispatch(A.sampleLoading({ classGroupId: q.class_group_id ?? st.sample.classGroupId }));
    try {
      const res = await studioApi.sample(id, { class_group_id: q.class_group_id ?? st.sample.classGroupId, term: q.term ?? null });
      dispatch(A.sampleLoaded({ data: res.cohort, classGroupId: res.class_group_id, classes: res.classes || [], school: res.school || null, fallback: false }));
      return null;
    } catch (e) {
      const err = toStudioError(e);
      if (err.code === "NO_CLASS_DATA" || (!hadData && err.status === 404)) {
        const doc = getState().studio.doc;
        const key = doc?.draft.dataset === "tvet" ? "tvet" : "primary";
        dispatch(A.sampleLoaded({ data: clone(DATASETS[key]), classGroupId: null, classes: [], school: { ...SCHOOL }, fallback: true }));
        return null;
      }
      dispatch(A.sampleFailed({ error: err.message, keepPrevious: hadData }));
      return err;
    }
  };

export interface EditOptions {
  /** Merge with the previous edit of the same key (live sliders). */
  key?: string;
}

/**
 * The one way to change the document. `recipe` mutates a copy of
 * { draft, brand, name }; the change is diffed into undo / redo patches.
 * Returns the history entry, or null when nothing changed or the Studio is
 * read-only.
 */
export const editDoc =
  (label: string, recipe: (doc: StudioDoc) => void, opts: EditOptions = {}): StudioThunk<HistoryEntry | null> =>
  (dispatch, getState) => {
    const st = getState().studio;
    if (!st.doc || st.readOnly) return null;
    const before = st.doc;
    const next = clone(before);
    recipe(next);
    const redo = diff(before, next);
    if (!redo.length) return null;
    const now = Date.now();
    const last = st.history[st.history.length - 1];
    const merge = !!opts.key && !!last && last.key === opts.key && now - last.at < COALESCE_MS && st.future.length === 0;
    let entry: HistoryEntry;
    if (merge && last) {
      const base = applyPatches(before, last.undo);
      entry = { label, redo: diff(base, next), undo: diff(next, base), at: now, key: opts.key };
    } else entry = { label, redo, undo: diff(next, before), at: now, key: opts.key };
    dispatch(A.docEdited({ doc: next, entry, replaceLast: merge, touches: touchesOf(touchedRoots(redo)) }));
    return entry;
  };

/** Edit the effective theme of the current brand scope (school brand or this card's overrides). */
export const editTheme =
  (label: string, recipe: (theme: Partial<Theme>) => void, opts: EditOptions = {}): StudioThunk<HistoryEntry | null> =>
  (dispatch, getState) => {
    const scope = getState().studio.scope;
    return dispatch(
      editDoc(
        label,
        (doc) => {
          if (scope === "card") {
            if (!doc.draft.layout.theme) doc.draft.layout.theme = {};
            recipe(doc.draft.layout.theme);
          } else recipe(doc.brand);
        },
        opts,
      ),
    );
  };

export const undo = (): StudioThunk<string | null> => (dispatch, getState) => {
  const st = getState().studio;
  const e = st.history[st.history.length - 1];
  if (!e || st.readOnly) return null;
  dispatch(A.undone({ touches: touchesOf(touchedRoots(e.undo)) }));
  return e.label;
};

export const redo = (): StudioThunk<string | null> => (dispatch, getState) => {
  const st = getState().studio;
  const e = st.future[st.future.length - 1];
  if (!e || st.readOnly) return null;
  dispatch(A.redone({ touches: touchesOf(touchedRoots(e.redo)) }));
  return e.label;
};

/** Apply an engine fix (suggestion or validation issue) as one undoable edit. */
export const applyEngineFix =
  (fix: Fix): StudioThunk<HistoryEntry | null> =>
  (dispatch, getState) => {
    const st = getState().studio;
    if (!st.doc) return null;
    const res = applyFix(st.doc.draft, fix, { brand: st.doc.brand, scope: st.scope });
    if (!res.applied) return null;
    return dispatch(
      editDoc(fix.label, (doc) => {
        doc.draft = res.definition;
        doc.brand = res.brand;
      }),
    );
  };

/** Apply several fixes as one undoable step ("Apply all"). */
export const applyEngineFixes =
  (fixes: Fix[], label: string): StudioThunk<{ entry: HistoryEntry | null; applied: number }> =>
  (dispatch, getState) => {
    const st = getState().studio;
    if (!st.doc) return { entry: null, applied: 0 };
    let def = st.doc.draft;
    let brand = st.doc.brand;
    let applied = 0;
    for (const f of fixes) {
      const r = applyFix(def, f, { brand, scope: st.scope });
      if (r.applied) {
        def = r.definition;
        brand = r.brand;
        applied++;
      }
    }
    if (!applied) return { entry: null, applied: 0 };
    const entry = dispatch(
      editDoc(label, (doc) => {
        doc.draft = def;
        doc.brand = brand;
      }),
    );
    return { entry, applied };
  };

/**
 * Publish the draft as the next version. The caller makes sure the draft is
 * saved first (useTemplateDraft().flush()); a 409 means someone saved since.
 */
export const publishDraft =
  (note: string): StudioThunk<Promise<{ ok: true; version: number } | { ok: false; error: StudioApiError }>> =>
  async (dispatch, getState) => {
    const st = getState().studio;
    if (st.templateId == null) return { ok: false, error: toStudioError(new Error("No template")) };
    try {
      const res = await studioApi.publish(st.templateId, { note: note.trim() || undefined }, st.draftEtag);
      const live = st.doc
        ? { version_id: res.version.id, version: res.version.version, definition: clone(st.doc.draft), published_at: res.version.published_at }
        : null;
      dispatch(A.published({ template: res.template, etag: res.etag, live }));
      return { ok: true, version: res.version.version };
    } catch (e) {
      const err = toStudioError(e);
      if (err.status === 403) dispatch(A.readOnlySet(true));
      return { ok: false, error: err };
    }
  };

/** Fetch the server's current version after a conflict, for the merge dialog. */
export const fetchTheirs =
  (): StudioThunk<Promise<TemplateDetail | null>> =>
  async (_dispatch, getState) => {
    const id = getState().studio.templateId;
    if (id == null) return null;
    try {
      return await studioApi.get(id);
    } catch {
      return null;
    }
  };
