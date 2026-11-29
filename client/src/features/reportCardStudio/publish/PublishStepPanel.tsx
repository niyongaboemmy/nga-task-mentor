/**
 * Body for the Studio's Publish step (guide pane): status, where the card
 * is used (change it), the areas changed since the live version, the
 * version history, an on-demand dry run and the Publish button. Developer A
 * renders it from the registered "publish" step; it hosts the history and
 * bindings overlays itself.
 */
import { useMemo } from "react";
import { History, MapPin, Send } from "lucide-react";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import InfoTip from "../ui/InfoTip";
import { Btn } from "../ui/controls";
import { ManagerOverlays } from "../manager/overlays";
import StatusPill from "../manager/StatusPill";
import { diffAreas } from "../manager/versionDiff";
import DryRunPanel from "./DryRunPanel";
import { useStudioPublishing } from "./useStudioPublishing";
import { PUBLISH_STRINGS as P } from "./strings";

export default function PublishStepPanel() {
  const actions = useStudioActions();
  const { templateId, template, readOnly, bindings, labels, chooseWhere, openHistory } = useStudioPublishing();
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const live = useStudio((s) => s.live);
  const sample = useStudio((s) => s.sample);
  const card = useStudio((s) => s.view.card);
  const areas = useMemo(() => (live && draft ? diffAreas(live.definition, draft) : []), [live, draft]);
  if (!template || templateId == null) return null;
  return (
    <div className="grid gap-4">
      <section className="rcs-grp">
        <h3>
          <span className="inline-flex items-center gap-1">{P.step.status}</span>
        </h3>
        <div className="rcs-row">
          <StatusPill status={template.status} liveVersion={template.current_version} dirty={template.has_unpublished_edits} info />
        </div>
      </section>

      <section className="rcs-grp">
        <h3>{P.usedFor}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {bindings.length ? labels.map((l) => <span key={l} className="rcs-pill mute">{l}</span>) : <span className="rcs-hint" style={{ color: "var(--warn)" }}>{P.noBinding}</span>}
        </div>
        {!readOnly ? (
          <Btn size="sm" className="justify-self-start" variant={bindings.length ? undefined : "pri"} onClick={chooseWhere}>
            <MapPin size={13} aria-hidden="true" /> {bindings.length ? P.change : P.chooseWhere}
          </Btn>
        ) : null}
      </section>

      <section className="rcs-grp">
        <h3>
          <span className="inline-flex items-center gap-1">
            {P.changes} <InfoTip term="draft_live" />
          </span>
        </h3>
        {!live ? (
          <p className="rcs-hint">{P.firstVersion}</p>
        ) : areas.length ? (
          <div className="flex flex-wrap gap-1">
            {areas.map((a) => (
              <span key={a.key} className="rcs-pill">
                {a.label}
              </span>
            ))}
          </div>
        ) : (
          <p className="rcs-hint">{P.noChanges(live.version)}</p>
        )}
        <Btn size="sm" variant="ghost" className="justify-self-start" onClick={openHistory}>
          <History size={13} aria-hidden="true" /> {P.step.history}
        </Btn>
      </section>

      {live ? (
        <DryRunPanel
          templateId={templateId}
          definition={draft}
          classGroupId={sample.fallback ? null : sample.classGroupId}
          view={card === "year" ? "annual" : "termly"}
          term={card === "year" ? null : Number(card.slice(1)) || null}
        />
      ) : null}

      {readOnly ? (
        <p className="rcs-hint">{P.step.readOnly}</p>
      ) : (
        <Btn variant="pri" onClick={actions.openPublish}>
          <Send size={14} aria-hidden="true" /> {P.step.publish}
        </Btn>
      )}
      <ManagerOverlays />
    </div>
  );
}
