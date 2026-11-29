/**
 * Studio usage events (plan Phase 10/11). Features dispatch
 * `window` CustomEvent("amashuri:analytics", { detail: { event, ... } }) (the
 * tour already does) or call trackStudio(); this listener batches the event
 * names to POST /api/report-card-templates/events every few seconds and
 * leaves a breadcrumb for an error reporter when one is installed
 * (window.Sentry). Only event names are sent, never learner data. Failures
 * are dropped: usage counters must never disturb the page.
 */
import axios from "../../../utils/axiosConfig";

const EVENT = "amashuri:analytics";
const FLUSH_MS = 5000;
const NAME = /^[a-z][a-z0-9_.]{2,40}$/;

type Breadcrumbs = { addBreadcrumb?: (b: { category: string; message: string; data?: Record<string, unknown>; level?: string }) => void };

let installed = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const queue = new Map<string, number>();

function flush(): void {
  timer = null;
  if (!queue.size) return;
  const events = [...queue.entries()].slice(0, 50).map(([name, n]) => ({ name, n: Math.min(n, 100) }));
  queue.clear();
  void axios.post("/report-card-templates/events", { events }).catch(() => undefined);
}

function record(name: string, detail?: Record<string, unknown>): void {
  const clean = String(name || "").toLowerCase().replace(/[^a-z0-9_.]+/g, "_").slice(0, 40);
  if (!NAME.test(clean)) return;
  queue.set(clean, (queue.get(clean) ?? 0) + 1);
  try {
    (window as unknown as { Sentry?: Breadcrumbs }).Sentry?.addBreadcrumb?.({ category: "report-card-studio", message: clean, data: detail, level: "info" });
  } catch {
    /* a broken reporter must not break the page */
  }
  if (!timer) timer = setTimeout(flush, FLUSH_MS);
}

/** Count one Studio event (also reachable through the window CustomEvent). */
export function trackStudio(name: string, detail?: Record<string, unknown>): void {
  record(name, detail);
}

/** Install the window listener once (idempotent). */
export function installStudioTelemetry(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener(EVENT, (e) => {
    const d = (e as CustomEvent<{ event?: string } & Record<string, unknown>>).detail;
    if (d?.event) record(String(d.event), d);
  });
  window.addEventListener("pagehide", flush);
}
