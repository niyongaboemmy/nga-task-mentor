/**
 * The nine tour stops (plan 10.2). Each stop says how to get the screen
 * ready (open a step, a drawer, edit mode), where its target is (a list of
 * selectors, first visible wins), and for interactive stops what counts as
 * done and what "Do it for me" does. Targets use the shell's stable hooks
 * (class names, ids and the card's data-* attributes), never text.
 */
import type { StudioState } from "../../store/studioSlice";
import type { StudioActions } from "../../shell/actionsContext";
import { stepRegistry } from "../../shell/stepRegistry";
import { GUIDE_STRINGS as G } from "../strings";

export interface TourContext {
  actions: StudioActions;
  getState: () => StudioState;
  /** <= 1240 px: properties is a drawer. */
  medium: boolean;
  /** <= 860 px: the guide is a drawer. */
  narrow: boolean;
}

export interface TourWait {
  /** Done when the Studio state passes this test (checked on every store change). */
  state?: (s: StudioState, target: HTMLElement) => boolean;
  /** Done when this DOM event fires on the target. */
  event?: "pointerenter" | "click";
}

export interface TourStop {
  id: keyof typeof G.tour.stops;
  title: string;
  text: string;
  /** "Try it" line for interactive stops. */
  action?: string;
  selectors: string[];
  /** Extra room around the target, px. */
  pad?: number;
  prepare?: (ctx: TourContext) => void;
  wait?: TourWait;
  doIt?: (ctx: TourContext, target: HTMLElement) => void;
}

const CARD = "#rcs-canvas-scroll [role='document']";

/** 1-based position of a registered step by id, or 0 when it is not registered. */
function stepIndex(id: string): number {
  return stepRegistry.list().findIndex((s) => s.id === id) + 1;
}

function goStep(ctx: TourContext, id: string) {
  const n = stepIndex(id);
  if (n && ctx.getState().step !== n) ctx.actions.goStep(n);
}

/** Canvas stops need the card in edit mode, printed, with no drawer covering it. */
function canvasReady(ctx: TourContext) {
  const v = ctx.getState().view;
  if (v.mode !== "edit") ctx.actions.setMode("edit", { quiet: true });
  if (v.device !== "print") ctx.actions.setDevice("print");
  if (ctx.medium) ctx.actions.closeOverlays();
}

function clickCenter(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window }));
}

const blockIdOf = (el: HTMLElement) => el.closest<HTMLElement>("[data-block]")?.dataset.block ?? "";

export const TOUR_STOPS: TourStop[] = [
  {
    id: "steps",
    ...G.tour.stops.steps,
    selectors: [".rcs-top .rcs-steps"],
    prepare: (ctx) => ctx.actions.closeOverlays(),
  },
  {
    id: "presets",
    ...G.tour.stops.presets,
    selectors: ["#rcs-guide-scroll .rcs-tiles", "#rcs-guide-scroll"],
    prepare(ctx) {
      goStep(ctx, "start");
      if (ctx.narrow) ctx.actions.openGuide();
    },
  },
  {
    id: "card",
    ...G.tour.stops.card,
    selectors: [`${CARD} [data-block-type='title']`, `${CARD} [data-block]`],
    prepare(ctx) {
      canvasReady(ctx);
      ctx.actions.select(null);
    },
    wait: {
      state: (s, target) => {
        const id = blockIdOf(target);
        if (!s.selection || !id) return false;
        return (s.selection.type === "block" && s.selection.id === id) || (s.selection.type === "text" && s.selection.id.startsWith(`block:${id}:`));
      },
    },
    doIt: (ctx, target) => ctx.actions.select({ type: "block", id: blockIdOf(target) }),
  },
  {
    id: "toolbar",
    ...G.tour.stops.toolbar,
    selectors: [`${CARD} [data-block-type='identity']`, `${CARD} [data-block]:nth-of-type(3)`, `${CARD} [data-block]`],
    // The toolbar sits just above the section's top edge.
    pad: 16,
    prepare: canvasReady,
    wait: { event: "pointerenter", state: (s, target) => s.selection?.type === "block" && s.selection.id === blockIdOf(target) },
    doIt: (ctx, target) => ctx.actions.select({ type: "block", id: blockIdOf(target) }),
  },
  {
    id: "number",
    ...G.tour.stops.number,
    selectors: [`${CARD} [data-block-type='results_table'] td[data-x]`, `${CARD} [data-x]`],
    pad: 6,
    prepare(ctx) {
      canvasReady(ctx);
      ctx.actions.select(null);
    },
    wait: { state: (s) => s.selection?.type === "cell" },
    doIt: (_ctx, target) => clickCenter(target),
  },
  {
    id: "properties",
    ...G.tour.stops.properties,
    selectors: [".rcs-insp", ".rcs-drawer.right"],
    prepare(ctx) {
      ctx.actions.select(null);
      if (ctx.medium) ctx.actions.openProperties();
    },
  },
  {
    id: "brand",
    ...G.tour.stops.brand,
    selectors: [`${CARD} [data-line]`, `${CARD} [data-lines]`],
    pad: 8,
    prepare(ctx) {
      goStep(ctx, "design");
      canvasReady(ctx);
      ctx.actions.select(null);
    },
    wait: { state: (s) => s.selection?.type === "line" },
    doIt(ctx, target) {
      const line = target.dataset.line || (target.dataset.lines === "box" ? "box" : "table");
      ctx.actions.select({ type: "line", id: line });
    },
  },
  {
    id: "preview",
    ...G.tour.stops.preview,
    selectors: [".rcs-vtool"],
    prepare: (ctx) => {
      if (ctx.medium) ctx.actions.closeOverlays();
    },
  },
  {
    id: "publish",
    ...G.tour.stops.publish,
    selectors: [".rcs-top .rcs-actions > .rcs-btn.pri", ".rcs-top .rcs-actions"],
    prepare(ctx) {
      goStep(ctx, "publish");
      if (ctx.narrow) ctx.actions.closeOverlays();
    },
  },
];

/** First matching element that is on screen (non-zero box, not display:none). */
export function findTarget(stop: TourStop): HTMLElement | null {
  for (const sel of stop.selectors) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden") return el;
    }
  }
  return null;
}
