import type { ReactNode } from "react";
import { SUMMARY, fmt, resultGroupSize } from "../../../vendor/report-card-engine";
import type { CohortSubject, PeriodKey, SubjectGroup } from "../../../vendor/report-card-engine";
import type { BlockRendererProps } from "./types";
import { cellValue, headerFor, notEnrolledIn, subjectComment } from "./cells";
import { lineClass } from "./parts";
import { CARD_STRINGS as S } from "./strings";

const NE = "__ne";

/**
 * The results table: subjects (grouped) by term column groups, the year
 * block, trailing comment / teacher columns and the summary rows. Every
 * heading carries data-col="<lane>:<index>" and every number data-x.
 */
export default function ResultsTableBlock({ ctx }: BlockRendererProps) {
  const { def, R, s, data, selection } = ctx;
  const T = def.layout.table;
  const L = def.layout.labels;
  const f = T.formats || {};
  const periods = R.periods;
  const showAnnual = R.annual && T.annual.length > 0;
  // The year card may show fewer columns per term (e.g. totals only) than a term card.
  const pLane = R.annual && Array.isArray(T.period_annual) && T.period_annual.length ? "period_annual" : "period";
  const pArr = (pLane === "period_annual" ? T.period_annual : T.period) || [];
  const periodCols = (t: number) => (notEnrolledIn(R, s, t) && T.not_enrolled === "collapse" ? [NE] : pArr);
  const annualMax = data.subjects
    .map((subj) => s.annualCells[subj.code])
    .find((c) => c?.status === "ok");
  const annualMaxValue = annualMax && annualMax.status === "ok" ? annualMax.max : undefined;
  const sameMax = data.subjects.every((subj) => {
    const c = s.annualCells[subj.code];
    return !c || c.status !== "ok" || c.max === annualMaxValue;
  });
  const lead = T.leading || [];
  const trail = T.trailing || [];
  const colCls = (col: string) => (selection.column === col ? " colsel" : "");

  // ── header ──
  const h1: ReactNode[] = [
    <th key="subj" rowSpan={2} className="subj">
      <span data-edit="labels.subjects">{L.subjects}</span>
    </th>,
    ...lead.map((k, i) => (
      <th key={`l${i}`} rowSpan={2} data-col={`leading:${i}`} className={colCls(`leading:${i}`).trim() || undefined}>
        <span data-edit={`labels.${k}`}>{L[k] || k}</span>
      </th>
    )),
  ];
  const h2: ReactNode[] = [];
  for (const t of periods) {
    const cols = periodCols(t);
    const res = resultGroupSize(T, cols, R.annual);
    if (res)
      h1.push(
        <th key={`g${t}`} colSpan={cols.length - res} className="grp">
          {S.term(t).toUpperCase()}
        </th>,
        <th key={`gr${t}`} colSpan={res} className="grp">
          {S.termResult}
        </th>,
      );
    else
      h1.push(
        <th key={`g${t}`} colSpan={cols.length} className="grp">
          {S.term(t)}
        </th>,
      );
    cols.forEach((k, i) => {
      if (k === NE) {
        h2.push(
          <th key={`ne${t}`} className="ne">
            {S.notEnrolledHead[0]}
            <br />
            {S.notEnrolledHead[1]}
          </th>,
        );
        return;
      }
      const hh = headerFor(def, k);
      const col = `${pLane}:${i}`;
      h2.push(
        <th key={`h${t}-${i}`} data-col={col} className={colCls(col).trim() || undefined}>
          {k.startsWith("comp:") ? hh.label : <span data-edit={`labels.${k}`}>{hh.label}</span>}
          {hh.sub ? <small>{hh.sub}</small> : null}
        </th>,
      );
    });
  }
  if (showAnnual) {
    h1.push(
      <th key="gA" colSpan={T.annual.length} className="grp">
        <span data-edit="labels.annual">{L.annual}</span>
      </th>,
    );
    T.annual.forEach((k, i) => {
      let hh = headerFor(def, k);
      if (k === "total") hh = { label: L.annual_total || L.total, sub: sameMax && annualMaxValue ? `/${annualMaxValue}` : "" };
      const col = `annual:${i}`;
      h2.push(
        <th key={`a${i}`} data-col={col} className={colCls(col).trim() || undefined}>
          <span data-edit={`labels.${k === "total" && L.annual_total ? "annual_total" : k}`}>{hh.label}</span>
          {hh.sub ? <small>{hh.sub}</small> : null}
        </th>,
      );
    });
  }
  trail.forEach((k, i) => {
    const col = `trailing:${i}`;
    h1.push(
      <th key={`t${i}`} rowSpan={2} data-col={col} className={`${k === "comment" ? "cmt" : "tch"}${colCls(col)}`}>
        <span data-edit={`labels.${k}`}>{L[k] || k}</span>
      </th>,
    );
  });

  const totalCols = 1 + lead.length + periods.reduce((a, t) => a + periodCols(t).length, 0) + (showAnnual ? T.annual.length : 0) + trail.length;

  // ── body ──
  const groups = def.structure.subject_groups;
  const ordered: Array<{ g: Pick<SubjectGroup, "key" | "label"> & { counts_in_average?: boolean }; subs: CohortSubject[] }> = [];
  for (const g of groups) {
    const subs = data.subjects.filter((x) => x.group === g.key);
    if (subs.length) ordered.push({ g, subs });
  }
  const loose = data.subjects.filter((x) => !groups.some((g) => g.key === x.group));
  if (loose.length) ordered.push({ g: { key: "_", label: S.otherSubjects }, subs: loose });

  const rows: ReactNode[] = [];
  for (const { g, subs } of ordered) {
    if (T.group_bands)
      rows.push(
        <tr key={`band-${g.key}`} className="band">
          <td colSpan={totalCols}>
            <span data-edit={`group:${g.key}`}>{g.label}</span>
            {g.counts_in_average === false ? (
              <>
                {" "}
                <i>{S.notInAverage}</i>
              </>
            ) : null}
          </td>
        </tr>,
      );
    for (const subj of subs) {
      const cells: ReactNode[] = [
        <td key="n" className="subj" data-subject={subj.code}>
          {subj.name}
        </td>,
      ];
      lead.forEach((k, i) =>
        cells.push(
          <td key={`l${i}`} className={`n${colCls(`leading:${i}`)}`} data-col={`leading:${i}`} data-weight={k === "weight" ? subj.code : undefined}>
            {k === "weight" ? subj.weight ?? "" : subj.code}
          </td>,
        ),
      );
      for (const t of periods) {
        for (const k of periodCols(t)) {
          if (k === NE) {
            cells.push(<td key={`ne${t}`} className="ne" />);
            continue;
          }
          const v = cellValue(def, R, s, subj, t, k);
          const col = `${pLane}:${pArr.indexOf(k)}`;
          cells.push(
            <td key={`${t}-${k}`} className={`n${v.muted ? " mu" : ""}${v.bad ? " bad" : ""}${colCls(col)}`} data-col={col} data-x={v.x || undefined}>
              {v.text}
            </td>,
          );
        }
      }
      if (showAnnual)
        T.annual.forEach((k, i) => {
          const v = cellValue(def, R, s, subj, "annual", k);
          const col = `annual:${i}`;
          cells.push(
            <td key={`a-${k}`} className={`n an${v.muted ? " mu" : ""}${v.bad ? " bad" : ""}${colCls(col)}`} data-col={col} data-x={v.x || undefined}>
              {v.text}
            </td>,
          );
        });
      trail.forEach((k, i) => {
        const col = `trailing:${i}`;
        if (k === "comment") {
          const c = subjectComment(R, s, subj);
          cells.push(
            <td key={`t${i}`} className={`cmt${c.drafted ? " drafted" : ""}${colCls(col)}`} data-col={col}>
              {c.text}
            </td>,
          );
        } else
          cells.push(
            <td key={`t${i}`} className={`tch${colCls(col)}`} data-col={col}>
              {subj.teacher || ""}
            </td>,
          );
      });
      rows.push(<tr key={`s-${subj.code}`}>{cells}</tr>);
    }
  }

  // ── summary rows ──
  // Laid out as on the official card: TOTALS puts the maximum under the weight
  // column and a total under each component and under the total column;
  // percentage, position and conduct are centred across the whole term.
  const conductMax = def.structure.conduct_max || 40;
  const wAt = lead.indexOf("weight");
  // On a term card the PERCENTAGE row already gives the overall percentage: TOTALS does not repeat it under the % column.
  const overallRow = !R.annual && (T.summary || []).includes("overall");
  for (const key of T.summary || []) {
    const cells: ReactNode[] = [];
    const label = (n: number) =>
      cells.push(
        <td key="lab" className="subj" colSpan={n}>
          <b data-edit={`labels.${key}`}>{L[key] || SUMMARY[key]}</b>
        </td>,
      );
    if (key === "totals") {
      const maxOf = s.summary[showAnnual ? "annual" : periods[0]];
      if (wAt >= 0) {
        label(1 + wAt);
        cells.push(
          <td key="max" className="n sm" data-sum="totals:max">
            {maxOf ? fmt(maxOf.max, "auto2") : ""}
          </td>,
        );
        if (lead.length - wAt - 1 > 0) cells.push(<td key="lead-rest" colSpan={lead.length - wAt - 1} />);
      } else label(1 + lead.length);
      const block = (k: PeriodKey, cols: string[]) => {
        const sm = s.summary[k];
        cols.forEach((col, i) => {
          let text = "";
          let ex = "";
          if (sm) {
            if (col.startsWith("comp:")) {
              const v = sm.parts?.[col.slice(5)];
              text = v == null ? "–" : fmt(v, f.comp || "auto2");
            } else if (col === "total") {
              text = wAt >= 0 ? fmt(sm.total, "auto2") : `${fmt(sm.total, "auto2")} / ${fmt(sm.max, "auto2")}`;
              ex = S.explain.totals(sm.n);
            } else if (col === "max") text = fmt(sm.max, "auto2");
            else if (col === "pct" && !overallRow) {
              text = fmt(sm.pct, f.overall || "fixed2") + "%";
              ex = S.explain.overall(sm.explain);
            }
          }
          cells.push(
            <td key={`v-${k}-${i}`} className="n sm" data-x={ex || undefined} data-sum={`totals:${k}:${col}`}>
              {text}
            </td>,
          );
        });
      };
      for (const t of periods) block(t, periodCols(t));
      if (showAnnual) block("annual", T.annual);
      if (trail.length) cells.push(<td key="trail" colSpan={trail.length} />);
      rows.push(
        <tr key={`sum-${key}`} className="sumrow">
          {cells}
        </tr>,
      );
      continue;
    }
    label(1 + lead.length);
    const cellsFor = (k: PeriodKey, n: number) => {
      if (key === "term_comment") {
        const txt = k === "annual" ? "" : s.st.term_comments?.[k] || "";
        cells.push(
          <td key={`tc-${k}`} colSpan={n} className="tc">
            {txt}
          </td>,
        );
        return;
      }
      let text = "";
      let ex = "";
      const sm = s.summary[k];
      if (key === "overall" && sm) {
        text = fmt(sm.pct, f.overall || "fixed2") + "%";
        ex = S.explain.overall(sm.explain);
      }
      if (key === "position") {
        const P = R.positions[k];
        const place = P?.ranks[String(s.st.id)];
        if (P && place != null) {
          text = `${place} / ${P.of}`;
          ex = S.explain.position(P.of);
        } else if (!def.calculation.rank?.enabled) text = S.rankingOff;
      }
      if (key === "conduct") {
        const v = s.behaviour?.[k];
        text = v == null ? "" : String(v);
        ex = v == null ? "" : k === "annual" ? S.explain.conductYear : S.explain.conductTerm(conductMax);
      }
      cells.push(
        <td key={`v-${k}`} className="n sm" colSpan={n} data-x={ex || undefined} data-sum={`${key}:${k}`}>
          {text}
        </td>,
      );
    };
    for (const t of periods) {
      const cols = periodCols(t);
      // With a result group, the figure sits under the marks group and the result group stays empty.
      const res = key === "term_comment" ? 0 : resultGroupSize(T, cols, R.annual);
      cellsFor(t, cols.length - res);
      if (res) cells.push(<td key={`r-${t}`} className="n sm" colSpan={res} />);
    }
    if (showAnnual) cellsFor("annual", T.annual.length);
    if (trail.length) cells.push(<td key="trail" colSpan={trail.length} />);
    rows.push(
      <tr key={`sum-${key}`} className="sumrow">
        {cells}
      </tr>,
    );
  }

  const dense = totalCols > 13 && def.layout.page.orientation === "portrait";
  return (
    <div className="tblwrap">
      <table data-lines="table" className={`res${dense ? " dense" : ""}${lineClass(selection, "table")}`}>
        <thead>
          <tr>{h1}</tr>
          <tr>{h2}</tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}
