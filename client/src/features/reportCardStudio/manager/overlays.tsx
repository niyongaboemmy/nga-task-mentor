/* eslint-disable react-refresh/only-export-components -- the overlay store and its host belong together */
/**
 * Version history and bindings overlays, opened from anywhere (manager
 * card actions registered through managerRegistry, the coverage board, the
 * Studio's publish step) and drawn by one <ManagerOverlays/> host.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import BindingsDialog from "./BindingsDialog";
import VersionsDrawer, { type VersionsDrawerProps } from "./VersionsDrawer";
import type { TemplateBinding } from "./types";

export type ManagerOverlay =
  | ({ kind: "versions" } & Omit<VersionsDrawerProps, "onClose">)
  | { kind: "bindings"; templateId: number; onChanged?: (bindings: TemplateBinding[]) => void }
  | null;

let current: ManagerOverlay = null;
let hosts = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const snapshot = () => current;

export function openOverlay(o: Exclude<ManagerOverlay, null>): void {
  current = o;
  emit();
}
export function closeOverlay(): void {
  current = null;
  emit();
}
export const openVersions = (o: Omit<VersionsDrawerProps, "onClose">) => openOverlay({ kind: "versions", ...o });
export const openBindings = (templateId: number, onChanged?: (bindings: TemplateBinding[]) => void) => openOverlay({ kind: "bindings", templateId, onChanged });

/** True while a host is mounted (registered card actions only show when one is). */
export const overlayHostMounted = () => hosts > 0;

export function useManagerOverlay(): ManagerOverlay {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * Draws the open overlay. Mount once per page; a second host renders
 * nothing, so the manager page and a registered section can both include it.
 */
export function ManagerOverlays() {
  const o = useManagerOverlay();
  const primary = useHostSlot();
  if (!primary || !o) return null;
  if (o.kind === "versions") {
    const { templateId, name, canManage, etag, guard, beforeRestore, onDraftReplaced } = o;
    return <VersionsDrawer templateId={templateId} name={name} canManage={canManage} etag={etag} guard={guard} beforeRestore={beforeRestore} onDraftReplaced={onDraftReplaced} onClose={closeOverlay} />;
  }
  return <BindingsDialog templateId={o.templateId} onChanged={o.onChanged} onClose={closeOverlay} />;
}

// ── one active host ──────────────────────────────────────────────────────────

const slots: Array<symbol> = [];
const slotListeners = new Set<() => void>();

function useHostSlot(): boolean {
  const me = useRef<symbol>(Symbol("host"));
  const [, force] = useState(0);
  useEffect(() => {
    const id = me.current;
    slots.push(id);
    hosts = slots.length;
    const l = () => force((n) => n + 1);
    slotListeners.add(l);
    slotListeners.forEach((x) => x());
    return () => {
      slots.splice(slots.indexOf(id), 1);
      hosts = slots.length;
      slotListeners.delete(l);
      slotListeners.forEach((x) => x());
      if (!slots.length) current = null;
    };
  }, []);
  return slots[0] === me.current;
}
