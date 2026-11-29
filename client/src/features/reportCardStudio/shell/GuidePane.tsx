import { useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "./actionsContext";
import { useSteps } from "./stepRegistry";
import InfoTip from "../ui/InfoTip";
import { StepTransition } from "../ui/motion";
import { Btn } from "../ui/controls";
import { STUDIO_STRINGS as T } from "../ui/strings";

/** The guide: step header, the step's body (scrolls), Back / Next. Used as a pane and as a drawer. */
export default function GuidePane() {
  const actions = useStudioActions();
  const steps = useSteps();
  const step = useStudio((s) => s.step);
  const prev = useRef(step);
  const direction: 1 | -1 = step >= prev.current ? 1 : -1;
  useEffect(() => {
    prev.current = step;
  }, [step]);
  const cur = steps[Math.min(step, steps.length) - 1];
  if (!cur) return null;
  const n = steps.indexOf(cur) + 1;
  const last = n >= steps.length;
  const Body = cur.Body;
  return (
    <>
      <div className="rcs-ph">
        <span className="eyebrow">
          {T.stepOf(n, steps.length)}
          {cur.glossary ? <InfoTip term={cur.glossary} /> : null}
        </span>
        <h2>{cur.title}</h2>
        <p>{cur.text}</p>
      </div>
      <div className="rcs-scroll" id="rcs-guide-scroll">
        <StepTransition stepKey={cur.id} direction={direction} className="rcs-pb">
          <Body index={n} total={steps.length} />
        </StepTransition>
      </div>
      <div className="rcs-pf">
        <Btn variant="ghost" disabled={n === 1} onClick={actions.prevStep}>
          {T.back}
        </Btn>
        {last ? (
          <Btn variant="pri" onClick={() => (cur.primary ? cur.primary.run(actions) : actions.openPublish())}>
            {cur.primary?.label || T.publishEllipsis}
          </Btn>
        ) : (
          <Btn variant="pri" onClick={actions.nextStep}>
            {T.next(steps[n].label)} <ArrowRight size={14} aria-hidden="true" />
          </Btn>
        )}
      </div>
    </>
  );
}
