/* eslint-disable react-refresh/only-export-components -- the overlay app and the hook that keeps it alive belong together */
/**
 * A small React root for the Studio overlays that must outlive any one step
 * body (the reference photo): step bodies mount and unmount on every step
 * change, which would make the canvas jump. Hosts acquire the root while
 * they are mounted; it is torn down shortly after the last host leaves, so
 * a step change (old body out, new body in) keeps it alive.
 */
import { useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Provider, useStore } from "react-redux";
import type { RootState } from "../../../store";
import { useStudio } from "../store/hooks";
import { useMediaQuery } from "../hooks/useMediaQuery";
import Phase6Styles from "../steps/Phase6Styles";
import ReferenceOverlay from "./ReferenceOverlay";
import { useStudioSession } from "./session";

const TEARDOWN_MS = 800;
type AppStore = ReturnType<typeof useStore<RootState>>;

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let holders = 0;
let teardown: ReturnType<typeof setTimeout> | null = null;

function OverlayApp() {
  const device = useStudio((s) => s.view.device);
  const fullScreen = useStudio((s) => s.ui.fullScreen);
  const loaded = useStudio((s) => s.doc != null);
  const compare = useStudioSession((s) => s.compare);
  const hasPhoto = useStudioSession((s) => s.reference != null);
  const narrow = useMediaQuery("(max-width: 860px)");
  // Wide: beside the print view. Narrow: the example takes the card's place (any view) until "Show the card".
  const show = loaded && compare && hasPhoto && !fullScreen && (narrow || device === "print");
  return (
    <>
      <Phase6Styles />
      {show ? <ReferenceOverlay /> : null}
    </>
  );
}

function acquire(store: AppStore) {
  holders++;
  if (teardown) {
    clearTimeout(teardown);
    teardown = null;
  }
  if (root || typeof document === "undefined") return;
  container = document.createElement("div");
  container.setAttribute("data-rcs-overlays", "");
  document.body.appendChild(container);
  root = createRoot(container);
  root.render(
    <Provider store={store}>
      <OverlayApp />
    </Provider>,
  );
}

function release() {
  holders = Math.max(0, holders - 1);
  if (holders > 0 || teardown) return;
  teardown = setTimeout(() => {
    teardown = null;
    if (holders > 0) return;
    root?.unmount();
    container?.remove();
    root = null;
    container = null;
  }, TEARDOWN_MS);
}

/** Keep the Studio overlay root alive while the calling component is mounted. */
export function useOverlayRoot() {
  const store = useStore<RootState>();
  useEffect(() => {
    acquire(store);
    return release;
  }, [store]);
}
