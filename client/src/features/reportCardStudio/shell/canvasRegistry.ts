/**
 * Canvas extension points:
 *  - click handlers see every click on the card (as a typed hit) before the
 *    default behaviour and return true to take it (e.g. the brand kit opens
 *    the image picker on an asset hit);
 *  - block toolbar items add buttons to the hover toolbar of blocks.
 */
import type { ReactNode } from "react";
import type { Block } from "../../../vendor/report-card-engine";
import type { StudioState } from "../store/studioSlice";
import type { StudioActions } from "./actionsContext";
import { createRegistry } from "./createRegistry";

export type CanvasHitKind = "tool" | "insert" | "line" | "asset" | "column" | "edit" | "number" | "block" | "empty";

export interface CanvasHit {
  kind: CanvasHitKind;
  el: HTMLElement | null;
  blockId?: string;
  /** line key: title_rule | header_rule | table | box */
  line?: string;
  /** asset key: logo | accreditation_logo | stamp | signature:<role> */
  asset?: string;
  /** "lane:index" */
  column?: string;
  /** data-edit path */
  path?: string;
  /** data-x explanation and the printed value */
  explain?: string;
  text?: string;
}

export interface CanvasClickContext {
  actions: StudioActions;
  state: StudioState;
  event: MouseEvent | React.MouseEvent;
}

export interface CanvasClickHandler {
  id: string;
  order?: number;
  handle: (hit: CanvasHit, ctx: CanvasClickContext) => boolean;
}

export const canvasClickRegistry = createRegistry<CanvasClickHandler>((a, b) => (a.order ?? 100) - (b.order ?? 100));
export const registerCanvasClickHandler = (h: CanvasClickHandler) => canvasClickRegistry.register(h);

export interface BlockToolbarItem {
  id: string;
  order?: number;
  label: string;
  icon: ReactNode;
  when?: (block: Block, state: StudioState) => boolean;
  run: (block: Block, actions: StudioActions) => void;
}

export const blockToolbarRegistry = createRegistry<BlockToolbarItem>((a, b) => (a.order ?? 100) - (b.order ?? 100));
export const registerBlockToolbarItem = (item: BlockToolbarItem) => blockToolbarRegistry.register(item);
