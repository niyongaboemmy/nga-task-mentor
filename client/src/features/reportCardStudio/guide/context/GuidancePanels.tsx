/**
 * Contextual guidance (plan 10.4) as properties panels: with nothing
 * selected, tips for the current step, a link to its article and the
 * suggested next step; with a selection, a link to the help about it.
 */
import { ArrowRight, BookOpen } from "lucide-react";
import type { InspectorPanelProps } from "../../shell/inspectorRegistry";
import { useStudioActions } from "../../shell/actionsContext";
import { useSteps } from "../../shell/stepRegistry";
import { useStudio } from "../../store/hooks";
import { Btn } from "../../ui/controls";
import { guideStore } from "../guideStore";
import { SELECTION_ARTICLE, STEP_ARTICLE } from "../help/library";
import { GUIDE_STRINGS as G } from "../strings";

export function StepTipsPanel() {
  const actions = useStudioActions();
  const steps = useSteps();
  const step = useStudio((s) => s.step);
  const cur = steps[Math.min(step, steps.length) - 1];
  if (!cur) return null;
  const tips = G.context.steps[cur.id];
  const article = STEP_ARTICLE[cur.id];
  const next = steps[step];
  return (
    <section className="rcs-grp rcg-tips" aria-label={G.context.tipsTitle}>
      <h3>{G.context.tipsTitle}</h3>
      {tips ? (
        <ul>
          {tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      ) : null}
      <p className="rcs-hint">{next ? G.context.nextUp(next.label) : G.context.lastStep}</p>
      <div className="rcs-row">
        {article ? (
          <Btn size="sm" onClick={() => guideStore.openHelp(article)}>
            <BookOpen size={13} aria-hidden="true" /> {G.context.learnStep(G.context.articleTitles[article] || cur.label)}
          </Btn>
        ) : (
          <Btn size="sm" onClick={() => guideStore.openHelp(null)}>
            <BookOpen size={13} aria-hidden="true" /> {G.context.openHelp}
          </Btn>
        )}
        {next ? (
          <Btn size="sm" variant="ghost" onClick={actions.nextStep}>
            {G.context.goNext(next.label)} <ArrowRight size={13} aria-hidden="true" />
          </Btn>
        ) : null}
      </div>
    </section>
  );
}

export function SelectionHelpPanel({ selection }: InspectorPanelProps) {
  if (!selection) return null;
  const target = SELECTION_ARTICLE[selection.type];
  if (!target) return null;
  return (
    <div className="rcs-row">
      <button type="button" className="rcg-link inline-flex items-center gap-1 text-[12.5px]" onClick={() => guideStore.openHelp(target)}>
        <BookOpen size={13} aria-hidden="true" /> {G.context.selection[selection.type] || G.context.selectionHelp}
      </button>
    </div>
  );
}
