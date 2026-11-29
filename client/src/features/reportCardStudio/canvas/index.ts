/** On-card editing additions: custom double click, the reference photo beside the card, client session state. */
export { doubleClickHandler, DOUBLE_CLICK_MS, DOUBLE_CLICK_PX } from "./doubleClick";
export { default as ReferenceOverlay } from "./ReferenceOverlay";
export { useOverlayRoot } from "./overlayRoot";
export { useSessionHost } from "./useSessionHost";
export { studioSession, useStudioSession } from "./session";
export type { ReferencePhoto, SmartStartResult, StudioSession } from "./session";
export { CANVAS6_STRINGS } from "./strings";
