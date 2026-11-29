/**
 * Templates manager extension points: extra actions on each template card
 * (e.g. bindings, versions) and extra sections under the grid (e.g. the
 * programme coverage table). Built for the manager / workflow feature.
 */
import type { ComponentType } from "react";
import type { TemplateSummary } from "../api/types";
import { createRegistry } from "./createRegistry";

export interface ManagerContext {
  /** Reload the list after a change. */
  reload: () => void;
  canManage: boolean;
}

export interface ManagerCardAction {
  id: string;
  order?: number;
  label: (t: TemplateSummary) => string;
  when?: (t: TemplateSummary, ctx: ManagerContext) => boolean;
  run: (t: TemplateSummary, ctx: ManagerContext) => void | Promise<void>;
}

export interface ManagerSection {
  id: string;
  order?: number;
  Component: ComponentType<{ templates: TemplateSummary[]; ctx: ManagerContext }>;
}

export const managerCardActions = createRegistry<ManagerCardAction>((a, b) => (a.order ?? 100) - (b.order ?? 100));
export const managerSections = createRegistry<ManagerSection>((a, b) => (a.order ?? 100) - (b.order ?? 100));
export const registerManagerCardAction = (a: ManagerCardAction) => managerCardActions.register(a);
export const registerManagerSection = (s: ManagerSection) => managerSections.register(s);
