import { useEffect, useRef } from "react";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "./actionsContext";
import { useLiveResult } from "./resultContext";
import type { ThemePreference } from "../hooks/useThemePreference";
import StudioPortal from "../ui/StudioPortal";
import { STUDIO_STRINGS as T } from "../ui/strings";

/** The ⋯ menu on phones (<= 860 px): everything the top bar hides. */
export default function MoreMenu({ onClose, themePref, onCycleTheme }: { onClose: () => void; themePref: ThemePreference; onCycleTheme: () => void }) {
  const actions = useStudioActions();
  const ref = useRef<HTMLDivElement>(null);
  const lastLabel = useStudio((s) => s.history[s.history.length - 1]?.label || "");
  const canUndo = useStudio((s) => s.history.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);
  const { suggestions } = useLiveResult();
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const t = setTimeout(() => document.addEventListener("pointerdown", away), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("pointerdown", away);
    };
  }, [onClose]);
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") || []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };
  const tl = { auto: T.theme.auto, light: T.theme.light, dark: T.theme.dark }[themePref];
  return (
    <StudioPortal>
      <div ref={ref} className="rcs-menu" role="menu" aria-label={T.more} onKeyDown={onKeyDown}>
        <button type="button" role="menuitem" onClick={run(actions.goTemplates)}>
          {T.templates}
          <small>{T.manager.eyebrow}</small>
        </button>
        <button type="button" role="menuitem" onClick={run(actions.openProperties)}>
          {T.props.eyebrow}
          <small>{suggestions.length ? String(suggestions.length) : T.props.allGood}</small>
        </button>
        <button type="button" role="menuitem" onClick={run(() => actions.openFullScreen(false))}>
          {T.canvas.fullScreen}
          <small>F</small>
        </button>
        <hr />
        <button type="button" role="menuitem" disabled={!canUndo} onClick={run(actions.undo)}>
          {T.undo}
          <small>{lastLabel}</small>
        </button>
        <button type="button" role="menuitem" disabled={!canRedo} onClick={run(actions.redo)}>
          {T.redo}
        </button>
        <button type="button" role="menuitem" onClick={run(onCycleTheme)}>
          {T.theme.label}
          <small>{tl}</small>
        </button>
        <button type="button" role="menuitem" onClick={run(actions.openPalette)}>
          {T.searchActions}
          <small>⌘K</small>
        </button>
      </div>
    </StudioPortal>
  );
}
