/**
 * The brand kit's view of the Studio: the effective theme, the current scope,
 * per-field origin and the edit helpers every brand control uses.
 *  - set(): one undoable edit with the shell's Undo toast;
 *  - live(): slider / colour drags, merged into one undo step, with a single
 *    Undo toast once the control is left alone for a moment;
 *  - reset(): removes the field from the current scope.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { resolveTheme } from "../../../vendor/report-card-engine";
import type { Theme } from "../../../vendor/report-card-engine";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { notify } from "../ui/notify";
import { BRAND_STRINGS as B } from "./strings";
import { isSetIn, originOf, overrideCount, type BrandScope, type Origin } from "./scope";

/** Quiet period after the last live change before the Undo toast shows. */
const LIVE_TOAST_MS = 700;

export interface BrandApi {
  theme: Theme;
  scope: BrandScope;
  readOnly: boolean;
  overrides: number;
  isSet: (key: string) => boolean;
  origin: (key: string) => Origin;
  set: (label: string, patch: Partial<Theme>) => boolean;
  live: (label: string, patch: Partial<Theme>, key: string) => void;
  reset: (fieldName: string, keys: Array<keyof Theme | string>) => boolean;
}

export function useBrand(): BrandApi {
  const actions = useStudioActions();
  const doc = useStudio((s) => s.doc);
  const scope = useStudio((s) => s.scope);
  const readOnly = useStudio((s) => s.readOnly);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLabel = useRef<string | null>(null);

  const theme = useMemo(() => (doc ? resolveTheme(doc.draft, { brand: doc.brand }) : resolveTheme({ layout: { blocks: [] } as never }, null)), [doc]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const set = useCallback((label: string, patch: Partial<Theme>) => actions.editTheme(label, (t) => Object.assign(t, patch)), [actions]);

  const live = useCallback(
    (label: string, patch: Partial<Theme>, key: string) => {
      const changed = actions.editTheme(label, (t) => Object.assign(t, patch), { key: `brand:${key}`, quiet: true });
      if (!changed) return;
      pendingLabel.current = label;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        if (pendingLabel.current) notify.undo(pendingLabel.current, actions.undo);
        pendingLabel.current = null;
      }, LIVE_TOAST_MS);
    },
    [actions],
  );

  const reset = useCallback(
    (fieldName: string, keys: Array<keyof Theme | string>) =>
      actions.editTheme(B.reset.done(fieldName, scope), (t) => {
        for (const k of keys) delete (t as Record<string, unknown>)[k];
      }),
    [actions, scope],
  );

  return {
    theme,
    scope,
    readOnly,
    overrides: overrideCount(doc),
    isSet: (key) => isSetIn(doc, scope, key),
    origin: (key) => originOf(doc, key),
    set,
    live,
    reset,
  };
}
