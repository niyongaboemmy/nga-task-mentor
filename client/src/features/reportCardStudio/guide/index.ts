/**
 * Report Card Studio user guide (plan section 10): welcome, tour, help
 * drawer, contextual guidance.
 *
 * Integration (two lines in shell/StudioShell.tsx, one in TemplatesManager):
 *   import { StudioGuideHost, registerStudioGuide } from "../guide";
 *   registerStudioGuide();                 // module level, next to registerDefaultSteps()
 *   <StudioGuideHost />                    // inside <StudioActionsContext.Provider>, e.g. after <StudioToaster />
 * The manager only needs registerStudioGuide() (its help comes as a manager section).
 */
export { default as StudioGuideHost } from "./StudioGuideHost";
export { registerStudioGuide, GUIDE_IDS } from "./register";
export { guideStore, useGuideUi } from "./guideStore";
export type { GuideUiState } from "./guideStore";
export { default as StudioHelp } from "./help/StudioHelp";
export { default as StudioTour } from "./tour/StudioTour";
export { default as StudioWelcome } from "./welcome/StudioWelcome";
export { TOUR_STOPS } from "./tour/stops";
export type { TourStop, TourContext } from "./tour/stops";
export { loadLibrary, resolveTarget, searchLibrary } from "./help/library";
export type { HelpArticle, HelpTarget } from "./help/types";
export { loadOnboarding, updateOnboarding, useOnboarding } from "./onboarding/useOnboarding";
export type { OnboardingState, TourStatus } from "./onboarding/onboarding";
export { GUIDE_STRINGS } from "./strings";
