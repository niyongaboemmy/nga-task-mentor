/* eslint-disable react-refresh/only-export-components -- steps are registered, not exported */
/**
 * Built-in guide steps (Start, Marks, Design, Publish). They are working
 * defaults; the guided-steps feature replaces any of them by registering a
 * step with the same id (registerStep).
 */
import { BLOCKS, PRESETS, PRESET_KEYS, THEME_PRESETS, STYLE_RESET, balanceWeights, presetDefinition, toggleIn } from "../../../vendor/report-card-engine";
import type { AnnualOp, PresetKey } from "../../../vendor/report-card-engine";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "./actionsContext";
import { useLiveResult } from "./resultContext";
import { registerStep } from "./stepRegistry";
import { hideBlock, isRequiredBlock } from "./blockActions";
import InfoTip from "../ui/InfoTip";
import { notify } from "../ui/notify";
import { Btn, Pill, Seg, Toggle } from "../ui/controls";
import { STEP_STRINGS as S } from "./stepStrings";

function StartStep() {
  const actions = useStudioActions();
  const key = useStudio((s) => s.doc?.draft.key);
  return (
    <>
      <div className="rcs-grp">
        <h3>{S.start.pick}</h3>
        <div className="rcs-tiles">
          {PRESET_KEYS.map((k: PresetKey) => (
            <button
              key={k}
              type="button"
              className="rcs-tile"
              aria-pressed={key === k}
              onClick={() =>
                actions.edit(S.start.started(PRESETS[k].name || k), (d) => {
                  d.draft = presetDefinition(k);
                })
              }
            >
              <b>{S.start.names[k]}</b>
              <span>{S.start.hints[k]}</span>
            </button>
          ))}
        </div>
        <p className="rcs-hint">{S.start.note}</p>
      </div>
    </>
  );
}

function MarksStep() {
  const actions = useStudioActions();
  const draft = useStudio((s) => s.doc?.draft);
  const { issues } = useLiveResult();
  if (!draft) return null;
  const c = draft.calculation;
  const weighted = c.term_total.op === "weighted_mean";
  const sumIssue = issues.find((i) => i.code === "V1_WEIGHTS_SUM");
  const total = draft.structure.components.reduce((a, k) => a + Number(k.weight || 0), 0);
  return (
    <>
      <div className="rcs-grp">
        <h3>
          <span className="inline-flex items-center gap-1">
            {S.marks.term} <InfoTip term={weighted ? "weighted_parts" : "module_weight"} />
          </span>
          {weighted ? <Pill tone={total === 100 ? "ok" : "bad"}>{S.marks.total(total)}</Pill> : null}
        </h3>
        {weighted ? (
          draft.structure.components.map((k, i) => (
            <div className="rcs-slider" key={k.code}>
              <label htmlFor={`rcs-w-${k.code}`}>
                <span>
                  {k.code} · {k.label}
                </span>
              </label>
              <input
                id={`rcs-w-${k.code}`}
                type="range"
                min={0}
                max={100}
                step={1}
                value={k.weight}
                onChange={(e) => actions.edit(S.marks.weightsChanged, (d) => balanceWeights(d.draft, i, Number(e.target.value)), { key: "weights", quiet: true })}
                onPointerUp={() => notify.undo(S.marks.weightsChanged, actions.undo)}
                onKeyUp={(e) => e.key.startsWith("Arrow") && notify.undo(S.marks.weightsChanged, actions.undo)}
              />
              <output htmlFor={`rcs-w-${k.code}`}>{k.weight}%</output>
            </div>
          ))
        ) : (
          <p className="rcs-hint">{S.marks.moduleWeightNote}</p>
        )}
        {sumIssue ? (
          <div className="rcs-item" role="alert">
            <span className="st bad">!</span>
            <div>
              <b>{sumIssue.message}</b>
            </div>
            {sumIssue.fix ? (
              <Btn size="sm" onClick={() => actions.applyFix(sumIssue.fix!)}>
                {sumIssue.fix.label}
              </Btn>
            ) : (
              <span />
            )}
          </div>
        ) : null}
      </div>
      <div className="rcs-grp">
        <h3>
          <span className="inline-flex items-center gap-1">
            {S.marks.year} <InfoTip term={c.annual.op} />
          </span>
        </h3>
        <Seg<AnnualOp>
          small
          label={S.marks.year}
          value={c.annual.op}
          onChange={(v) => actions.edit(S.marks.yearChanged, (d) => (d.draft.calculation.annual.op = v))}
          options={[
            { value: "sum_of_terms", label: S.marks.sum },
            { value: "mean_of_terms", label: S.marks.mean },
            { value: "weighted_terms", label: S.marks.weighted },
          ]}
        />
      </div>
      <div className="rcs-grp">
        <h3>{S.marks.show}</h3>
        <Toggle
          id="rcs-rank"
          label={
            <span className="inline-flex items-center gap-1">
              {S.marks.position} <InfoTip term="position" />
            </span>
          }
          checked={draft.layout.table.summary.includes("position")}
          onChange={(on) =>
            actions.edit(on ? S.marks.positionOn : S.marks.positionOff, (d) => {
              toggleIn(d.draft.layout.table.summary, "position", on);
              d.draft.calculation.rank.enabled = on;
            })
          }
        />
        <Toggle
          id="rcs-classavg"
          label={
            <span className="inline-flex items-center gap-1">
              {S.marks.classAverage} <InfoTip term="class_average" />
            </span>
          }
          checked={draft.layout.table.period.includes("class_avg")}
          onChange={(on) =>
            actions.edit(on ? S.marks.classAvgOn : S.marks.classAvgOff, (d) => {
              const t = d.draft.layout.table;
              toggleIn(t.period, "class_avg", on);
              toggleIn(t.annual, "class_avg", on);
              if (t.period_annual) toggleIn(t.period_annual, "class_avg", on);
            })
          }
        />
      </div>
    </>
  );
}

function DesignStep() {
  const actions = useStudioActions();
  const draft = useStudio((s) => s.doc?.draft);
  const doc = useStudio((s) => s.doc);
  const scope = useStudio((s) => s.scope);
  const selection = useStudio((s) => s.selection);
  if (!draft) return null;
  const page = draft.layout.page;
  return (
    <>
      <div className="rcs-grp">
        <h3>{S.design.style}</h3>
        <div className="rcs-tiles">
          {(["classic", "modern", "compact"] as const).map((k) => (
            <button
              key={k}
              type="button"
              className="rcs-tile"
              aria-pressed={(page.style || "classic") === k}
              onClick={() =>
                actions.edit(S.design.styleSet(S.design.styles[k][0]), (d) => {
                  d.draft.layout.page.style = k;
                  d.draft.layout.page.font = k === "classic" ? "serif" : "sans";
                })
              }
            >
              <b>{S.design.styles[k][0]}</b>
              <span>{S.design.styles[k][1]}</span>
            </button>
          ))}
        </div>
        <Seg
          small
          label={S.design.orientation}
          value={page.orientation}
          onChange={(v) => actions.edit(S.design.orientationSet, (d) => (d.draft.layout.page.orientation = v))}
          options={[
            { value: "portrait", label: S.design.portrait },
            { value: "landscape", label: S.design.landscape },
          ]}
        />
      </div>
      <div className="rcs-grp">
        <h3>
          <span className="inline-flex items-center gap-1">
            {S.design.look} <InfoTip term="brand_scope" />
          </span>
        </h3>
        <Seg
          small
          label={S.design.look}
          value={scope}
          onChange={(v) => actions.setScope(v)}
          options={[
            { value: "school", label: S.design.scopeSchool },
            { value: "card", label: S.design.scopeCard },
          ]}
        />
        <div className="rcs-tiles">
          {THEME_PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              className="rcs-tile"
              onClick={() =>
                actions.editTheme(S.design.themeSet(p.name), (t) => {
                  Object.assign(t, STYLE_RESET, p.theme);
                })
              }
            >
              <span className="flex gap-1" aria-hidden="true">
                {[p.theme.accent, p.theme.rule, p.theme.head_band || "#ffffff"].map((c, i) => (
                  <i key={i} className="block h-3.5 w-3.5 rounded-full border border-[var(--line)]" style={{ background: c }} />
                ))}
              </span>
              <b>{p.name}</b>
            </button>
          ))}
        </div>
      </div>
      <div className="rcs-grp">
        <h3>{S.design.blocks}</h3>
        <ul className="rcs-blist">
          {draft.layout.blocks.map((b) => (
            <li key={b.id} className={`${b.hidden ? "off" : ""}${selection?.type === "block" && selection.id === b.id ? " on" : ""}`}>
              <button type="button" className="bn" onClick={() => actions.select({ type: "block", id: b.id })}>
                {BLOCKS[b.type] || b.type}
              </button>
              {isRequiredBlock(b.type) ? (
                <Pill tone="mute">{S.design.required}</Pill>
              ) : (
                <Btn size="sm" variant="ghost" onClick={() => hideBlock(actions, doc, b.id, !b.hidden)}>
                  {b.hidden ? S.design.show : S.design.hide}
                </Btn>
              )}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function PublishStep() {
  const actions = useStudioActions();
  const { issues, suggestions } = useLiveResult();
  const blockers = issues.filter((i) => i.severity === "blocker");
  const warnings = issues.filter((i) => i.severity === "warning");
  return (
    <>
      <div className="rcs-grp">
        <h3>
          <span className="inline-flex items-center gap-1">
            {S.publish.checklist} <InfoTip term="draft_live" />
          </span>
          <Pill tone={blockers.length ? "bad" : "ok"}>{blockers.length ? S.publish.toFix(blockers.length) : S.publish.ready}</Pill>
        </h3>
        <div className="rcs-list">
          {blockers.length === 0 ? (
            <div className="rcs-item">
              <span className="st ok">✓</span>
              <div>
                <b>{S.publish.noBlockers}</b>
                <small>{S.publish.noBlockersHint}</small>
              </div>
              <span />
            </div>
          ) : null}
          {[...blockers, ...warnings].map((i) => (
            <div className="rcs-item" key={`${i.code}:${i.path}`}>
              <span className={`st ${i.severity === "blocker" ? "bad" : "warn"}`}>{i.severity === "blocker" ? "!" : "•"}</span>
              <div>
                <b>{i.message}</b>
                <small>{i.code}</small>
              </div>
              {i.fix ? (
                <Btn size="sm" onClick={() => actions.applyFix(i.fix!)}>
                  {i.fix.label}
                </Btn>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
      </div>
      {suggestions.length ? (
        <p className="rcs-hint">
          {S.publish.suggestions(suggestions.length)}{" "}
          <button type="button" className="rcs-btn ghost sm" onClick={actions.openProperties}>
            {S.publish.seeSuggestions}
          </button>
        </p>
      ) : null}
      <div className="rcs-grp">
        <h3>
          <span className="inline-flex items-center gap-1">
            {S.publish.qr} <InfoTip term="qr_verification" />
          </span>
        </h3>
        <p className="rcs-hint">{S.publish.qrHint}</p>
      </div>
    </>
  );
}

let registered = false;
export function registerDefaultSteps(): void {
  if (registered) return;
  registered = true;
  registerStep({ id: "start", order: 10, label: S.start.label, title: S.start.title, text: S.start.text, Body: StartStep });
  registerStep({ id: "marks", order: 20, label: S.marks.label, title: S.marks.title, text: S.marks.text, Body: MarksStep, device: "print" });
  registerStep({ id: "design", order: 30, label: S.design.label, title: S.design.title, text: S.design.text, Body: DesignStep, device: "print" });
  registerStep({ id: "publish", order: 40, label: S.publish.label, title: S.publish.title, text: S.publish.text, Body: PublishStep, glossary: "version" });
}
