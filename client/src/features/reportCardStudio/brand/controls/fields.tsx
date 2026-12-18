/**
 * Brand kit field controls: reset (↺) per field, origin badge, range slider
 * with live preview, and font picker. All write through useBrand().
 */
import { useId } from "react";
import { RotateCcw } from "lucide-react";
import { FONT_LABELS } from "../../../../vendor/report-card-engine";
import type { Theme } from "../../../../vendor/report-card-engine";
import { BRAND_STRINGS as B } from "../strings";
import type { BrandApi } from "../useBrand";
import type { Origin } from "../scope";

/** ↺: shown only when the field is set in the current scope; keeps the column width otherwise. */
export function ResetButton({ brand, keys, name }: { brand: BrandApi; keys: Array<keyof Theme | string>; name: string }) {
  if (brand.readOnly || !keys.some((k) => brand.isSet(String(k)))) return <span aria-hidden="true" className="inline-block w-7" />;
  const label = brand.scope === "card" ? B.reset.toSchool : B.reset.toDefault;
  return (
    <button type="button" className="rcb-reset" title={`${label}: ${name}`} aria-label={`${label}: ${name}`} onClick={() => brand.reset(name, keys)}>
      <RotateCcw size={13} aria-hidden="true" />
    </button>
  );
}

/** Where the value comes from; only shown while editing this card, where it matters. */
export function OriginBadge({ brand, field }: { brand: BrandApi; field: string }) {
  if (brand.scope !== "card") return null;
  const o: Origin = brand.origin(field);
  return (
    <span className={`rcb-origin ${o}`} title={B.scope.originTitle[o]}>
      {B.scope.origin[o]}
    </span>
  );
}

export function RangeField({
  brand,
  field,
  label,
  min,
  max,
  step,
  unit = "px",
  changed,
  value,
  patch,
  resetKeys,
}: {
  brand: BrandApi;
  field: keyof Theme;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  changed: string;
  /** Shown value when it differs from theme[field] (e.g. an automatic width). */
  value?: number;
  /** What a value writes, when it is more than the field itself. */
  patch?: (v: number) => Partial<Theme>;
  /** Fields the reset clears (default: the field). */
  resetKeys?: Array<keyof Theme>;
}) {
  const id = useId();
  const v = value ?? Number(brand.theme[field]);
  return (
    <div className="rcs-slider">
      <label htmlFor={id}>
        <span className="inline-flex items-center gap-1.5">
          {label} <OriginBadge brand={brand} field={field} />
        </span>
        <ResetButton brand={brand} keys={resetKeys ?? [field]} name={label} />
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        disabled={brand.readOnly}
        aria-valuetext={`${v}${unit}`}
        onChange={(e) => brand.live(changed, patch ? patch(Number(e.target.value)) : ({ [field]: Number(e.target.value) } as Partial<Theme>), field)}
      />
      <output htmlFor={id}>
        {v}
        {unit}
      </output>
    </div>
  );
}

export function FontSelect({ brand, field, label, allowSame }: { brand: BrandApi; field: "body_font" | "heading_font"; label: string; allowSame?: boolean }) {
  const id = useId();
  const v = brand.theme[field] || "";
  return (
    <div className="grid gap-1">
      <div className="rcs-row">
        <label className="grow text-[13px]" htmlFor={id}>
          {label} <OriginBadge brand={brand} field={field} />
        </label>
        <ResetButton brand={brand} keys={[field]} name={label} />
      </div>
      <select id={id} value={v} disabled={brand.readOnly} onChange={(e) => brand.set(B.type.fontChanged(label), { [field]: e.target.value } as Partial<Theme>)}>
        {allowSame ? <option value="">{B.type.sameAsText}</option> : null}
        {Object.entries(FONT_LABELS).map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}
