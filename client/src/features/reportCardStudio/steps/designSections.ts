/**
 * Extension points of the Design step, for the brand kit (Phase 7):
 *
 *  - registerDesignSection({ id, order, Component }) puts a section into the
 *    Design step between "Style" and "Page". A section with id
 *    BRAND_KIT_SECTION_ID replaces the built-in "School colours and type"
 *    group (quick looks + scope switch).
 *  - The "Open the brand kit" link resolves, in this order:
 *      1. a palette command with id BRAND_KIT_COMMAND_ID (registerCommands);
 *      2. an inspector panel with id BRAND_KIT_PANEL_ID whose `when`
 *         includes "none": the selection is cleared, the properties pane
 *         opens and scrolls to the element [data-rcs-panel="brand.kit"];
 *      3. otherwise the built-in quick looks stay and a toast says so.
 */
import type { ComponentType } from "react";
import { collectCommands } from "../commands/registry";
import { createRegistry } from "../shell/createRegistry";
import { inspectorRegistry } from "../shell/inspectorRegistry";
import type { StudioActions } from "../shell/actionsContext";
import type { StudioState } from "../store/studioSlice";

export const BRAND_KIT_COMMAND_ID = "brand.open";
export const BRAND_KIT_PANEL_ID = "brand.kit";
export const BRAND_KIT_SECTION_ID = "brand.kit";

export interface DesignSection {
  id: string;
  order?: number;
  Component: ComponentType;
}

export const designSectionRegistry = createRegistry<DesignSection>((a, b) => (a.order ?? 100) - (b.order ?? 100));
export const registerDesignSection = (s: DesignSection) => designSectionRegistry.register(s);

export type BrandKitTarget = "command" | "panel" | null;

// Command providers (ours included) may ask for the target while commands are being collected.
let probing = false;

/** Where "Open the brand kit" leads in this build. */
export function brandKitTarget(state: StudioState, actions: StudioActions): BrandKitTarget {
  if (probing) return null;
  probing = true;
  try {
    if (collectCommands({ state, actions }).some((c) => c.id === BRAND_KIT_COMMAND_ID && !c.disabled)) return "command";
  } finally {
    probing = false;
  }
  const panel = inspectorRegistry.get(BRAND_KIT_PANEL_ID);
  if (panel && (Array.isArray(panel.when) ? panel.when : [panel.when]).includes("none")) return "panel";
  return null;
}

/** Open the brand kit; false when no brand kit is registered. */
export function openBrandKit(state: StudioState, actions: StudioActions): boolean {
  const target = brandKitTarget(state, actions);
  if (target === "command") {
    probing = true;
    let cmd;
    try {
      cmd = collectCommands({ state, actions }).find((c) => c.id === BRAND_KIT_COMMAND_ID);
    } finally {
      probing = false;
    }
    void cmd?.run();
    return true;
  }
  if (target === "panel") {
    actions.select(null);
    actions.openProperties();
    // The pane renders on the next frame (or the drawer opens): then bring the panel into view.
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-rcs-panel="${BRAND_KIT_PANEL_ID}"]`);
      if (el) {
        el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        el.querySelector<HTMLElement>("button, input, select")?.focus({ preventScroll: true });
      } else document.getElementById("rcs-props-scroll")?.scrollTo({ top: 0 });
    }, 60);
    return true;
  }
  return false;
}
