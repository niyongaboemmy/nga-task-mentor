/**
 * Step 1, Start: preset tiles with live thumbnails, smart start (keyword
 * rules, the list of changes, one undo) and the school's current card as a
 * reference example beside the new one (stored with the template; AI can
 * suggest settings from it when the school allows AI).
 */
import { useState } from "react";
import { Check } from "lucide-react";
import { PRESET_KEYS } from "../../../vendor/report-card-engine";
import type { PresetKey } from "../../../vendor/report-card-engine";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { Btn, Pill } from "../ui/controls";
import { notify } from "../ui/notify";
import { FadeIn } from "../ui/motion";
import { studioSession, useStudioSession } from "../canvas/session";
import { useSessionHost } from "../canvas/useSessionHost";
import ReferenceSection from "../reference/ReferenceSection";
import PresetThumb from "./PresetThumb";
import Phase6Styles from "./Phase6Styles";
import { GroupTitle } from "./fields";
import { SMART_START_MAX, applySmartStart, startFrom } from "./smartStart";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.start;
export const SMART_START_INPUT_ID = "rcs6-smart";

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

export default function StartStep() {
  useSessionHost();
  return (
    <>
      <Phase6Styles />
      <PresetTiles />
      <SmartStart />
      <ReferenceSection />
    </>
  );
}
