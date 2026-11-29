/**
 * Step 1, Start: preset tiles with live thumbnails, smart start (keyword
 * rules, the list of changes, one undo) and the school's old card as a
 * reference photo beside the new one (client only, never uploaded).
 */
import { useRef, useState } from "react";
import { Check, ImagePlus, Trash2 } from "lucide-react";
import { PRESET_KEYS } from "../../../vendor/report-card-engine";
import type { PresetKey } from "../../../vendor/report-card-engine";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { Btn, Pill, Toggle } from "../ui/controls";
import { notify } from "../ui/notify";
import { FadeIn } from "../ui/motion";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { studioSession, useStudioSession } from "../canvas/session";
import { useSessionHost } from "../canvas/useSessionHost";
import PresetThumb from "./PresetThumb";
import Phase6Styles from "./Phase6Styles";
import { GroupTitle } from "./fields";
import { SMART_START_MAX, applySmartStart, startFrom } from "./smartStart";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.start;
export const SMART_START_INPUT_ID = "rcs6-smart";
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const PHOTO_TYPES = /^image\/(png|jpe?g|webp|gif|bmp)$/;

function PresetTiles() {
  const actions = useStudioActions();
  const current = useStudio((s) => s.doc?.draft.key);
  const readOnly = useStudio((s) => s.readOnly);
  const choose = (k: PresetKey) => {
    const ok = actions.edit(S.started(S.names[k]), (d) => {
      d.draft = startFrom(d.draft, k);
    });
    if (ok) studioSession.setSmart(null);
  };
  return (
    <div className="rcs-grp">
      <GroupTitle>{S.pick}</GroupTitle>
      <div className="rcs-tiles">
        {PRESET_KEYS.map((k) => (
          <button key={k} type="button" className="rcs-tile" aria-pressed={current === k} disabled={readOnly} onClick={() => choose(k)}>
            <PresetThumb preset={k} />
            <b>{S.names[k]}</b>
            <span>{S.hints[k]}</span>
          </button>
        ))}
      </div>
      <p className="rcs-hint">{S.replaceNote}</p>
    </div>
  );
}

function SmartStart() {
  const actions = useStudioActions();
  const readOnly = useStudio((s) => s.readOnly);
  const smart = useStudioSession((s) => s.smart);
  const [text, setText] = useState(smart?.text ?? "");
  const tooLong = text.length > SMART_START_MAX;

  const addChip = (c: string) => {
    setText((t) => (t.trim() ? `${t.replace(/[,\s]*$/, "")}, ${c}` : c));
    document.getElementById(SMART_START_INPUT_ID)?.focus();
  };

  const go = () => {
    const value = text.trim();
    if (!value) {
      notify.info(S.empty);
      document.getElementById(SMART_START_INPUT_ID)?.focus();
      return;
    }
    if (tooLong) {
      notify.error(S.tooLong(SMART_START_MAX));
      return;
    }
    let did: string[] = [];
    // One edit, so a single Undo puts everything back.
    const ok = actions.edit(
      S.setUpLabel,
      (d) => {
        did = applySmartStart(d, value);
      },
      { quiet: true },
    );
    if (!ok) {
      notify.info(S.setUp(0));
      return;
    }
    studioSession.setSmart({ text: value, did });
    notify.success(S.setUp(did.length), { undo: () => actions.undo() });
  };

  return (
    <div className="rcs-grp">
      <GroupTitle aside={<Pill tone="mute">{S.smartPill}</Pill>}>{S.describe}</GroupTitle>
      <label htmlFor={SMART_START_INPUT_ID} className="sr-only">
        {S.describeLabel}
      </label>
      <textarea
        id={SMART_START_INPUT_ID}
        rows={3}
        value={text}
        disabled={readOnly}
        placeholder={S.describePlaceholder}
        aria-invalid={tooLong}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            go();
          }
        }}
      />
      {tooLong ? (
        <p className="rcs6-err" role="alert">
          {S.tooLong(SMART_START_MAX)}
        </p>
      ) : null}
      <div className="rcs6-chips">
        {S.chips.map((c) => (
          <button key={c} type="button" className="rcs6-chip" aria-label={S.addChip(c)} disabled={readOnly} onClick={() => addChip(c)}>
            + {c}
          </button>
        ))}
      </div>
      <Btn variant="pri" block disabled={readOnly} onClick={go}>
        {S.go}
      </Btn>
      {smart ? (
        <FadeIn className="rcs6-callout" rise={4}>
          <b role="status">{S.doneTitle}</b>
          {smart.did.map((d) => (
            <span key={d} className="inline-flex items-center gap-1.5">
              <Check size={13} className="ok" aria-hidden="true" /> {d}
            </span>
          ))}
          <span className="rcs-hint">{S.doneNote}</span>
        </FadeIn>
      ) : (
        <p className="rcs-hint">{S.recognises}</p>
      )}
    </div>
  );
}

function ReferencePhoto() {
  const reference = useStudioSession((s) => s.reference);
  const compare = useStudioSession((s) => s.compare);
  const narrow = useMediaQuery("(max-width: 860px)");
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const take = (f: File | undefined | null) => {
    if (!f) return;
    if (!PHOTO_TYPES.test(f.type)) {
      notify.error(S.notImage, { actionLabel: S.choose, onAction: () => input.current?.click() });
      return;
    }
    if (f.size > MAX_PHOTO_BYTES) {
      notify.error(S.tooBig, { actionLabel: S.choose, onAction: () => input.current?.click() });
      return;
    }
    // Check that the browser can decode it before showing it beside the card.
    const probe = new Image();
    const url = URL.createObjectURL(f);
    probe.onload = () => {
      URL.revokeObjectURL(url);
      studioSession.setReference(f, f.name);
      notify.success(S.referenceAdded, { undo: () => studioSession.clearReference() });
    };
    probe.onerror = () => {
      URL.revokeObjectURL(url);
      notify.error(S.readFailed, { actionLabel: S.choose, onAction: () => input.current?.click() });
    };
    probe.src = url;
  };

  return (
    <div className="rcs-grp">
      <GroupTitle>{S.reference}</GroupTitle>
      <label
        className={`rcs6-drop${over ? " over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files?.[0]);
        }}
      >
        <ImagePlus size={18} className="mx-auto text-[var(--accent-text)]" aria-hidden="true" />
        <b>{S.dropTitle}</b>
        <span>{S.dropText}</span>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          className="sr-only"
          aria-label={S.choose}
          onChange={(e) => {
            take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {reference ? (
        <FadeIn className="grid gap-2">
          <div className="rcs6-reftile">
            <img src={reference.url} alt="" />
            <div className="grid min-w-0 flex-1 gap-1">
              <Toggle
                id="rcs6-ref-cmp"
                label={S.showBeside}
                checked={compare}
                onChange={(on) => {
                  studioSession.setCompare(on);
                  notify.info(on ? S.referenceShown : S.referenceHidden);
                }}
              />
              <span className="truncate text-xs text-[var(--muted)]" title={reference.name}>
                {reference.name}
              </span>
            </div>
            <Btn
              size="sm"
              variant="ghost"
              aria-label={S.remove}
              title={S.remove}
              onClick={() => {
                studioSession.clearReference();
                notify.info(S.referenceRemoved);
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
            </Btn>
          </div>
          {narrow ? <p className="rcs-hint">{S.narrowNote}</p> : null}
        </FadeIn>
      ) : null}
    </div>
  );
}

export default function StartStep() {
  useSessionHost();
  return (
    <>
      <Phase6Styles />
      <PresetTiles />
      <SmartStart />
      <ReferencePhoto />
    </>
  );
}
