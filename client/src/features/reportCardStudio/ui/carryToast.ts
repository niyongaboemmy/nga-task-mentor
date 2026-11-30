/**
 * Toasts raised just before the page changes (the New card dialog opens the
 * Studio right after the AI build). The manager's toast container unmounts
 * on that navigation and takes its toasts with it, and so does the loading
 * frame's container when the Studio shell replaces it. These toasts wait
 * until the Studio shell's container mounts (StudioToaster calls
 * flushCarriedToasts), until the caller sees no navigation happened, or at
 * the latest CARRY_MS later.
 */
export const CARRY_MS = 10_000;

let queue: Array<() => void> = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function flushCarriedToasts() {
  if (timer) clearTimeout(timer);
  timer = null;
  const list = queue;
  queue = [];
  list.forEach((show) => show());
}

/** Show `show()` once the next page's toaster is there. */
export function carryToast(show: () => void) {
  queue.push(show);
  if (!timer) timer = setTimeout(flushCarriedToasts, CARRY_MS);
}
