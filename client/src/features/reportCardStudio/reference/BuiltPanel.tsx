/**
 * Above the card in the Studio: the running build (stepper with Cancel),
 * then "Built from your example" with what AI set and what to check (check
 * items open the step that holds the setting), or, when the build failed or
 * was stopped, the reason with Retry build. Dismissible; Undo while it can.
 */
import { AlertTriangle, Check, RotateCcw, Sparkles, X } from "lucide-react";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { useSteps } from "../shell/stepRegistry";
import { Btn } from "../ui/controls";
import InfoTip from "../ui/InfoTip";
import { notify } from "../ui/notify";
import { FadeIn } from "../ui/motion";
import { studioSession, useStudioSession } from "../canvas/session";
import { cancelBuild, useBuildProgress } from "./aiBuild";
import BuildProgress from "./BuildProgress";
import { useStudioRebuild } from "./useStudioRebuild";
import { REFERENCE_STRINGS } from "./strings";

const B = REFERENCE_STRINGS.build;

const DESIGN = /colou?r|logo|header|title|signature|font|orientation|landscape|portrait|page|key\b|crest|accreditation|stamp|photo/i;
const MARKS =
  /weight|component|column|grade|band|letter|pass|threshold|competen|mark|total|average|position|decision|deliberation|conduct|subject|group|term|annual|scale|comment/i;

/** The step a check item is about, when it is obvious. */
export function checkTarget(text: string): "marks" | "design" | null {
  if (DESIGN.test(text)) return "design";
  if (MARKS.test(text)) return "marks";
  return null;
}

export default function BuiltPanel() {
  const templateId = useStudio((s) => s.templateId);
  const readOnly = useStudio((s) => s.readOnly);
  const report = useStudioSession((s) => s.aiBuild);
  const failed = useStudioSession((s) => s.aiBuildFailed);
  const undo = useStudioSession((s) => s.aiUndo);
  const hasReference = useStudioSession((s) => s.reference?.assetId != null);
  const progress = useBuildProgress();
  const steps = useSteps();
  const actions = useStudioActions();
  const { rebuild } = useStudioRebuild();

  if (progress && progress.templateId === templateId) {
    return (
      <div className="rcs-built" aria-label={B.title}>
        <BuildProgress progress={progress} onCancel={cancelBuild} />
      </div>
    );
  }
  if (!report && !failed) return null;

  const dismiss = () => {
    studioSession.dismissAiBuild();
    notify.info(B.dismissed);
  };
  const go = (id: "marks" | "design") => {
    const i = steps.findIndex((s) => s.id === id);
    if (i >= 0) actions.goStep(i + 1);
  };

  if (!report && failed) {
    return (
      <FadeIn className="rcs-built failed" rise={4}>
        <div className="rcs-built-head">
          <AlertTriangle size={16} aria-hidden="true" />
          <b role="status">{B.failedTitle}</b>
          <span className="grow" />
          <Btn size="sm" variant="ghost" aria-label={B.dismiss} title={B.dismiss} onClick={dismiss}>
            <X size={14} aria-hidden="true" />
          </Btn>
        </div>
        <p className="rcs-hint">{failed}</p>
        <p className="rcs-hint">{B.failedKept}</p>
        {!readOnly ? (
          <div className="rcs-row">
            <Btn size="sm" variant="pri" disabled={!hasReference} title={!hasReference ? B.needsUpload : undefined} onClick={() => void rebuild()}>
              <RotateCcw size={13} aria-hidden="true" /> {B.retry}
            </Btn>
          </div>
        ) : null}
      </FadeIn>
    );
  }

  const r = report!;
  return (
    <FadeIn className="rcs-built" rise={4}>
      <div className="rcs-built-head">
        <Sparkles size={16} aria-hidden="true" />
        <b role="status">{B.panelTitle}</b>
        <InfoTip term="ai_build" />
        <span className="rcs-hint">{B.panelBy(r.provider, r.model, Math.max(1, Math.round(r.ms / 1000)))}</span>
        <span className="grow" />
        {undo && !readOnly ? (
          <Btn size="sm" variant="ghost" onClick={undo} aria-label={B.undoLabel}>
            <RotateCcw size={13} aria-hidden="true" /> {B.undo}
          </Btn>
        ) : null}
        <Btn size="sm" variant="ghost" aria-label={B.dismiss} title={B.dismiss} onClick={dismiss}>
          <X size={14} aria-hidden="true" />
        </Btn>
      </div>
      <div className="rcs-built-cols">
        <section aria-label={B.builtHead}>
          <h4>{B.builtHead}</h4>
          <ul>
            {r.built.map((t) => (
              <li key={t}>
                <Check size={13} className="ok" aria-hidden="true" /> <span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label={B.checkHead}>
          <h4>{B.checkHead}</h4>
          {r.check.length ? (
            <ul>
              {r.check.map((t) => {
                const target = checkTarget(t);
                return (
                  <li key={t} className="chk">
                    <AlertTriangle size={13} aria-hidden="true" /> <span>{t}</span>
                    {target ? (
                      <button type="button" className="rcs-built-link" onClick={() => go(target)}>
                        {target === "marks" ? B.goMarks : B.goDesign}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rcs-hint">{B.nothingToCheck}</p>
          )}
        </section>
      </div>
    </FadeIn>
  );
}
