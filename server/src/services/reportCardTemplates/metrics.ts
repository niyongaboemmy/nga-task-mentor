import { tk } from "../../tenancy/keys";

/**
 * Studio metric counters (plan Phase 11): per tenant, in process memory,
 * reset on restart. Server events (publish, PDF export, dry run, verify) and
 * client events (tour, help, What's new) are counted here and exposed to
 * template managers at GET /api/report-card-templates/metrics. Each count is
 * also logged once per hour per name as a "[report-card-studio] metric"
 * line, so log search sees usage without a metrics service.
 */

export const METRIC_NAME = /^[a-z][a-z0-9_.]{2,48}$/;
const MAX_NAMES = 200;
const LOG_EVERY_MS = 60 * 60 * 1000;

interface Bucket {
  since: string;
  counts: Map<string, number>;
  logged: Map<string, number>;
}
const buckets = new Map<string, Bucket>();

function bucket(): Bucket {
  const key = tk("rcs-metrics");
  let b = buckets.get(key);
  if (!b) {
    b = { since: new Date().toISOString(), counts: new Map(), logged: new Map() };
    buckets.set(key, b);
  }
  return b;
}

/** Add `n` to a counter. Unknown-shaped names and names past the cap are ignored. */
export function countMetric(name: string, n = 1): void {
  if (!METRIC_NAME.test(name) || !Number.isFinite(n) || n <= 0) return;
  try {
    const b = bucket();
    if (!b.counts.has(name) && b.counts.size >= MAX_NAMES) return;
    const value = (b.counts.get(name) ?? 0) + Math.min(n, 1000);
    b.counts.set(name, value);
    const last = b.logged.get(name) ?? 0;
    if (Date.now() - last > LOG_EVERY_MS) {
      b.logged.set(name, Date.now());
      console.info(`[report-card-studio] metric ${JSON.stringify({ key: tk("rcs-metrics"), name, total: value })}`);
    }
  } catch {
    /* outside a tenant context: nothing to count against */
  }
}

export function metricsSnapshot(): { since: string; counters: Record<string, number> } {
  const b = bucket();
  return { since: b.since, counters: Object.fromEntries([...b.counts.entries()].sort((a, c) => a[0].localeCompare(c[0]))) };
}
