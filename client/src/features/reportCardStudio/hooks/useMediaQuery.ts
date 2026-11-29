import { useSyncExternalStore } from "react";

/** True while the media query matches (re-renders on change). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Studio breakpoints (plan 8.1): properties drawer at <= 1240 px, guide drawer at <= 860 px. */
export function useStudioBreakpoints() {
  const medium = useMediaQuery("(max-width: 1240px)");
  const narrow = useMediaQuery("(max-width: 860px)");
  return { medium, narrow };
}
