import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useStore } from "react-redux";
import type { RootState } from "../../../store";
import StudioPortal from "../ui/StudioPortal";
import { useMotionSafe } from "../ui/motion";
import { STUDIO_STRINGS as T } from "../ui/strings";
import type { StudioActions } from "../shell/actionsContext";
import { collectCommands, commandRegistry, matchCommands } from "./registry";

/** ⌘K: search every registered action; arrows move, Enter runs, Esc closes. */
export default function CommandPalette({ actions, onClose }: { actions: StudioActions; onClose: () => void }) {
  const store = useStore<RootState>();
  const providers = commandRegistry.useItems();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const m = useMotionSafe();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => collectCommands({ state: store.getState().studio, actions }), [providers, actions, store]);
  const items = useMemo(() => matchCommands(all, q).filter((c) => !c.disabled), [all, q]);
  const cur = Math.min(sel, Math.max(0, items.length - 1));

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => prev?.focus?.();
  }, []);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const run = (i: number) => {
    const c = items[i];
    if (!c) return;
    onClose();
    void c.run();
  };

  return (
    <StudioPortal>
      <motion.div className="rcs-scrim" style={{ zIndex: 71 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={m.t(0.12)} onClick={onClose} />
      <div className="rcs-palette-wrap">
        <motion.div className="rcs-palette" role="dialog" aria-modal="true" aria-label={T.searchActions} initial={{ opacity: 0, y: m.px(-6) }} animate={{ opacity: 1, y: 0 }} transition={m.t(0.14)}>
          <input
            ref={input}
            type="text"
            value={q}
            placeholder={T.searchPlaceholder}
            aria-label={T.searchActions}
            role="combobox"
            aria-expanded="true"
            aria-controls="rcs-pal-list"
            aria-activedescendant={items[cur] ? `rcs-pal-${cur}` : undefined}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel(Math.min(items.length - 1, cur + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel(Math.max(0, cur - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(cur);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              } else if (e.key === "Tab") {
                // The search box is the dialog's only stop (options are picked with the arrows):
                // keep focus inside the modal instead of letting Tab reach the page behind it.
                e.preventDefault();
              }
            }}
          />
          <ul id="rcs-pal-list" role="listbox" ref={listRef} aria-label={T.searchActions}>
            {items.length ? (
              items.map((c, i) => (
                <li key={c.id} id={`rcs-pal-${i}`} data-i={i} role="option" aria-selected={i === cur} onMouseEnter={() => setSel(i)} onClick={() => run(i)}>
                  <span>{c.name}</span>
                  <small>{c.hint || c.group || ""}</small>
                </li>
              ))
            ) : (
              <li aria-disabled="true">{T.noActionMatches(q)}</li>
            )}
          </ul>
        </motion.div>
      </div>
    </StudioPortal>
  );
}
