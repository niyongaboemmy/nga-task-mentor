/**
 * Guided steps and on-card editing (plan Phase 6). Importing this module
 * registers them with the Studio shell (side effect, once):
 *
 *   import "../steps";   // e.g. from shell/StudioShell.tsx
 */
import { registerGuidedEditing } from "./register";

registerGuidedEditing();

export { registerGuidedEditing } from "./register";
export { default as StartStep, SMART_START_INPUT_ID } from "./StartStep";
export { default as MarksStep } from "./MarksStep";
export { default as DesignStep } from "./DesignStep";
export { default as PublishStep } from "./PublishStep";
export { default as BlockList, scrollToBlock } from "./BlockList";
export { default as PresetThumb } from "./PresetThumb";
export { default as Phase6Styles } from "./Phase6Styles";
export { applySmartStart, presetFor, startFrom, SMART_START_MAX } from "./smartStart";
export { buildChecklist, changedAreaNames, movedLearners, normalizeDryRun } from "./publishModel";
export type { CheckItem, CheckLevel, DryRunView, DryRunLearnerRow, DryRunAverage, DryRunSide } from "./publishModel";
export { publishApi, programmesFrom } from "./publishApi";
export type { CoverageRow, Programme, DryRunRequest } from "./publishApi";
export { BINDINGS_GROUP_ID } from "./BindingChips";
export {
  BRAND_KIT_COMMAND_ID,
  BRAND_KIT_PANEL_ID,
  BRAND_KIT_SECTION_ID,
  brandKitTarget,
  designSectionRegistry,
  openBrandKit,
  registerDesignSection,
} from "./designSections";
export type { BrandKitTarget, DesignSection } from "./designSections";
export { GroupTitle, IssueText, NumberField, TextField, issuesAt, numberError, textError } from "./fields";
export { guideCommands } from "./commands";
export { GUIDE_STRINGS } from "./strings";
