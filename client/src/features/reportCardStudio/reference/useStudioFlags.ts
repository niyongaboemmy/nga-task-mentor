/**
 * The Studio flags (GET /flags) for the reference and library features,
 * fetched once per page load and shared by every caller. Any failure means
 * "not available", so older servers simply hide the AI button and the
 * library actions.
 */
import { useEffect, useState } from "react";
import { managerApi } from "../manager/api";
import type { StudioFlags } from "../manager/types";

export interface StartFlags {
  aiSuggest: boolean;
  /** POST /:id/reference/build is available (vision provider configured, AI allowed). */
  aiBuild: boolean;
  canManageLibrary: boolean;
}

const OFF: StartFlags = { aiSuggest: false, aiBuild: false, canManageLibrary: false };
let cached: Promise<StartFlags> | null = null;

const toStart = (f: Partial<StudioFlags> | null | undefined): StartFlags => ({
  aiSuggest: f?.ai_suggest_available === true,
  aiBuild: f?.ai_build_available === true,
  canManageLibrary: f?.can_manage_library === true,
});

export function loadStartFlags(): Promise<StartFlags> {
  if (!cached) {
    cached = Promise.resolve()
      .then(() => managerApi.flags())
      .then(toStart)
      .catch(() => {
        cached = null;
        return OFF;
      });
  }
  return cached;
}

/** Forget the cached flags (tests, school switch). */
export function resetStartFlags() {
  cached = null;
}

/** null while loading. */
export function useStartFlags(): StartFlags | null {
  const [flags, setFlags] = useState<StartFlags | null>(null);
  useEffect(() => {
    let live = true;
    void loadStartFlags().then((f) => live && setFlags(f));
    return () => {
      live = false;
    };
  }, []);
  return flags;
}
