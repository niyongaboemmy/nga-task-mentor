/**
 * Redux slice `studio` (plan 4.2): the template being edited, its draft and
 * the school brand as one undoable document, history with patches, the
 * selection, the view, the brand scope, save status per channel and the step.
 * Everything in the state is plain JSON.
 */
import { createSlice, current, type PayloadAction } from "@reduxjs/toolkit";
import type { CohortData, TemplateDefinition, Theme, StudentId } from "../../../vendor/report-card-engine";
import type { CardSchool } from "../../../components/ReportCard/blocks";
import type { SampleClassOption, TemplateDetail, TemplateLive, TemplateSummary } from "../api/types";
import { applyPatches, type Patch } from "./patches";

export const HISTORY_LIMIT = 100;

/** The undoable document: draft definition, school brand and template name. */
export interface StudioDoc {
  draft: TemplateDefinition;
  brand: Partial<Theme>;
  name: string;
}

export interface HistoryEntry {
  label: string;
  redo: Patch[];
  undo: Patch[];
  at: number;
  /** Edits with the same key within COALESCE_MS merge into one step (sliders). */
  key?: string;
}

export type SelectionType = "block" | "column" | "line" | "cell" | "text";
export interface StudioSelection {
  type: SelectionType;
  /** block id, column "lane:index", line key, text path, or the cell's explanation. */
  id: string;
  meta?: Record<string, string>;
}

/** t1, t2, t3 ... or year. */
export type CardKey = "year" | `t${number}`;
export type Device = "print" | "phone";
export type CanvasMode = "edit" | "preview";

export interface StudioView {
  card: CardKey;
  studentId: StudentId | null;
  device: Device;
  mode: CanvasMode;
  zoom: "fit" | number;
  /** The scale the canvas applied last (for the zoom label). */
  scale: number;
  problems: boolean;
}

export type SaveStatus = "idle" | "saving" | "saved" | "retrying" | "offline" | "error" | "conflict";
export interface SaveState {
  status: SaveStatus;
  at?: string;
  attempt?: number;
  error?: string;
  /** Revision of the doc part this channel saves, and the last one the server has. */
  rev: number;
  savedRev: number;
}

export type LoadStatus = "idle" | "loading" | "ready" | "error";

export interface SampleState {
  status: LoadStatus;
  classGroupId: number | null;
  data: CohortData | null;
  classes: SampleClassOption[];
  school: CardSchool | null;
  /** The invented engine sample is showing (no class data for the preview). */
  fallback: boolean;
  error?: string;
}

export interface StudioState {
  templateId: number | null;
  template: TemplateSummary | null;
  live: TemplateLive | null;
  doc: StudioDoc | null;
  draftEtag: string | null;
  brandEtag: string | null;
  /** The doc as the server last confirmed it (conflict summaries, dirty checks). */
  savedDoc: StudioDoc | null;
  history: HistoryEntry[];
  future: HistoryEntry[];
  selection: StudioSelection | null;
  view: StudioView;
  scope: "school" | "card";
  save: SaveState;
  brandSave: SaveState;
  step: number;
  load: { status: LoadStatus; error?: string; code?: string };
  sample: SampleState;
  readOnly: boolean;
  conflict: { theirs: TemplateDetail; at: string } | null;
  /** UI flags the shell and the step bodies share. */
  ui: { publishOpen: boolean; fullScreen: boolean; fullScreenAll: boolean };
}

const idleSave = (): SaveState => ({ status: "idle", rev: 0, savedRev: 0 });

export const initialStudioState: StudioState = {
  templateId: null,
  template: null,
  live: null,
  doc: null,
  draftEtag: null,
  brandEtag: null,
  savedDoc: null,
  history: [],
  future: [],
  selection: null,
  view: { card: "year", studentId: null, device: "print", mode: "edit", zoom: "fit", scale: 1, problems: false },
  scope: "school",
  save: idleSave(),
  brandSave: idleSave(),
  step: 1,
  load: { status: "idle" },
  sample: { status: "idle", classGroupId: null, data: null, classes: [], school: null, fallback: false },
  readOnly: false,
  conflict: null,
  ui: { publishOpen: false, fullScreen: false, fullScreenAll: false },
};

export type SaveChannel = "draft" | "brand";
const channel = (s: StudioState, c: SaveChannel) => (c === "draft" ? s.save : s.brandSave);

const studioSlice = createSlice({
  name: "studio",
  initialState: initialStudioState,
  reducers: {
    studioReset: () => initialStudioState,

    templateLoading(state, a: PayloadAction<{ templateId: number }>) {
      if (state.templateId !== a.payload.templateId) {
        Object.assign(state, initialStudioState, { view: state.view, scope: state.scope });
        state.templateId = a.payload.templateId;
      }
      state.load = { status: "loading" };
    },
    templateLoaded(state, a: PayloadAction<{ detail: TemplateDetail; brand: Partial<Theme>; brandEtag: string | null; step?: number }>) {
      const { detail, brand, brandEtag } = a.payload;
      const doc: StudioDoc = { draft: detail.draft, brand, name: detail.template.name };
      state.templateId = detail.template.id;
      state.template = detail.template;
      state.live = detail.live;
      state.doc = doc;
      state.savedDoc = doc;
      state.draftEtag = detail.etag;
      state.brandEtag = brandEtag;
      state.history = [];
      state.future = [];
      state.selection = null;
      state.save = { ...idleSave(), status: "saved", at: detail.template.draft_updated_at || undefined };
      state.brandSave = idleSave();
      state.conflict = null;
      state.load = { status: "ready" };
      if (a.payload.step) state.step = a.payload.step;
    },
    templateLoadFailed(state, a: PayloadAction<{ error: string; code?: string }>) {
      state.load = { status: "error", error: a.payload.error, code: a.payload.code };
    },
    templateMetaUpdated(state, a: PayloadAction<Partial<TemplateSummary>>) {
      if (state.template) state.template = { ...state.template, ...a.payload };
    },
    liveUpdated(state, a: PayloadAction<TemplateLive | null>) {
      state.live = a.payload;
    },

    sampleLoading(state, a: PayloadAction<{ classGroupId: number | null }>) {
      state.sample.status = "loading";
      state.sample.classGroupId = a.payload.classGroupId;
      state.sample.error = undefined;
    },
    sampleLoaded(state, a: PayloadAction<{ data: CohortData; classGroupId: number | null; classes: SampleClassOption[]; school: CardSchool | null; fallback: boolean }>) {
      const p = a.payload;
      state.sample = { status: "ready", data: p.data, classGroupId: p.classGroupId, classes: p.classes, school: p.school, fallback: p.fallback };
      const ids = p.data.students.map((s) => String(s.id));
      if (state.view.studentId == null || !ids.includes(String(state.view.studentId))) state.view.studentId = p.data.students[0]?.id ?? null;
      const terms = p.data.terms;
      if (state.view.card !== "year" && !terms.includes(Number(state.view.card.slice(1)))) state.view.card = "year";
    },
    /** A subject's weight in the preview class (the canvas weight editor: tried, saved or put back). */
    sampleSubjectWeight(state, a: PayloadAction<{ code: string; weight: number | null }>) {
      const sub = state.sample.data?.subjects.find((x) => x.code === a.payload.code);
      if (sub) sub.weight = a.payload.weight ?? undefined;
    },
    sampleFailed(state, a: PayloadAction<{ error: string; keepPrevious: boolean }>) {
      state.sample.status = a.payload.keepPrevious && state.sample.data ? "ready" : "error";
      state.sample.error = a.payload.error;
    },

    /** Replace the doc after an edit. `entry` is the history step; replaceLast merges a coalesced edit. */
    docEdited(state, a: PayloadAction<{ doc: StudioDoc; entry: HistoryEntry; replaceLast: boolean; touches: SaveChannel[] }>) {
      const { doc, entry, replaceLast, touches } = a.payload;
      state.doc = doc;
      if (replaceLast && state.history.length) state.history[state.history.length - 1] = entry;
      else {
        state.history.push(entry);
        if (state.history.length > HISTORY_LIMIT) state.history.shift();
      }
      state.future = [];
      if (touches.includes("draft")) state.save.rev += 1;
      if (touches.includes("brand")) state.brandSave.rev += 1;
    },
    undone(state, a: PayloadAction<{ touches: SaveChannel[] }>) {
      const e = state.history.pop();
      if (!e || !state.doc) return;
      state.doc = applyPatches(current(state.doc), e.undo);
      state.future.push(e);
      if (a.payload.touches.includes("draft")) state.save.rev += 1;
      if (a.payload.touches.includes("brand")) state.brandSave.rev += 1;
    },
    redone(state, a: PayloadAction<{ touches: SaveChannel[] }>) {
      const e = state.future.pop();
      if (!e || !state.doc) return;
      state.doc = applyPatches(current(state.doc), e.redo);
      state.history.push(e);
      if (a.payload.touches.includes("draft")) state.save.rev += 1;
      if (a.payload.touches.includes("brand")) state.brandSave.rev += 1;
    },
    historyCleared(state) {
      state.history = [];
      state.future = [];
    },

    selectionSet(state, a: PayloadAction<StudioSelection | null>) {
      state.selection = a.payload;
    },
    viewChanged(state, a: PayloadAction<Partial<StudioView>>) {
      Object.assign(state.view, a.payload);
      if (a.payload.mode === "preview") state.selection = null;
    },
    stepSet(state, a: PayloadAction<number>) {
      state.step = Math.max(1, Math.round(a.payload));
    },
    scopeSet(state, a: PayloadAction<"school" | "card">) {
      state.scope = a.payload;
    },
    uiSet(state, a: PayloadAction<Partial<StudioState["ui"]>>) {
      Object.assign(state.ui, a.payload);
    },

    saveStarted(state, a: PayloadAction<{ channel: SaveChannel }>) {
      const c = channel(state, a.payload.channel);
      c.status = "saving";
      c.error = undefined;
    },
    saveSucceeded(state, a: PayloadAction<{ channel: SaveChannel; rev: number; etag: string; at: string; savedDoc: StudioDoc }>) {
      const p = a.payload;
      const c = channel(state, p.channel);
      c.savedRev = Math.max(c.savedRev, p.rev);
      c.status = c.rev > c.savedRev ? "idle" : "saved";
      c.at = p.at;
      c.attempt = 0;
      c.error = undefined;
      if (p.channel === "draft") {
        state.draftEtag = p.etag;
        if (state.savedDoc) state.savedDoc = { ...state.savedDoc, draft: p.savedDoc.draft, name: p.savedDoc.name };
        if (state.template) state.template = { ...state.template, name: p.savedDoc.name, draft_updated_at: p.at, has_unpublished_edits: state.template.current_version != null };
      } else {
        state.brandEtag = p.etag;
        if (state.savedDoc) state.savedDoc = { ...state.savedDoc, brand: p.savedDoc.brand };
      }
    },
    saveRetrying(state, a: PayloadAction<{ channel: SaveChannel; attempt: number; error: string }>) {
      const c = channel(state, a.payload.channel);
      c.status = "retrying";
      c.attempt = a.payload.attempt;
      c.error = a.payload.error;
    },
    saveOffline(state, a: PayloadAction<{ channel: SaveChannel }>) {
      channel(state, a.payload.channel).status = "offline";
    },
    saveFailed(state, a: PayloadAction<{ channel: SaveChannel; error: string }>) {
      const c = channel(state, a.payload.channel);
      c.status = "error";
      c.error = a.payload.error;
    },
    conflictDetected(state, a: PayloadAction<{ channel: SaveChannel; theirs: TemplateDetail | null }>) {
      channel(state, a.payload.channel).status = "conflict";
      if (a.payload.theirs) state.conflict = { theirs: a.payload.theirs, at: new Date().toISOString() };
    },
    /** Keep mine: adopt their etag so the next save goes on top of theirs. */
    conflictKeepMine(state) {
      if (!state.conflict) return;
      state.draftEtag = state.conflict.theirs.etag;
      state.template = state.conflict.theirs.template;
      state.save.status = "idle";
      state.save.rev += 1;
      state.conflict = null;
    },
    conflictUseTheirs(state) {
      if (!state.conflict || !state.doc) return;
      const theirs = state.conflict.theirs;
      state.doc = { ...state.doc, draft: theirs.draft, name: theirs.template.name };
      state.savedDoc = state.doc;
      state.draftEtag = theirs.etag;
      state.template = theirs.template;
      state.live = theirs.live;
      state.history = [];
      state.future = [];
      state.save = { ...state.save, status: "saved", savedRev: state.save.rev };
      state.conflict = null;
    },
    /** Brand conflict: our changes re-applied on top of the latest school brand. */
    brandRebased(state, a: PayloadAction<{ theirs: Partial<Theme>; merged: Partial<Theme>; etag: string }>) {
      if (!state.doc) return;
      state.doc.brand = a.payload.merged;
      if (state.savedDoc) state.savedDoc.brand = a.payload.theirs;
      state.brandEtag = a.payload.etag;
      state.brandSave.status = "idle";
      state.brandSave.rev += 1;
    },
    readOnlySet(state, a: PayloadAction<boolean>) {
      state.readOnly = a.payload;
    },
    published(state, a: PayloadAction<{ template: TemplateSummary; etag: string; live: TemplateLive | null }>) {
      state.template = a.payload.template;
      state.draftEtag = a.payload.etag;
      if (a.payload.live) state.live = a.payload.live;
      state.ui.publishOpen = false;
    },
  },
});

export const studioActions = studioSlice.actions;
export default studioSlice.reducer;
