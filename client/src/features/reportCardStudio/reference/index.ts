/** The reference example (upload, compare beside the card, AI suggestions) and the Studio flags it needs. */
export { default as ReferenceSection } from "./ReferenceSection";
export { suggestErrorMessage } from "./suggestErrors";
export { default as ReferenceDrop } from "./ReferenceDrop";
export { default as ReferenceFileTile } from "./ReferenceFileTile";
export { default as SuggestDialog } from "./SuggestDialog";
export { applySuggestion, blankFrom, suggestionItems } from "./applySuggestion";
export { mergePatch } from "./mergePatch";
export { checkReferenceFile, isPdfFile, referenceMime, REFERENCE_ACCEPT, REFERENCE_MAX_BYTES } from "./referenceFile";
export { loadStartFlags, resetStartFlags, useStartFlags } from "./useStudioFlags";
export { REFERENCE_STRINGS } from "./strings";
