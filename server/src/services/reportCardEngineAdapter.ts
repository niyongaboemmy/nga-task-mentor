import {
  compute,
  presetDefinition,
  thresholdFor,
  type CohortData,
  type CohortStudent,
  type CohortSubject,
  type GradeBandDef,
  type OkAnnualCell,
  type OkTermCell,
  type ResultSet,
  type StudentResult,
  type TemplateDefinition,
} from "../vendor/report-card-engine";
import { currentTenantOrNull } from "../vendor/nga-tenancy";
import type { CategoryWeights, SubjectGrade } from "./reportCardGrader.service";
import type { ReportCardBuilderKind } from "./reportCardBuilders";
import type { GradeBand, ModuleCategory, ReportCardScheme } from "./tenantSettings";
import type { DocumentSubject, ReportCardDocument, TvetTermCell } from "./reportCardDocument";

/**
 * ENGINE_V2 adapter (Report Card Studio, Phase 1).
 *
 * buildCardDocuments keeps building every document the legacy way; this
 * adapter recomputes the numbers with the shared engine from the same
 * grades and either compares (shadow) or serves (on) them:
 *
 *   ENGINE_V2=off     legacy only
 *   ENGINE_V2=shadow  legacy served; engine computed and every difference
 *                     logged as [engine-v2] (tenant, card, field, values). Default.
 *   ENGINE_V2=on      engine numbers served (the rest of the document, the
 *                     schema and the snapshot behaviour are unchanged)
 *
 * The scheme becomes a TemplateDefinition with calculation.compat =
 * "tm_legacy" so the engine reproduces the historic rounding exactly. The
 * adapter never throws: an engine failure is logged and the legacy document
 * is served.
 */

export type EngineV2Mode = "off" | "shadow" | "on";

export function engineV2Mode(): EngineV2Mode {
  const v = String(process.env.ENGINE_V2 ?? "").trim().toLowerCase();
  return v === "off" || v === "on" ? v : "shadow";
}

// ─── scheme -> template definition ───────────────────────────────────────────

const RTB_GROUPS: Array<{ key: ModuleCategory; label: string }> = [
  { key: "complementary", label: "Complementary modules" },
  { key: "general", label: "General modules" },
  { key: "specific", label: "Specific modules" },
];

/** "Core modules" -> core-ish names count as specific, as in reportCardDocument. */
function categoryFromGroupName(name: string): ModuleCategory | null {
  const n = name.toLowerCase();
  if (n.includes("complementary")) return "complementary";
  if (n.includes("general")) return "general";
  if (n.includes("specific") || n.includes("core")) return "specific";
  return null;
}

/** A scheme group name as a definition label: no < > or control characters (V14), at most 40 characters. */
export function schemeGroupLabel(name: string, i = 0): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[<>\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim().slice(0, 40) || `Group ${i + 1}`;
}

const slug = (s: string, i: number) => {
  const k = s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  return /^[a-z]/.test(k) ? k : `group_${i + 1}`;
};

export interface SchemeToDefinitionOptions {
  /** The builder's category weights (gradingOf(scheme).weights). Defaults to scheme.category_weights. */
  weights?: Partial<CategoryWeights>;
  /**
   * scheme: the school's own subject groups (the template a school would
   * edit). rtb: the three RTB categories, which is what pass lines are keyed
   * on; the adapter computes with these.
   */
  groups?: "scheme" | "rtb";
}

/**
 * A tenant's report_card.scheme + grading bands as a template definition.
 * Used by the engine adapter (groups "rtb") and by the Phase 2 conversion
 * migration ("School card" v1, groups "scheme").
 */
export function schemeToDefinition(
  scheme: ReportCardScheme,
  bands: readonly GradeBand[],
  opts: SchemeToDefinitionOptions = {},
): TemplateDefinition {
  const tvet = scheme.builder === "tvet";
  const def = presetDefinition(tvet ? "tvet" : "normal");
  def.key = `scheme:${scheme.builder}`;
  def.name = "School card";
  delete def.dataset;
  const w = { ...scheme.category_weights, ...(opts.weights ?? {}) } as Record<string, number>;
  if (!tvet) {
    def.structure.components = [
      { code: "CW", label: "Class work", weight: Number(w.CW ?? 15), reads: ["CW"] },
      { code: "HW", label: "Homework", weight: Number(w.HW ?? 10), reads: ["HW"] },
      { code: "MD", label: "Mid-term", weight: Number(w.MD ?? 25), reads: ["MD", "FA"] },
      { code: "EOT", label: "End of term", weight: Number(w.EOT ?? 50), reads: ["EOT", "CA"] },
    ];
  }

  const th = scheme.competence_thresholds;
  const thresholds: Record<string, number> = {};
  if (opts.groups === "rtb" || scheme.subject_groups.length === 0) {
    def.structure.subject_groups = RTB_GROUPS.map((g) => ({ key: g.key, label: g.label, counts_in_average: true }));
    for (const g of RTB_GROUPS) thresholds[g.key] = th[g.key];
  } else {
    // Keys stay unique ("Core subjects" and "core subjects" slug alike) and
    // labels drop what V14 refuses (< > and control characters), so a
    // school's own names never block the converted card.
    const used = new Set<string>();
    def.structure.subject_groups = scheme.subject_groups.map((g, i) => {
      const base = slug(g.name, i);
      let key = base;
      for (let n = 2; used.has(key); n++) key = `${base.slice(0, 26)}_${n}`;
      used.add(key);
      return { key, label: schemeGroupLabel(g.name, i), counts_in_average: true };
    });
    def.structure.subject_groups.forEach((g, i) => (thresholds[g.key] = th[categoryFromGroupName(scheme.subject_groups[i].name) ?? "specific"]));
  }

  const bandDefs: GradeBandDef[] = bands.map((b) => ({ letter: b.letter, min: b.min, remark: b.remark }));
  def.calculation = {
    term_total: tvet ? { op: "sum_scaled", default_weight: scheme.tvet.default_module_weight } : { op: "weighted_mean", scale_to: 100 },
    annual: tvet ? { op: "sum_of_terms" } : { op: "mean_of_terms" },
    grade: {
      type: tvet ? "competence" : "band",
      bands: bandDefs,
      pass_mark: scheme.pass_mark,
      thresholds,
      // Legacy: a module without a category is judged as specific.
      default_threshold: th.specific ?? scheme.pass_mark,
    },
    // Normal: the plain mean, unless the school gave some subjects their own weight.
    overall: { weighting: tvet ? "by_max" : hasSubjectWeights(scheme) ? "by_weight" : "equal" },
    // Legacy documents always carry positions; the layout decides whether they print.
    rank: { enabled: true, per_subject: true },
    decision: tvet
      ? { mode: "rule", on: "annual", rule: "all_passed", options: ["Promoted", "Re-assessment required"], threshold: scheme.pass_mark }
      : { mode: "none", on: "annual", options: ["Promoted", "Repeat"], rule: "average_at_least", threshold: scheme.pass_mark },
    compat: "tm_legacy",
  };

  const tbl = def.layout.table;
  const toggle = (arr: string[], key: string, on: boolean) => {
    const i = arr.indexOf(key);
    if (on && i < 0) arr.push(key);
    if (!on && i >= 0) arr.splice(i, 1);
  };
  toggle(tbl.summary, "position", scheme.show_position);
  if (!tvet) {
    toggle(tbl.period, "class_avg", scheme.show_class_average);
    toggle(tbl.trailing, "teacher", scheme.show_subject_teacher);
  }
  return def;
}

/** Normal builder: has the school given any subject its own weight in the overall average? */
export const hasSubjectWeights = (scheme: ReportCardScheme): boolean => Object.keys(scheme.subject_weights ?? {}).length > 0;

/** Normal builder: a subject's weight in the overall average (null when the school uses the plain mean). */
export const subjectWeightOf = (scheme: ReportCardScheme, subjectId: number): number | null => {
  if (!hasSubjectWeights(scheme)) return null;
  const w = Number(scheme.subject_weights[String(subjectId)]);
  return Number.isFinite(w) && w > 0 ? w : 1;
};

// ─── cohort -> engine data ───────────────────────────────────────────────────

export interface EngineCohortMember {
  cardId: number;
  term: string;
  behaviour: number | null;
  grades: SubjectGrade[];
  /** TVET final-term cards: the earlier terms of the year (snapshot grades when frozen). */
  earlier: Array<{ term: string; grades: SubjectGrade[]; behaviour: number | null; comment?: string | null }>;
  /** false = left out of class averages and positions (complete marks only, marks missing). Default true. */
  counted?: boolean;
}

export interface EngineAdapterContext {
  builder: ReportCardBuilderKind;
  weights: CategoryWeights;
  scheme: ReportCardScheme;
  bands: readonly GradeBand[];
  /** Cohorts as buildCardDocuments groups them (class group x term x year). */
  cohorts: Array<{ key: string; members: EngineCohortMember[] }>;
  termIndex: (term: string) => number | null;
  /** TVET final-term card (prints the year). */
  isFinal: (term: string) => boolean;
  weightOf: (subjectId: number) => number;
  categoryOf: (subjectId: number) => ModuleCategory | null;
  /**
   * Final-term cards of any builder: the earlier terms of the year, loaded on
   * demand (Studio year cards for Normal / Cambridge classes). TVET members
   * already carry them in `earlier`.
   */
  earlierFor?: (cardIds: number[]) => Promise<Map<number, EngineCohortMember["earlier"]>>;
  /** Approved manual decisions (report_cards.decision) by card id. */
  decisions?: Map<number, string>;
}

type Stored = Record<string, number | null | undefined>;

/** A grade's FA / CA / IA %, exactly as reportCardDocument.componentPcts reads it. */
export function tvetStored(g: SubjectGrade): Stored {
  const cats = (g.categories ?? {}) as Record<string, { scaled_score: number; weight: number; avg_percentage: number } | undefined>;
  const pctOf = (keys: string[]) => {
    const present = keys.map((k) => cats[k]).filter((c): c is NonNullable<typeof c> => !!c);
    if (!present.length) return null;
    const weight = present.reduce((a, c) => a + (c.weight || 0), 0);
    if (weight > 0) return (present.reduce((a, c) => a + c.scaled_score, 0) / weight) * 100;
    return present.reduce((a, c) => a + c.avg_percentage, 0) / present.length;
  };
  return { FA: pctOf(cats.FA ? ["FA"] : ["CW", "HW", "MD"]), CA: pctOf(cats.CA ? ["CA"] : ["EOT"]), IA: pctOf(["IA"]) };
}

/** A Normal grade's category percentages (component weighting already applied by the grader). */
export function normalStored(g: SubjectGrade): Stored {
  const out: Stored = {};
  for (const [k, c] of Object.entries(g.categories ?? {})) if (c) out[k] = c.avg_percentage;
  return out;
}

export interface CohortRun {
  def: TemplateDefinition;
  R: ResultSet;
  current: number;
  final: boolean;
}

/** One cohort (class group x term) through the engine, as applyEngineV2 runs it. Exported for the parity tests. */
export function runCohort(ctx: EngineAdapterContext, def: TemplateDefinition, members: EngineCohortMember[]): CohortRun {
  const tvet = ctx.builder === "tvet";
  const current = ctx.termIndex(members[0].term) ?? 1;
  const final = tvet && ctx.isFinal(members[0].term);
  const stored = tvet ? tvetStored : normalStored;
  const terms = new Set<number>([current]);
  const subjectIds = new Set<number>();
  const students: CohortStudent[] = members.map((m) => {
    const marks: NonNullable<CohortStudent["marks"]> = {};
    const behaviour: Record<number, number | null> = {};
    const enrolled: number[] = [];
    const addTerm = (t: number, grades: SubjectGrade[], beh: number | null) => {
      if (marks[t]) return; // first card of a term wins, as in the legacy builder
      marks[t] = {};
      for (const g of grades) {
        marks[t][String(g.subject_id)] = stored(g);
        subjectIds.add(g.subject_id);
      }
      behaviour[t] = beh;
      enrolled.push(t);
      terms.add(t);
    };
    if (final) for (const e of m.earlier) {
      const t = ctx.termIndex(e.term);
      if (t != null && t < current) addTerm(t, e.grades, e.behaviour);
    }
    addTerm(current, m.grades, m.behaviour);
    return {
      id: m.cardId,
      enrolled: enrolled.sort((a, b) => a - b),
      marks,
      behaviour,
      decision: ctx.decisions?.get(m.cardId) ?? null,
      ...(m.counted === false ? { unranked: true } : {}),
    };
  });
  // Ascending subject id: the order the legacy average adds subject totals in
  // (reportCardDocument averageOf), so a mean at an exact .005 rounds the same way.
  const subjects: CohortSubject[] = [...subjectIds].sort((a, b) => a - b).map((sid) => ({
    code: String(sid),
    name: `Subject #${sid}`,
    group: ctx.categoryOf(sid) ?? "specific",
    weight: tvet ? ctx.weightOf(sid) : subjectWeightOf(ctx.scheme, sid),
  }));
  const data: CohortData = { terms: [...terms].sort((a, b) => a - b), subjects, students };
  const R = compute(def, data, final ? { kind: "annual" } : { kind: "termly", term: current });
  return { def, R, current, final };
}

// ─── engine result -> document fields ────────────────────────────────────────

export interface FieldChange {
  path: string;
  legacy: unknown;
  v2: unknown;
}

const okTerm = (c: unknown): c is OkTermCell => !!c && (c as OkTermCell).status === "ok";
const okAnnual = (c: unknown): c is OkAnnualCell => !!c && (c as OkAnnualCell).status === "ok";

function same(a: unknown, b: unknown): boolean {
  if (a == null && b == null) return true;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-9;
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface OverlayCodes {
  /** The engine subject code of a document subject (default: the subject id). */
  codeOf?: (subjectId: number) => string;
  /** The definition group a subject is judged in (default: its RTB category). */
  groupOf?: (subjectId: number) => string;
}

/** The legacy document with every engine-computed field replaced; `changes` lists what differs. */
export function overlay(
  doc: ReportCardDocument,
  run: CohortRun,
  ctx: Pick<EngineAdapterContext, "builder" | "termIndex" | "categoryOf">,
  codes: OverlayCodes = {},
): { doc: ReportCardDocument; changes: FieldChange[] } {
  const codeOf = codes.codeOf ?? ((sid: number) => String(sid));
  const groupOf = codes.groupOf ?? ((sid: number) => ctx.categoryOf(sid) ?? "specific");
  const next = JSON.parse(JSON.stringify(doc)) as ReportCardDocument;
  const changes: FieldChange[] = [];
  const set = <T extends object, K extends keyof T>(obj: T, key: K, value: T[K], path: string) => {
    if (!same(obj[key], value)) changes.push({ path, legacy: obj[key], v2: value });
    obj[key] = value;
  };
  const sr: StudentResult | undefined = run.R.students.find((s) => s.st.id === doc.card.id);
  if (!sr) return { doc, changes: [{ path: "card", legacy: "present", v2: "missing from the engine cohort" }] };
  const tvet = ctx.builder === "tvet";
  const cur = run.current;
  const gradeCfg = run.def.calculation.grade;
  const subjectPos = run.R.subjectPositions;

  next.groups.forEach((group, gi) =>
    group.subjects.forEach((sub: DocumentSubject, si) => {
      const p = `groups[${gi}].subjects[${si}]`;
      const code = codeOf(sub.subject_id);
      const cell = sr.cells[code]?.[cur];
      const ok = okTerm(cell) ? cell : null;
      const g = ok?.grade ?? null;
      set(sub, "total", ok ? ok.score_pct : null, `${p}.total`);
      set(sub, "grade", g?.letter ?? null, `${p}.grade`);
      set(sub, "remark", g ? g.remark : null, `${p}.remark`);
      set(sub, "passed", g?.passed ?? null, `${p}.passed`);
      set(sub, "competent", g ? (g.competent ?? null) : null, `${p}.competent`);
      set(sub, "threshold", thresholdFor(gradeCfg, { group: groupOf(sub.subject_id) }), `${p}.threshold`);
      set(sub, "class_average", run.R.classAvg[code]?.[cur]?.value ?? null, `${p}.class_average`);
      set(sub, "points", ok ? ok.points : null, `${p}.points`);
      set(sub, "weight_covered", ok ? ok.weight_covered : null, `${p}.weight_covered`);
      const rk = subjectPos[code]?.[cur] ?? null;
      set(sub, "rank", rk?.ranks[String(doc.card.id)] ?? null, `${p}.rank`);
      set(sub, "rank_of", rk ? rk.of : null, `${p}.rank_of`);
      if (!tvet) {
        for (const c of ["CW", "HW", "MD", "EOT"] as const) set(sub.categories, c, ok?.parts[c]?.mark ?? null, `${p}.categories.${c}`);
      } else if (sub.tvet && next.tvet) {
        const terms: Array<TvetTermCell | null> = next.tvet.terms.map((t, i) => {
          const idx = ctx.termIndex(t.term) ?? i + 1;
          const c = sr.cells[code]?.[idx];
          if (!okTerm(c)) return null;
          return { fa: c.parts.FA?.mark ?? null, ia: c.parts.IA?.mark ?? null, ca: c.parts.CA?.mark ?? null, to: c.total, max: c.max, pct: c.pct };
        });
        set(sub.tvet, "terms", terms, `${p}.tvet.terms`);
        if (run.final) {
          const a = sr.annualCells[code];
          set(
            sub.tvet,
            "annual",
            okAnnual(a) ? { at: a.total, max: a.max, pct: a.pct, competent: a.grade?.competent ?? a.grade?.ok ?? null } : { at: null, max: null, pct: null, competent: null },
            `${p}.tvet.annual`,
          );
        } else set(sub.tvet, "annual", null, `${p}.tvet.annual`);
      }
    }),
  );

  const subjects = next.groups.flatMap((g) => g.subjects);
  const counted = subjects.filter((x) => x.total != null);
  const summ = sr.summary[cur] ?? null;
  const pos = run.R.positions[cur];
  const position = pos?.ranks[String(doc.card.id)] ?? null;
  set(next.summary, "average", summ ? summ.pct : null, "summary.average");
  set(next.summary, "grade", summ?.band?.letter ?? null, "summary.grade");
  set(next.summary, "remark", summ?.band?.remark ?? null, "summary.remark");
  set(next.summary, "total_marks", summ ? summ.total : 0, "summary.total_marks");
  set(next.summary, "subjects_counted", counted.length, "summary.subjects_counted");
  set(next.summary, "subjects_passed", counted.filter((x) => x.passed).length, "summary.subjects_passed");
  set(next.summary, "subjects_failed", counted.filter((x) => x.passed === false).length, "summary.subjects_failed");
  set(next.summary, "position", position, "summary.position");
  set(next.summary, "position_of", position != null ? (pos?.of ?? null) : null, "summary.position_of");
  set(next.summary, "class_average", run.R.classOverall[cur]?.value ?? null, "summary.class_average");
  set(next.summary, "modules_competent", counted.filter((x) => x.competent === true).length, "summary.modules_competent");
  set(next.summary, "modules_nyc", counted.filter((x) => x.competent === false).length, "summary.modules_nyc");

  if (tvet && next.tvet) {
    next.tvet.terms.forEach((t, i) => {
      const idx = ctx.termIndex(t.term) ?? i + 1;
      const s = sr.summary[idx] ?? null;
      const rk = run.R.positions[idx];
      const p = rk?.ranks[String(doc.card.id)] ?? null;
      set(
        t,
        "totals",
        s ? { fa: s.parts.FA ?? null, ia: s.parts.IA ?? null, ca: s.parts.CA ?? null, to: s.total, max: s.max, pct: s.pct } : { fa: null, ia: null, ca: null, to: null, max: null, pct: null },
        `tvet.terms[${i}].totals`,
      );
      set(t, "position", p, `tvet.terms[${i}].position`);
      set(t, "position_of", p != null ? (rk?.of ?? null) : null, `tvet.terms[${i}].position_of`);
    });
    if (run.final) {
      const a = sr.summary.annual ?? null;
      const rk = run.R.positions.annual;
      const p = rk?.ranks[String(doc.card.id)] ?? null;
      set(
        next.tvet,
        "annual",
        { total: a ? a.total : null, max: a ? a.max : null, pct: a ? a.pct : null, position: p, position_of: p != null ? (rk?.of ?? null) : null, conduct: sr.behaviour.annual ?? null },
        "tvet.annual",
      );
      // The rule says Promoted; RTB Level 5 graduates instead. A reviewer's
      // approved decision is printed as approved (legacy: approved ?? rule).
      const value = sr.decision?.value ?? null;
      const approved = !!(sr.st.decision && String(sr.st.decision).trim());
      set(next.tvet, "decision", !approved && value === "Promoted" && doc.qualification?.rqf_level === "5" ? "Graduated" : value, "tvet.decision");
    } else set(next.tvet, "decision", null, "tvet.decision");
  }
  return { doc: next, changes };
}

// ─── entry point ─────────────────────────────────────────────────────────────

/** At most this many difference lines are logged per build (a summary line always follows). */
const MAX_DIFF_LINES = 50;

/**
 * Apply ENGINE_V2 to documents built by buildCardDocuments. Returns `docs`
 * unchanged in off / shadow mode (or on any engine failure), the engine's
 * documents in on mode.
 */
export function applyEngineV2(
  docs: Map<number, ReportCardDocument>,
  ctx: EngineAdapterContext,
  mode: EngineV2Mode = engineV2Mode(),
): Map<number, ReportCardDocument> {
  if (mode === "off" || docs.size === 0) return docs;
  const tenant = currentTenantOrNull()?.tid ?? null;
  try {
    const def = schemeToDefinition(ctx.scheme, ctx.bands, { weights: ctx.weights, groups: "rtb" });
    const runs = new Map<number, CohortRun>();
    for (const c of ctx.cohorts) {
      if (!c.members.length || !c.members.some((m) => docs.has(m.cardId))) continue;
      const run = runCohort(ctx, def, c.members);
      for (const m of c.members) runs.set(m.cardId, run);
    }
    const served = new Map<number, ReportCardDocument>();
    let diffCount = 0;
    let logged = 0;
    for (const [cardId, doc] of docs) {
      const run = runs.get(cardId);
      if (!run) {
        console.warn(`[engine-v2] ${JSON.stringify({ tenant, card_id: cardId, error: "card not in any cohort" })}`);
        served.set(cardId, doc);
        continue;
      }
      const { doc: v2, changes } = overlay(doc, run, ctx);
      diffCount += changes.length;
      for (const ch of changes) {
        if (logged >= MAX_DIFF_LINES) break;
        logged++;
        console.warn(`[engine-v2] diff ${JSON.stringify({ tenant, card_id: cardId, mode, path: ch.path, legacy: ch.legacy, v2: ch.v2 })}`);
      }
      served.set(cardId, mode === "on" ? v2 : doc);
    }
    if (diffCount > 0) console.warn(`[engine-v2] ${JSON.stringify({ tenant, mode, cards: docs.size, differences: diffCount, logged })}`);
    return mode === "on" ? served : docs;
  } catch (e) {
    console.error(`[engine-v2] ${JSON.stringify({ tenant, mode, error: e instanceof Error ? e.message : String(e) })} - legacy documents served`);
    return docs;
  }
}
