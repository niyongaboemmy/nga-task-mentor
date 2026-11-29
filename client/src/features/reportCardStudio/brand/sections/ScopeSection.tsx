/**
 * Where brand changes go (whole school or this card), "follow the school
 * brand again", and the ready-made looks (engine THEME_PRESETS).
 */
import { THEME_PRESETS, STYLE_RESET, bandFallback } from "../../../../vendor/report-card-engine";
import type { Theme } from "../../../../vendor/report-card-engine";
import { useStudio } from "../../store/hooks";
import { useStudioActions } from "../../shell/actionsContext";
import InfoTip from "../../ui/InfoTip";
import { Seg } from "../../ui/controls";
import { notify } from "../../ui/notify";
import { BRAND_STRINGS as B } from "../strings";
import type { BrandApi } from "../useBrand";

const S = B.scope;

/** A preset is "in use" when every value it sets matches the effective theme. */
function presetInUse(preset: Partial<Theme>, t: Theme): boolean {
  const all = { ...STYLE_RESET, ...preset } as Record<string, unknown>;
  return Object.entries(all).every(([k, v]) => {
    const cur = (t as unknown as Record<string, unknown>)[k];
    return typeof v === "string" && typeof cur === "string" ? v.toLowerCase() === cur.toLowerCase() : v === cur;
  });
}

export default function ScopeSection({ brand }: { brand: BrandApi }) {
  const actions = useStudioActions();
  const name = useStudio((s) => s.doc?.name || s.template?.name || "");
  const scope = brand.scope;

  const setScope = (v: "school" | "card") => {
    if (v === scope) return;
    actions.setScope(v);
    notify.info(v === "card" ? B.commands.scopeCard : B.commands.scopeSchool, { id: "rcb-scope" });
  };

  return (
    <div className="rcs-grp">
      <h3>
        <span className="inline-flex items-center gap-1">
          {B.panelTitle} <InfoTip term="brand_scope" />
        </span>
      </h3>
      <Seg
        small
        label={S.label}
        value={scope}
        onChange={setScope}
        options={[
          { value: "school", label: S.school },
          { value: "card", label: S.card },
        ]}
      />
      <p className="rcs-hint" aria-live="polite">
        {scope === "school" ? S.schoolHint : S.cardHint(name, brand.overrides)}
      </p>
      {scope === "card" && brand.overrides > 0 && !brand.readOnly ? (
        <div>
          <button
            type="button"
            className="rcs-btn sm"
            onClick={() =>
              actions.edit(S.followed, (d) => {
                delete d.draft.layout.theme;
              })
            }
          >
            {S.follow}
          </button>
        </div>
      ) : null}
      <h3 className="mt-1">{B.presets.title}</h3>
      <div className="rcb-presets">
        {THEME_PRESETS.map((p) => {
          const on = presetInUse(p.theme, brand.theme);
          const accent = p.theme.accent || "#16324F";
          return (
            <button
              key={p.name}
              type="button"
              className="rcb-preset"
              aria-pressed={on}
              disabled={brand.readOnly}
              title={on ? B.presets.current : p.name}
              onClick={() => !on && actions.editTheme(B.presets.applied(p.name), (t) => Object.assign(t, STYLE_RESET, p.theme))}
            >
              <span className="dots" aria-hidden="true">
                <i style={{ background: accent }} />
                <i style={{ background: p.theme.head_band || bandFallback("head_band", { accent }) }} />
                <i style={{ background: p.theme.rule || "#1F2937" }} />
              </span>
              <span className="n">{p.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
