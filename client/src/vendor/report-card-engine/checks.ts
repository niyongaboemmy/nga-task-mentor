// DO NOT EDIT - synced from shared/report-card-engine/src/checks.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:16cce3c3dd2735388dee7da6bfd401580a7c6691d9a2ab294722a513a8b3d6a1
/**
 * The 17 prototype checks: the engine against numbers printed on real cards
 * (invented learners, real mark patterns). Pure; a test suite or the CLI
 * (scripts/report-card-engine-checks.cjs) runs them.
 */

import { compute } from "./compute";
import { fmt } from "./format";
import { DATASETS, PRESETS, PRESET_KEYS, clone, splitTotal } from "./presets";
import { problemMessages, validate } from "./validate";
import type { CohortData, OkAnnualCell, OkTermCell, StudentResult, TermCell } from "./types";

export interface CheckResult {
  name: string;
  expected: string;
  actual: string;
  pass: boolean;
  source: string;
}

const ok = (c: unknown): c is OkTermCell & OkAnnualCell => !!c && (c as TermCell).status === "ok";

export function runChecks(): CheckResult[] {
  const out: CheckResult[] = [];
  const near = (a: number | null | undefined, b: number, d = 0.01) => a != null && Math.abs(a - b) <= d;
  const add = (name: string, expected: string, actual: string, pass: boolean, source: string) => out.push({ name, expected, actual, pass, source });
  const guard = (name: string, source: string, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      add(name, "no error", `threw: ${e instanceof Error ? e.message : String(e)}`, false, source);
    }
  };
  const pct = (s: StudentResult, k: number | "annual") => (s.summary[k] ? s.summary[k]!.pct : null);

  guard("Cambridge annual (Sample G1 / G6)", "Sample G1", () => {
    const cam = clone(PRESETS.cambridge);
    const prim = DATASETS.primary;
    const ann = compute(cam, prim, { kind: "annual" });
    const s1 = ann.students.find((s) => s.st.id === 1)!;
    const s2 = ann.students.find((s) => s.st.id === 2)!;
    const cod = s1.annualCells.COD;
    if (!ok(cod)) throw new Error("annual Coding not computed");
    add("Annual Coding = 79 + 73 + 88 out of 300, grade A", "240 / 300 · A", `${fmt(cod.total, "auto1")} / ${cod.max} · ${cod.grade!.label}`, cod.total === 240 && cod.max === 300 && cod.grade!.label === "A", "Sample G1");
    const mus = s1.annualCells.MUS;
    if (!ok(mus)) throw new Error("annual Music not computed");
    add("Annual Music 208 / 300 = 69.33% → C", "208 / 300 · C", `${fmt(mus.total, "auto1")} / ${mus.max} · ${mus.grade!.label}`, mus.total === 208 && mus.grade!.label === "C", "Sample G1");
    for (const [t, exp] of [
      [1, 73.33],
      [2, 78],
      [3, 82.33],
    ] as Array<[number, number]>) {
      const v = pct(s1, t);
      add(`Term ${t} overall average (plain mean of 9 subjects)`, `${exp}%`, `${fmt(v)}%`, near(v, exp), "Sample G1");
    }
    add("Annual overall average = 2103 / 2700", "77.89%", `${fmt(pct(s1, "annual"))}%`, near(pct(s1, "annual"), 77.89), "Sample G1");
    const m2 = s2.annualCells.MAT;
    if (!ok(m2)) throw new Error("annual Maths (G6) not computed");
    add("Term 1 not enrolled: annual Maths 39 + 49 out of 200 → E", "88 / 200 · E", `${fmt(m2.total, "auto1")} / ${m2.max} · ${m2.grade!.label}`, m2.total === 88 && m2.max === 200 && m2.grade!.label === "E", "Sample G6");
    add("Not-enrolled learner's annual overall = 1226 / 1800", "68.11%", `${fmt(pct(s2, "annual"))}%`, near(pct(s2, "annual"), 68.11), "Sample G6");
    const st = s2.cells.COD[1].status;
    add("Term 1 cell is marked not enrolled", "not_enrolled", st, st === "not_enrolled", "Sample G6");
  });

  guard("Cambridge Sample G8", "Sample G8", () => {
    const cam = clone(PRESETS.cambridge);
    // 13 subjects, core and non-core counted the same; a decimal term mark.
    const g8 = [79, 71, 97, 87, 72, 56, 74, 94, 89, 90, 88, 83, 87];
    const marks1: Record<string, Record<string, number>> = {};
    g8.forEach((v, i) => (marks1["S" + i] = splitTotal(v)));
    const g8data: CohortData = {
      terms: [1],
      subjects: g8.map((_, i) => ({ code: "S" + i, name: "S" + i, group: i < 8 ? "core" : "non_core" })),
      students: [{ id: 1, enrolled: [1], marks: { 1: marks1 } }],
    };
    const g8r = compute(cam, g8data, { kind: "termly", term: 1 });
    const v = pct(g8r.students[0], 1);
    add("13 subjects, core = non-core: 1067 / 13", "82.08%", `${fmt(v)}%`, near(v, 82.08), "Sample G8");
    const dec: CohortData = {
      terms: [1, 2, 3],
      subjects: [{ code: "C", name: "Coding", group: "core" }],
      students: [{ id: 1, enrolled: [1, 2, 3], marks: { 1: { C: splitTotal(97) }, 2: { C: splitTotal(91) }, 3: { C: splitTotal(92.5) } } }],
    };
    const decR = compute(cam, dec, { kind: "annual" }).students[0].annualCells.C;
    if (!ok(decR)) throw new Error("annual Coding (G8) not computed");
    add("Decimal term mark kept: 97 + 91 + 92.5 → A*", "280.5 / 300 · A*", `${fmt(decR.total, "auto1")} / ${decR.max} · ${decR.grade!.label}`, near(decR.total, 280.5) && decR.grade!.label === "A*", "Sample G8");
  });

  guard("TVET sample", "TVET sample", () => {
    // TVET maths from the issued Level 3 card.
    const tv = clone(PRESETS.tvet);
    const tvR = compute(tv, DATASETS.tvet, { kind: "annual" });
    const d0 = tvR.students[0];
    const eng = d0.cells.CCMEN302[1];
    if (!ok(eng)) throw new Error("Term 1 English not computed");
    add(
      "TVET W 30: FA 75% → 22.5, CA → 27.5, TO 50 / 60",
      "22.5 + 27.5 = 50 / 60",
      `${eng.parts.FA.mark} + ${eng.parts.CA.mark} = ${eng.total} / ${eng.max}`,
      eng.parts.FA.mark === 22.5 && eng.parts.CA.mark === 27.5 && eng.total === 50 && eng.max === 60,
      "TVET sample",
    );
    const be = d0.annualCells.SWDBE302;
    if (!ok(be)) throw new Error("annual Backend not computed");
    add(
      "TVET W 80 with IA once: AT = Σ TO out of 560",
      "477.9 / 560 = 85.34% · C",
      `${fmt(be.total, "auto2")} / ${be.max} = ${fmt(be.pct)}% · ${be.grade!.label}`,
      near(be.total, 477.9) && be.max === 560 && be.grade!.label === "C",
      "TVET sample",
    );
  });

  guard("Normal partial term", "Task Mentor #117", () => {
    // Normal: a subject without an end-of-term mark is scored over the weight assessed (TM #117 rule).
    const nm = clone(PRESETS.normal);
    const part: CohortData = { terms: [1], subjects: [{ code: "X", name: "X", group: "core" }], students: [{ id: 1, enrolled: [1], marks: { 1: { X: { CW: 80, HW: 70 } } } }] };
    const pr = compute(nm, part, { kind: "termly", term: 1 }).students[0].cells.X[1];
    if (!ok(pr)) throw new Error("partial term not computed");
    add("Normal partial term: (80×15 + 70×10) ÷ 25", "76.00%", `${fmt(pr.pct)}%`, near(pr.pct, 76), "Task Mentor #117");
  });

  for (const k of PRESET_KEYS.slice().reverse()) {
    const errs = problemMessages(validate(PRESETS[k]));
    add(`Preset "${PRESETS[k].name}" passes validation`, "no problems", errs.length ? errs.join(" ") : "no problems", errs.length === 0, "validator");
  }
  return out;
}

/** Number of checks the prototype defines; a run with fewer rows lost a check. */
export const CHECK_COUNT = 17;
