/**
 * Phase 1 gate (plan section 13): randomized parity between the legacy Task
 * Mentor report card maths and the engine under calculation.compat =
 * "tm_legacy", for thousands of generated cohorts of both schemes.
 *
 * Legacy side: calculateSubjectGrade, letterFor, tvetCell, tvetTotals,
 * rankAverages, rankValues, tvetDecision and combineAnnualSubjectGrades,
 * combined exactly the way buildCardDocuments combines them.
 * Engine side: the adapter's own cohort run (runCohort -> compute) on the
 * definition schemeToDefinition builds for the scheme.
 *
 * Every number must be identical (===), not merely close. Generated data
 * only; no personal data. Pure: no database.
 */
import {
  calculateSubjectGrade,
  combineAnnualSubjectGrades,
  type AssessmentCategory,
  type AssessmentScore,
  type CategoryWeights,
  type ComponentWeights,
  type SubjectGrade,
} from "../services/reportCardGrader.service";
import { gradingOf } from "../services/reportCardBuilders";
import { isFinalTerm, normalAverage, rankAverages, rankValues, termIndex, tvetCell, tvetDecision, tvetTotals, type TvetTermCell } from "../services/reportCardDocument";
import {
  DEFAULT_REPORT_CARD_SCHEME,
  DEFAULT_TVET_OPTIONS,
  letterFor,
  type GradeBand,
  type ModuleCategory,
  type ReportCardScheme,
} from "../services/tenantSettings";
import { runCohort, schemeToDefinition, type EngineAdapterContext, type EngineCohortMember } from "../services/reportCardEngineAdapter";
import { compute, rng, type OkAnnualCell, type OkTermCell, type TermCell } from "../vendor/report-card-engine";

const COHORTS = Number(process.env.PARITY_COHORTS || 1500);
const r2 = (n: number) => Math.round(n * 100) / 100;

// ─── generators (seeded, deterministic) ──────────────────────────────────────

type Rand = () => number;
const int = (r: Rand, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const BAND_SETS: GradeBand[][] = [
  [
    { min: 90, letter: "A", remark: "Distinction" },
    { min: 75, letter: "B", remark: "Merit" },
    { min: 60, letter: "C", remark: "Credit" },
    { min: 45, letter: "D", remark: "Pass" },
    { min: 0, letter: "F", remark: "Fail" },
  ],
  [
    { min: 90, letter: "A*", remark: "Outstanding" },
    { min: 80, letter: "A", remark: "Excellent" },
    { min: 70, letter: "B", remark: "Very good" },
    { min: 60, letter: "C", remark: "Good" },
    { min: 50, letter: "D", remark: "Satisfactory" },
    { min: 40, letter: "E", remark: "Fair" },
    { min: 0, letter: "U", remark: "" },
  ],
  [
    { min: 79.5, letter: "A", remark: "Excellent" },
    { min: 49.5, letter: "P", remark: "Pass" },
    { min: 0, letter: "F", remark: "Fail" },
  ],
];

function normalWeights(r: Rand): ReportCardScheme["category_weights"] {
  if (r() < 0.4) return { CW: 15, HW: 10, MD: 25, EOT: 50 };
  // Random whole (sometimes .5) weights adding up to exactly 100, some 0.
  const raw = [0, 1, 2, 3].map(() => (r() < 0.12 ? 0 : r() * 10 + 0.1));
  const s = raw.reduce((a, b) => a + b, 0) || 1;
  const step = r() < 0.3 ? 0.5 : 1;
  const w = raw.map((x) => Math.round(((x / s) * 100) / step) * step);
  w[3] = Math.round((100 - w[0] - w[1] - w[2]) * 2) / 2;
  if (w[3] < 0) return { CW: 15, HW: 10, MD: 25, EOT: 50 };
  return { CW: w[0], HW: w[1], MD: w[2], EOT: w[3] };
}

/** Raw assessments of one learner in one subject: random categories, absences (0), exempt (left out), max 0 items. */
function scoresFor(r: Rand, cats: AssessmentCategory[], id0: number): AssessmentScore[] {
  const out: AssessmentScore[] = [];
  let id = id0;
  for (const category of cats) {
    if (r() < 0.25) continue; // category not assessed yet (e.g. no EOT)
    const n = int(r, 1, 4);
    for (let i = 0; i < n; i++) {
      const max = pick(r, [10, 20, 25, 30, 40, 50, 100, 7, 15]);
      const kind = r();
      const raw = kind < 0.08 ? 0 /* absent = 0 */ : kind < 0.12 ? max : Math.round(r() * max * 2) / 2;
      out.push({
        assessment_id: id++,
        assessment_type: pick(r, ["quiz", "assignment", "manual"] as const),
        category,
        raw_score: raw,
        max_score: r() < 0.03 ? 0 : max,
        component: pick(r, ["quiz", "assignment", "class_work", "homework", "midterm"]),
      });
    }
  }
  return out;
}

const COMPONENT_WEIGHTS: ComponentWeights = { FA: { class_work: 30, homework: 20, quiz: 20, midterm: 30 }, CW: { quiz: 1, class_work: 2 } };

interface Member {
  cardId: number;
  grades: SubjectGrade[];
  behaviour: number | null;
  earlier: EngineCohortMember["earlier"];
}

function gradesFor(r: Rand, subjects: number[], cats: AssessmentCategory[], weights: CategoryWeights, withComponentWeights: boolean): SubjectGrade[] {
  const grades: SubjectGrade[] = [];
  for (const sid of subjects) {
    if (r() < 0.1) continue; // subject not mapped on this card
    const scores = scoresFor(r, cats, sid * 1000);
    const g = calculateSubjectGrade(sid, scores, weights, withComponentWeights ? COMPONENT_WEIGHTS : undefined);
    if (Object.keys(g.categories).length) grades.push(g);
  }
  return grades;
}

// ─── mismatch collection ─────────────────────────────────────────────────────

class Diffs {
  list: string[] = [];
  checked = 0;
  eq(where: string, legacy: unknown, engine: unknown) {
    this.checked++;
    const same = legacy === engine || (legacy == null && engine == null) || (Number.isNaN(legacy) && Number.isNaN(engine));
    if (!same && this.list.length < 25) this.list.push(`${where}: legacy ${JSON.stringify(legacy)} vs engine ${JSON.stringify(engine)}`);
    else if (!same) this.list.push("…");
  }
}

const okT = (c: TermCell | undefined): OkTermCell | null => (c && c.status === "ok" ? c : null);

function adapterCtx(builder: "normal" | "tvet", scheme: ReportCardScheme, bands: GradeBand[], members: Member[], term: string, extra: Partial<EngineAdapterContext>): EngineAdapterContext {
  return {
    builder,
    weights: gradingOf(scheme).weights,
    scheme,
    bands,
    cohorts: [{ key: "c", members: members.map((m) => ({ cardId: m.cardId, term, behaviour: m.behaviour, grades: m.grades, earlier: m.earlier })) }],
    termIndex,
    isFinal: isFinalTerm,
    weightOf: () => 100,
    categoryOf: () => null,
    ...extra,
  };
}

// ─── Normal ──────────────────────────────────────────────────────────────────

describe("parity: Normal scheme (weighted categories, letter bands)", () => {
  it(`${COHORTS} random cohorts: subject totals, parts, grades, class averages, overall, positions, subject ranks`, () => {
    const r = rng(20261129);
    const d = new Diffs();
    let cells = 0;
    for (let c = 0; c < COHORTS; c++) {
      const scheme: ReportCardScheme = { ...DEFAULT_REPORT_CARD_SCHEME, builder: "normal", category_weights: normalWeights(r), pass_mark: pick(r, [50, 45, 40, 60]) };
      const bands = pick(r, BAND_SETS);
      const { weights } = gradingOf(scheme);
      const subjects = Array.from({ length: int(r, 1, 9) }, (_, i) => 100 + i);
      const n = int(r, 1, 14);
      const withCw = r() < 0.3;
      const members: Member[] = [];
      for (let s = 0; s < n; s++) {
        // ~15% copy an earlier learner's marks, so ranks tie (1, 1, 3).
        const grades = s > 0 && r() < 0.15 ? members[int(r, 0, s - 1)].grades : gradesFor(r, subjects, ["CW", "HW", "MD", "EOT"], weights, withCw);
        members.push({ cardId: 5000 + s, grades, behaviour: null, earlier: [] });
      }
      const cats: Record<number, ModuleCategory | null> = {};
      subjects.forEach((sid) => (cats[sid] = pick(r, ["specific", "general", "complementary", null] as const)));
      const ctx = adapterCtx("normal", scheme, bands, members, "Term 2", { categoryOf: (sid) => cats[sid] });
      const def = schemeToDefinition(scheme, bands, { weights, groups: "rtb" });
      const run = runCohort(ctx, def, ctx.cohorts[0].members);
      const R = run.R;

      // Legacy cohort statistics, as buildCardDocuments computes them.
      const averageOf = (m: Member) => normalAverage(m.grades);
      const avgs = members.map((m) => ({ id: m.cardId, average: averageOf(m) }));
      const ranks = rankAverages(avgs);
      const ranked = avgs.filter((a) => a.average != null);
      const classAvg = ranked.length ? r2(ranked.reduce((a, b) => a + (b.average as number), 0) / ranked.length) : null;

      for (const sid of subjects) {
        const totals = members.map((m) => m.grades.find((g) => g.subject_id === sid)?.total_score ?? null);
        const present = totals.filter((t): t is number => t != null);
        const legacyAvg = present.length ? r2(present.reduce((a, b) => a + b, 0) / present.length) : null;
        d.eq(`c${c} subj ${sid} class avg`, legacyAvg, R.classAvg[String(sid)]?.[2]?.value ?? null);
        const sr = rankValues(members.map((m, i) => ({ id: m.cardId, value: totals[i] })));
        const er = R.subjectPositions[String(sid)]?.[2] ?? null;
        for (const m of members) d.eq(`c${c} subj ${sid} rank card ${m.cardId}`, sr.get(m.cardId) ?? null, er?.ranks[String(m.cardId)] ?? null);
      }
      d.eq(`c${c} class overall`, classAvg, R.classOverall[2]?.value ?? null);

      for (const m of members) {
        const st = R.students.find((x) => x.st.id === m.cardId)!;
        for (const g of m.grades) {
          cells++;
          const cell = okT(st.cells[String(g.subject_id)]?.[2]);
          const w = `c${c} card ${m.cardId} subj ${g.subject_id}`;
          d.eq(`${w} total`, g.total_score, cell ? cell.score_pct : null);
          d.eq(`${w} points`, r2(g.points), cell ? cell.points : null);
          d.eq(`${w} weight_covered`, g.weight_covered, cell ? cell.weight_covered : null);
          for (const k of ["CW", "HW", "MD", "EOT"] as const) d.eq(`${w} ${k}`, g.categories[k]?.scaled_score ?? null, cell?.parts[k]?.mark ?? null);
          const letter = letterFor(g.total_score, bands);
          d.eq(`${w} letter`, letter.letter, cell?.grade?.letter ?? null);
          d.eq(`${w} remark`, letter.remark, cell?.grade?.remark ?? null);
          d.eq(`${w} passed`, g.total_score >= scheme.pass_mark, cell?.grade?.passed ?? null);
          const th = scheme.competence_thresholds[cats[g.subject_id] ?? "specific"] ?? scheme.pass_mark;
          d.eq(`${w} competent`, g.total_score >= th, cell?.grade?.competent ?? null);
        }
        const avg = averageOf(m);
        const summ = st.summary[2] ?? null;
        d.eq(`c${c} card ${m.cardId} average`, avg, summ ? summ.pct : null);
        d.eq(`c${c} card ${m.cardId} band`, avg != null ? letterFor(avg, bands).letter : null, summ?.band?.letter ?? null);
        d.eq(`c${c} card ${m.cardId} total marks`, summ ? r2(m.grades.reduce((a, g) => a + g.total_score, 0)) : null, summ ? summ.total : null);
        d.eq(`c${c} card ${m.cardId} position`, ranks.get(m.cardId) ?? null, R.positions[2]?.ranks[String(m.cardId)] ?? null);
      }
      d.eq(`c${c} positions of`, ranked.length, R.positions[2]?.of ?? 0);
    }
    expect(cells).toBeGreaterThan(COHORTS * 5);
    expect(d.list).toEqual([]);
  });

  it(`${COHORTS} random year cards: mean_of_terms (tm_legacy) = combineAnnualSubjectGrades`, () => {
    const r = rng(77);
    const d = new Diffs();
    for (let c = 0; c < COHORTS; c++) {
      const scheme: ReportCardScheme = { ...DEFAULT_REPORT_CARD_SCHEME, category_weights: normalWeights(r) };
      const bands = pick(r, BAND_SETS);
      const { weights } = gradingOf(scheme);
      const def = schemeToDefinition(scheme, bands, { weights, groups: "rtb" });
      const subjects = Array.from({ length: int(r, 1, 6) }, (_, i) => 300 + i);
      const terms = [1, 2, 3];
      const byTerm: Record<number, SubjectGrade[]> = {};
      const enrolled = terms.filter(() => r() < 0.85);
      if (!enrolled.length) enrolled.push(3);
      for (const t of enrolled) byTerm[t] = gradesFor(r, subjects, ["CW", "HW", "MD", "EOT"], weights, false);
      const marks: Record<number, Record<string, Record<string, number>>> = {};
      for (const t of enrolled) {
        marks[t] = {};
        for (const g of byTerm[t]) marks[t][String(g.subject_id)] = Object.fromEntries(Object.entries(g.categories).map(([k, v]) => [k, v!.avg_percentage]));
      }
      const R = compute(
        def,
        { terms, subjects: subjects.map((sid) => ({ code: String(sid), name: `S${sid}`, group: "specific" })), students: [{ id: 1, enrolled, marks }] },
        { kind: "annual" },
      );
      for (const sid of subjects) {
        const termGrades = enrolled.flatMap((t) => byTerm[t].filter((g) => g.subject_id === sid).map((g) => ({ term: `Term ${t}`, total_score: g.total_score })));
        const cell = R.students[0].annualCells[String(sid)];
        if (!termGrades.length) {
          d.eq(`c${c} subj ${sid} not assessed`, "not_assessed", cell.status);
          continue;
        }
        const legacy = combineAnnualSubjectGrades(sid, termGrades);
        d.eq(`c${c} subj ${sid} annual`, legacy.annual_score, (cell as OkAnnualCell).pct);
        d.eq(`c${c} subj ${sid} terms`, legacy.contributing_terms.length, (cell as OkAnnualCell).terms.length);
      }
    }
    expect(d.list).toEqual([]);
  });
});

// ─── TVET ────────────────────────────────────────────────────────────────────

describe("parity: TVET scheme (RTB / CAMIS, out of the module weight)", () => {
  const WEIGHTS = [20, 30, 37, 40, 50, 60, 75, 80, 100, 120, 12.5, 33.33];

  function runTvet(final: boolean, seed: number) {
    const r = rng(seed);
    const d = new Diffs();
    let cells = 0;
    for (let c = 0; c < COHORTS; c++) {
      const scheme: ReportCardScheme = {
        ...DEFAULT_REPORT_CARD_SCHEME,
        builder: "tvet",
        pass_mark: pick(r, [50, 40]),
        competence_thresholds: { specific: pick(r, [70, 60, 75.5]), general: pick(r, [50, 45]), complementary: pick(r, [50, 40]) },
        tvet: { ...DEFAULT_TVET_OPTIONS, default_module_weight: pick(r, [100, 60]) },
      };
      const bands = pick(r, BAND_SETS);
      const { weights } = gradingOf(scheme);
      const normalW = gradingOf({ ...scheme, builder: "normal" }).weights;
      const subjects = Array.from({ length: int(r, 1, 9) }, (_, i) => 700 + i);
      const W: Record<number, number> = {};
      const cats: Record<number, ModuleCategory | null> = {};
      subjects.forEach((sid) => {
        W[sid] = pick(r, WEIGHTS);
        cats[sid] = pick(r, ["specific", "general", "complementary", null] as const);
      });
      const n = int(r, 1, 12);
      const members: Member[] = [];
      for (let s = 0; s < n; s++) {
        const copy = s > 0 && r() < 0.15 ? members[int(r, 0, s - 1)] : null;
        const grades = copy ? copy.grades : gradesFor(r, subjects, ["FA", "CA", "IA"], weights, r() < 0.3);
        const earlier: Member["earlier"] = [];
        if (final) {
          if (copy) earlier.push(...copy.earlier);
          else
            for (const t of [1, 2]) {
              if (r() < 0.15) continue; // joined mid-year
              // A frozen earlier term may come from a Normal-builder snapshot (CW/HW/MD/EOT categories).
              const frozenNormal = r() < 0.25;
              earlier.push({
                term: `Term ${t}`,
                grades: frozenNormal ? gradesFor(r, subjects, ["CW", "HW", "MD", "EOT"], normalW, false) : gradesFor(r, subjects, ["FA", "CA", "IA"], weights, false),
                behaviour: r() < 0.1 ? null : int(r, 20, 80) / 2,
              });
            }
        }
        members.push({ cardId: 9000 + s, grades, behaviour: r() < 0.1 ? null : int(r, 20, 80) / 2, earlier });
      }
      const term = final ? "Term 3" : pick(r, ["Term 1", "Term 2"]);
      const cur = termIndex(term)!;
      const ctx = adapterCtx("tvet", scheme, bands, members, term, { weightOf: (sid) => W[sid], categoryOf: (sid) => cats[sid] });
      const def = schemeToDefinition(scheme, bands, { weights, groups: "rtb" });
      const run = runCohort(ctx, def, ctx.cohorts[0].members);
      const R = run.R;
      expect(run.final).toBe(final);

      const cellsOf = (grades: SubjectGrade[]) => grades.map((g) => tvetCell(g, W[g.subject_id]));
      const avgOf = (grades: SubjectGrade[]) => tvetTotals(cellsOf(grades)).pct;
      // Current term: positions, class average, subject averages and ranks.
      const avgs = members.map((m) => ({ id: m.cardId, average: avgOf(m.grades) }));
      const ranks = rankAverages(avgs);
      const ranked = avgs.filter((a) => a.average != null);
      d.eq(`c${c} class overall`, ranked.length ? r2(ranked.reduce((a, b) => a + (b.average as number), 0) / ranked.length) : null, R.classOverall[cur]?.value ?? null);
      for (const sid of subjects) {
        const totals = members.map((m) => m.grades.find((g) => g.subject_id === sid)?.total_score ?? null);
        const present = totals.filter((t): t is number => t != null);
        d.eq(`c${c} subj ${sid} class avg`, present.length ? r2(present.reduce((a, b) => a + b, 0) / present.length) : null, R.classAvg[String(sid)]?.[cur]?.value ?? null);
        const sr = rankValues(members.map((m, i) => ({ id: m.cardId, value: totals[i] })));
        for (const m of members) d.eq(`c${c} subj ${sid} rank ${m.cardId}`, sr.get(m.cardId) ?? null, R.subjectPositions[String(sid)]?.[cur]?.ranks[String(m.cardId)] ?? null);
      }

      for (const m of members) {
        const st = R.students.find((x) => x.st.id === m.cardId)!;
        const w = `c${c} card ${m.cardId}`;
        // Every term on the card: module cells and the term totals.
        const termGrades: Array<{ t: number; grades: SubjectGrade[] }> = [...m.earlier.map((e) => ({ t: termIndex(e.term)!, grades: e.grades })), { t: cur, grades: m.grades }];
        for (const { t, grades } of termGrades) {
          const legacyCells: Array<TvetTermCell | null> = [];
          for (const sid of subjects) {
            const g = grades.find((x) => x.subject_id === sid);
            const lc = tvetCell(g, W[sid]);
            legacyCells.push(lc);
            const ec = okT(st.cells[String(sid)]?.[t]);
            cells++;
            d.eq(`${w} T${t} subj ${sid} assessed`, lc != null, ec != null);
            if (!lc || !ec) continue;
            d.eq(`${w} T${t} subj ${sid} fa`, lc.fa, ec.parts.FA?.mark ?? null);
            d.eq(`${w} T${t} subj ${sid} ca`, lc.ca, ec.parts.CA?.mark ?? null);
            d.eq(`${w} T${t} subj ${sid} ia`, lc.ia, ec.parts.IA?.mark ?? null);
            d.eq(`${w} T${t} subj ${sid} to`, lc.to, ec.total);
            d.eq(`${w} T${t} subj ${sid} max`, lc.max, ec.max);
            d.eq(`${w} T${t} subj ${sid} pct`, lc.pct, ec.pct);
          }
          const tt = tvetTotals(legacyCells);
          const s = st.summary[t] ?? null;
          d.eq(`${w} T${t} totals.to`, tt.to, s ? s.total : null);
          d.eq(`${w} T${t} totals.max`, tt.max, s ? s.max : null);
          d.eq(`${w} T${t} totals.pct`, tt.pct, s ? s.pct : null);
          d.eq(`${w} T${t} totals.fa`, tt.fa, s ? (s.parts.FA ?? null) : null);
          d.eq(`${w} T${t} totals.ca`, tt.ca, s ? (s.parts.CA ?? null) : null);
          d.eq(`${w} T${t} totals.ia`, tt.ia, s ? (s.parts.IA ?? null) : null);
        }
        // Current term subject headline mark, grade and competence.
        for (const g of m.grades) {
          const ec = okT(st.cells[String(g.subject_id)]?.[cur]);
          d.eq(`${w} subj ${g.subject_id} total`, g.total_score, ec ? ec.score_pct : null);
          d.eq(`${w} subj ${g.subject_id} points`, r2(g.points), ec ? ec.points : null);
          d.eq(`${w} subj ${g.subject_id} weight_covered`, g.weight_covered, ec ? ec.weight_covered : null);
          d.eq(`${w} subj ${g.subject_id} letter`, letterFor(g.total_score, bands).letter, ec?.grade?.letter ?? null);
          const th = scheme.competence_thresholds[cats[g.subject_id] ?? "specific"] ?? scheme.pass_mark;
          d.eq(`${w} subj ${g.subject_id} competent`, g.total_score >= th, ec?.grade?.competent ?? null);
          d.eq(`${w} subj ${g.subject_id} passed`, g.total_score >= scheme.pass_mark, ec?.grade?.passed ?? null);
        }
        d.eq(`${w} position`, ranks.get(m.cardId) ?? null, R.positions[cur]?.ranks[String(m.cardId)] ?? null);
      }

      if (final) {
        // The year: per module AT over the sum of the term maxima, the card's year totals, the year's position, conduct and the decision.
        const yearOf = (m: Member) => {
          const per = new Map<number, { at: number; max: number }>();
          for (const grades of [...m.earlier.map((e) => e.grades), m.grades])
            for (const x of grades) {
              const cl = tvetCell(x, W[x.subject_id]);
              if (!cl) continue;
              const a = per.get(x.subject_id) ?? { at: 0, max: 0 };
              a.at += cl.to ?? 0;
              a.max += cl.max ?? 0;
              per.set(x.subject_id, a);
            }
          return per;
        };
        const yearTotals = (m: Member) => {
          const per = [...yearOf(m).values()];
          if (!per.length) return { total: null, max: null, pct: null };
          const total = r2(per.reduce((a, x) => a + x.at, 0));
          const max = r2(per.reduce((a, x) => a + x.max, 0));
          return { total, max, pct: max > 0 ? r2((total / max) * 100) : null };
        };
        const yearRanks = rankAverages(members.map((m) => ({ id: m.cardId, average: yearTotals(m).pct })));
        for (const m of members) {
          const st = R.students.find((x) => x.st.id === m.cardId)!;
          const w = `c${c} card ${m.cardId} year`;
          const year = yearOf(m);
          const competence: Array<boolean | null> = [];
          for (const sid of subjects) {
            const a = year.get(sid);
            const ea = st.annualCells[String(sid)];
            const pct = a && a.max > 0 ? r2((a.at / a.max) * 100) : null;
            const th = scheme.competence_thresholds[cats[sid] ?? "specific"] ?? scheme.pass_mark;
            const competent = pct != null ? pct >= th : null;
            competence.push(competent);
            const ok = ea && ea.status === "ok" ? ea : null;
            d.eq(`${w} subj ${sid} at`, a ? r2(a.at) : null, ok ? ok.total : null);
            d.eq(`${w} subj ${sid} max`, a ? r2(a.max) : null, ok ? ok.max : null);
            d.eq(`${w} subj ${sid} pct`, pct, ok ? ok.pct : null);
            d.eq(`${w} subj ${sid} competent`, competent, ok ? (ok.grade?.competent ?? ok.grade?.ok ?? null) : null);
          }
          const yt = yearTotals(m);
          const a = st.summary.annual ?? null;
          d.eq(`${w} total`, yt.total, a ? a.total : null);
          d.eq(`${w} max`, yt.max, a ? a.max : null);
          d.eq(`${w} pct`, yt.pct, a ? a.pct : null);
          d.eq(`${w} position`, yearRanks.get(m.cardId) ?? null, R.positions.annual?.ranks[String(m.cardId)] ?? null);
          const conducts = [...m.earlier.map((e) => e.behaviour), m.behaviour].filter((x): x is number => x != null);
          d.eq(`${w} conduct`, conducts.length ? r2(conducts.reduce((p, q) => p + q, 0) / conducts.length) : null, st.behaviour.annual ?? null);
          d.eq(`${w} decision`, tvetDecision(competence, null), st.decision?.value ?? null);
        }
      }
    }
    expect(cells).toBeGreaterThan(COHORTS * 3);
    expect(d.list).toEqual([]);
  }

  it(`${COHORTS} random Term 1 / Term 2 cohorts: module cells, totals, headline marks, averages, positions`, () => runTvet(false, 4242));
  it(`${COHORTS} random final-term cohorts: earlier terms (incl. frozen Normal snapshots), the year, conduct and the decision`, () => runTvet(true, 31337));
});
