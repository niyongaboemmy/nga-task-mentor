/**
 * The canvas weight editor's open state: which subject's weight is being
 * edited. A tiny store outside Redux (like the brand kit's UI state), so the
 * click handler can open the editor without the shell knowing about it.
 *
 * A click on a subject's weight cell opens the editor. On a card with no
 * weight column, a click on the subject's name does.
 */
import { useSyncExternalStore } from "react";
import type { CanvasClickHandler } from "../shell/canvasRegistry";

let open: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const subjectWeightUi = {
  open(code: string) {
    open = code;
    emit();
  },
  close() {
    if (open == null) return;
    open = null;
    emit();
  },
  current: () => open,
  subscribe(f: () => void) {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
};

export const useOpenSubjectWeight = () => useSyncExternalStore(subjectWeightUi.subscribe, subjectWeightUi.current, () => null);

/** The cell of a subject's weight on the canvas (its name cell when the card has no weight column). */
export function weightCellOf(code: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const q = (attr: string) => [...document.querySelectorAll<HTMLElement>(`.rcs-stage [${attr}]`)].find((el) => el.getAttribute(attr) === code) ?? null;
  return q("data-weight") ?? q("data-subject");
}

/** Which subject a click on the card is about, if it is on a weight (or, with no weight column, a name). */
export function subjectAt(target: EventTarget | null): string | null {
  const t = target as HTMLElement | null;
  if (!t?.closest) return null;
  const w = t.closest<HTMLElement>("[data-weight]");
  if (w?.dataset.weight) return w.dataset.weight;
  const n = t.closest<HTMLElement>("[data-subject]");
  if (!n?.dataset.subject) return null;
  const table = n.closest("table");
  return table && !table.querySelector("[data-weight]") ? n.dataset.subject : null;
}

export const subjectWeightClickHandler: CanvasClickHandler = {
  id: "controls.subject-weight",
  // Before the double-click detector, so a weight click is never half of a "double click".
  order: 4,
  handle(hit, { state, event }) {
    if (state.view.mode !== "edit" || state.readOnly) return false;
    if (hit.kind === "tool" || hit.kind === "insert" || hit.kind === "line") return false;
    const code = subjectAt(event.target);
    if (!code) return false;
    event.stopPropagation?.();
    subjectWeightUi.open(code);
    return true;
  },
};
