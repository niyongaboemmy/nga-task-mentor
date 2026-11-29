import { useEffect, useRef, useState } from "react";

/**
 * Skeleton timing (plan 8.3): show only when `active` lasts longer than
 * `delay` ms (no flash for fast responses), then keep it at least `min` ms
 * (no flicker). Returns whether to show the loading state.
 */
export function useDelayedFlag(active: boolean, delay = 150, min = 300): boolean {
  const [shown, setShown] = useState(false);
  const shownAt = useRef(0);
  // The latest `active`, read by the timers: a response that lands between a
  // render and the effect cleanup must not bring the skeleton back over the
  // content it just replaced (content → skeleton → content flicker).
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (active && !shown) {
      timer = setTimeout(() => {
        if (!activeRef.current) return;
        shownAt.current = Date.now();
        setShown(true);
      }, delay);
    } else if (!active && shown) {
      const left = Math.max(0, min - (Date.now() - shownAt.current));
      timer = setTimeout(() => {
        if (activeRef.current) return;
        setShown(false);
      }, left);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [active, shown, delay, min]);

  return shown;
}
