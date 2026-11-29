/* eslint-disable react-refresh/only-export-components -- registration wrappers live next to the registration */
/**
 * Registers the manager features in the platform's managerRegistry, so the
 * shell's own TemplatesManager gains History, Where used, the coverage
 * board and the overlay host too. Idempotent; returns an unregister.
 * TemplatesManagerPage draws these itself and skips ids starting "manager.".
 */
import type { TemplateSummary } from "../api/types";
import { registerManagerCardAction, registerManagerSection, type ManagerContext } from "../shell/managerRegistry";
import { toManagerTemplate } from "./api";
import CoverageBoard from "./CoverageBoard";
import { ManagerOverlays, openBindings, openVersions } from "./overlays";
import { MANAGER_STRINGS as M } from "./strings";

function CoverageSection({ templates, ctx }: { templates: TemplateSummary[]; ctx: ManagerContext }) {
  return <CoverageBoard templates={templates.map(toManagerTemplate)} canManage={ctx.canManage} onChanged={ctx.reload} />;
}

function OverlaysSection() {
  return <ManagerOverlays />;
}

let registered: Array<() => void> | null = null;

export function registerManagerFeatures(): () => void {
  if (!registered) {
    registered = [
      registerManagerCardAction({
        id: "manager.versions",
        order: 20,
        label: (t) => M.card.history(t.current_version ?? 0),
        run: (t, ctx) => openVersions({ templateId: t.id, name: t.name, canManage: ctx.canManage, onDraftReplaced: () => ctx.reload() }),
      }),
      registerManagerCardAction({
        id: "manager.bindings",
        order: 30,
        label: () => M.card.whereUsed,
        when: (t, ctx) => ctx.canManage && t.status !== "archived",
        run: (t, ctx) => openBindings(t.id, () => ctx.reload()),
      }),
      registerManagerSection({ id: "manager.coverage", order: 10, Component: CoverageSection }),
      registerManagerSection({ id: "manager.overlays", order: 1000, Component: OverlaysSection }),
    ];
  }
  return () => {
    registered?.forEach((off) => off());
    registered = null;
  };
}
