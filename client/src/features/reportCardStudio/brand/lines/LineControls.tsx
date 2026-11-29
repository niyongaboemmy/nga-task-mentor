/**
 * Controls for one line of the card (title rule, header rule, table lines,
 * box borders): thickness (0 hides it; the card then shows a dashed guide
 * while editing), style, colour, plus pattern / stripes for the table and
 * rounded corners for boxes. Used by the rail's Lines fold and by the
 * properties panel when a line is clicked on the card.
 */
import { useId } from "react";
import { themeDefault } from "../../../../vendor/report-card-engine";
import type { Theme } from "../../../../vendor/report-card-engine";
import { useStudio } from "../../store/hooks";
import { Seg, Toggle } from "../../ui/controls";
import { BRAND_STRINGS as B } from "../strings";
import { useBrand, type BrandApi } from "../useBrand";
import { OriginBadge, RangeField, ResetButton } from "../controls/fields";
import { LINE_DEFS, lineWidth, type LineKey } from "./lineDefs";

export function LineControls({ lineKey, brand: given, compact }: { lineKey: LineKey; brand?: BrandApi; compact?: boolean }) {
  const own = useBrand();
  const brand = given ?? own;
  const header = useStudio((s) => s.doc?.draft.layout.blocks.find((b) => b.type === "header"));
  const schoolWidth = useStudio((s) => s.doc?.brand[LINE_DEFS[lineKey].w]);
  const id = useId();
  const L = LINE_DEFS[lineKey];
  const th = brand.theme;
  const w = lineWidth(lineKey, th, header);
  const isAuto = lineKey === "header_rule" && Number(th.header_rule_w) === -1;
  const color = String(th[L.color] || th.rule);
  const name = B.lines.names[lineKey];
  const ro = brand.readOnly;
  // Removing the override is enough unless the layer below also hides the line.
  const showAgain = () => {
    const below = brand.scope === "card" ? brand.origin(String(L.w)) === "card" && schoolWidth === 0 : false;
    if (brand.isSet(String(L.w)) && !below) brand.reset(name, [L.w]);
    else brand.set(B.lines.shownDone, { [L.w]: themeDefault(L.w) } as Partial<Theme>);
  };

  return (
    <div className="grid gap-2.5">
      <RangeField
        brand={brand}
        field={L.w}
        label={`${B.lines.thickness}${w === 0 ? ` · ${B.lines.hidden}` : isAuto ? ` · ${B.lines.auto}` : ""}`}
        min={0}
        max={L.max}
        step={L.step}
        value={w}
        changed={B.lines.changed}
      />
      <div className="rcs-row">
        <span className="grow text-[13px]">
          {B.lines.style} <OriginBadge brand={brand} field={L.style} />
        </span>
        <Seg
          small
          label={`${name}: ${B.lines.style}`}
          value={String(th[L.style])}
          onChange={(v) => !ro && brand.set(B.lines.styleChanged(B.lines.styles[v] || v), { [L.style]: v } as Partial<Theme>)}
          options={L.styles.map((s) => ({ value: s, label: B.lines.styles[s] || s }))}
        />
      </div>
      <div className="rcb-crow">
        <label htmlFor={`${id}-c`}>
          {B.lines.colour}
          {L.color === "rule" ? <small>{B.lines.sharedColour}</small> : null}
        </label>
        <input
          id={`${id}-c`}
          type="color"
          className="rcb-swatch"
          value={color.toLowerCase()}
          disabled={ro}
          onChange={(e) => brand.live(B.lines.colourChanged, { [L.color]: e.target.value.toUpperCase() } as Partial<Theme>, `lc:${String(L.color)}`)}
        />
        <span />
        <ResetButton brand={brand} keys={[L.color]} name={`${name}: ${B.lines.colour}`} />
      </div>
      {lineKey === "table" ? (
        <>
          <div className="rcs-row">
            <span className="grow text-[13px]">{B.lines.pattern}</span>
            <Seg
              small
              label={B.lines.pattern}
              value={th.borders}
              onChange={(v) => !ro && brand.set(B.page.bordersChanged, { borders: v })}
              options={(["full", "h", "none"] as const).map((v) => ({ value: v, label: B.page.patterns[v] }))}
            />
          </div>
          <Toggle id={`${id}-st`} label={B.page.striped} checked={th.striped} onChange={(on) => !ro && brand.set(on ? B.page.stripedOn : B.page.stripedOff, { striped: on })} />
        </>
      ) : null}
      {lineKey === "box" ? <RangeField brand={brand} field="box_radius" label={B.lines.rounded} min={0} max={16} step={1} changed={B.lines.roundedChanged} /> : null}
      {ro ? null : (
        <div className="rcs-row">
          {w ? (
            <button type="button" className="rcs-btn sm" onClick={() => brand.set(B.lines.hiddenDone, { [L.w]: 0 } as Partial<Theme>)}>
              {B.lines.hide}
            </button>
          ) : (
            <button type="button" className="rcs-btn sm" onClick={showAgain}>
              {B.lines.show}
            </button>
          )}
          {brand.isSet(String(L.w)) || brand.isSet(String(L.style)) ? (
            <button type="button" className="rcs-btn sm ghost" onClick={() => brand.reset(name, [L.w, L.style])}>
              {B.lines.toDefault}
            </button>
          ) : null}
        </div>
      )}
      {compact ? null : <p className="rcs-hint">{B.lines.appliesTo(brand.scope)}</p>}
    </div>
  );
}
