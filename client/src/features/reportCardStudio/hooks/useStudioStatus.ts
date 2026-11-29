import { useEffect, useState } from "react";
import { studioApi } from "../api/studioApi";
import type { StudioStatus } from "../api/types";

/**
 * Whether the Studio is on for this school (app setting studio.enabled) and
 * what the user may do. Any failure (old server, flag off, 403/404) means
 * "off", so the old templates page keeps working.
 */
export function useStudioStatus(): { status: StudioStatus | null; loading: boolean } {
  const [status, setStatus] = useState<StudioStatus | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    studioApi
      .status()
      .then((s) => live && setStatus(s))
      .catch(() => live && setStatus({ enabled: false, can_manage: false, can_view: false }))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);
  return { status, loading };
}
