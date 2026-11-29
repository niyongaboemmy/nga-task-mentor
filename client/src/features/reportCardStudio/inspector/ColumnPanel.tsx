/* eslint-disable react-refresh/only-export-components -- the panel and its header helper belong together */
/**
 * Column settings (replaces the shell's core.column panel): what the column
 * shows, its heading (V14), its number format (every engine format), move,
 * remove, and add a column next to it. Showing the position turns ranking
 * on (V7). Engine issues for this column show inline (V6).
 */
import { LEADING, MAX_LABEL, METRICS, SUMMARY, TRAILING } from "../../../vendor/report-card-engine";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { useStudio } from "../store/hooks";
import type { StudioSelection, StudioState } from "../store/studioSlice";
import { useStudioActions } from "../shell/actionsContext";
import { useLiveResult } from "../shell/resultContext";
import type { InspectorPanelProps, PanelHeader } from "../shell/inspectorRegistry";
import { Btn } from "../ui/controls";
import { notify } from "../ui/notify";
import Phase6Styles from "../steps/Phase6Styles";
import { GroupTitle, IssueText, TextField, issuesAt } from "../steps/fields";
import { INSPECTOR_STRINGS } from "./strings";

const S = INSPECTOR_STRINGS.column;
type Lane = "leading" | "period" | "period_annual" | "annual" | "trailing" | "summary";
const LANES: Lane[] = ["leading", "period", "period_annual", "annual", "trailing", "summary"];
const FORMATTED = ["total", "pct", "class_avg", "max", "comp"];

export function laneOptions(lane: Lane, def: TemplateDefinition): Array<[string, string]> {
  const base = Object.entries(METRICS).map(([k, v]) => [k, v.name] as [string, string]);
  if (lane === "period" || lane === "period_annual") return [...def.structure.components.map((k) => [`comp:${k.code}`, `${k.code} · ${k.label}`] as [string, string]), ...base];
  if (lane === "annual") return base;
  if (lane === "leading") return Object.entries(LEADING);
  if (lane === "trailing") return Object.entries(TRAILING);
  return Object.entries(SUMMARY);
}

export function parseColumn(sel: StudioSelection | null): { lane: Lane; i: number } | null {
  const [lane, i] = String(sel?.id || "").split(":");
  if (!LANES.includes(lane as Lane) || !Number.isInteger(Number(i))) return null;
  return { lane: lane as Lane, i: Number(i) };
}

/** The lane array in a definition, created from the term columns for period_annual. */
function laneOf(def: TemplateDefinition, lane: Lane): string[] {
  const t = def.layout.table;
  if (lane === "period_annual" && !t.period_annual) t.period_annual = [...t.period];
  return t[lane] as string[];
}

export function columnHeader(sel: StudioSelection | null, st: StudioState): PanelHeader | null {
  const c = parseColumn(sel);
  const def = st.doc?.draft;
  if (!c || !def) return null;
  const key = ((def.layout.table[c.lane] as string[] | undefined) || [])[c.i];
  if (key == null) return null;
  const name = laneOptions(c.lane, def).find(([v]) => v === key)?.[1] || key;
  const glossary = key === "class_avg" ? "class_average" : key === "position" ? "position" : key === "overall" ? "overall_average" : c.lane === "period_annual" ? "totals_only" : undefined;
  return { eyebrow: S.eyebrow(S.lanes[c.lane] || c.lane), title: name, text: c.lane === "period" ? S.shownEachTerm : S.shownOnce, glossary };
}

export default function ColumnPanel({ selection }: InspectorPanelProps) {
  const actions = useStudioActions();
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const readOnly = useStudio((s) => s.readOnly);
  const { issues } = useLiveResult();
  const c = parseColumn(selection);
  if (!draft || !c) return null;
  const { lane, i } = c;
  const arr = (draft.layout.table[lane] as string[] | undefined) || draft.layout.table.period;
  const key = arr[i];
  if (key == null) return null;
  const opts = laneOptions(lane, draft);
  const fmtKey = key.startsWith("comp:") ? "comp" : key;
  const colIssues = issuesAt(issues, `layout.table.${lane}[${i}]`);
  const select = (n: number) => actions.select({ type: "column", id: `${lane}:${n}` });
  const needsRank = (v: string) => lane === "summary" && v === "position";

  const move = (dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    if (
      actions.edit(S.moved, (d) => {
        const a = laneOf(d.draft, lane);
        [a[i], a[j]] = [a[j], a[i]];
      })
    )
      select(j);
  };
  const remove = () => {
    if ((lane === "period" || lane === "period_annual") && arr.length <= 1) {
      notify.info(S.lastColumn);
      return;
    }
    actions.select(null);
    actions.edit(S.removed, (d) => laneOf(d.draft, lane).splice(i, 1));
  };

  return (
    <div className="rcs6-settings" aria-disabled={readOnly}>
      <Phase6Styles />
      <div className="rcs-grp">
        <GroupTitle>{S.shows}</GroupTitle>
        <select
          aria-label={S.shows}
          value={key}
          disabled={readOnly}
          aria-invalid={colIssues.some((x) => x.severity === "blocker")}
          onChange={(e) => {
            const v = e.target.value;
            actions.edit(S.changed, (d) => {
              laneOf(d.draft, lane)[i] = v;
              if (needsRank(v)) d.draft.calculation.rank.enabled = true;
            });
          }}
        >
          {opts.some(([v]) => v === key) ? null : <option value={key}>{key}</option>}
          {opts.map(([v, l]) => (
            <option key={v} value={v} disabled={v !== key && arr.includes(v)}>
              {l}
            </option>
          ))}
        </select>
        <IssueText issues={colIssues} />
      </div>
      {!key.startsWith("comp:") ? (
        <TextField
          key={`${lane}:${i}:${key}`}
          label={S.heading}
          value={draft.layout.labels[key] || ""}
          max={MAX_LABEL}
          required={false}
          issue={issuesAt(issues, `layout.labels.${key}`)}
          onCommit={(t) =>
            actions.edit(S.headingChanged, (d) => {
              if (t) d.draft.layout.labels[key] = t;
              else delete d.draft.layout.labels[key];
            })
          }
        />
      ) : null}
      {FORMATTED.includes(fmtKey) ? (
        <div className="rcs-grp">
          <GroupTitle>{S.format}</GroupTitle>
          <select
            aria-label={S.format}
            value={draft.layout.table.formats?.[fmtKey] || ""}
            disabled={readOnly}
            onChange={(e) => {
              const v = e.target.value;
              actions.edit(S.formatChanged, (d) => {
                const f = { ...(d.draft.layout.table.formats || {}) };
                if (v) f[fmtKey] = v;
                else delete f[fmtKey];
                d.draft.layout.table.formats = f;
              });
            }}
          >
            <option value="">{S.formatDefault}</option>
            {Object.entries(S.formats).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <IssueText issues={issuesAt(issues, `layout.table.formats.${fmtKey}`)} />
        </div>
      ) : null}
      <div className="rcs-row">
        <Btn size="sm" disabled={readOnly || i === 0} onClick={() => move(-1)}>
          <span aria-hidden="true">←</span> {S.moveLeft}
        </Btn>
        <Btn size="sm" disabled={readOnly || i === arr.length - 1} onClick={() => move(1)}>
          {S.moveRight} <span aria-hidden="true">→</span>
        </Btn>
        <Btn size="sm" variant="ghost" disabled={readOnly} onClick={remove}>
          {INSPECTOR_STRINGS.remove}
        </Btn>
      </div>
      <div className="rcs-grp">
        <GroupTitle>{S.addNext}</GroupTitle>
        <select
          aria-label={S.addNext}
          value=""
          disabled={readOnly}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            if (
              actions.edit(S.added, (d) => {
                laneOf(d.draft, lane).splice(i + 1, 0, v);
                if (needsRank(v)) d.draft.calculation.rank.enabled = true;
              })
            )
              select(i + 1);
          }}
        >
          <option value="">{S.choose}</option>
          {opts
            .filter(([v]) => !arr.includes(v))
            .map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
        </select>
      </div>
    </div>
  );
}
