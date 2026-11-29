/**
 * What every guide host does while mounted: counts itself, wires "Learn
 * more" on info icons to the help drawer, and opens / closes help on ?.
 * The ? key is taken in the capture phase so it reaches help before the
 * shell's own shortcut (help links to the keyboard map).
 */
import { useEffect } from "react";
import { setLearnMoreHandler } from "../glossary/learnMore";
import { guideStore } from "./guideStore";

function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable);
}

export function useGuideHost(): void {
  useEffect(() => {
    const removeHost = guideStore.addHost();
    const removeLearnMore = setLearnMoreHandler((article) => guideStore.openHelp(article));
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey || isTyping()) return;
      const ui = guideStore.get();
      if (ui.tour.active || ui.welcome) return;
      // Another modal layer (publish, conflict, full screen) owns the keyboard.
      if (!ui.help.open && document.querySelector(".rcs-dialog, .rcs-fs, .rcs-palette-wrap")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      guideStore.toggleHelp();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      removeLearnMore();
      removeHost();
      guideStore.closeHelp();
    };
  }, []);
}
