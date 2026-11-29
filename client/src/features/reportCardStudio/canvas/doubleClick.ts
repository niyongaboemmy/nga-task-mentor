/**
 * Double click on a block opens its settings. Detected from two clicks
 * (< 350 ms, < 6 px apart) because the first click selects the block, the
 * card re-renders, and the browser's own dblclick then never fires on the
 * replaced node. Texts (single click edits them), images (the brand kit
 * picks them) and lines keep their own single-click behaviour.
 */
import type { CanvasClickHandler, CanvasHit } from "../shell/canvasRegistry";

export const DOUBLE_CLICK_MS = 350;
export const DOUBLE_CLICK_PX = 6;
const OPENS: CanvasHit["kind"][] = ["block", "number", "column", "empty"];

let last: { t: number; x: number; y: number } | null = null;

function point(e: MouseEvent | React.MouseEvent) {
  return { x: e.clientX, y: e.clientY };
}

function blockIdAt(hit: CanvasHit, x: number, y: number): string | undefined {
  if (hit.blockId) return hit.blockId;
  const el = typeof document !== "undefined" ? document.elementFromPoint(x, y) : null;
  return (el?.closest("[data-block]") as HTMLElement | null)?.dataset.block;
}

export const doubleClickHandler: CanvasClickHandler = {
  id: "phase6.double-click",
  order: 5,
  handle(hit, { actions, state, event }) {
    // Clicks replayed by panels (e.g. "Replace school logo") are not double clicks.
    if (!event.isTrusted) return false;
    if (state.readOnly || state.view.mode !== "edit" || state.view.device !== "print") {
      last = null;
      return false;
    }
    const { x, y } = point(event);
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const isDouble = !!last && now - last.t < DOUBLE_CLICK_MS && Math.hypot(x - last.x, y - last.y) < DOUBLE_CLICK_PX;
    if (!isDouble || !OPENS.includes(hit.kind)) {
      last = { t: now, x, y };
      return false;
    }
    last = null;
    const id = blockIdAt(hit, x, y);
    const block = id ? state.doc?.draft.layout.blocks.find((b) => b.id === id) : undefined;
    if (!block) return false;
    actions.select({ type: "block", id: block.id });
    actions.openProperties();
    // Keep the settings in view: the properties pane scrolls to its top.
    document.getElementById("rcs-props-scroll")?.scrollTo({ top: 0 });
    return true;
  },
};
