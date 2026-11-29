import crypto from "crypto";
import type { Request } from "express";
import { ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import { ReportCard, ReportCardSnapshot } from "../models";
import { buildCardDocuments, computeCardGrades, type CardGrades, type ReportCardDocument } from "../services/reportCardDocument";
import { calculateSubjectGrade, type AssessmentCategory, type AssessmentScore, type SubjectGrade } from "../services/reportCardGrader.service";
import { gradingOf } from "../services/reportCardBuilders";
import { applyEngineV2, type EngineAdapterContext } from "../services/reportCardEngineAdapter";
import * as studioDocuments from "../services/reportCardTemplates/studioDocuments";
import * as tenantSettings from "../services/tenantSettings";
import { rng } from "../vendor/report-card-engine";

/**
 * Phase 1 gate 1.3 (golden parity) through the real buildCardDocuments path:
 * the same cohort is built with ENGINE_V2=off and ENGINE_V2=on and the two
 * documents must be identical, field for field; shadow mode must log no
 * [engine-v2] difference and no engine failure (a failure would silently
 * serve the legacy document and fake a pass).
 *
 * 1. Every class cohort already in the isolated test DB (taskmentor_studio_test),
 *    read-only, under both the Normal and the TVET scheme.
 * 2. The test DB holds almost no report card data, so invented cohorts are
 *    generated as well (invented ids, no names): Normal, TVET Term 1/2 and
 *    TVET Term 3 with frozen earlier terms (snapshots), a learner who joined
 *    mid-year, an approved decision and a Level 5 class. These rows are
 *    created in the isolated test DB and removed afterwards.
 *
 * Assertions compare documents with each other only: no personal data is
 * printed or snapshotted. Run with --runInBand.
 */

jest.setTimeout(180_000);

const RUN = crypto.randomBytes(3).toString("hex");
const YEAR = `EP ${RUN}`;
const req = { headers: {} } as unknown as Request; // no MIS token: names fall back, no directory
const BASE_STUDENT = 2_000_000_000 + Math.floor(Math.random() * 90_000_000);
const BASE_CG = 960_000_000 + Math.floor(Math.random() * 9_000_000);
const SUBJECTS = Array.from({ length: 7 }, (_, i) => 993_000 + Math.floor(Math.random() * 100) * 10 + i);

type Builder = "normal" | "tvet";
let builder: Builder = "normal";
let schemeOverride: Partial<tenantSettings.ReportCardScheme> = {};
const scheme = (): tenantSettings.ReportCardScheme =>
  ({
    ...tenantSettings.DEFAULT_REPORT_CARD_SCHEME,
    builder,
    ...schemeOverride,
    tvet: { ...tenantSettings.DEFAULT_TVET_OPTIONS, ...(schemeOverride.tvet ?? {}) },
  }) as tenantSettings.ReportCardScheme;

const created: number[] = [];
let preexisting: ReportCard[] = [];
let lastCtx: EngineAdapterContext | null = null;
let lastServed: Map<number, ReportCardDocument> | null = null;

/** Every [engine-v2] line logged while `fn` runs. */
async function engineLogs<T>(fn: () => Promise<T>): Promise<{ value: T; diffs: string[]; errors: string[] }> {
  const diffs: string[] = [];
  const errors: string[] = [];
  const w = jest.spyOn(console, "warn").mockImplementation((...a: unknown[]) => {
    const s = a.map(String).join(" ");
    if (s.includes("[engine-v2]")) diffs.push(s);
  });
  const e = jest.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
    const s = a.map(String).join(" ");
    if (s.includes("[engine-v2]")) errors.push(s);
  });
  try {
    return { value: await fn(), diffs, errors };
  } finally {
    w.mockRestore();
    e.mockRestore();
  }
}

async function build(mode: "off" | "on" | "shadow", cards: ReportCard[], computed?: Map<number, CardGrades>) {
  const prev = process.env.ENGINE_V2;
  process.env.ENGINE_V2 = mode;
  try {
    return await engineLogs(() => buildCardDocuments(req, cards, { cohort: cards, computed }));
  } finally {
    if (prev == null) delete process.env.ENGINE_V2;
    else process.env.ENGINE_V2 = prev;
  }
}

/** Build off / on / shadow and assert the engine's documents equal the legacy ones exactly. */
async function expectParity(label: string, cards: ReportCard[], computed?: Map<number, CardGrades>) {
  const off = await build("off", cards, computed);
  const ctxOff = lastCtx!;
  const on = await build("on", cards, computed);
  const shadow = await build("shadow", cards, computed);
  expect({ label, errors: [...off.errors, ...on.errors, ...shadow.errors] }).toEqual({ label, errors: [] });
  expect({ label, diffs: shadow.diffs }).toEqual({ label, diffs: [] });
  expect({ label, diffs: on.diffs }).toEqual({ label, diffs: [] });
  expect(off.value.size).toBe(cards.length);
  for (const c of cards) {
    const a = off.value.get(c.id!);
    const b = on.value.get(c.id!);
    // Document equality, compared as JSON so a difference names its path in the diff.
    expect({ label, card: c.id, doc: JSON.parse(JSON.stringify(b)) }).toEqual({ label, card: c.id, doc: JSON.parse(JSON.stringify(a)) });
  }
  return { off: off.value, ctx: ctxOff };
}

// ─── invented grades ─────────────────────────────────────────────────────────

function gradesFor(r: () => number, cats: AssessmentCategory[], weights: Record<AssessmentCategory, number>): SubjectGrade[] {
  const out: SubjectGrade[] = [];
  for (const sid of SUBJECTS) {
    if (r() < 0.1) continue;
    const scores: AssessmentScore[] = [];
    let id = 1;
    for (const category of cats) {
      if (r() < 0.25) continue;
      for (let i = 0, n = 1 + Math.floor(r() * 3); i < n; i++) {
        const max = [10, 20, 25, 50, 100, 7][Math.floor(r() * 6)];
        const raw = r() < 0.08 ? 0 : Math.round(r() * max * 2) / 2;
        scores.push({ assessment_id: id++, assessment_type: "manual", category, raw_score: raw, max_score: max });
      }
    }
    const g = calculateSubjectGrade(sid, scores, weights);
    if (Object.keys(g.categories).length) out.push(g);
  }
  return out;
}

const cardGrades = (grades: SubjectGrade[]): CardGrades => ({
  grades,
  attributes: [],
  rawMappings: [],
  missingBySubject: new Map(),
  missingItems: new Map(),
  mappedSubjects: new Set(grades.map((g) => g.subject_id)),
});

async function card(student: number, cg: number, term: string, extra: Record<string, unknown> = {}) {
  const c = await ReportCard.create({
    student_id: student,
    term,
    academic_year: YEAR,
    class_group_id: cg,
    status: "draft",
    attendance_present: 0,
    attendance_absent: 0,
    attendance_late: 0,
    ...extra,
  } as any);
  created.push(c.id!);
  return c;
}

beforeAll(async () => {
  await ensureModelsRegistered();
  const [db] = (await sequelize.query("SELECT DATABASE() AS db")) as Array<Array<{ db: string }>>;
  // Safety: this spec writes invented rows, so it only runs against the isolated Studio test DB.
  expect(db[0].db).toBe("taskmentor_studio_test");
  preexisting = await ReportCard.findAll({ where: {}, order: [["id", "ASC"]] });
  jest.spyOn(tenantSettings, "getReportCardScheme").mockImplementation(async () => scheme());
  // Capture the adapter context and the served documents (the Studio payload is another spec's concern).
  jest.spyOn(studioDocuments, "attachStudioPayloads").mockImplementation(async (_req, docs, ctx) => {
    lastCtx = ctx;
    lastServed = docs;
    return docs;
  });
});

afterAll(async () => {
  jest.restoreAllMocks();
  if (created.length) {
    await ReportCardSnapshot.destroy({ where: { report_card_id: created } });
    await ReportCard.destroy({ where: { id: created } });
  }
});

describe("ENGINE_V2 off vs on: cohorts already in the test DB (read-only)", () => {
  it.each(["normal", "tvet"] as const)("every existing cohort, %s scheme", async (b) => {
    builder = b;
    schemeOverride = {};
    const cohorts = new Map<string, ReportCard[]>();
    for (const c of preexisting) {
      const k = `${c.class_group_id ?? `solo-${c.id}`}|${c.term}|${c.academic_year}`;
      cohorts.set(k, [...(cohorts.get(k) ?? []), c]);
    }
    // eslint-disable-next-line no-console
    console.info(`[db-parity] ${b}: ${preexisting.length} existing cards in ${cohorts.size} cohorts`);
    for (const [k, members] of cohorts) {
      const live = await ReportCard.findAll({ where: { id: members.map((m) => m.id!) } });
      if (!live.length) continue; // removed by another spec meanwhile
      await expectParity(`existing ${b} ${k}`, live);
    }
  });
});

describe("ENGINE_V2 off vs on: invented cohorts through buildCardDocuments", () => {
  it("Normal: 12 classes of random marks (ties, partial terms, absences)", async () => {
    builder = "normal";
    const r = rng(1129);
    for (let c = 0; c < 12; c++) {
      schemeOverride = {
        category_weights: [
          { CW: 15, HW: 10, MD: 25, EOT: 50 },
          { CW: 20, HW: 0, MD: 30, EOT: 50 },
          { CW: 12.5, HW: 12.5, MD: 25, EOT: 50 },
        ][c % 3],
        pass_mark: [50, 45][c % 2],
        subject_groups: c % 2 ? [{ name: "Core subjects", subject_ids: SUBJECTS.slice(0, 4) }, { name: "Other subjects", subject_ids: SUBJECTS.slice(4) }] : [],
      };
      const { weights } = gradingOf(scheme());
      const cg = BASE_CG + c;
      const cards: ReportCard[] = [];
      const computed = new Map<number, CardGrades>();
      const n = 3 + Math.floor(r() * 10);
      for (let s = 0; s < n; s++) {
        const cd = await card(BASE_STUDENT + c * 100 + s, cg, "Term 2");
        cards.push(cd);
        const prev = s > 0 && r() < 0.2 ? computed.get(cards[s - 1].id!)!.grades : null;
        computed.set(cd.id!, cardGrades(prev ?? gradesFor(r, ["CW", "HW", "MD", "EOT"], weights)));
      }
      await expectParity(`normal class ${c}`, cards, computed);
    }
  });

  it("TVET Term 1 / Term 2: 10 classes, school module weights (decimals), RTB categories", async () => {
    builder = "tvet";
    const r = rng(4243);
    for (let c = 0; c < 10; c++) {
      const module_weights: Record<string, number> = {};
      SUBJECTS.forEach((sid, i) => (module_weights[String(sid)] = [30, 37, 80, 12.5, 33.33, 100, 60][(i + c) % 7]));
      schemeOverride = {
        subject_groups: [
          { name: "Specific modules", subject_ids: SUBJECTS.slice(0, 3) },
          { name: "General modules", subject_ids: SUBJECTS.slice(3, 5) },
          { name: "Complementary modules", subject_ids: SUBJECTS.slice(5, 6) },
        ],
        competence_thresholds: { specific: [70, 75.5][c % 2], general: 50, complementary: 50 },
        tvet: { ...tenantSettings.DEFAULT_TVET_OPTIONS, module_weights, default_module_weight: 60 },
      };
      const { weights } = gradingOf(scheme());
      const cg = BASE_CG + 100 + c;
      const term = c % 2 ? "Term 2" : "Term 1";
      const cards: ReportCard[] = [];
      const computed = new Map<number, CardGrades>();
      for (let s = 0, n = 2 + Math.floor(r() * 10); s < n; s++) {
        const cd = await card(BASE_STUDENT + 5000 + c * 100 + s, cg, term, { behaviour_mark: 20 + Math.floor(r() * 40) / 2, class_name: "SOD Year 2 A" });
        cards.push(cd);
        computed.set(cd.id!, cardGrades(gradesFor(r, ["FA", "CA", "IA"], weights)));
      }
      await expectParity(`tvet ${term} class ${c}`, cards, computed);
    }
  });

  it("TVET Term 3: earlier terms frozen in snapshots (incl. Normal-builder ones), mid-year joiner, Level 5 class, approved decisions", async () => {
    builder = "tvet";
    const r = rng(777);
    for (let c = 0; c < 6; c++) {
      const module_weights: Record<string, number> = {};
      SUBJECTS.forEach((sid, i) => (module_weights[String(sid)] = [40, 33.33, 80, 12.5, 37, 100, 75][(i + c) % 7]));
      schemeOverride = { tvet: { ...tenantSettings.DEFAULT_TVET_OPTIONS, module_weights } };
      const { weights } = gradingOf(scheme());
      const normalW = gradingOf({ ...scheme(), builder: "normal" }).weights;
      const cg = BASE_CG + 200 + c;
      const className = c % 2 ? "SOD Year 3 B" : "SOD Year 1 A"; // Year 3 = RQF Level 5 (graduates)
      const finals: ReportCard[] = [];
      const computed = new Map<number, CardGrades>();
      for (let s = 0, n = 3 + Math.floor(r() * 7); s < n; s++) {
        const student = BASE_STUDENT + 9000 + c * 100 + s;
        for (const t of [1, 2]) {
          if (s === 1 && t === 1) continue; // joined in Term 2
          const frozen = !(s === 2 && t === 2); // one earlier card still a draft (live marks: none)
          const earlier = await card(student, cg, `Term ${t}`, { status: frozen ? "approved" : "draft", behaviour_mark: 20 + Math.floor(r() * 40) / 2, class_name: className });
          if (frozen) {
            const grades = r() < 0.25 ? gradesFor(r, ["CW", "HW", "MD", "EOT"], normalW) : gradesFor(r, ["FA", "CA", "IA"], weights);
            await ReportCardSnapshot.create({ report_card_id: earlier.id, version: 1, payload: { grades }, approved_at: new Date() } as any);
          }
        }
        // Approved decisions (report_cards.decision): one that matches the rule's word, one that overrides it.
        const decision = s === 0 ? "Promoted" : s === 3 ? "Re-assessment required" : null;
        const fin = await card(student, cg, "Term 3", { behaviour_mark: s === 4 ? null : 20 + Math.floor(r() * 40) / 2, class_name: className });
        if (decision) await sequelize.query("UPDATE report_cards SET decision = :decision WHERE id = :id", { replacements: { decision, id: fin.id } });
        finals.push(fin);
        computed.set(fin.id!, cardGrades(gradesFor(r, ["FA", "CA", "IA"], weights)));
      }
      const { off } = await expectParity(`tvet final class ${c} (${className})`, finals, computed);
      // The fixture really exercised the year: every final card prints three terms (or two for the joiner) and a year block.
      for (const f of finals) {
        const doc = off.get(f.id!)!;
        expect(doc.tvet!.final).toBe(true);
        expect(doc.tvet!.annual).not.toBeNull();
      }
      expect(off.get(finals[1].id!)!.tvet!.terms).toHaveLength(2);
      expect(off.get(finals[0].id!)!.tvet!.terms).toHaveLength(3);
    }
  });

  it("TVET Level 5: the rule graduates, an approved decision prints as approved, a failing learner is re-assessed", async () => {
    builder = "tvet";
    schemeOverride = {};
    const { weights } = gradingOf(scheme());
    const cg = BASE_CG + 250;
    const full = (pct: number) =>
      SUBJECTS.slice(0, 3).map((sid) =>
        calculateSubjectGrade(sid, (["FA", "CA"] as const).map((category, i) => ({ assessment_id: i + 1, assessment_type: "manual" as const, category, raw_score: pct, max_score: 100 })), weights),
      );
    const cards = [
      await card(BASE_STUDENT + 15000, cg, "Term 3", { class_name: "SOD Year 3 C" }),
      await card(BASE_STUDENT + 15001, cg, "Term 3", { class_name: "SOD Year 3 C" }),
      await card(BASE_STUDENT + 15002, cg, "Term 3", { class_name: "SOD Year 3 C" }),
    ];
    await sequelize.query("UPDATE report_cards SET decision = 'Promoted' WHERE id = :id", { replacements: { id: cards[1].id } });
    const computed = new Map<number, CardGrades>([
      [cards[0].id!, cardGrades(full(95))],
      [cards[1].id!, cardGrades(full(96))],
      [cards[2].id!, cardGrades(full(10))],
    ]);
    const { off } = await expectParity("tvet level 5 decisions", cards, computed);
    expect(cards.map((c) => [off.get(c.id!)!.qualification?.rqf_level, off.get(c.id!)!.tvet!.decision])).toEqual([
      ["5", "Graduated"],
      ["5", "Promoted"],
      ["5", "Re-assessment required"],
    ]);
  });

  it("the comparison is live: shadow mode logs a difference when a legacy number is wrong", async () => {
    builder = "normal";
    schemeOverride = {};
    const { weights } = gradingOf(scheme());
    const r = rng(5);
    const cg = BASE_CG + 300;
    const cards = [await card(BASE_STUDENT + 20000, cg, "Term 1"), await card(BASE_STUDENT + 20001, cg, "Term 1")];
    const computed = new Map(cards.map((c) => [c.id!, cardGrades(gradesFor(r, ["CW", "HW", "MD", "EOT"], weights))] as const));
    await build("off", cards, computed);
    const ctx = lastCtx!;
    const docs = new Map([...lastServed!].map(([id, d]) => [id, JSON.parse(JSON.stringify(d)) as ReportCardDocument]));
    const tampered = docs.get(cards[0].id!)!;
    tampered.summary.average = (tampered.summary.average ?? 0) + 1;
    const { value, diffs } = await engineLogs(async () => applyEngineV2(docs, ctx, "on"));
    expect(diffs.some((d) => d.includes('"path":"summary.average"'))).toBe(true);
    expect(value.get(cards[0].id!)!.summary.average).toBe(tampered.summary.average - 1);
  });

  it("the card's own existing grades path (computeCardGrades) also agrees when nothing is precomputed", async () => {
    builder = "normal";
    schemeOverride = {};
    const cg = BASE_CG + 400;
    const cards = [await card(BASE_STUDENT + 30000, cg, "Term 1"), await card(BASE_STUDENT + 30001, cg, "Term 1")];
    const g = await computeCardGrades(cards[0]);
    expect(g.grades).toEqual([]); // invented learners have no marks: every subject total stays empty
    await expectParity("no precomputed grades", cards);
  });
});
