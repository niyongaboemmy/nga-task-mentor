/**
 * QR verification settings (size, position, heading, link) and the required
 * block guard. The verification block is required on every card (V8/V9): it
 * cannot be hidden from the toolbar, and when it is missing the guard offers
 * the engine's add_verification fix.
 */
import { useEffect, useState } from "react";
import { QR_SIZES, hasUnsafeText } from "../../../../vendor/report-card-engine";
import type { Block } from "../../../../vendor/report-card-engine";
import { QrCode } from "../../../../components/ReportCard/blocks";
import { useStudio } from "../../store/hooks";
import { useStudioActions } from "../../shell/actionsContext";
import InfoTip from "../../ui/InfoTip";
import { Seg, Toggle } from "../../ui/controls";
import { BRAND_STRINGS as B } from "../strings";
import { useQrBlock, useSampleVerify } from "./qrHooks";

const Q = B.qr;
const HEADING_MAX = 60;

/** Missing or hidden QR block: a blocker callout with the one-click fix. */
export function QrRequiredGuard() {
  const actions = useStudioActions();
  const b = useQrBlock();
  const readOnly = useStudio((s) => s.readOnly);
  if (b && !b.hidden) return null;
  return (
    <div className="rcb-callout bad" role="alert">
      <b>
        {Q.missing} <InfoTip term="qr_verification" />
      </b>
      <span>{Q.missingText}</span>
      {readOnly ? null : (
        <div>
          <button
            type="button"
            className="rcs-btn sm pri"
            onClick={() => {
              if (b) actions.edit(Q.added, (d) => {
                const x = d.draft.layout.blocks.find((z) => z.id === b.id);
                if (x) delete x.hidden;
              });
              else actions.applyFix({ id: "add_verification", label: Q.added });
            }}
          >
            {b ? Q.show : Q.add}
          </button>
        </div>
      )}
    </div>
  );
}

export function QrSettings({ showSample = true }: { showSample?: boolean }) {
  const actions = useStudioActions();
  const b = useQrBlock();
  const readOnly = useStudio((s) => s.readOnly);
  const sample = useSampleVerify();
  const [heading, setHeading] = useState(b?.text ?? Q.headingDefault);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setHeading(b?.text ?? Q.headingDefault);
    setErr(null);
  }, [b?.text]);

  if (!b) return <QrRequiredGuard />;
  const id = b.id;
  const set = (label: string, fn: (x: Block) => void) =>
    actions.edit(label, (d) => {
      const x = d.draft.layout.blocks.find((z) => z.id === id);
      if (x) fn(x);
    });

  const commitHeading = () => {
    const v = heading.trim();
    if (v.length > HEADING_MAX) return setErr(Q.headingTooLong);
    if (hasUnsafeText(v)) return setErr(B.page.unsafe);
    setErr(null);
    const next = v || Q.headingDefault;
    if (next !== (b.text ?? Q.headingDefault)) set(Q.headingChanged, (x) => (x.text = next));
    else setHeading(next);
  };

  const size = b.size || "md";
  return (
    <div className="grid gap-3">
      <QrRequiredGuard />
      <div className="rcb-callout">
        <b>
          {Q.required} <InfoTip term="qr_verification" />
        </b>
        <span>{Q.requiredText}</span>
      </div>
      <div className="rcs-row">
        <span className="grow text-[13px]">{Q.size}</span>
        <Seg small label={Q.size} value={size} onChange={(v) => !readOnly && set(Q.sizeChanged, (x) => (x.size = v))} options={(["sm", "md", "lg"] as const).map((k) => ({ value: k, label: Q.sizes[k], title: `${QR_SIZES[k]} px` }))} />
      </div>
      <div className="rcs-row">
        <span className="grow text-[13px]">{Q.position}</span>
        <Seg small label={Q.position} value={b.align || "left"} onChange={(v) => !readOnly && set(Q.positionChanged, (x) => (x.align = v))} options={(["left", "center", "right"] as const).map((k) => ({ value: k, label: Q.positions[k] }))} />
      </div>
      <div className="grid gap-1">
        <label className="text-[13px]" htmlFor={`rcb-qrt-${id}`}>
          {Q.heading}
        </label>
        <input
          id={`rcb-qrt-${id}`}
          type="text"
          value={heading}
          maxLength={HEADING_MAX + 10}
          disabled={readOnly}
          aria-invalid={!!err}
          aria-describedby={err ? `rcb-qrt-${id}-err` : undefined}
          onChange={(e) => setHeading(e.target.value)}
          onBlur={commitHeading}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitHeading();
            if (e.key === "Escape") setHeading(b.text ?? Q.headingDefault);
          }}
        />
        {err ? (
          <p className="rcb-err" id={`rcb-qrt-${id}-err`} role="alert">
            {err}
          </p>
        ) : null}
      </div>
      <Toggle id={`rcb-qrl-${id}`} label={Q.showLink} checked={b.show_link !== false} onChange={(on) => !readOnly && set(on ? Q.linkOn : Q.linkOff, (x) => (x.show_link = on))} />
      {showSample ? (
        <div className="grid gap-1.5">
          <h3 className="flex items-center gap-1 text-[13px] font-semibold">
            {Q.sample} <InfoTip term="version" />
          </h3>
          <div className="rcb-qr">
            <span className="code">
              <QrCode text={sample.url} px={QR_SIZES[size]} />
            </span>
            <div className="rcs-explain">
              {sample.code}
              <br />
              {sample.url}
            </div>
          </div>
          <p className="rcs-hint">
            {Q.sampleNote} {Q.phoneToo}
          </p>
        </div>
      ) : null}
    </div>
  );
}
