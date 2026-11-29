/**
 * The Studio actions every pane, step, panel and command uses. Provided by
 * StudioShell; read with useStudioActions(). Edits made through edit() and
 * editTheme() are undoable and show a toast with Undo (unless quiet).
 */
import { createContext, useContext } from "react";
import type { Fix, Theme } from "../../../vendor/report-card-engine";
import type { CanvasMode, CardKey, Device, StudioDoc, StudioSelection } from "../store/studioSlice";
import type { EditOptions } from "../store/thunks";

export interface StudioEditOptions extends EditOptions {
  /** No toast (live sliders show their own feedback, or the change is part of a larger action). */
  quiet?: boolean;
}

export interface StudioActions {
  /** Undoable change of { draft, brand, name }. True when something changed. */
  edit: (label: string, recipe: (doc: StudioDoc) => void, opts?: StudioEditOptions) => boolean;
  /** Undoable change of the theme in the current brand scope (school or this card). */
  editTheme: (label: string, recipe: (theme: Partial<Theme>) => void, opts?: StudioEditOptions) => boolean;
  undo: () => void;
  redo: () => void;
  applyFix: (fix: Fix) => boolean;
  applyFixes: (fixes: Fix[]) => number;

  goStep: (n: number) => void;
  nextStep: () => void;
  prevStep: () => void;

  select: (sel: StudioSelection | null) => void;
  setMode: (mode: CanvasMode, opts?: { quiet?: boolean }) => void;
  setDevice: (d: Device) => void;
  setCard: (card: CardKey) => void;
  stepLearner: (dir: 1 | -1) => void;
  setZoom: (zoom: "fit" | number) => void;
  toggleProblems: () => void;
  /** Where theme edits go: the whole school's brand or this card only. */
  setScope: (scope: "school" | "card") => void;

  openPalette: () => void;
  openKeyboardMap: () => void;
  openPublish: () => void;
  openFullScreen: (all?: boolean) => void;
  closeFullScreen: () => void;
  openGuide: () => void;
  openProperties: () => void;
  closeOverlays: () => void;
  goTemplates: () => void;

  /** Reload the preview class (after a failure), or switch to another class. */
  retrySample: () => void;
  chooseClass: (classGroupId: number) => void;
  /** Save now; true when every change is on the server. */
  flush: () => Promise<boolean>;
  retrySave: () => void;
  /** Explain bubble at a screen point (canvas numbers, InfoTips elsewhere). */
  showExplain: (x: number, y: number, title: string, text: string) => void;
}

export const StudioActionsContext = createContext<StudioActions | null>(null);

export function useStudioActions(): StudioActions {
  const ctx = useContext(StudioActionsContext);
  if (!ctx) throw new Error("useStudioActions must be used inside the Studio shell");
  return ctx;
}
