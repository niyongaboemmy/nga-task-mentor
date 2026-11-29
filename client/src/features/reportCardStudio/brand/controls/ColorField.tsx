/**
 * A brand colour: native picker + hex box, ↺ reset, origin badge and the
 * contrast guard (V12): the ratio against what the colour sits on, with a
 * one-click fix when it is too low to print well.
 */
import { useEffect, useId, useState } from "react";
import { HEX, bandFallback } from "../../../../vendor/report-card-engine";
import type { Theme } from "../../../../vendor/report-card-engine";
import { BANDS, guardFor, type ColourKey } from "./contrast";
import { BRAND_STRINGS as B } from "../strings";
import type { BrandApi } from "../useBrand";
import { OriginBadge, ResetButton } from "./fields";

export default function ColorField({ brand, field }: { brand: BrandApi; field: ColourKey }) {
  const id = useId();
  const [name, help] = B.colours[field];
  const t = brand.theme;
  const raw = (t[field] as string) || "";
  const auto = BANDS.has(field) && !raw;
  const shown = raw || (BANDS.has(field) ? bandFallback(field as "head_band" | "group_band" | "stripe", t) : "#000000");
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(shown);
    setBad(false);
  }, [shown]);

  const guard = guardFor(field, t);
  const low = guard && guard.ratio < guard.need;

  const commitText = () => {
    const v = text.trim();
    if (v.toLowerCase() === shown.toLowerCase()) return setBad(false);
    if (!HEX.test(v)) return setBad(true);
    setBad(false);
    brand.set(B.colourChanged(name), { [field]: v.toUpperCase() } as Partial<Theme>);
  };

  return (
    <div className="rcb-crow">
      <label htmlFor={id}>
        <span className="inline-flex items-center gap-1.5">
          {name} <OriginBadge brand={brand} field={field} />
          {auto ? (
            <span className="rcb-origin" title={B.automaticTitle}>
              {B.automatic}
            </span>
          ) : null}
        </span>
        <small>{help}</small>
      </label>
      <input
        id={id}
        type="color"
        className="rcb-swatch"
        value={shown.toLowerCase()}
        disabled={brand.readOnly}
        onChange={(e) => brand.live(B.colourChanged(name), { [field]: e.target.value.toUpperCase() } as Partial<Theme>, `c:${field}`)}
      />
      <input
        type="text"
        className="rcb-hex"
        aria-label={B.hexLabel(name)}
        aria-invalid={bad}
        aria-describedby={bad ? `${id}-err` : undefined}
        value={text}
        maxLength={7}
        spellCheck={false}
        disabled={brand.readOnly}
        onChange={(e) => setText(e.target.value)}
        onBlur={commitText}
        onKeyDown={(e) => {
          if (e.key === "Enter") commitText();
          if (e.key === "Escape") {
            setText(shown);
            setBad(false);
          }
        }}
      />
      <ResetButton brand={brand} keys={[field]} name={name} />
      {bad ? (
        <p className="rcb-err" id={`${id}-err`} role="alert">
          {B.hexInvalid}
        </p>
      ) : null}
      {guard ? (
        <div className={`rcb-guard ${low ? guard.level : "ok"}`} aria-live="polite">
          <span className="ratio">{B.contrast.ratio(guard.ratio)}</span>
          <span>{low ? B.contrast.low(guard.need) : B.contrast.ok}</span>
          {low && !brand.readOnly ? (
            <button type="button" className="rcs-btn sm" onClick={() => brand.set(B.contrast.fixed(name), guard.fix)}>
              {guard.fixLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
