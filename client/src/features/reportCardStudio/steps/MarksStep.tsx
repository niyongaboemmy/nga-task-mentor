/**
 * Step 2, Marks: term method with self-balancing sliders and the parts,
 * year method tiles with a worked example from the preview class, grade
 * scales with pass marks or lines, the overall average (groups that count,
 * ranking, class average) and the decision options. Every control shows
 * the engine's validation inline and commits only valid values.
 */
import { useMemo, useState } from "react";
import { X } from "lucide-react";
import {
  BANDS,
  COMPONENT_CODE,
  KNOWN_CATEGORIES,
  MAX_LABEL,
  MAX_OPTION,
  balanceToHundred,
  balanceWeights,
  clone,
  compute,
  fmt,
  hasUnsafeText,
  setBlockShown,
  toggleIn,
} from "../../../vendor/report-card-engine";
import type { AnnualOp, DecisionMode, OkTermCell, TemplateDefinition, ValidationIssue } from "../../../vendor/report-card-engine";
import InfoTip from "../ui/InfoTip";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { useLiveResult } from "../shell/resultContext";
import { Btn, Pill, Seg, Toggle } from "../ui/controls";
import { notify } from "../ui/notify";
import { useSessionHost } from "../canvas/useSessionHost";
import Phase6Styles from "./Phase6Styles";
import { GroupTitle, IssueText, NumberField, TextField, issuesAt } from "./fields";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.marks;
const DEFAULT_DECISION = ["Promoted", "Repeat"];
const MAX_DECISION_OPTIONS = 5;

function useDraft(): TemplateDefinition | null {
  return useStudio((s) => s.doc?.draft ?? null);
}

/** A fix button for an issue that carries one. */
function FixRow({ issue }: { issue: ValidationIssue }) {
  const actions = useStudioActions();
  return (
    <div className="rcs-item" role="alert">
      <span className={`st ${issue.severity === "blocker" ? "bad" : "warn"}`}>!</span>
      <div>
        <b>{issue.message}</b>
      </div>
      {issue.fix ? (
        <Btn size="sm" onClick={() => actions.applyFix(issue.fix!)}>
          {issue.fix.label}
        </Btn>
      ) : (
        <span />
      )}
    </div>
  );
}

function WeightSliders({ draft, readOnly }: { draft: TemplateDefinition; readOnly: boolean }) {
  const actions = useStudioActions();
  const showUndo = () => notify.undo(S.weightsChanged, actions.undo);
  return (
    <>
      {draft.structure.components.map((k, i) => (
        <div className="rcs-slider" key={k.code}>
          <label htmlFor={`rcs6-w-${k.code}`}>
            <span>
              {k.label} <span className="rcs-hint">{k.code}</span>
            </span>
          </label>
          <input
            id={`rcs6-w-${k.code}`}
            type="range"
            min={0}
            max={100}
            step={5}
            value={k.weight}
            disabled={readOnly}
            aria-label={S.weightOf(k.label, k.code)}
            aria-valuetext={`${k.weight}%`}
            onChange={(e) => actions.edit(S.weightsChanged, (d) => balanceWeights(d.draft, i, Number(e.target.value)), { key: "weights", quiet: true })}
            onPointerUp={showUndo}
            onKeyUp={(e) => (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End" || e.key.startsWith("Page")) && showUndo()}
          />
          <output htmlFor={`rcs6-w-${k.code}`}>{k.weight}%</output>
        </div>
      ))}
      <p className="rcs-hint">{S.balanceNote}</p>
    </>
  );
}

function PartsEditor({ draft, issues, readOnly }: { draft: TemplateDefinition; issues: ValidationIssue[]; readOnly: boolean }) {
  const actions = useStudioActions();
  const [code, setCode] = useState("");
  const comps = draft.structure.components;
  const codeUp = code.trim().toUpperCase();
  const codeErr = !codeUp ? null : !COMPONENT_CODE.test(codeUp) ? S.codeInvalid : comps.some((c) => c.code === codeUp) ? S.codeTaken : null;
  const weighted = draft.calculation.term_total.op === "weighted_mean";

  const add = () => {
    if (!codeUp || codeErr) return;
    const known = (KNOWN_CATEGORIES as readonly string[]).includes(codeUp);
    if (
      actions.edit(S.partAdded(codeUp), (d) => {
        d.draft.structure.components.push({ code: codeUp, label: codeUp, weight: weighted ? 0 : 100, reads: known ? [codeUp] : [] });
        const period = d.draft.layout.table.period;
        const lastComp = period.reduce((at, k, j) => (k.startsWith("comp:") ? j : at), -1);
        toggleIn(period, `comp:${codeUp}`, true, lastComp + 1);
      })
    )
      setCode("");
  };

  const remove = (i: number) => {
    if (comps.length <= 1) {
      notify.info(S.lastPart);
      return;
    }
    const c = comps[i];
    actions.select(null);
    actions.edit(S.partRemoved(c.code), (d) => {
      d.draft.structure.components.splice(i, 1);
      const t = d.draft.layout.table;
      toggleIn(t.period, `comp:${c.code}`, false);
      if (t.period_annual) toggleIn(t.period_annual, `comp:${c.code}`, false);
      if (d.draft.calculation.term_total.op === "weighted_mean") balanceToHundred(d.draft);
    });
  };

  return (
    <div className="rcs-grp">
      <GroupTitle term="reads">{S.parts}</GroupTitle>
      <p className="rcs-hint">{S.partsNote}</p>
      {comps.map((c, i) => {
        const own = issuesAt(issues, `structure.components[${i}]`);
        const extra = c.reads.filter((r) => !(KNOWN_CATEGORIES as readonly string[]).includes(r));
        return (
          <div className="rcs6-part" key={c.code}>
            <div className="hd">
              <span className="code">{c.code}</span>
              <div className="min-w-0 flex-1">
                <TextField label={S.partLabel(c.code)} hideLabel value={c.label} max={MAX_LABEL} onCommit={(t) => actions.edit(S.partRenamed, (d) => (d.draft.structure.components[i].label = t))} />
              </div>
              <button type="button" className="rcs-ico" style={{ width: 28, height: 28 }} aria-label={S.removePart(c.code)} title={S.removePart(c.code)} disabled={readOnly || comps.length <= 1} onClick={() => remove(i)}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="rcs6-chips" role="group" aria-label={S.reads(c.code)}>
              {[...KNOWN_CATEGORIES, ...extra].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className="rcs6-chip"
                  aria-pressed={c.reads.includes(cat)}
                  disabled={readOnly}
                  onClick={() =>
                    actions.edit(S.readsChanged, (d) => {
                      const reads = d.draft.structure.components[i].reads;
                      toggleIn(reads, cat, !reads.includes(cat));
                    })
                  }
                >
                  {cat}
                </button>
              ))}
            </div>
            <IssueText issues={own} />
          </div>
        );
      })}
      <div className="grid gap-1">
        <div className="rcs-row">
          <label htmlFor="rcs6-newpart" className="sr-only">
            {S.newCode}
          </label>
          <input
            id="rcs6-newpart"
            type="text"
            className="grow"
            value={code}
            maxLength={8}
            placeholder={S.newCodeHint}
            disabled={readOnly}
            aria-invalid={!!codeErr}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <Btn size="sm" disabled={readOnly || !codeUp || !!codeErr} onClick={add}>
            {S.add}
          </Btn>
        </div>
        {codeErr ? (
          <p className="rcs6-err" role="alert">
            {codeErr}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function TermMethod({ draft, issues, readOnly }: { draft: TemplateDefinition; issues: ValidationIssue[]; readOnly: boolean }) {
  const actions = useStudioActions();
  const scaled = draft.calculation.term_total.op === "sum_scaled";
  const total = draft.structure.components.reduce((a, k) => a + Number(k.weight || 0), 0);
  const sumIssue = issues.find((i) => i.code === "V1_WEIGHTS_SUM");
  const compIssue = issues.find((i) => i.path === "structure.components" && i.code === "V2_COMPONENTS");
  return (
    <div className="rcs-grp">
      <GroupTitle term={scaled ? "module_weight" : "weighted_parts"} aside={scaled ? null : <Pill tone={total === 100 ? "ok" : "bad"}>{S.total(total)}</Pill>}>
        {S.term}
      </GroupTitle>
      {readOnly ? null : <p className="rcs-hint">{S.subjectWeightHint(scaled)}</p>}
      <Seg
        small
        label={S.term}
        value={draft.calculation.term_total.op}
        onChange={(v) =>
          actions.edit(S.methodChanged, (d) => {
            d.draft.calculation.term_total.op = v;
            const cs = d.draft.structure.components;
            if (v === "sum_scaled") cs.forEach((k) => (k.weight = 100));
            else {
              let left = 100;
              cs.forEach((k, i) => {
                k.weight = i === cs.length - 1 ? left : Math.round(100 / cs.length);
                left -= k.weight;
              });
            }
          })
        }
        options={[
          { value: "weighted_mean", label: S.weighted },
          { value: "sum_scaled", label: S.scaled },
        ]}
      />
      {scaled ? (
        <>
          <p className="rcs-hint">{S.scaledNote}</p>
          <div className="rcs6-chips">
            {draft.structure.components.map((k) => (
              <span key={k.code} className="rcs6-chip">
                {k.code} · {k.label}
              </span>
            ))}
          </div>
        </>
      ) : (
        <WeightSliders draft={draft} readOnly={readOnly} />
      )}
      {sumIssue ? <FixRow issue={sumIssue} /> : null}
      {compIssue ? <FixRow issue={compIssue} /> : null}
    </div>
  );
}

/** The worked example under the chosen year method, from the preview class. */
function useYearExample(draft: TemplateDefinition): string | null {
  const data = useStudio((s) => s.sample.data);
  const studentId = useStudio((s) => s.view.studentId);
  return useMemo(() => {
    if (!data) return null;
    let R;
    try {
      R = compute(draft, data, { kind: "annual" });
    } catch {
      return null;
    }
    const st = R.students.find((x) => String(x.st.id) === String(studentId)) || R.students[0];
    if (!st) return null;
    for (const sub of data.subjects) {
      const ok: Array<{ t: number; c: OkTermCell }> = [];
      for (const t of R.periods) {
        const c = st.cells[sub.code]?.[t];
        if (c && c.status === "ok") ok.push({ t, c });
      }
      if (!ok.length) continue;
      const op = draft.calculation.annual.op;
      let text: string;
      if (op === "sum_of_terms") {
        const sum = ok.reduce((a, x) => a + x.c.total, 0);
        const max = ok.reduce((a, x) => a + x.c.max, 0);
        text = `${ok.map((x) => fmt(x.c.total, "auto2")).join(" + ")} = ${fmt(sum, "auto2")} / ${fmt(max, "auto2")}`;
      } else if (op === "mean_of_terms") {
        const m = ok.reduce((a, x) => a + x.c.pct, 0) / ok.length;
        text = `(${ok.map((x) => fmt(x.c.pct, "auto1")).join(" + ")}) ÷ ${ok.length} = ${fmt(m, "auto2")}%`;
      } else {
        const w = draft.calculation.annual.term_weights || {};
        const ws = ok.map((x) => Number(w[String(x.t)] ?? 1));
        const sw = ws.reduce((a, b) => a + b, 0) || 1;
        const v = ok.reduce((a, x, i) => a + x.c.pct * ws[i], 0) / sw;
        text = `${ok.map((x, i) => `T${x.t} ${fmt(x.c.pct, "auto1")}×${ws[i]}`).join(" + ")} ÷ ${sw} = ${fmt(v, "auto2")}%`;
      }
      return S.example(sub.name, text);
    }
    return null;
  }, [draft, data, studentId]);
}

function YearMethod({ draft, issues, readOnly }: { draft: TemplateDefinition; issues: ValidationIssue[]; readOnly: boolean }) {
  const actions = useStudioActions();
  const terms = useStudio((s) => s.sample.data?.terms) ?? [1, 2, 3];
  const c = draft.calculation;
  const example = useYearExample(draft);
  const twIssues = issuesAt(issues, "calculation.annual.term_weights");
  return (
    <div className="rcs-grp">
      <GroupTitle term={c.annual.op}>{S.year}</GroupTitle>
      <div className="rcs-tiles" style={{ gridTemplateColumns: "1fr" }}>
        {S.yearTiles.map(([v, a, b]) => (
          <button
            key={v}
            type="button"
            className="rcs-tile"
            aria-pressed={c.annual.op === v}
            disabled={readOnly}
            onClick={() =>
              actions.edit(S.yearChanged, (d) => {
                const an = d.draft.calculation.annual;
                an.op = v as AnnualOp;
                if (v === "weighted_terms" && !an.term_weights) an.term_weights = Object.fromEntries(terms.map((t) => [String(t), 1]));
              })
            }
          >
            <b>{a}</b>
            <span>{b}</span>
            {c.annual.op === v ? <span className="rcs6-example">{example ?? S.noExample}</span> : null}
          </button>
        ))}
      </div>
      {c.annual.op === "weighted_terms" ? (
        <>
          {terms.map((t) => (
            <NumberField
              key={t}
              label={S.termWeight(t)}
              value={Number(c.annual.term_weights?.[String(t)] ?? 1)}
              min={0}
              max={100}
              disabled={readOnly}
              onCommit={(n) =>
                actions.edit(S.termWeightsChanged, (d) => {
                  const an = d.draft.calculation.annual;
                  an.term_weights = { ...(an.term_weights || {}), [String(t)]: n };
                })
              }
            />
          ))}
          <IssueText issues={twIssues} />
        </>
      ) : null}
      <p className="rcs-hint inline-flex items-center gap-1">
        {S.enrolledNote} <InfoTip term="not_enrolled" />
      </p>
    </div>
  );
}

function Grades({ draft, issues, readOnly }: { draft: TemplateDefinition; issues: ValidationIssue[]; readOnly: boolean }) {
  const actions = useStudioActions();
  const g = draft.calculation.grade;
  const groups = draft.structure.subject_groups;
  const bandIssues = issuesAt(issues, "calculation.grade.bands");
  const sortFix = bandIssues.find((i) => i.fix);
  const pressed = (v: string) => (v === "competence" ? g.type === "competence" : g.type === "band" && (g.band_set || "general") === v);
  return (
    <div className="rcs-grp">
      <GroupTitle term={g.type === "competence" ? "pass_line" : "pass_mark"}>{S.grades}</GroupTitle>
      <div className="rcs-tiles">
        {S.scales.map(([v, a]) => (
          <button
            key={v}
            type="button"
            className="rcs-tile"
            aria-pressed={pressed(v)}
            disabled={readOnly}
            onClick={() =>
              actions.edit(S.scaleChanged, (d) => {
                const gr = d.draft.calculation.grade;
                if (v === "competence") {
                  gr.type = "competence";
                  const th = { ...(gr.thresholds || {}) };
                  for (const grp of d.draft.structure.subject_groups) if (th[grp.key] == null) th[grp.key] = grp.key === "specific" ? 70 : 50;
                  gr.thresholds = th;
                } else {
                  gr.type = "band";
                  gr.band_set = v;
                  gr.bands = clone(BANDS[v as "cambridge" | "general"]);
                  gr.pass_mark = gr.pass_mark ?? 50;
                }
              })
            }
          >
            <b>{a}</b>
          </button>
        ))}
      </div>
      {g.type === "band" ? (
        <div className="rcs6-chips" aria-label={S.grades}>
          {[...g.bands]
            .sort((a, b) => b.min - a.min)
            .map((b) => (
              <span key={`${b.letter}:${b.min}`} className="rcs6-chip">
                {b.letter} · {b.min}+
              </span>
            ))}
        </div>
      ) : null}
      {bandIssues.length ? sortFix ? <FixRow issue={sortFix} /> : <IssueText issues={bandIssues} /> : null}
      {g.type === "band" ? (
        <NumberField
          label={
            <span className="inline-flex items-center gap-1">
              {S.passMark} <InfoTip term="pass_mark" />
            </span>
          }
          value={g.pass_mark ?? 50}
          suffix="%"
          disabled={readOnly}
          issue={issuesAt(issues, "calculation.grade.pass_mark")}
          onCommit={(n) => actions.edit(S.passMarkChanged, (d) => (d.draft.calculation.grade.pass_mark = n))}
        />
      ) : (
        groups.map((grp) => (
          <NumberField
            key={grp.key}
            label={
              <span className="inline-flex items-center gap-1">
                {S.passLine(grp.label)} <InfoTip term="competence" />
              </span>
            }
            value={g.thresholds?.[grp.key] ?? null}
            suffix="%"
            disabled={readOnly}
            issue={issuesAt(issues, `calculation.grade.thresholds.${grp.key}`)}
            onCommit={(n) =>
              actions.edit(S.passLineChanged, (d) => {
                const gr = d.draft.calculation.grade;
                gr.thresholds = { ...(gr.thresholds || {}), [grp.key]: n };
              })
            }
          />
        ))
      )}
    </div>
  );
}

function Overall({ draft, issues, readOnly }: { draft: TemplateDefinition; issues: ValidationIssue[]; readOnly: boolean }) {
  const actions = useStudioActions();
  const c = draft.calculation;
  const tb = draft.layout.table;
  const rankIssue = issues.find((i) => i.code === "V7_RANK_OFF");
  return (
    <div className="rcs-grp">
      <GroupTitle term="overall_average">{S.overall}</GroupTitle>
      <Seg
        small
        label={S.overall}
        value={c.overall.weighting}
        onChange={(v) => !readOnly && actions.edit(S.overallChanged, (d) => (d.draft.calculation.overall.weighting = v))}
        options={[
          { value: "equal", label: S.equal },
          { value: "by_max", label: S.byMax },
        ]}
      />
      {draft.structure.subject_groups.map((g, i) => (
        <Toggle
          key={g.key}
          id={`rcs6-gc-${g.key}`}
          label={S.groupCounts(g.label)}
          checked={g.counts_in_average !== false}
          onChange={(on) => actions.edit(on ? S.groupIn(g.label) : S.groupOut(g.label), (d) => (d.draft.structure.subject_groups[i].counts_in_average = on))}
        />
      ))}
      <Toggle
        id="rcs6-rank"
        label={
          <span className="inline-flex items-center gap-1">
            {S.rank} <InfoTip term="position" />
          </span>
        }
        checked={c.rank.enabled}
        onChange={(on) =>
          actions.edit(on ? S.rankOn : S.rankOff, (d) => {
            d.draft.calculation.rank.enabled = on;
            toggleIn(d.draft.layout.table.summary, "position", on);
          })
        }
      />
      <Toggle
        id="rcs6-classavg"
        label={
          <span className="inline-flex items-center gap-1">
            {S.classAverage} <InfoTip term="class_average" />
          </span>
        }
        checked={tb.period.includes("class_avg")}
        onChange={(on) =>
          actions.edit(on ? S.classAvgOn : S.classAvgOff, (d) => {
            const t = d.draft.layout.table;
            toggleIn(t.period, "class_avg", on);
            toggleIn(t.annual, "class_avg", on);
            if (t.period_annual) toggleIn(t.period_annual, "class_avg", on);
          })
        }
      />
      {rankIssue ? <FixRow issue={rankIssue} /> : null}
    </div>
  );
}

function Decision({ draft, issues, readOnly }: { draft: TemplateDefinition; issues: ValidationIssue[]; readOnly: boolean }) {
  const actions = useStudioActions();
  const dec = draft.calculation.decision;
  const [opt, setOpt] = useState("");
  const v = opt.replace(/\s+/g, " ").trim();
  const optErr = !v
    ? null
    : v.length > MAX_OPTION
      ? S.optionLong(MAX_OPTION)
      : hasUnsafeText(v)
        ? S.optionUnsafe
        : dec.options.some((o) => o.toLowerCase() === v.toLowerCase())
          ? S.optionDup
          : dec.options.length >= MAX_DECISION_OPTIONS
            ? S.optionMax
            : null;

  const add = () => {
    if (!v) {
      notify.info(S.optionEmpty);
      return;
    }
    if (optErr) return;
    if (actions.edit(S.optionAdded, (d) => d.draft.calculation.decision.options.push(v))) setOpt("");
  };

  return (
    <div className="rcs-grp">
      <GroupTitle>{S.decision}</GroupTitle>
      <Seg<DecisionMode>
        small
        label={S.decision}
        value={dec.mode}
        onChange={(m) =>
          !readOnly &&
          actions.edit(S.decisionChanged, (d) => {
            const x = d.draft.calculation.decision;
            x.mode = m;
            if (m !== "none" && x.options.length < 2) x.options = [...DEFAULT_DECISION];
            if (m === "rule" && !x.rule) x.rule = "average_at_least";
            if (m === "rule" && x.threshold == null) x.threshold = 50;
            setBlockShown(d.draft, "decision", m !== "none");
          })
        }
        options={S.decisionModes.map(([value, label]) => ({ value: value as DecisionMode, label }))}
      />
      {dec.mode !== "none" ? (
        <>
          <div className="rcs-row">
            <span className="grow">{S.decisionOn}</span>
            <Seg
              small
              label={S.decisionOn}
              value={dec.on}
              onChange={(on) => !readOnly && actions.edit(S.decisionChanged, (d) => (d.draft.calculation.decision.on = on))}
              options={[
                { value: "annual", label: S.decisionOnYear },
                { value: "term", label: S.decisionOnTerm },
              ]}
            />
          </div>
          <div className="rcs6-chips">
            {dec.options.map((o, i) => (
              <span key={`${o}:${i}`} className="rcs6-chip">
                {o}
                <button type="button" className="x" aria-label={S.removeOption(o)} disabled={readOnly} onClick={() => actions.edit(S.optionRemoved, (d) => d.draft.calculation.decision.options.splice(i, 1))}>
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          <div className="rcs-row">
            <label htmlFor="rcs6-decnew" className="sr-only">
              {S.optionNew}
            </label>
            <input id="rcs6-decnew" type="text" className="grow" value={opt} placeholder={S.optionNew} disabled={readOnly} aria-invalid={!!optErr} onChange={(e) => setOpt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
            <Btn size="sm" disabled={readOnly || !!optErr} onClick={add}>
              {S.add}
            </Btn>
          </div>
          {optErr ? (
            <p className="rcs6-err" role="alert">
              {optErr}
            </p>
          ) : (
            <IssueText issues={issuesAt(issues, "calculation.decision.options")} />
          )}
          {dec.mode === "manual" ? <p className="rcs-hint">{S.manualNote}</p> : null}
          {dec.mode === "rule" ? (
            <>
              <Seg
                small
                label={S.decision}
                value={dec.rule || "average_at_least"}
                onChange={(r) => !readOnly && actions.edit(S.ruleChanged, (d) => (d.draft.calculation.decision.rule = r))}
                options={[
                  { value: "all_passed", label: S.ruleAll },
                  { value: "average_at_least", label: S.ruleAverage },
                ]}
              />
              {dec.rule !== "all_passed" ? (
                <NumberField
                  label={S.threshold}
                  value={dec.threshold ?? 50}
                  suffix="%"
                  disabled={readOnly}
                  issue={issuesAt(issues, "calculation.decision.threshold")}
                  onCommit={(n) => actions.edit(S.ruleChanged, (d) => (d.draft.calculation.decision.threshold = n))}
                />
              ) : null}
              {dec.options.length >= 2 ? (
                <p className="rcs-hint">{S.ruleNote(dec.options[0], dec.options[1], dec.rule === "all_passed" ? S.ruleWhenAll : S.ruleWhenAvg(dec.threshold ?? 50))}</p>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export default function MarksStep() {
  useSessionHost();
  const draft = useDraft();
  const readOnly = useStudio((s) => s.readOnly);
  const { issues } = useLiveResult();
  if (!draft) return null;
  return (
    <>
      <Phase6Styles />
      <TermMethod draft={draft} issues={issues} readOnly={readOnly} />
      <PartsEditor draft={draft} issues={issues} readOnly={readOnly} />
      <YearMethod draft={draft} issues={issues} readOnly={readOnly} />
      <Grades draft={draft} issues={issues} readOnly={readOnly} />
      <Overall draft={draft} issues={issues} readOnly={readOnly} />
      <Decision draft={draft} issues={issues} readOnly={readOnly} />
    </>
  );
}
