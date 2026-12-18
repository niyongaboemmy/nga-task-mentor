/**
 * Which brand image is open in the Image Studio. Kept outside React because
 * the canvas click handler and the ⌘K commands open it too; AssetEditor (in
 * the Studio shell) shows it.
 */
import { useSyncExternalStore } from "react";

let open: string | null = null;
const listeners = new Set<() => void>();
const set = (key: string | null) => {
  open = key;
  listeners.forEach((l) => l());
};

export const openAssetEditor = (key: string) => set(key);
export const closeAssetEditor = () => set(null);
export function useOpenAsset(): string | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => open,
    () => null,
  );
}
