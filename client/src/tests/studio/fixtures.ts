/**
 * Shared Studio test fixtures: a store with only the studio slice, template
 * details built from the engine presets, and invented names only.
 */
import { configureStore } from "@reduxjs/toolkit";
import { presetDefinition, type PresetKey } from "../../vendor/report-card-engine";
import studioReducer, { studioActions as A } from "../../features/reportCardStudio/store/studioSlice";
import type { TemplateDetail, TemplateSummary } from "../../features/reportCardStudio/api/types";
import type { store as appStore } from "../../store";

/** Typed like the app store so Studio thunks dispatch without casts (only the studio slice exists at runtime). */
type AppStore = typeof appStore;

export function makeSummary(over: Partial<TemplateSummary> = {}): TemplateSummary {
  return {
    id: 7,
    name: "Hillside Academy termly card",
    preset_of: "normal",
    status: "draft",
    current_version_id: null,
    current_version: null,
    has_unpublished_edits: false,
    bindings: [],
    versions_count: 0,
    updated_at: "2026-11-20T08:00:00.000Z",
    draft_updated_at: "2026-11-20T08:00:00.000Z",
    draft_updated_by: null,
    ...over,
  };
}

export function makeDetail(over: { template?: Partial<TemplateSummary>; preset?: PresetKey; etag?: string } = {}): TemplateDetail {
  return {
    template: makeSummary(over.template),
    draft: presetDefinition(over.preset ?? "normal"),
    live: null,
    etag: over.etag ?? "etag-1",
  };
}

export function makeStore(): AppStore {
  const store = configureStore({
    reducer: { studio: studioReducer },
    middleware: (gdm) => gdm({ serializableCheck: false, immutableCheck: false }),
  });
  return store as unknown as AppStore;
}

/** A store with a loaded template (draft from the "normal" preset). */
export function loadedStore(detail: TemplateDetail = makeDetail(), brand: Record<string, unknown> = { primary: "#1d4ed8" }) {
  const store = makeStore();
  store.dispatch(A.templateLoaded({ detail, brand, brandEtag: "brand-1" }));
  return store;
}

export type TestStore = ReturnType<typeof makeStore>;
