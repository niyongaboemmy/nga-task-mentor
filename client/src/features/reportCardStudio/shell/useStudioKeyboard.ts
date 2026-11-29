import { useEffect } from "react";
import { useStore } from "react-redux";
import type { RootState } from "../../../store";
import type { StudioActions } from "./actionsContext";
import { hideBlock, moveBlock } from "./blockActions";

/**
 * Studio shortcuts (plan 8.6): ⌘K palette, ⌘Z / ⇧⌘Z / ⌘Y, [ ] learner,
 * F full screen, V preview / edit, ? keyboard map, ⌥↑ / ⌥↓ move and Delete
 * hide the selected block, Esc closes the top layer or clears the selection.
 * Inactive while typing; `layerOpen` overlays handle their own keys.
 */
export function useStudioKeyboard(actions: StudioActions, opts: { layerOpen: boolean; closeTop: () => boolean; paletteOpen: boolean; togglePalette: () => void }) {
  const store = useStore<RootState>();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = store.getState().studio;
      if (st.ui.fullScreen) return;
      const mod = e.metaKey || e.ctrlKey;
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable);
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        opts.togglePalette();
        return;
      }
      if (e.key === "Escape") {
        if (opts.closeTop()) return;
        if (st.selection) actions.select(null);
        return;
      }
      if (typing || opts.layerOpen || opts.paletteOpen) return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) actions.redo();
        else actions.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        actions.redo();
        return;
      }
      if (!mod && !e.altKey && (e.key === "[" || e.key === "]")) {
        actions.stepLearner(e.key === "[" ? -1 : 1);
        return;
      }
      if (st.selection?.type === "block" && !st.readOnly) {
        if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          moveBlock(actions, st.doc, st.selection.id, e.key === "ArrowUp" ? -1 : 1);
          return;
        }
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          hideBlock(actions, st.doc, st.selection.id);
          return;
        }
      }
      if (mod || e.altKey) return;
      if (e.key === "?") {
        e.preventDefault();
        actions.openKeyboardMap();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        actions.openFullScreen(false);
      } else if (e.key.toLowerCase() === "v") actions.setMode(st.view.mode === "preview" ? "edit" : "preview");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [actions, opts, store]);
}
