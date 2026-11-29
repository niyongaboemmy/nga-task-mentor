import { useEffect, useState } from "react";
import { dataEntryApi } from "../api/dataEntryApi";

/**
 * Whether template-driven data entry is on for this school (app setting
 * studio.enabled, read from GET /report-card-templates/flags). Any failure
 * means off, so the workbench keeps its current behaviour. Cached for a
 * minute across components.
 */
const TTL_MS = 60_000;
let cached: { at: number; value: Promise<boolean> } | null = null;

export function studioEnabled(): Promise<boolean> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const value = dataEntryApi
    .flags()
    .then((f) => !!f.studio_enabled)
    .catch(() => false);
  cached = { at: Date.now(), value };
  return value;
}

/** Forget the cached flag (after an admin turns the Studio on or off). */
export function clearStudioFlagCache() {
  cached = null;
}

export function useDataEntryFlag(): { enabled: boolean; loading: boolean } {
  const [state, setState] = useState<{ enabled: boolean; loading: boolean }>({ enabled: false, loading: true });
  useEffect(() => {
    let live = true;
    void studioEnabled().then((enabled) => live && setState({ enabled, loading: false }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}
