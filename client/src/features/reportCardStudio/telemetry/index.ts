/** Studio usage counters + Sentry breadcrumbs, and the in-app What's new (plan Phase 10/11). */
export { installStudioTelemetry, trackStudio } from "./telemetry";
export { default as WhatsNewButton } from "./WhatsNewButton";
export { WHATS_NEW, WHATS_NEW_STRINGS, LATEST_WHATS_NEW } from "./whatsNew";
export type { WhatsNewEntry } from "./whatsNew";
