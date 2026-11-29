/**
 * First-run welcome (plan 10.1): "Make your school's report card" with three
 * choices (tour, ready card, skip) and a short loop of on-card editing.
 * Shown once per user; reopened from Help → Take the tour again.
 */
import { ArrowRight } from "lucide-react";
import type { StudioActions } from "../../shell/actionsContext";
import { stepRegistry } from "../../shell/stepRegistry";
import StudioDialog from "../../ui/StudioDialog";
import { notify } from "../../ui/notify";
import { guideStore } from "../guideStore";
import { updateOnboarding } from "../onboarding/useOnboarding";
import { GUIDE_STRINGS as G } from "../strings";
import EditingLoop from "./EditingLoop";

export default function StudioWelcome({ actions }: { actions: StudioActions }) {
  const answer = () => updateOnboarding((s) => ({ ...s, welcomed: true }));

  const skip = () => {
    answer();
    guideStore.showWelcome(false);
    notify.info(G.welcome.skipped);
  };

  const tour = () => {
    answer();
    guideStore.startTour(0);
  };

  const ready = () => {
    answer();
    guideStore.showWelcome(false);
    const n = stepRegistry.list().findIndex((s) => s.id === "start") + 1;
    actions.goStep(n || 1);
    // On narrow screens the guide is a drawer: open it so the ready cards show.
    if (window.matchMedia("(max-width: 860px)").matches) actions.openGuide();
    notify.info(G.welcome.readyToast);
  };

  return (
    <StudioDialog label={G.welcome.label} onClose={skip} closeOnScrim={false}>
      <div className="rcg-welcome">
        <div className="grid gap-1">
          <span className="eyebrow">{G.welcome.eyebrow}</span>
          <h2>{G.welcome.title}</h2>
          <p className="lead">{G.welcome.text}</p>
        </div>
        <EditingLoop />
        <div className="rcg-choices">
          <button type="button" className="rcg-choice pri" onClick={tour} autoFocus>
            <b>{G.welcome.tour}</b>
            <small>{G.welcome.tourHint}</small>
            <span className="tag">{G.welcome.recommended}</span>
          </button>
          <button type="button" className="rcg-choice" onClick={ready}>
            <b>{G.welcome.ready}</b>
            <small>{G.welcome.readyHint}</small>
            <ArrowRight size={16} aria-hidden="true" className="tag" style={{ background: "transparent" }} />
          </button>
        </div>
        <button type="button" className="rcs-btn ghost sm rcg-skip" onClick={skip}>
          {G.welcome.skip}
        </button>
      </div>
    </StudioDialog>
  );
}
