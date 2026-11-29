/**
 * Templates manager section: a short "new to the Studio?" guide card for
 * people who have not used the Studio yet, a Help link for everyone, and
 * the help drawer itself (the manager has no Studio shell host).
 */
import { BookOpen, HelpCircle } from "lucide-react";
import { useEffect } from "react";
import type { ManagerSection } from "../shell/managerRegistry";
import { Btn } from "../ui/controls";
import { FadeIn } from "../ui/motion";
import { guideStore } from "./guideStore";
import GuideStyles from "./GuideStyles";
import StudioHelp from "./help/StudioHelp";
import { loadOnboarding, useOnboarding } from "./onboarding/useOnboarding";
import { useGuideHost } from "./useGuideHost";
import { GUIDE_STRINGS as G } from "./strings";

const ManagerHelpSection: ManagerSection["Component"] = () => {
  const { state, status } = useOnboarding();
  useGuideHost();
  useEffect(() => {
    void loadOnboarding();
  }, []);
  const isNew = status === "ready" && !state.welcomed;
  return (
    <>
      <GuideStyles />
      {status === "ready" ? (
        <FadeIn rise={6}>
          <section className="rcg-manager" aria-label={G.help.label}>
            <div>
              <b>{isNew ? G.manager.title : G.help.title}</b>
              {isNew ? <span>{G.manager.text}</span> : null}
            </div>
            {isNew ? (
              <Btn variant="pri" onClick={() => guideStore.openHelp("getting-started")}>
                <BookOpen size={14} aria-hidden="true" /> {G.manager.read}
              </Btn>
            ) : null}
            <Btn onClick={() => guideStore.openHelp(null)}>
              <HelpCircle size={14} aria-hidden="true" /> {G.manager.allHelp}
            </Btn>
          </section>
        </FadeIn>
      ) : null}
      <StudioHelp actions={null} />
    </>
  );
};

export default ManagerHelpSection;
