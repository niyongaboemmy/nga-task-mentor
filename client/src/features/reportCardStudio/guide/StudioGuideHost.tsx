/**
 * The user guide inside the Studio shell: the first-run welcome, the tour,
 * the help drawer and the resume prompt. Render it once inside the shell's
 * StudioActionsContext provider (see guide/index.ts).
 */
import { useContext, useEffect, useRef } from "react";
import { StudioActionsContext } from "../shell/actionsContext";
import { useStudio } from "../store/hooks";
import { notify } from "../ui/notify";
import { guideStore, useGuideUi } from "./guideStore";
import GuideStyles from "./GuideStyles";
import StudioHelp from "./help/StudioHelp";
import { loadOnboarding } from "./onboarding/useOnboarding";
import StudioTour from "./tour/StudioTour";
import { TOUR_STOPS } from "./tour/stops";
import StudioWelcome from "./welcome/StudioWelcome";
import { useGuideHost } from "./useGuideHost";
import { GUIDE_STRINGS as G } from "./strings";

const RESUME_TOAST = "rcg-resume";

export default function StudioGuideHost() {
  const actions = useContext(StudioActionsContext);
  const ready = useStudio((s) => s.load.status === "ready" && !!s.doc);
  const welcome = useGuideUi((s) => s.welcome);
  const touring = useGuideUi((s) => s.tour.active);
  const asked = useRef(false);
  const mounted = useRef(true);
  useGuideHost();

  // First visit: the welcome; an interrupted tour: offer to resume. Once per visit.
  useEffect(() => {
    if (!ready || asked.current) return;
    asked.current = true;
    void loadOnboarding().then((s) => {
      if (!mounted.current || guideStore.get().tour.active) return;
      if (!s.welcomed) guideStore.showWelcome(true);
      else if (s.tour.status === "active" && s.tour.stop > 0 && s.tour.stop < TOUR_STOPS.length) {
        notify.sticky(G.tour.resumeAsk(s.tour.stop + 1, TOUR_STOPS.length), {
          id: RESUME_TOAST,
          kind: "info",
          actionLabel: G.tour.resume,
          onAction: () => {
            notify.dismiss(RESUME_TOAST);
            guideStore.startTour(s.tour.stop);
          },
        });
      }
    });
  }, [ready]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      notify.dismiss(RESUME_TOAST);
      guideStore.endTour();
      guideStore.showWelcome(false);
    };
  }, []);

  if (!actions) return null;
  return (
    <>
      <GuideStyles />
      <StudioHelp actions={actions} />
      {welcome && !touring ? <StudioWelcome actions={actions} /> : null}
      {touring && ready ? <StudioTour /> : null}
    </>
  );
}
