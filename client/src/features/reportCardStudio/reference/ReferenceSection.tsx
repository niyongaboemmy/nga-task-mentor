/**
 * Step 1, "Your current card": upload, replace or remove the template's
 * reference example (image or PDF, stored with the template so everyone
 * editing it can compare), show it beside the card, and, when the school
 * allows AI and a vision provider is set up, suggest settings from it.
 * The file shows at once from this device; the stored copy follows when the
 * upload lands. A failed upload keeps the local copy with Retry.
 */
import { useRef, useState } from "react";
import { Loader2, RefreshCw, Sparkles, Trash2, Wand2 } from "lucide-react";
import { toStudioError } from "../api/errors";
import { useStudio } from "../store/hooks";
import { Btn, Toggle } from "../ui/controls";
import InfoTip from "../ui/InfoTip";
import { notify } from "../ui/notify";
import { FadeIn } from "../ui/motion";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { isPdfReference, studioSession, useStudioSession } from "../canvas/session";
import { GroupTitle } from "../steps/fields";
import { startApi } from "../manager/api";
import type { ReferenceSuggestion } from "../manager/types";
import ReferenceDrop from "./ReferenceDrop";
import ReferenceFileTile from "./ReferenceFileTile";
import { REFERENCE_ACCEPT, checkReferenceFile } from "./referenceFile";
import SuggestDialog from "./SuggestDialog";
import { useStartFlags } from "./useStudioFlags";
import { suggestErrorMessage } from "./suggestErrors";
import { useBuildProgress } from "./aiBuild";
import { useStudioRebuild } from "./useStudioRebuild";
import { REFERENCE_STRINGS as R } from "./strings";

const B = R.build;

/** "Build from my example (AI)": replaces the draft after a confirm; the build's Undo puts it back. */
function BuildFromExample({ stored, uploading }: { stored: boolean; uploading: boolean }) {
  const templateId = useStudio((s) => s.templateId);
  const progress = useBuildProgress();
  const { rebuild } = useStudioRebuild();
  const [confirming, setConfirming] = useState(false);
  const running = !!progress && progress.templateId === templateId;
  return (
    <div className="rcs-buildbox">
      <Btn
        variant="pri"
        block
        disabled={!stored || uploading || running}
        title={!stored ? B.needsUpload : B.buttonHint}
        aria-busy={running}
        aria-expanded={confirming}
        onClick={() => setConfirming(true)}
      >
        {running ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Wand2 size={14} aria-hidden="true" />}
        {running ? B.building : B.button}
      </Btn>
      {confirming && !running ? (
        <FadeIn className="rcs-buildconfirm" rise={4}>
          <b>{B.confirmTitle}</b>
          <p className="rcs-hint">{B.confirmText}</p>
          <div className="rcs-row justify-end">
            <Btn size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              {B.keep}
            </Btn>
            <Btn
              size="sm"
              variant="pri"
              onClick={() => {
                setConfirming(false);
                void rebuild();
              }}
            >
              {B.confirm}
            </Btn>
          </div>
        </FadeIn>
      ) : null}
    </div>
  );
}

export default function ReferenceSection() {
  const templateId = useStudio((s) => s.templateId);
  const readOnly = useStudio((s) => s.readOnly);
  const reference = useStudioSession((s) => s.reference);
  const compare = useStudioSession((s) => s.compare);
  const flags = useStartFlags();
  const narrow = useMediaQuery("(max-width: 860px)");
  const [progress, setProgress] = useState<number | null | undefined>(undefined);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [removing, setRemoving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState<ReferenceSuggestion | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const uploading = progress !== undefined;

  const upload = async (file: File) => {
    if (templateId == null) return;
    const tid = templateId;
    studioSession.setReference(file, file.name, null);
    setFailedFile(null);
    setProgress(null);
    try {
      const ref = await startApi.uploadReference(tid, file, (pct) => setProgress(pct));
      if (studioSession.get().templateId === tid) studioSession.setReferenceAsset(ref?.asset_id ?? null);
      notify.success(R.uploaded);
    } catch (e) {
      setFailedFile(file);
      notify.error(R.uploadFailed, { detail: toStudioError(e).message, actionLabel: R.retry, onAction: () => void upload(file) });
    } finally {
      setProgress(undefined);
    }
  };

  const remove = async () => {
    if (templateId == null || !reference) return;
    if (reference.assetId == null) {
      studioSession.clearReference();
      setFailedFile(null);
      notify.info(R.removed);
      return;
    }
    setRemoving(true);
    try {
      await startApi.removeReference(templateId);
      studioSession.clearReference();
      notify.success(R.removed);
    } catch (e) {
      notify.error(R.removeFailed, { detail: toStudioError(e).message, actionLabel: R.retry, onAction: () => void remove() });
    } finally {
      setRemoving(false);
    }
  };

  const suggest = async () => {
    if (templateId == null || suggesting) return;
    setSuggesting(true);
    try {
      setSuggestion(await startApi.suggest(templateId));
    } catch (e) {
      const err = toStudioError(e);
      const known = suggestErrorMessage(err.code);
      notify.error(known ?? R.suggestFailed, {
        detail: known ? (err.message && err.message !== known ? err.message : undefined) : err.message,
        ...(err.transient ? { actionLabel: R.retry, onAction: () => void suggest() } : {}),
      });
    } finally {
      setSuggesting(false);
    }
  };

  const messages = { wrongType: R.wrongType, tooBig: R.tooBig };
  const stored = reference?.assetId != null;
  const note = uploading ? R.uploading(progress ?? null) : reference && !stored ? R.localOnly : isPdfReference(reference) ? R.pdf : R.rules;

  return (
    <div className="rcs-grp">
      <GroupTitle aside={<InfoTip term="reference_example" />}>{R.group}</GroupTitle>
      <p className="rcs-hint">{R.text}</p>
      {reference ? (
        <FadeIn className="grid gap-2">
          <ReferenceFileTile url={reference.url} name={reference.name} pdf={isPdfReference(reference)} pdfLabel="PDF" note={note}>
            {uploading ? <Loader2 size={16} className="animate-spin text-[var(--accent-text)]" aria-hidden="true" /> : null}
            {!readOnly ? (
              <Btn size="sm" variant="ghost" aria-label={R.removeLabel} title={R.removeLabel} disabled={uploading || removing} onClick={() => void remove()}>
                {removing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
              </Btn>
            ) : null}
          </ReferenceFileTile>
          <Toggle
            id="rcs-ref-cmp"
            label={R.showBeside}
            checked={compare}
            onChange={(on) => {
              studioSession.setCompare(on);
              notify.info(on ? R.shown : R.hidden);
            }}
          />
          {!readOnly ? (
            <div className="rcs-row">
              {failedFile && !uploading ? (
                <Btn size="sm" onClick={() => void upload(failedFile)}>
                  <RefreshCw size={13} aria-hidden="true" /> {R.retry}
                </Btn>
              ) : null}
              <Btn size="sm" variant="ghost" disabled={uploading || removing} onClick={() => replaceInput.current?.click()}>
                {R.replace}
              </Btn>
              <input
                ref={replaceInput}
                type="file"
                className="sr-only"
                tabIndex={-1}
                aria-label={R.choose}
                accept={REFERENCE_ACCEPT}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const problem = checkReferenceFile(f);
                  if (problem) notify.error(problem === "type" ? R.wrongType : R.tooBig);
                  else void upload(f);
                }}
              />
            </div>
          ) : null}
          {narrow && compare ? <p className="rcs-hint">{R.narrowNote}</p> : null}
        </FadeIn>
      ) : readOnly ? (
        <p className="rcs-hint">{R.readOnly}</p>
      ) : (
        <ReferenceDrop onPick={(f) => void upload(f)} title={R.drop} hint={R.rules} chooseLabel={R.choose} messages={messages} stack />
      )}
      {flags?.aiBuild && reference && !readOnly ? (
        <>
          <p className="rcs-hint flex items-center gap-1">
            {B.buttonHint} <InfoTip term="ai_build" />
          </p>
          <BuildFromExample stored={stored} uploading={uploading} />
        </>
      ) : null}
      {flags?.aiSuggest && reference && !readOnly ? (
        <Btn
          block
          variant={flags.aiBuild ? "ghost" : undefined}
          size={flags.aiBuild ? "sm" : undefined}
          disabled={!stored || uploading || suggesting}
          title={!stored ? R.suggestNeedsUpload : undefined}
          onClick={() => void suggest()}
          aria-busy={suggesting}
        >
          {suggesting ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
          {suggesting ? R.suggesting : flags.aiBuild ? R.suggestLighter : R.suggest}
        </Btn>
      ) : null}
      {suggestion ? <SuggestDialog suggestion={suggestion} onClose={() => setSuggestion(null)} /> : null}
    </div>
  );
}
