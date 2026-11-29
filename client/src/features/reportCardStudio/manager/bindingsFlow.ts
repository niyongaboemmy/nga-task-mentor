/**
 * Binding changes (V17): one template per (scope, scope_id, card kind).
 * Plans what a change moves from other templates and which classes and open
 * report cycles it reaches, then applies it with PUT /:id/bindings and an
 * Undo that puts every template involved back as it was.
 */
import { useCallback, useState } from "react";
import { toStudioError, type StudioApiError } from "../api/errors";
import { notify } from "../ui/notify";
import { managerApi } from "./api";
import { classesFor, refreshDirectory, scopeName, type DirClass, type Directory } from "./directory";
import type { ManagerTemplate, TemplateBinding } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

export const bindingKey = (b: Pick<TemplateBinding, "scope" | "scope_id" | "card_kind">) => `${b.scope}:${b.scope === "tenant" ? 0 : (b.scope_id ?? 0)}:${b.card_kind}`;
export const scopeKey = (b: Pick<TemplateBinding, "scope" | "scope_id">) => `${b.scope}:${b.scope === "tenant" ? 0 : (b.scope_id ?? 0)}`;

export interface BindingMovePlan {
  binding: TemplateBinding;
  from: { id: number; name: string; bindings: TemplateBinding[] };
}

export interface BindingPlan {
  templateId: number;
  templateName: string;
  previous: TemplateBinding[];
  next: TemplateBinding[];
  added: TemplateBinding[];
  removed: TemplateBinding[];
  moves: BindingMovePlan[];
  /** Classes the added or removed bindings reach. */
  classes: DirClass[];
  openCycles: DirClass[];
  /** Ask before applying: something moves, or an open cycle is touched. */
  needsConfirm: boolean;
}

export function planBindings(templates: ManagerTemplate[], target: Pick<ManagerTemplate, "id" | "name" | "bindings">, next: TemplateBinding[], dir: Directory | null): BindingPlan {
  const prev = target.bindings;
  const prevKeys = new Set(prev.map(bindingKey));
  const nextKeys = new Set(next.map(bindingKey));
  const added = next.filter((b) => !prevKeys.has(bindingKey(b)));
  const removed = prev.filter((b) => !nextKeys.has(bindingKey(b)));
  const moves: BindingMovePlan[] = [];
  for (const b of added) {
    const owner = templates.find((t) => t.id !== target.id && t.bindings.some((x) => bindingKey(x) === bindingKey(b)));
    if (owner) moves.push({ binding: b, from: { id: owner.id, name: owner.name, bindings: owner.bindings } });
  }
  const reach = new Map<number, DirClass>();
  if (dir) for (const b of [...added, ...removed]) for (const c of classesFor(dir, b.scope, b.scope_id)) reach.set(c.id, c);
  const classes = [...reach.values()];
  const openCycles = classes.filter((c) => c.openCycle);
  return { templateId: target.id, templateName: target.name, previous: prev, next, added, removed, moves, classes, openCycles, needsConfirm: moves.length > 0 || openCycles.length > 0 };
}

/** Short label of a binding, e.g. "Primary" or "Primary (term cards)". */
export function bindingLabel(dir: Directory | null, b: TemplateBinding): string {
  const name = scopeName(dir, b.scope, b.scope_id, b.label);
  return b.card_kind === "any" ? name : `${name} (${M.bindings.kinds[b.card_kind].toLowerCase()})`;
}

export interface ApplyOutcome {
  ok: boolean;
  bindings?: TemplateBinding[];
  error?: StudioApiError;
}

/**
 * Applies a plan. Success: toast naming what changed, with Undo that
 * restores this template and every template something moved from. Failure:
 * error toast with Retry; the caller reverts its optimistic state.
 */
export function useApplyBindings(opts: { dir: Directory | null; onChanged?: () => void }) {
  const { dir, onChanged } = opts;
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const apply = useCallback(
    async (plan: BindingPlan, busy = "save"): Promise<ApplyOutcome> => {
      setBusyKey(busy);
      try {
        const res = await managerApi.putBindings(plan.templateId, plan.next);
        void refreshDirectory();
        onChanged?.();
        const moved = new Map<number, BindingMovePlan["from"]>();
        for (const m of plan.moves) moved.set(m.from.id, m.from);
        const undo = async () => {
          try {
            await managerApi.putBindings(plan.templateId, plan.previous);
            for (const from of moved.values()) await managerApi.putBindings(from.id, from.bindings);
            void refreshDirectory();
            onChanged?.();
            notify.info(M.toasts.undone);
          } catch (e) {
            notify.error(M.toasts.undoFailed, { detail: toStudioError(e).message, actionLabel: M.errors.retry, onAction: () => void undo() });
          }
        };
        const msg = plan.added.length === 1 && !plan.removed.length ? M.bindings.saved(bindingLabel(dir, plan.added[0])) : plan.added.length > 1 ? M.bindings.savedMany(plan.added.length) : M.bindings.removed;
        notify.success(msg, { undo: () => void undo() });
        return { ok: true, bindings: res.bindings };
      } catch (e) {
        const err = toStudioError(e);
        const message = err.code === "SCOPE_UNKNOWN" ? M.bindings.scopeUnknown : err.code === "ARCHIVED" ? M.bindings.archived : err.message;
        notify.error(M.bindings.failed, { detail: message, actionLabel: M.errors.retry, onAction: () => void apply(plan, busy) });
        return { ok: false, error: err };
      } finally {
        setBusyKey(null);
      }
    },
    [dir, onChanged],
  );

  return { apply, busyKey };
}
