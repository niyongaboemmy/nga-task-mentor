/**
 * Colours, type, page and table, and lines: the brand kit folds that edit
 * plain theme values. Every control resets per field and shows its origin
 * while editing this card only.
 */
import { useEffect, useState } from "react";
import { hasUnsafeText } from "../../../../vendor/report-card-engine";
import { Seg, Toggle } from "../../ui/controls";
import InfoTip from "../../ui/InfoTip";
import { BRAND_STRINGS as B } from "../strings";
import type { BrandApi } from "../useBrand";
import { useBrandUi } from "../brandUi";
import ColorField from "../controls/ColorField";
import type { ColourKey } from "../controls/contrast";
import { FontSelect, OriginBadge, RangeField, ResetButton } from "../controls/fields";
import { LineControls } from "../lines/LineControls";
import { LINE_KEYS } from "../lines/lineDefs";

const COLOURS: ColourKey[] = ["accent", "ink", "rule", "head_band", "group_band", "stripe"];

export function ColoursSection({ brand }: { brand: BrandApi }) {
  return (
    <>
      {COLOURS.map((k) => (
        <ColorField key={k} brand={brand} field={k} />
      ))}
    </>
  );
}

export function TypeSection({ brand }: { brand: BrandApi }) {
  const T = B.type;
  const t = brand.theme;
  return (
    <>
      <FontSelect brand={brand} field="body_font" label={T.body} />
      <FontSelect brand={brand} field="heading_font" label={T.heading} allowSame />
      <RangeField brand={brand} field="base_size" label={T.baseSize} min={8} max={13} step={0.5} changed={T.sizeChanged(T.baseSize)} />
      <RangeField brand={brand} field="title_size" label={T.titleSize} min={10} max={26} step={1} changed={T.sizeChanged(T.titleSize)} />
      <div className="rcs-row">
        <span className="grow text-[13px]">
          {T.titleAlign} <OriginBadge brand={brand} field="title_align" />
        </span>
        <Seg small label={T.titleAlign} value={t.title_align} onChange={(v) => !brand.readOnly && brand.set(T.alignChanged, { title_align: v })} options={(["left", "center", "right"] as const).map((v) => ({ value: v, label: T.align[v] }))} />
        <ResetButton brand={brand} keys={["title_align"]} name={T.titleAlign} />
      </div>
      <div className="rcs-row">
        <span className="grow text-[13px]">
          {T.titleCase} <OriginBadge brand={brand} field="title_case" />
        </span>
        <Seg small label={T.titleCase} value={t.title_case} onChange={(v) => !brand.readOnly && brand.set(T.caseChanged, { title_case: v })} options={(["none", "uppercase", "capitalize"] as const).map((v) => ({ value: v, label: T.cases[v] }))} />
        <ResetButton brand={brand} keys={["title_case"]} name={T.titleCase} />
      </div>
    </>
  );
}

const WATERMARK_MAX = 24;

function WatermarkField({ brand }: { brand: BrandApi }) {
  const P = B.page;
  const value = brand.theme.watermark;
  const [text, setText] = useState(value);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setText(value);
    setErr(null);
  }, [value]);
  const commit = () => {
    const v = text.trim();
    if (v.length > WATERMARK_MAX) return setErr(P.watermarkTooLong);
    if (hasUnsafeText(v)) return setErr(P.unsafe);
    setErr(null);
    if (v !== value) brand.set(P.watermarkChanged, { watermark: v });
  };
  return (
    <div className="grid gap-1">
      <div className="rcs-row">
        <label className="grow text-[13px]" htmlFor="rcb-wm">
          <span className="inline-flex items-center gap-1">
            {P.watermark} <InfoTip term="provisional" /> <OriginBadge brand={brand} field="watermark" />
          </span>
        </label>
        <ResetButton brand={brand} keys={["watermark"]} name={P.watermark} />
      </div>
      <input
        id="rcb-wm"
        type="text"
        value={text}
        placeholder={P.watermarkPlaceholder}
        maxLength={WATERMARK_MAX + 8}
        disabled={brand.readOnly}
        aria-invalid={!!err}
        aria-describedby="rcb-wm-hint"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setText(value);
        }}
      />
      {err ? (
        <p className="rcb-err" role="alert">
          {err}
        </p>
      ) : null}
      <p className="rcs-hint" id="rcb-wm-hint">
        {P.watermarkHint}
      </p>
    </div>
  );
}

export function PageSection({ brand }: { brand: BrandApi }) {
  const P = B.page;
  const t = brand.theme;
  return (
    <>
      <RangeField brand={brand} field="margin" label={P.margin} min={10} max={50} step={2} changed={P.marginChanged} />
      <RangeField brand={brand} field="block_gap" label={P.gap} min={4} max={28} step={1} changed={P.gapChanged} />
      <div className="rcs-row">
        <span className="grow text-[13px]">
          {P.borders} <OriginBadge brand={brand} field="borders" />
        </span>
        <Seg small label={P.borders} value={t.borders} onChange={(v) => !brand.readOnly && brand.set(P.bordersChanged, { borders: v })} options={(["full", "h", "none"] as const).map((v) => ({ value: v, label: P.patterns[v] }))} />
        <ResetButton brand={brand} keys={["borders"]} name={P.borders} />
      </div>
      <Toggle id="rcb-striped" label={P.striped} checked={t.striped} onChange={(on) => !brand.readOnly && brand.set(on ? P.stripedOn : P.stripedOff, { striped: on })} />
      <WatermarkField brand={brand} />
      <RangeField brand={brand} field="watermark_opacity" label={P.watermarkStrength} min={0} max={20} step={1} unit="%" changed={P.strengthChanged} />
    </>
  );
}

export function LinesSection({ brand }: { brand: BrandApi }) {
  const focus = useBrandUi((s) => s.focusLine);
  return (
    <>
      <p className="rcs-hint">{B.lines.hint}</p>
      {LINE_KEYS.map((k) => (
        <div key={k} className={`rcb-lnctl${focus?.key === k ? " focus" : ""}`}>
          <b>{B.lines.names[k]}</b>
          <LineControls lineKey={k} brand={brand} compact />
        </div>
      ))}
    </>
  );
}
