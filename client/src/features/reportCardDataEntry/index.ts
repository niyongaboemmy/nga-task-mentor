/**
 * Template-driven data entry (plan section 11, Phase 9 client).
 *
 *   <DataEntryTab cycleId classGroupId ... />   the workbench "Data to complete" tab
 *   <ClassCompletenessChip cycleId />            bar + missing chip for a class row
 *   <CycleCompletenessSummary cycleId />         overall % + deadline for a cycle header
 *   <CompletenessRing complete required />       learner ring ("9 of 11 complete")
 *   <BlockingBanner ... />                       what blocks submission, with grid filters
 *   useDataEntryFlag()                           studio.enabled for this school
 *   useCompleteness(cycleId)                     GET /report-cycles/:id/completeness
 *   gateFailuresFromError(details)               422 MISSING_REQUIRED_DATA -> GateFailure[]
 */
export { default as DataEntryTab } from "./components/DataEntryTab";
export type { DataEntryTabProps, EntryView, FilterRequest } from "./components/DataEntryTab";
export { default as BlockingBanner } from "./components/BlockingBanner";
export { default as MyCommentsView } from "./components/MyCommentsView";
export { default as CardFillIn } from "./components/CardFillIn";
export { default as RequirementTip } from "./components/RequirementTip";
export { ClassCompletenessChip, CycleCompletenessSummary } from "./components/ClassCompleteness";
export { CompletenessRing, CompletenessBar, MissingChip, DeadlineText } from "./components/Completeness";
export { toneFor } from "./model/tone";
export type { Tone } from "./model/tone";
export { useDataEntryFlag, studioEnabled, clearStudioFlagCache } from "./hooks/useDataEntryFlag";
export { useCompleteness } from "./hooks/useCompleteness";
export { useDataEntry, SAVE_DEBOUNCE_MS, RETRY_DELAYS_MS } from "./state/useDataEntry";
export type { DataEntryController, CellUi, Edit, BulkOutcome } from "./state/useDataEntry";
export { DataEntryContext, useEntry } from "./state/context";
export { dataEntryApi } from "./api/dataEntryApi";
export type * from "./api/types";
export { buildColumns, myColumns, canEdit } from "./model/columns";
export type { GridColumn, ColumnGroup, EditorKind } from "./model/columns";
export { gateFailures, gateFailuresFromError, missingFor, summarize } from "./model/gate";
export type { GateAction, GateItem } from "./model/gate";
export { checkValue, parseInput, recount, totalsOf, duplicateCommentKeys, ATTRIBUTE_RATINGS } from "./model/values";
export { parseTsv, toTsv } from "./model/tsv";
export { feedback, DataEntryToaster, DATA_ENTRY_TOASTS } from "./ui/feedback";
export { DE_STRINGS } from "./strings";
