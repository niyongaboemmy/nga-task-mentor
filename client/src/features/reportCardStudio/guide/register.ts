/**
 * Registers the user guide with the Studio's extension points: ⌘K
 * commands (help, tour, every article), contextual properties panels and
 * the templates-manager help section. Idempotent; call it at module level
 * wherever the Studio shell or the manager is defined.
 */
import { registerCommands, type StudioCommand } from "../commands/registry";
import { registerInspectorPanel } from "../shell/inspectorRegistry";
import { registerManagerSection } from "../shell/managerRegistry";
import { SelectionHelpPanel, StepTipsPanel } from "./context/GuidancePanels";
import { guideStore } from "./guideStore";
import { loadLibrary, peekLibrary } from "./help/library";
import ManagerHelpSection from "./ManagerHelpSection";
import { GUIDE_STRINGS as G } from "./strings";

export const GUIDE_IDS = {
  commands: "guide",
  stepTips: "guide.stepTips",
  selectionHelp: "guide.selectionHelp",
  managerSection: "guide.help",
} as const;

let registered = false;

export function registerStudioGuide(): void {
  if (registered) return;
  registered = true;

  registerCommands(
    GUIDE_IDS.commands,
    () => {
      const lib = peekLibrary();
      // Warm the index so article commands appear the next time the palette opens.
      if (!lib) void loadLibrary().catch(() => undefined);
      const base: StudioCommand[] = [
        { id: "guide.help", name: G.commands.openHelp, hint: "?", group: G.commands.group, keywords: ["help", "guide", "how", "article"], run: () => guideStore.openHelp(null) },
        { id: "guide.tour", name: G.commands.tour, group: G.commands.group, keywords: ["tour", "walkthrough", "welcome", "onboarding"], run: () => guideStore.startTour(0) },
      ];
      const articles: StudioCommand[] = (lib?.articles ?? []).map((a) => ({
        id: `guide.article.${a.id}`,
        name: G.commands.article(a.title),
        group: G.commands.group,
        keywords: ["help", ...a.keywords],
        run: () => guideStore.openHelp(a.id),
      }));
      return [...base, ...articles];
    },
    90,
  );

  registerInspectorPanel({ id: GUIDE_IDS.stepTips, when: "none", order: 80, Component: StepTipsPanel });
  registerInspectorPanel({ id: GUIDE_IDS.selectionHelp, when: ["block", "column", "line", "cell", "text"], order: 98, Component: SelectionHelpPanel });
  registerManagerSection({ id: GUIDE_IDS.managerSection, order: 5, Component: ManagerHelpSection });
}
