/**
 * Publish dialog (V18), used by the Studio's Publish step and the top bar.
 * Saves pending edits, has the server validate the draft and runs the dry
 * run, then shows blockers (with one-click fixes), where the card is used,
 * which areas changed, what families would see change, and a note of up to
 * 240 characters. Publishing keeps the dialog open with a spinner; success
 * draws a check mark and flips the status pill; failure changes nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import { useStore } from "react-redux";
import type { RootState } from "../../../store";
import type { ValidationIssue } from "../../../vendor/report-card-engine";
import { toStudioError } from "../api/errors";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { previewVersion } from "../store/selectors";
import { studioActions as A } from "../store/studioSlice";
import { useStudioActions } from "../shell/actionsContext";
import { useLiveResult } from "../shell/resultContext";
import StudioDialog from "../ui/StudioDialog";
import InfoTip from "../ui/InfoTip";
import ImpactNotice from "./ImpactNotice";
import { Btn } from "../ui/controls";
import { CheckDraw, FadeIn } from "../ui/motion";
import { notify } from "../ui/notify";
import { managerApi, toStoreDetail, toStoreLive, toStoreSummary } from "../manager/api";
import { ManagerOverlays } from "../manager/overlays";
import StatusPill from "../manager/StatusPill";
import { diffAreas } from "../manager/versionDiff";
import DryRunPanel from "./DryRunPanel";
import { useStudioPublishing } from "./useStudioPublishing";
import { PUBLISH_STRINGS as P } from "./strings";

export const NOTE_MAX = 240;

type Phase = "saving" | "checking" | "ready" | "publishing" | "done";

export interface PublishDialogProps {
  onClose: () => void;
  /** Run the dry run as soon as the dialog opens (default true; it counts toward the 30/h limit). */
  autoDryRun?: boolean;
}

export default function PublishDialog({ onClose, autoDryRun = true }: PublishDialogProps) {
  const actions = useStudioActions();
  const dispatch = useStudioDispatch();
  const store = useStore<RootState>();
  const { templateId, template, readOnly, bindings, labels, chooseWhere } = useStudioPublishing();
  const name = useStudio((s) => s.doc?.name ?? "");
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const live = useStudio((s) => s.live);
  const next = useStudio((s) => previewVersion(s));
  const sample = useStudio((s) => s.sample);
  const card = useStudio((s) => s.view.card);
  const { issues: clientIssues } = useLiveResult();
  const [phase, setPhase] = useState<Phase>("saving");
  const [serverIssues, setServerIssues] = useState<ValidationIssue[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [published, setPublished] = useState<{ version: number } | null>(null);
  const done = useRef<null | (() => void)>(null);
  const noteRef = useRef<HTMLInputElement>(null);

  // Client issues follow every fix at once; the server's list is the authority until the draft changes.
  const draftAtCheck = useRef(draft);
  const issues = serverIssues && draftAtCheck.current === draft ? serverIssues : clientIssues;
  const blockers = issues.filter((i) => i.severity === "blocker");
  const noteError = note.length > NOTE_MAX ? P.noteTooLong : null;
  const areas = useMemo(() => (live && draft ? diffAreas(live.definition, draft) : []), [live, draft]);
  const noBinding = !bindings.length;
  const busy = phase === "saving" || phase === "checking" || phase === "publishing";

  const check = useCallback(async () => {
    setError(null);
    setPhase("saving");
    const saved = await actions.flush();
    if (!saved) {
      setError(P.saveFailed);
      setPhase("ready");
      return;
    }
    setPhase("checking");
    const st = store.getState().studio;
    if (st.templateId != null && st.doc) {
      try {
        const res = await managerApi.validate(st.templateId, st.doc.draft);
        draftAtCheck.current = st.doc.draft;
        setServerIssues(res.issues);
      } catch (e) {
        notify.error(P.checkFailed, { detail: toStudioError(e).message });
      }
    }
    setPhase("ready");
  }, [actions, store]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    if (phase === "ready") noteRef.current?.focus();
  }, [phase]);

  /** Commit the publish to the store (this closes the dialog through the shell). */
  const finish = useCallback(() => {
    done.current?.();
    done.current = null;
    onClose();
  }, [onClose]);

  useEffect(() => () => done.current?.(), []);

  const publish = async () => {
    if (templateId == null || busy || blockers.length || noteError || noBinding) return;
    setError(null);
    setPhase("publishing");
    const saved = await actions.flush();
    if (!saved) {
      setPhase("ready");
      setError(P.saveFailed);
      return;
    }
    try {
      const st = store.getState().studio;
      const res = await managerApi.publish(templateId, note.trim() || null, st.draftEtag);
      const summary = toStoreSummary(res.detail, st.template);
      if (res.unchanged) {
        notify.info(P.unchanged(res.version));
        dispatch(A.templateMetaUpdated(summary));
        onClose();
        return;
      }
      // The top bar pill flips now; published() (which closes the dialog) waits for the check mark.
      dispatch(A.templateMetaUpdated(summary));
      dispatch(A.liveUpdated(toStoreLive(res.detail)));
      done.current = () => dispatch(A.published({ template: summary, etag: res.detail.etag ?? st.draftEtag ?? "", live: toStoreLive(res.detail) }));
      setPublished({ version: res.version });
      setPhase("done");
      notify.success(P.published(res.version));
    } catch (e) {
      const err = toStudioError(e);
      setPhase("ready");
      if (err.code === "BLOCKERS" && Array.isArray(err.details)) {
        const list = err.details as ValidationIssue[];
        draftAtCheck.current = store.getState().studio.doc?.draft ?? null;
        setServerIssues(list);
        notify.error(list[0]?.message || err.message, { actionLabel: P.showAll, onAction: () => setShowAll(true) });
      } else if (err.code === "NO_BINDING") {
        setError(P.noBinding);
        notify.error(P.publishFailed, { detail: P.noBinding, actionLabel: P.chooseWhere, onAction: chooseWhere });
      } else if (err.isConflict || err.status === 428) {
        setError(P.conflict);
        notify.error(P.conflict, {
          sticky: true,
          actionLabel: P.reviewChanges,
          onAction: async () => {
            try {
              const theirs = toStoreDetail(await managerApi.get(templateId), store.getState().studio.template);
              dispatch(A.conflictDetected({ channel: "draft", theirs }));
              onClose();
            } catch (e2) {
              notify.error(toStudioError(e2).message);
            }
          },
        });
      } else if (err.status === 403) {
        dispatch(A.readOnlySet(true));
        setError(P.forbidden);
        notify.error(P.forbidden);
      } else {
        setError(err.message);
        notify.error(P.publishFailed, { detail: err.message, actionLabel: P.retry, onAction: () => void publish() });
      }
    }
  };

  const shown = showAll ? blockers : blockers.slice(0, 3);
  const status = published
    ? { status: "active" as const, liveVersion: published.version, dirty: false }
    : { status: template?.status ?? "draft", liveVersion: template?.current_version ?? null, dirty: !!template?.has_unpublished_edits };

  return (
    <StudioDialog label={P.title(name, next)} onClose={phase === "publishing" ? () => undefined : phase === "done" ? finish : onClose} wide>
      <div className="rcs-row items-center justify-between gap-2">
        <h2 className="flex items-center gap-2">
          {P.title(name, published?.version ?? next)} <InfoTip term="version" />
        </h2>
        <StatusPill {...status} info />
      </div>

      {phase === "done" ? (
        <FadeIn className="grid place-items-center gap-1 py-4 text-[var(--ok)]">
          <CheckDraw size={56} />
          <p className="text-sm font-semibold" role="status">
            {P.published(published?.version ?? next)}
          </p>
          <p className="rcs-hint max-w-[42ch] text-center">{P.publishedNext}</p>
        </FadeIn>
      ) : (
        <>
          {phase === "saving" || phase === "checking" ? (
            <p className="rcs-hint inline-flex items-center gap-2" role="status" aria-live="polite">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {phase === "saving" ? P.saving : P.checking}
            </p>
          ) : null}

          {blockers.length && phase !== "saving" && phase !== "checking" ? (
            <div className="rcs-item" role="alert">
              <span className="st bad">!</span>
              <div className="grid gap-1">
                <b>{P.blockers(blockers.length)}</b>
                {shown.map((b) => (
                  <span key={`${b.code}:${b.path}`} className="flex items-center justify-between gap-2">
                    <small>{b.message}</small>
                    {b.fix && !readOnly ? (
                      <Btn
                        size="sm"
                        onClick={() => {
                          if (b.fix && actions.applyFix(b.fix)) notify.success(P.fixed(b.fix.label));
                        }}
                      >
                        {P.fix}
                      </Btn>
                    ) : null}
                  </span>
                ))}
              </div>
              {blockers.length > 3 ? (
                <Btn size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? P.showLess : P.showAll}
                </Btn>
              ) : (
                <span />
              )}
            </div>
          ) : null}

          {error ? (
            <div className="rcs-item" role="alert">
              <span className="st bad">!</span>
              <div>
                <small style={{ color: "var(--bad)" }}>{error}</small>
              </div>
              {error === P.saveFailed ? (
                <Btn size="sm" onClick={() => void check()}>
                  {P.retry}
                </Btn>
              ) : (
                <span />
              )}
            </div>
          ) : null}

          {templateId != null && phase !== "saving" ? <ImpactNotice templateId={templateId} definition={draft} /> : null}

          <dl className="rcs-kv">
            <dt className="inline-flex items-center gap-1">
              {P.usedFor} <InfoTip term="binding" />
            </dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              {noBinding ? <span style={{ color: "var(--warn)" }}>{P.noBinding}</span> : labels.map((l) => <span key={l} className="rcs-pill mute">{l}</span>)}
              {!readOnly ? (
                <Btn size="sm" variant={noBinding ? "pri" : "ghost"} onClick={chooseWhere} disabled={busy}>
                  <MapPin size={13} aria-hidden="true" /> {noBinding ? P.chooseWhere : P.change}
                </Btn>
              ) : null}
            </dd>
            <dt>{P.changes}</dt>
            <dd>
              {!live ? (
                P.firstVersion
              ) : areas.length ? (
                <span className="flex flex-wrap gap-1">
                  {areas.map((a) => (
                    <span key={a.key} className="rcs-pill">
                      {a.label}
                    </span>
                  ))}
                </span>
              ) : (
                P.noChanges(live.version)
              )}
            </dd>
            <dt className="inline-flex items-center gap-1">
              {P.approvedCards} <InfoTip term="snapshot" />
            </dt>
            <dd>{P.approvedKeep(next)}</dd>
          </dl>

          {templateId != null && live ? (
            <DryRunPanel
              templateId={templateId}
              definition={phase === "saving" ? null : draft}
              classGroupId={sample.fallback ? null : sample.classGroupId}
              view={card === "year" ? "annual" : "termly"}
              term={card === "year" ? null : Number(card.slice(1)) || null}
              auto={autoDryRun && phase !== "saving"}
            />
          ) : null}

          {/* The counter sits outside the label so the field's accessible name is only the question. */}
          <div className="rcs-hint grid gap-1">
            <label htmlFor="rcs-publish-note">{P.note}</label>
            <input
              ref={noteRef}
              id="rcs-publish-note"
              type="text"
              className="rounded-xl border border-[var(--line)] bg-[var(--raised)] px-3 py-2 text-[var(--fg)]"
              value={note}
              maxLength={NOTE_MAX + 20}
              placeholder={P.notePlaceholder}
              aria-invalid={!!noteError}
              aria-describedby="rcs-publish-note-count"
              disabled={phase === "publishing"}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void publish();
              }}
            />
            <span id="rcs-publish-note-count" className="flex justify-between">
              <span style={{ color: noteError ? "var(--bad)" : undefined }}>{noteError || ""}</span>
              <span>{`${note.length}/${NOTE_MAX}`}</span>
            </span>
          </div>
        </>
      )}

      <div className="rcs-row justify-end">
        {phase === "done" ? (
          <>
            <Btn variant="ghost" onClick={finish}>
              {P.keepEditing}
            </Btn>
            <Btn
              variant="pri"
              onClick={() => {
                finish();
                actions.goTemplates();
              }}
              autoFocus
            >
              {P.backToTemplates}
            </Btn>
          </>
        ) : (
          <>
            <Btn variant="ghost" onClick={onClose} disabled={phase === "publishing"}>
              {P.cancel}
            </Btn>
            <Btn variant="pri" onClick={() => void publish()} disabled={busy || readOnly || !!blockers.length || !!noteError || noBinding} aria-busy={phase === "publishing"}>
              {phase === "publishing" ? (
                <>
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {P.publishing}
                </>
              ) : (
                P.publishV(next)
              )}
            </Btn>
          </>
        )}
      </div>
      <ManagerOverlays />
    </StudioDialog>
  );
}
