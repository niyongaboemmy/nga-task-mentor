/**
 * Block moves, hide and insert as undoable edits (canvas toolbar, keyboard
 * ⌥↑ / ⌥↓ / Delete, block list). Required blocks cannot be hidden.
 */
import { BLOCKS, REQUIRED_BLOCKS, newBlock } from "../../../vendor/report-card-engine";
import type { BlockType } from "../../../vendor/report-card-engine";
import type { StudioDoc } from "../store/studioSlice";
import type { StudioActions } from "./actionsContext";
import { notify } from "../ui/notify";
import { STUDIO_STRINGS as T } from "../ui/strings";

export const isRequiredBlock = (type: string) => (REQUIRED_BLOCKS as string[]).includes(type);

export function moveBlock(actions: StudioActions, doc: StudioDoc | null, id: string, dir: -1 | 1): boolean {
  const B = doc?.draft.layout.blocks || [];
  const i = B.findIndex((z) => z.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= B.length) return false;
  return actions.edit(dir < 0 ? T.canvas.blockMovedUp : T.canvas.blockMovedDown, (d) => {
    const L = d.draft.layout.blocks;
    [L[i], L[j]] = [L[j], L[i]];
  });
}

/** Move block `id` before or after block `targetId` (drag and drop). */
export function dropBlock(actions: StudioActions, id: string, targetId: string, after: boolean): boolean {
  if (id === targetId) return false;
  return actions.edit(T.canvas.blockMoved, (d) => {
    const L = d.draft.layout.blocks;
    const from = L.findIndex((z) => z.id === id);
    if (from < 0) return;
    const [b] = L.splice(from, 1);
    const to = L.findIndex((z) => z.id === targetId);
    L.splice(to < 0 ? L.length : after ? to + 1 : to, 0, b);
  });
}

export function hideBlock(actions: StudioActions, doc: StudioDoc | null, id: string, hidden = true): boolean {
  const b = doc?.draft.layout.blocks.find((z) => z.id === id);
  if (!b) return false;
  const name = BLOCKS[b.type] || b.type;
  if (hidden && isRequiredBlock(b.type)) {
    notify.info(T.canvas.requiredBlock(name));
    return false;
  }
  if (hidden) actions.select(null);
  return actions.edit(hidden ? T.canvas.blockHidden(name) : `${name} shown`, (d) => {
    const x = d.draft.layout.blocks.find((z) => z.id === id);
    if (x) x.hidden = hidden;
  });
}

export function removeBlock(actions: StudioActions, doc: StudioDoc | null, id: string): boolean {
  const b = doc?.draft.layout.blocks.find((z) => z.id === id);
  if (!b) return false;
  if (isRequiredBlock(b.type)) {
    notify.info(T.canvas.requiredBlock(BLOCKS[b.type] || b.type));
    return false;
  }
  actions.select(null);
  return actions.edit(`${BLOCKS[b.type] || b.type} removed`, (d) => {
    d.draft.layout.blocks = d.draft.layout.blocks.filter((z) => z.id !== id);
  });
}

/** Insert (or show and move) a block of `type` at position `at`. */
export function insertBlock(actions: StudioActions, type: BlockType, at: number): boolean {
  return actions.edit(T.canvas.blockAdded(BLOCKS[type] || type), (d) => {
    const L = d.draft.layout.blocks;
    const ex = L.findIndex((z) => z.type === type);
    if (ex >= 0) {
      const [old] = L.splice(ex, 1);
      old.hidden = false;
      L.splice(Math.min(ex < at ? at - 1 : at, L.length), 0, old);
    } else L.splice(Math.min(at, L.length), 0, newBlock(d.draft, type));
  });
}
