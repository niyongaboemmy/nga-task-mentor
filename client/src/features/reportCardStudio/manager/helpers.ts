/** Small pure helpers of the manager, kept apart from the components (fast refresh). */
import { createContext } from "react";
import type { Theme } from "../../../vendor/report-card-engine";
import type { TemplateSummary } from "../api/types";
import type { ManagerTemplate, TemplateStatus } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

export const TEMPLATES_PATH = "/report-cards/templates";
export const studioPath = (id: number) => `${TEMPLATES_PATH}/${id}`;
/** Ids of the registry items this feature registers; TemplatesManagerPage draws them itself. */
export const OWN_PREFIX = "manager.";

/** V20: 3 to 120 characters. */
export const validName = (v: string) => v.length >= 3 && v.length <= 120;

export function copyName(name: string, taken: (n: string) => boolean): string {
  const base = `Copy of ${name}`.slice(0, 112);
  if (!taken(base)) return base;
  for (let i = 2; i < 100; i++) if (!taken(`${base} (${i})`)) return `${base} (${i})`;
  return `${base} ${Date.now() % 10000}`;
}

export interface StatusInput {
  status: TemplateStatus;
  liveVersion: number | null;
  dirty: boolean;
}

export function statusOf(s: StatusInput): { tone: "ok" | "warn" | "mute"; text: string } {
  if (s.status === "archived") return { tone: "mute", text: M.status.archived };
  if (!s.liveVersion) return { tone: "mute", text: M.status.draft };
  return s.dirty ? { tone: "warn", text: M.status.liveDirty(s.liveVersion) } : { tone: "ok", text: M.status.live(s.liveVersion) };
}

/** The registry's TemplateSummary for a manager row (registered actions and sections get that shape). */
export const asSummary = (t: ManagerTemplate): TemplateSummary => ({
  id: t.id,
  name: t.name,
  preset_of: t.preset_of,
  status: t.status,
  current_version_id: t.liveVersionId,
  current_version: t.liveVersion,
  has_unpublished_edits: t.dirty,
  bindings: t.bindings,
  versions_count: t.liveVersion ?? 0,
  updated_at: t.updatedAt ?? "",
  draft_updated_at: t.draftUpdatedAt,
  draft_updated_by: t.draftUpdatedByName ? { id: 0, name: t.draftUpdatedByName } : null,
  thumbnail: t.thumbnailDef,
});

export interface ThumbBrand {
  theme: Partial<Theme>;
  assets: Record<string, string>;
}

/** The school brand used to draw thumbnails (provided by the manager page). */
export const ThumbBrandContext = createContext<ThumbBrand | null>(null);
