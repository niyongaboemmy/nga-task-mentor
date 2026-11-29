import { useCallback, useEffect, useState } from "react";
import { toStudioError } from "../../reportCardStudio/api/errors";
import { dataEntryApi } from "../api/dataEntryApi";
import type { CompletenessResult } from "../api/types";

/**
 * GET /report-cycles/:id/completeness for rings, bars and the cycle header.
 * Failures hide the indicator (with a small retry, plan 11.5); a disabled
 * Studio returns nothing.
 */
export function useCompleteness(cycleId: number | null | undefined, enabled = true) {
  const [data, setData] = useState<CompletenessResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!cycleId || !enabled) return;
    setLoading(true);
    setFailed(false);
    try {
      setData(await dataEntryApi.completeness(cycleId));
    } catch (e) {
      const err = toStudioError(e);
      setData(null);
      // Off for this school: show nothing rather than an error.
      setFailed(err.code !== "FEATURE_DISABLED");
    } finally {
      setLoading(false);
    }
  }, [cycleId, enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, failed, reload: load };
}
