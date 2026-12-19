// DO NOT EDIT - synced from shared/report-card-engine/src/compute.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:18e643b15b07e02a5a073bfb5fd981e4273b1fddd77dd50c56b7acb6b395fb1b
/**
 * The pipeline: (definition, cohort, view) -> ResultSet. Pure and
 * deterministic; the client previews with it and the server is authoritative
 * with the very same code.
 */

import { fmt, legacyRound2, mean, round, sum } from "./format";
import { ANNUAL_OPS, TERM_OPS, bandFor, classMean, componentPct, decide, grade, rank, type OpContext, type TermEntry } from "./operators";
import type {
  AnnualCell,
  CardView,
  CohortData,
  CohortSubject,
  OkAnnualCell,
  OkTermCell,
  PeriodKey,
  PeriodSummary,
  RankResult,
  ResultSet,
  StudentResult,
  TemplateDefinition,
  TermCell,
  ValueExplained,
} from "./types";

type Cell = TermCell | AnnualCell | undefined;
const isOk = (c: Cell): c is OkTermCell | OkAnnualCell => !!c && c.status === "ok";

export function compute(def: TemplateDefinition, data: CohortData, view: CardView): ResultSet {
  const calc = def.calculation;
  const components = def.structure.components;
  const ctx: OpContext = { legacy: calc.compat === "tm_legacy" };
  const periods = view.kind === "termly" ? [view.term] : data.terms.slice();
  const annual = view.kind === "annual";
  const groups: Record<string, { counts_in_average: boolean }> = {};
  for (const g of def.structure.subject_groups || []) groups[g.key] = g;
  const counts = (s: CohortSubject) => (groups[s.group] ? groups[s.group].counts_in_average !== false : true);
  const termOp = TERM_OPS[calc.term_total.op];
  const annualOp = ANNUAL_OPS[calc.annual.op];
  if (!termOp) throw new Error(`Unknown term operator "${calc.term_total.op}"`);
  if (annual && !annualOp) throw new Error(`Unknown annual operator "${calc.annual.op}"`);
  const r = (n: number) => (ctx.legacy ? legacyRound2(n) : n);

  const students: StudentResult[] = data.students.map((st) => {
    const cells: StudentResult["cells"] = {};
    const annualCells: StudentResult["annualCells"] = {};
    const enrolled = st.enrolled || data.terms;
    for (const subj of data.subjects) {
      cells[subj.code] = {};
      const termResults: TermEntry[] = [];
      for (const t of data.terms) {
        if (enrolled.indexOf(t) < 0) {
          if (periods.indexOf(t) >= 0) cells[subj.code][t] = { status: "not_enrolled" };
          continue;
        }
        const stored = st.marks && st.marks[t] ? st.marks[t][subj.code] : undefined;
        const pcts: Record<string, number | null> = {};
        for (const c of components) pcts[c.code] = componentPct(c, stored);
        const res = termOp(components, pcts, calc.term_total, subj, ctx);
        if (res) {
          res.grade = grade(calc.grade, res.score_pct, subj);
          termResults.push({ term: t, res });
        }
        if (periods.indexOf(t) >= 0) cells[subj.code][t] = res ? { status: "ok", ...res } : { status: "not_assessed" };
      }
      if (annual) {
        const used = termResults.filter((x) => periods.indexOf(x.term) >= 0);
        if (used.length) {
          const a = annualOp(used, calc.annual, ctx);
          annualCells[subj.code] = { status: "ok", ...a, grade: grade(calc.grade, a.score_pct, subj) };
        } else annualCells[subj.code] = { status: "not_assessed" };
      }
    }
    return { st, cells, annualCells, summary: {}, behaviour: {}, decision: null };
  });

  // Per-period summaries (overall average, totals) for each learner.
  const summarize = (entries: Array<{ subj: CohortSubject; cell: Cell }>): PeriodSummary | null => {
    const ok = entries.filter((e) => isOk(e.cell) && counts(e.subj)) as Array<{ subj: CohortSubject; cell: OkTermCell | OkAnnualCell }>;
    if (!ok.length) return null;
    const total = r(sum(ok.map((e) => e.cell.total)));
    const max = r(sum(ok.map((e) => e.cell.max)));
    const byMax = calc.overall.weighting === "by_max";
    const byWeight = calc.overall.weighting === "by_weight";
    const wOf = (s: CohortSubject) => (s.weight != null && s.weight > 0 ? s.weight : 1);
    const wSum = byWeight ? sum(ok.map((e) => wOf(e.subj))) : 0;
    const pct = byMax
      ? r((total / max) * 100)
      : byWeight
        ? r(sum(ok.map((e) => e.cell.score_pct * wOf(e.subj))) / wSum)
        : r(mean(ok.map((e) => e.cell.score_pct)) as number);
    const explain = byMax
      ? `Σ ${fmt(total, "auto2")} ÷ Σ ${max} = ${round(pct, 2)}% (weighted by each subject's maximum)`
      : byWeight
        ? `Σ (subject % × weight) ÷ Σ weights (${fmt(wSum, "auto2")}) = ${round(pct, 2)}% (each subject counts by its weight)`
        : `mean of ${ok.length} subject % = ${round(pct, 2)}% (every subject counts the same)`;
    const parts: Record<string, number | null> = {};
    for (const c of components) {
      const marks = ok.map((e) => ("parts" in e.cell ? e.cell.parts[c.code] : undefined)).filter((p) => !!p).map((p) => p!.mark);
      parts[c.code] = marks.length ? r(sum(marks)) : null;
    }
    const band = bandFor(calc.grade.bands, pct);
    return { total, max, pct, n: ok.length, explain, band: band ? { letter: band.letter, remark: band.remark || "" } : null, parts };
  };
  for (const s of students) {
    for (const t of periods) s.summary[t] = summarize(data.subjects.map((subj) => ({ subj, cell: s.cells[subj.code][t] })));
    if (annual) s.summary.annual = summarize(data.subjects.map((subj) => ({ subj, cell: s.annualCells[subj.code] })));
    const beh: number[] = [];
    for (const t of periods) {
      const v = s.st.behaviour ? s.st.behaviour[t] : undefined;
      s.behaviour[t] = v ?? null;
      if (v != null) beh.push(v);
    }
    if (annual && beh.length) s.behaviour.annual = ctx.legacy ? legacyRound2(mean(beh) as number) : round(mean(beh), 1);
  }

  // Class averages (per subject x period, in %), the class's overall average, and positions.
  const allKeys: PeriodKey[] = [...periods, ...(annual ? (["annual"] as const) : [])];
  const cellOf = (s: StudentResult, code: string, k: PeriodKey): Cell => (k === "annual" ? s.annualCells[code] : s.cells[code][k]);
  // Learners marked unranked keep their own results but are left out of every class figure.
  const counted = students.filter((s) => !s.st.unranked);
  const classAvg: ResultSet["classAvg"] = {};
  const subjectPositions: ResultSet["subjectPositions"] = {};
  for (const subj of data.subjects) {
    classAvg[subj.code] = {};
    subjectPositions[subj.code] = {};
    for (const k of allKeys) {
      const v = counted.map((s) => cellOf(s, subj.code, k)).filter(isOk).map((c) => c.score_pct);
      classAvg[subj.code][k] = classMean(v, k === "annual" ? "annual %" : `Term ${k} %`, ctx);
      if (calc.rank && calc.rank.per_subject) {
        const entries = counted.map((s) => {
          const c = cellOf(s, subj.code, k);
          return { id: s.st.id, value: isOk(c) ? c.score_pct : null };
        });
        const rk = rank(entries, `${subj.name} %`);
        subjectPositions[subj.code][k] = rk.of ? rk : null;
      }
    }
  }
  const classOverall: Partial<Record<PeriodKey, ValueExplained | null>> = {};
  for (const k of allKeys) {
    const v = counted.map((s) => s.summary[k]).filter((x): x is PeriodSummary => !!x).map((x) => x.pct);
    classOverall[k] = classMean(v, k === "annual" ? "annual overall %" : `Term ${k} overall %`, ctx);
  }
  const positions: Partial<Record<PeriodKey, RankResult>> = {};
  if (calc.rank && calc.rank.enabled) {
    for (const k of allKeys) {
      const summ = (s: StudentResult) => s.summary[k];
      positions[k] = rank(counted.map((s) => ({ id: s.st.id, value: summ(s) ? summ(s)!.pct : null })));
    }
  }

  // Decision.
  for (const s of students) {
    const d = calc.decision;
    s.decision = null;
    if (!d || d.mode === "none") continue;
    if (!annual && d.on === "annual") continue;
    const grades = data.subjects
      .map((subj) => (annual ? s.annualCells[subj.code] : s.cells[subj.code][periods[0]]))
      .filter(isOk)
      .map((c) => c.grade);
    const overall = s.summary[annual ? "annual" : periods[0]];
    s.decision = decide(d, { manual: s.st.decision, grades, overallPct: overall ? overall.pct : null });
  }

  return { def, data, view, periods, annual, students, classAvg, classOverall, positions, subjectPositions };
}

/** The cell a column reads for a learner, subject and period. */
export function cellAt(R: ResultSet, studentId: StudentResult["st"]["id"], subjectCode: string, period: PeriodKey): TermCell | AnnualCell | undefined {
  const s = R.students.find((x) => x.st.id === studentId);
  if (!s) return undefined;
  return period === "annual" ? s.annualCells[subjectCode] : s.cells[subjectCode] ? s.cells[subjectCode][period] : undefined;
}
