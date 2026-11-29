/**
 * Properties panels (extension point), keyed by what is selected. The
 * properties pane shows every panel whose `when` matches the selection type
 * (and `match`, when given), sorted by order. The first matching panel with
 * a `header` titles the pane.
 */
import type { ComponentType } from "react";
import type { SelectionType, StudioSelection, StudioState } from "../store/studioSlice";
import { createRegistry } from "./createRegistry";

export type PanelTarget = SelectionType | "none";

export interface InspectorPanelProps {
  selection: StudioSelection | null;
}

export interface PanelHeader {
  eyebrow: string;
  title: string;
  text?: string;
  glossary?: string;
}

export interface InspectorPanel {
  id: string;
  when: PanelTarget | PanelTarget[];
  order?: number;
  match?: (sel: StudioSelection | null, state: StudioState) => boolean;
  header?: (sel: StudioSelection | null, state: StudioState) => PanelHeader | null;
  Component: ComponentType<InspectorPanelProps>;
}

export const inspectorRegistry = createRegistry<InspectorPanel>((a, b) => (a.order ?? 100) - (b.order ?? 100));
export const registerInspectorPanel = (panel: InspectorPanel) => inspectorRegistry.register(panel);

export function panelsFor(panels: InspectorPanel[], sel: StudioSelection | null, state: StudioState): InspectorPanel[] {
  const target: PanelTarget = sel ? sel.type : "none";
  return panels.filter((p) => {
    const w = Array.isArray(p.when) ? p.when : [p.when];
    return w.includes(target) && (!p.match || p.match(sel, state));
  });
}
