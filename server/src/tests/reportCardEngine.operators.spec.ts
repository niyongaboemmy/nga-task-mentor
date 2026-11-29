/**
 * Report Card Studio engine: the 17 prototype checks, every operator and the
 * compute pipeline (plan section 13, Phase 1). Pure: no database.
 * All learners and schools are invented (presets: Amani Keza, Teta Ineza,
 * Hillside Academy).
 */
import {
  ANNUAL_OPS,
  CHECK_COUNT,
  DATASETS,
  PRESETS,
  TERM_OPS,
  bandFor,
  classMean,
  clone,
  componentPct,
  compute,
  decide,
  fixed2,
  fmt,
  grade,
  legacyRound2,
  presetDefinition,
  rank,
  round,
  runChecks,
  sortBands,
  splitTotal,
  thresholdFor,
  type CohortData,
  type Component,
  type DecisionConfig,
  type GradeConfig,
  type OkAnnualCell,
  type OkTermCell,
  type TermEntry,
  type TermResult,
} from "../vendor/report-card-engine";
import { calculateSubjectGrade, combineAnnualSubjectGrades, type AssessmentScore } from "../services/reportCardGrader.service";

const NORMAL_COMPONENTS: Component[] = [
  { code: "CW", label: "Class work", weight: 15, reads: ["CW"] },
  { code: "HW", label: "Homework", weight: 10, reads: ["HW"] },
  { code: "MD", label: "Mid-term", weight: 25, reads: ["MD"] },
  { code: "EOT", label: "End of term", weight: 50, reads: ["EOT"] },
];
const TVET_COMPONENTS: Component[] = [
  { code: "FA", label: "Formative", weight: 100, reads: ["FA"] },
  { code: "IA", label: "Integrated", weight: 100, reads: ["IA"] },
  { code: "CA", label: "Comprehensive", weight: 100, reads: ["CA"] },
];
const SUBJ = { code: "MAT", name: "Mathematics", group: "core" };
const LEGACY = { legacy: true };

const okT = (c: unknown): OkTermCell => {
  expect(c).toBeDefined();
  expect((c as OkTermCell).status).toBe("ok");
  return c as OkTermCell;
};
const okA = (c: unknown): OkAnnualCell => {
  expect(c).toBeDefined();
  expect((c as OkAnnualCell).status).toBe("ok");
  return c as OkAnnualCell;
};
const term = (t: number, pct: number, total = pct, max = 100): TermEntry => ({
  term: t,
  res: { total, max, pct, score_pct: pct, parts: {}, points: 0, weight_covered: 100, explain: "" } as TermResult,
});

// ─── the 17 prototype checks ─────────────────────────────────────────────────

describe("prototype checks (runChecks)", () => {
  const results = runChecks();
  it(`defines exactly ${CHECK_COUNT} checks`, () => {
    expect(results).toHaveLength(CHECK_COUNT);
    expect(new Set(results.map((r) => r.name)).size).toBe(CHECK_COUNT);
  });
  it.each(results.map((r) => [r.name, r] as const))("%s", (_name, r) => {
    expect({ actual: r.actual, pass: r.pass }).toEqual({ actual: r.actual, pass: true });
    expect(r.expected).not.toBe("");
  });
});

// ─── componentPct ────────────────────────────────────────────────────────────

describe("componentPct", () => {
  const md: Component = { code: "MD", label: "Mid", weight: 25, reads: ["MD", "FA"] };
  it("is the mean of the stored categories it reads", () => {
    expect(componentPct(md, { MD: 60, FA: 80 })).toBe(70);
  });
  it("counts an absent mark (stored 0) as 0", () => {
    expect(componentPct(md, { MD: 0, FA: 80 })).toBe(40);
    expect(componentPct(md, { MD: 0 })).toBe(0);
  });
  it("leaves an exempt mark (null / undefined / NaN) out", () => {
    expect(componentPct(md, { MD: null, FA: 80 })).toBe(80);
    expect(componentPct(md, { MD: undefined, FA: 80 })).toBe(80);
    expect(componentPct(md, { MD: NaN, FA: 80 })).toBe(80);
    expect(componentPct(md, { MD: null })).toBeNull();
    expect(componentPct(md, null)).toBeNull();
    expect(componentPct(md, undefined)).toBeNull();
  });
  it("reads its own code when reads is empty", () => {
    expect(componentPct({ code: "CW", label: "x", weight: 1, reads: [] }, { CW: 55 })).toBe(55);
  });
});

// ─── term operators ──────────────────────────────────────────────────────────

describe("term operator weighted_mean", () => {
  const op = TERM_OPS.weighted_mean;
  it("weights every component when all have marks", () => {
    const r = op(NORMAL_COMPONENTS, { CW: 80, HW: 70, MD: 60, EOT: 90 }, { op: "weighted_mean", scale_to: 100 }, SUBJ)!;
    // 80×15 + 70×10 + 60×25 + 90×50 = 7900 / 100
    expect(r.pct).toBeCloseTo(79, 10);
    expect(r.total).toBeCloseTo(79, 10);
    expect(r.max).toBe(100);
    expect(r.weight_covered).toBe(100);
    expect(r.points).toBeCloseTo(79, 10);
    expect(r.parts.EOT).toEqual({ pct: 90, mark: 45, max: 50 });
    expect(r.explain).toContain("÷ 100");
    expect(r.explain).not.toContain("assessed weight only");
  });
  it("scores a partial term over the weight assessed (TM #117)", () => {
    const r = op(NORMAL_COMPONENTS, { CW: 80, HW: 70, MD: null, EOT: null }, { op: "weighted_mean" }, SUBJ)!;
    expect(r.pct).toBeCloseTo(76, 10);
    expect(r.weight_covered).toBe(25);
    expect(r.points).toBeCloseTo(19, 10);
    expect(r.explain).toContain("assessed weight only, of 100");
    expect(Object.keys(r.parts)).toEqual(["CW", "HW"]);
  });
  it("shows the total out of scale_to", () => {
    const r = op(NORMAL_COMPONENTS, { CW: 50, HW: 50, MD: 50, EOT: 50 }, { op: "weighted_mean", scale_to: 40 }, SUBJ)!;
    expect(r.pct).toBe(50);
    expect(r.total).toBe(20);
    expect(r.max).toBe(40);
  });
  it("returns null when no component has a mark", () => {
    expect(op(NORMAL_COMPONENTS, { CW: null, HW: null, MD: null, EOT: null }, { op: "weighted_mean" }, SUBJ)).toBeNull();
  });
  it("falls back to the plain mean when the marked components weigh 0", () => {
    const zero = NORMAL_COMPONENTS.map((c) => ({ ...c, weight: c.code === "CW" || c.code === "HW" ? 0 : c.weight }));
    const r = op(zero, { CW: 80, HW: 60, MD: null, EOT: null }, { op: "weighted_mean" }, SUBJ)!;
    expect(r.pct).toBe(70);
    expect(r.weight_covered).toBe(0);
    // Legacy grader gives 0 in that case (points / 0 weight is not computed).
    const l = op(zero, { CW: 80, HW: 60, MD: null, EOT: null }, { op: "weighted_mean" }, SUBJ, LEGACY)!;
    expect(l.pct).toBe(0);
  });
  it("tm_legacy rounds each part with toFixed(2), exactly like calculateSubjectGrade", () => {
    const pcts = { CW: 33.3333, HW: 66.6667, MD: 41.6667, EOT: 87.4999 };
    const r = op(NORMAL_COMPONENTS, pcts, { op: "weighted_mean" }, SUBJ, LEGACY)!;
    const scores: AssessmentScore[] = (Object.keys(pcts) as Array<keyof typeof pcts>).map((k, i) => ({
      assessment_id: i + 1,
      assessment_type: "manual",
      category: k,
      raw_score: pcts[k],
      max_score: 100,
    }));
    const g = calculateSubjectGrade(1, scores);
    expect(r.pct).toBe(g.total_score);
    expect(r.points).toBe(g.points);
    expect(r.parts.CW.mark).toBe(g.categories.CW!.scaled_score);
    expect(r.parts.EOT.mark).toBe(g.categories.EOT!.scaled_score);
    // The engine (no compat) does not round the parts.
    const e = op(NORMAL_COMPONENTS, pcts, { op: "weighted_mean" }, SUBJ)!;
    expect(e.parts.CW.mark).toBeCloseTo(4.999995, 9);
  });
});

describe("term operator sum_scaled (TVET)", () => {
  const op = TERM_OPS.sum_scaled;
  const W30 = { ...SUBJ, weight: 30 };
  it("scales each component to the module weight and adds them up", () => {
    const r = op(TVET_COMPONENTS, { FA: 75, IA: null, CA: 91.6667 }, { op: "sum_scaled" }, W30)!;
    expect(r.parts.FA.mark).toBe(22.5);
    expect(r.parts.CA.mark).toBe(27.5);
    expect(r.total).toBe(50);
    expect(r.max).toBe(60);
    expect(r.weight_covered).toBe(200);
    expect(r.pct).toBeCloseTo((50 / 60) * 100, 10);
  });
  it("adds W to the maximum for every component assessed (IA once)", () => {
    const r = op(TVET_COMPONENTS, { FA: 80, IA: 90, CA: 70 }, { op: "sum_scaled" }, { ...SUBJ, weight: 80 })!;
    expect(r.max).toBe(240);
    expect(r.total).toBe(64 + 72 + 56);
  });
  it("uses default_weight when the subject has none, else 100", () => {
    expect(op(TVET_COMPONENTS, { FA: 50 }, { op: "sum_scaled", default_weight: 40 }, { ...SUBJ, weight: null })!.max).toBe(40);
    expect(op(TVET_COMPONENTS, { FA: 50 }, { op: "sum_scaled" }, SUBJ)!.max).toBe(100);
  });
  it("returns null when nothing is assessed", () => {
    expect(op(TVET_COMPONENTS, { FA: null, IA: null, CA: null }, { op: "sum_scaled" }, W30)).toBeNull();
  });
  it("tm_legacy: score_pct is the equal-weight mean of the component % (historic module mark)", () => {
    const r = op(TVET_COMPONENTS, { FA: 66.666, IA: null, CA: 33.335 }, { op: "sum_scaled" }, { ...SUBJ, weight: 37 }, LEGACY)!;
    expect(r.score_pct).toBe(fixed2((fixed2(66.666) + fixed2(33.335)) / 2));
    expect(r.pct).toBe(legacyRound2((r.total / r.max) * 100));
    // Without compat score_pct equals pct.
    const e = op(TVET_COMPONENTS, { FA: 66.666, CA: 33.335 }, { op: "sum_scaled" }, { ...SUBJ, weight: 37 })!;
    expect(e.score_pct).toBe(e.pct);
  });
});

// ─── annual operators ────────────────────────────────────────────────────────

describe("annual operators", () => {
  it("sum_of_terms adds the terms over the sum of their maxima", () => {
    const r = ANNUAL_OPS.sum_of_terms([term(1, 79), term(2, 73), term(3, 88)], { op: "sum_of_terms" });
    expect(r.total).toBe(240);
    expect(r.max).toBe(300);
    expect(r.pct).toBe(80);
    expect(r.terms).toEqual([1, 2, 3]);
  });
  it("sum_of_terms: a term not enrolled drops out of the maximum", () => {
    const r = ANNUAL_OPS.sum_of_terms([term(2, 39), term(3, 49)], { op: "sum_of_terms" });
    expect(r.total).toBe(88);
    expect(r.max).toBe(200);
    expect(r.pct).toBe(44);
  });
  it("mean_of_terms is the mean of the term % (legacy = combineAnnualSubjectGrades)", () => {
    const r = ANNUAL_OPS.mean_of_terms([term(1, 70.33), term(2, 81.17)], { op: "mean_of_terms" }, LEGACY);
    const legacy = combineAnnualSubjectGrades(1, [
      { term: "Term 1", total_score: 70.33 },
      { term: "Term 2", total_score: 81.17 },
    ]);
    expect(r.pct).toBe(legacy.annual_score);
    expect(r.max).toBe(100);
  });
  it("mean_of_terms scales to scale_to", () => {
    const r = ANNUAL_OPS.mean_of_terms([term(1, 60), term(2, 80)], { op: "mean_of_terms", scale_to: 20 });
    expect(r.pct).toBe(70);
    expect(r.total).toBe(14);
    expect(r.max).toBe(20);
  });
  it("weighted_terms 30 / 30 / 40", () => {
    const r = ANNUAL_OPS.weighted_terms([term(1, 60), term(2, 70), term(3, 80)], { op: "weighted_terms", term_weights: { 1: 30, 2: 30, 3: 40 } });
    expect(r.pct).toBeCloseTo(71, 10);
  });
  it("weighted_terms rescales over the terms present", () => {
    const r = ANNUAL_OPS.weighted_terms([term(2, 70), term(3, 80)], { op: "weighted_terms", term_weights: { 1: 30, 2: 30, 3: 40 } });
    expect(r.pct).toBeCloseTo((70 * 30 + 80 * 40) / 70, 10);
  });
  it("weighted_terms with every weight 0 falls back to the plain mean", () => {
    const r = ANNUAL_OPS.weighted_terms([term(1, 60), term(2, 80)], { op: "weighted_terms", term_weights: { 1: 0, 2: 0 } });
    expect(r.pct).toBe(70);
  });
  it("weighted_terms: a 0 weight leaves the term out; negative / invalid weights count as 0; a missing weight counts 1", () => {
    expect(ANNUAL_OPS.weighted_terms([term(1, 60), term(2, 80)], { op: "weighted_terms", term_weights: { 1: 0, 2: 5 } }).pct).toBe(80);
    expect(ANNUAL_OPS.weighted_terms([term(1, 60), term(2, 80)], { op: "weighted_terms", term_weights: { 1: -3, 2: 1 } }).pct).toBe(80);
    expect(ANNUAL_OPS.weighted_terms([term(1, 60), term(2, 80)], { op: "weighted_terms", term_weights: { 1: NaN, 2: 1 } }).pct).toBe(80);
    expect(ANNUAL_OPS.weighted_terms([term(1, 60), term(2, 80)], { op: "weighted_terms", term_weights: { 1: 3 } }).pct).toBe(65);
    expect(ANNUAL_OPS.weighted_terms([term(1, 60), term(2, 80)], { op: "weighted_terms" }).pct).toBe(70);
  });
});

// ─── grades ──────────────────────────────────────────────────────────────────

describe("grades", () => {
  const bands = clone(PRESETS.normal.calculation.grade.bands);
  const band: GradeConfig = { type: "band", bands, pass_mark: 50 };
  it("sortBands orders high to low without mutating", () => {
    const shuffled = [bands[3], bands[0], bands[5], bands[1], bands[4], bands[2]];
    const before = JSON.stringify(shuffled);
    expect(sortBands(shuffled).map((b) => b.letter)).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(JSON.stringify(shuffled)).toBe(before);
  });
  it("bandFor picks the band by its inclusive lower bound, unsorted input too", () => {
    const shuffled = [bands[3], bands[0], bands[5], bands[1], bands[4], bands[2]];
    expect(bandFor(shuffled, 80)!.letter).toBe("A");
    expect(bandFor(shuffled, 79.99)!.letter).toBe("B");
    expect(bandFor(shuffled, 0)!.letter).toBe("F");
  });
  it("bandFor grades the 2-decimal value the card prints (79.995 → 80.00 → A)", () => {
    expect(bandFor(bands, 79.995)!.letter).toBe("A");
    expect(bandFor(bands, 79.994)!.letter).toBe("B");
  });
  it("bandFor falls back to the lowest band below every band; null without bands or %", () => {
    expect(bandFor([{ letter: "P", min: 50 }, { letter: "Q", min: 20 }], 5)!.letter).toBe("Q");
    expect(bandFor([], 50)).toBeNull();
    expect(bandFor(undefined, 50)).toBeNull();
    expect(bandFor(bands, null)).toBeNull();
  });
  it("band grade: letter, remark, pass at the pass mark", () => {
    const g = grade(band, 50, SUBJ)!;
    expect(g).toMatchObject({ label: "D", letter: "D", ok: true, passed: true, remark: "Satisfactory" });
    expect(g.competent).toBeUndefined();
    expect(grade(band, 49.99, SUBJ)!).toMatchObject({ label: "E", ok: false, passed: false });
    expect(grade(band, null, SUBJ)).toBeNull();
  });
  it("band grade with thresholds also reports competence per group", () => {
    const g = grade({ ...band, thresholds: { core: 70 } }, 65, SUBJ)!;
    expect(g).toMatchObject({ passed: true, competent: false, threshold: 70 });
  });
  it("competence: the pass line of the subject's group", () => {
    const cfg: GradeConfig = { type: "competence", bands, thresholds: { specific: 70, general: 50, complementary: 50 }, default_threshold: 60 };
    expect(grade(cfg, 69.99, { group: "specific" })).toMatchObject({ label: "NYC", ok: false, competent: false, threshold: 70 });
    expect(grade(cfg, 70, { group: "specific" })).toMatchObject({ label: "C", ok: true, competent: true });
    expect(grade(cfg, 50, { group: "general" })).toMatchObject({ label: "C", threshold: 50 });
    expect(grade(cfg, 55, { group: "unknown_group" })).toMatchObject({ label: "NYC", threshold: 60 });
    expect(grade(cfg, 69.995, { group: "specific" })!.label).toBe("C"); // 2-decimal value 70.00
    expect(grade(cfg, 85, { group: "specific" })!.letter).toBe("A");
  });
  it("thresholdFor: group, then default, then 50", () => {
    expect(thresholdFor({ type: "competence", bands: [], thresholds: { a: 65 } }, { group: "a" })).toBe(65);
    expect(thresholdFor({ type: "competence", bands: [], thresholds: { a: 65 }, default_threshold: 40 }, { group: "b" })).toBe(40);
    expect(thresholdFor({ type: "competence", bands: [] }, { group: "b" })).toBe(50);
  });
});

// ─── rank, class mean, rounding ──────────────────────────────────────────────

describe("rank and class statistics", () => {
  it("ties share a place and the next place skips (1, 1, 3)", () => {
    const r = rank([
      { id: 1, value: 80 },
      { id: 2, value: 90 },
      { id: 3, value: 90 },
      { id: 4, value: 70 },
      { id: 5, value: null },
    ]);
    expect(r.ranks).toEqual({ "2": 1, "3": 1, "1": 3, "4": 4 });
    expect(r.of).toBe(4);
    expect(r.ranks["5"]).toBeUndefined();
  });
  it("values equal to 4 decimals share a place; different at 2 decimals do not", () => {
    expect(rank([{ id: "a", value: 75.00001 }, { id: "b", value: 75.00002 }]).ranks).toEqual({ a: 1, b: 1 });
    expect(rank([{ id: "a", value: 75.01 }, { id: "b", value: 75.02 }]).ranks).toEqual({ b: 1, a: 2 });
  });
  it("an all-tied class all ranks first", () => {
    expect(Object.values(rank([1, 2, 3, 4].map((id) => ({ id, value: 60 }))).ranks)).toEqual([1, 1, 1, 1]);
  });
  it("classMean: mean of values, null when empty, legacy-rounded under compat", () => {
    expect(classMean([], "x")).toBeNull();
    expect(classMean([70, 80, 81], "x")!.value).toBeCloseTo(77, 10);
    expect(classMean([70.111, 80.222], "x", LEGACY)!.value).toBe(75.17);
    expect(classMean([1, 2], "x")!.n).toBe(2);
  });
  it("round is half-up with a nudge (1.005 → 1.01); legacy rounding is plain Math.round", () => {
    expect(round(1.005, 2)).toBe(1.01);
    expect(legacyRound2(1.005)).toBe(1); // binary 1.00499999...
    expect(round(-1.005, 2)).toBe(-1.01);
    expect(round(null)).toBeNull();
    expect(round(Infinity)).toBeNull();
    expect(fixed2(2.675)).toBe(2.67);
  });
  it("fmt honours the template's number styles", () => {
    expect(fmt(92.5, "auto1")).toBe("92.5");
    expect(fmt(79, "auto1")).toBe("79");
    expect(fmt(79, "fixed2")).toBe("79.00");
    expect(fmt(79.6, "int")).toBe("80");
    expect(fmt(null)).toBe("");
  });
});

// ─── decisions ───────────────────────────────────────────────────────────────

describe("decide", () => {
  const passG = { label: "D", ok: true, remark: "", explain: "" };
  const failG = { label: "F", ok: false, remark: "", explain: "" };
  const rule = (r: DecisionConfig["rule"], threshold?: number): DecisionConfig => ({ mode: "rule", on: "annual", options: ["Promoted", "Repeat"], rule: r, threshold });
  it("mode none decides nothing", () => {
    expect(decide({ mode: "none", on: "annual", options: [] }, { grades: [], overallPct: 90 })).toBeNull();
  });
  it("manual: the approved decision, or nothing yet", () => {
    const d: DecisionConfig = { mode: "manual", on: "annual", options: ["Promoted", "Repeat"] };
    expect(decide(d, { manual: "Repeat", grades: [], overallPct: 90 })!.value).toBe("Repeat");
    expect(decide(d, { manual: null, grades: [], overallPct: 90 })!.value).toBeNull();
  });
  it("all_passed: first option when every subject passes, second otherwise, none without results", () => {
    expect(decide(rule("all_passed"), { grades: [passG, passG, null], overallPct: 40 })!.value).toBe("Promoted");
    const f = decide(rule("all_passed"), { grades: [passG, failG, failG], overallPct: 90 })!;
    expect(f.value).toBe("Repeat");
    expect(f.explain).toContain("2 subject(s)");
    expect(decide(rule("all_passed"), { grades: [null, undefined], overallPct: 90 })!.value).toBeNull();
  });
  it("average_at_least: compares the overall % with the threshold (default 50)", () => {
    expect(decide(rule("average_at_least", 60), { grades: [], overallPct: 60 })!.value).toBe("Promoted");
    expect(decide(rule("average_at_least", 60), { grades: [], overallPct: 59.99 })!.value).toBe("Repeat");
    expect(decide(rule("average_at_least"), { grades: [], overallPct: 50 })!.value).toBe("Promoted");
    expect(decide(rule("average_at_least"), { grades: [], overallPct: null })!.value).toBeNull();
  });
  it("an approved manual decision overrides the rule; blank text does not", () => {
    const o = decide(rule("all_passed"), { manual: "  Repeat ", grades: [passG], overallPct: 99 })!;
    expect(o.value).toBe("Repeat");
    expect(o.explain).toContain("overrides the rule");
    expect(decide(rule("all_passed"), { manual: "   ", grades: [passG], overallPct: 99 })!.value).toBe("Promoted");
  });
});

// ─── compute pipeline ────────────────────────────────────────────────────────

describe("compute", () => {
  const subjects = [
    { code: "A", name: "Alpha", group: "core" },
    { code: "B", name: "Beta", group: "core" },
    { code: "C", name: "Gamma", group: "non_core" },
  ];
  const cohort = (): CohortData => ({
    terms: [1, 2, 3],
    subjects,
    students: [
      { id: 1, name: "Amani Keza", marks: { 1: { A: splitTotal(80), B: splitTotal(60), C: splitTotal(90) }, 2: { A: splitTotal(70), B: splitTotal(70) }, 3: { A: splitTotal(90) } }, behaviour: { 1: 30, 2: 35, 3: 37 } },
      { id: 2, name: "Teta Ineza", enrolled: [2, 3], marks: { 2: { A: splitTotal(50), B: splitTotal(40) }, 3: { A: splitTotal(60), B: splitTotal(55) } } },
      { id: 3, name: "Ganza Mugabo", marks: { 1: { A: { CW: 0, HW: 0, MD: 0, EOT: 0 } } } },
    ],
  });

  it("counts an absent (0) mark as 0 and leaves an exempt one out", () => {
    const def = presetDefinition("normal");
    const data: CohortData = {
      terms: [1],
      subjects: [subjects[0]],
      students: [
        { id: 1, marks: { 1: { A: { CW: 0, HW: 100, MD: 100, EOT: 100 } } } },
        { id: 2, marks: { 1: { A: { CW: null, HW: 100, MD: 100, EOT: 100 } } } },
      ],
    };
    const R = compute(def, data, { kind: "termly", term: 1 });
    expect(okT(R.students[0].cells.A[1]).pct).toBeCloseTo(85, 10);
    const exempt = okT(R.students[1].cells.A[1]);
    expect(exempt.pct).toBe(100);
    expect(exempt.weight_covered).toBe(85);
  });

  it("marks not-enrolled terms and leaves them out of the year", () => {
    const def = presetDefinition("cambridge");
    const R = compute(def, cohort(), { kind: "annual" });
    const teta = R.students[1];
    expect(teta.cells.A[1]).toEqual({ status: "not_enrolled" });
    const a = okA(teta.annualCells.A);
    expect(a.terms).toEqual([2, 3]);
    expect(a.max).toBe(200);
    expect(a.total).toBeCloseTo(110, 9);
  });

  it("an enrolled term without marks is not assessed (not enrolled is different)", () => {
    const R = compute(presetDefinition("cambridge"), cohort(), { kind: "termly", term: 3 });
    expect(R.students[0].cells.C[3]).toEqual({ status: "not_assessed" });
    expect(R.students[0].annualCells).toEqual({});
  });

  it("a term card holds only its own term", () => {
    const R = compute(presetDefinition("normal"), cohort(), { kind: "termly", term: 2 });
    expect(R.periods).toEqual([2]);
    expect(R.annual).toBe(false);
    expect(Object.keys(R.students[0].cells.A)).toEqual(["2"]);
    expect(R.students[0].summary.annual).toBeUndefined();
  });

  it("leaves a group that does not count out of the overall average", () => {
    const def = presetDefinition("normal");
    def.structure.subject_groups = [
      { key: "core", label: "Core", counts_in_average: true },
      { key: "non_core", label: "Other", counts_in_average: false },
    ];
    const R = compute(def, cohort(), { kind: "termly", term: 1 });
    const s = R.students[0].summary[1]!;
    expect(s.n).toBe(2);
    expect(s.pct).toBeCloseTo(70, 9);
  });

  it("overall equal = plain mean of subject %, by_max = Σ totals ÷ Σ maxima", () => {
    const tv = presetDefinition("tvet");
    const data: CohortData = {
      terms: [1],
      subjects: [
        { code: "X", name: "X", group: "specific", weight: 30 },
        { code: "Y", name: "Y", group: "general", weight: 90 },
      ],
      students: [{ id: 1, marks: { 1: { X: { FA: 100, CA: 100 }, Y: { FA: 50, CA: 50 } } } }],
    };
    const R = compute(tv, data, { kind: "termly", term: 1 });
    // (60 + 90) / (60 + 180) = 62.5% (an equal mean would be 75%).
    expect(R.students[0].summary[1]!.pct).toBeCloseTo(62.5, 9);
    expect(R.students[0].summary[1]!.parts.FA).toBe(75);
  });

  it("ranks on the overall % with ties sharing a place; positions empty when ranking is off", () => {
    const def = presetDefinition("normal");
    const data: CohortData = {
      terms: [1],
      subjects: [subjects[0]],
      students: [70, 90, 90, 60].map((v, i) => ({ id: i + 1, marks: { 1: { A: splitTotal(v) } } })),
    };
    const R = compute(def, data, { kind: "termly", term: 1 });
    expect(R.positions[1]!.ranks).toEqual({ "2": 1, "3": 1, "1": 3, "4": 4 });
    def.calculation.rank.enabled = false;
    expect(compute(def, data, { kind: "termly", term: 1 }).positions).toEqual({});
  });

  it("per-subject positions only when rank.per_subject is on", () => {
    const def = presetDefinition("normal");
    const R1 = compute(def, cohort(), { kind: "termly", term: 2 });
    expect(R1.subjectPositions.A[2]).toBeUndefined();
    def.calculation.rank.per_subject = true;
    const R2 = compute(def, cohort(), { kind: "termly", term: 2 });
    expect(R2.subjectPositions.A[2]!.ranks).toEqual({ "1": 1, "2": 2 });
    expect(R2.subjectPositions.C[2]).toBeNull();
  });

  it("class averages read each learner's headline % (absent learners excluded)", () => {
    const R = compute(presetDefinition("normal"), cohort(), { kind: "termly", term: 1 });
    // Amani 80, Ganza 0; Teta not enrolled.
    expect(R.classAvg.A[1]!.value).toBeCloseTo(40, 9);
    expect(R.classAvg.A[1]!.n).toBe(2);
    expect(R.classAvg.B[1]!.n).toBe(1);
  });

  it("conduct on the year card is the mean of the terms (1 decimal; legacy 2-decimal)", () => {
    const def = presetDefinition("tvet");
    const data = cohort();
    data.students[0].behaviour = { 1: 30, 2: 35, 3: 36 };
    data.subjects = data.subjects.map((s) => ({ ...s, weight: 50 }));
    expect(compute(def, data, { kind: "annual" }).students[0].behaviour.annual).toBe(33.7);
    def.calculation.compat = "tm_legacy";
    expect(compute(def, data, { kind: "annual" }).students[0].behaviour.annual).toBe(33.67);
  });

  it("decision on the year card only (on: annual); rule with approved override; on: term prints every term", () => {
    const def = presetDefinition("normal");
    def.calculation.decision = { mode: "rule", on: "annual", options: ["Promoted", "Repeat"], rule: "average_at_least", threshold: 60 };
    const data = cohort();
    expect(compute(def, data, { kind: "termly", term: 1 }).students[0].decision).toBeNull();
    const ann = compute(def, data, { kind: "annual" });
    expect(ann.students[0].decision!.value).toBe("Promoted");
    expect(ann.students[1].decision!.value).toBe("Repeat");
    data.students[1].decision = "Promoted";
    expect(compute(def, data, { kind: "annual" }).students[1].decision!.value).toBe("Promoted");
    def.calculation.decision.on = "term";
    expect(compute(def, cohort(), { kind: "termly", term: 1 }).students[0].decision!.value).toBe("Promoted");
  });

  it("manual decisions come from the class teacher / reviewer", () => {
    const def = presetDefinition("cambridge");
    const R = compute(def, DATASETS.primary, { kind: "annual" });
    expect(R.students.find((s) => s.st.name === "Amani Keza")!.decision!.value).toBe("Promoted");
  });

  it("throws on an unknown operator", () => {
    const def = presetDefinition("normal");
    (def.calculation.term_total as { op: string }).op = "median";
    expect(() => compute(def, cohort(), { kind: "termly", term: 1 })).toThrow(/Unknown term operator/);
    const def2 = presetDefinition("normal");
    (def2.calculation.annual as { op: string }).op = "best_term";
    expect(() => compute(def2, cohort(), { kind: "annual" })).toThrow(/Unknown annual operator/);
    expect(() => compute(def2, cohort(), { kind: "termly", term: 1 })).not.toThrow();
  });

  it("is deterministic and does not mutate its inputs", () => {
    const def = presetDefinition("tvet");
    const data = clone(DATASETS.tvet);
    const d0 = JSON.stringify(def);
    const c0 = JSON.stringify(data);
    const a = compute(def, data, { kind: "annual" });
    const b = compute(def, data, { kind: "annual" });
    expect(JSON.stringify(a.students)).toBe(JSON.stringify(b.students));
    expect(JSON.stringify(def)).toBe(d0);
    expect(JSON.stringify(data)).toBe(c0);
  });

  it("every preset computes every card of its sample class without errors", () => {
    for (const k of ["normal", "tvet", "cambridge"] as const) {
      const def = presetDefinition(k);
      const data = DATASETS[(def.dataset as "primary" | "tvet") || "primary"];
      for (const view of [{ kind: "termly" as const, term: 1 }, { kind: "termly" as const, term: 3 }, { kind: "annual" as const }]) {
        const R = compute(def, data, view);
        for (const s of R.students)
          for (const k2 of Object.keys(s.summary)) {
            const v = s.summary[k2 as unknown as number];
            if (v) expect(Number.isFinite(v.pct)).toBe(true);
          }
      }
    }
  });
});
