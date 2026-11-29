/**
 * schemeToDefinition (ENGINE_V2 adapter and the Phase 2 "School card" v1
 * conversion): representative report_card.scheme settings become template
 * definitions that pass the zod TemplateDefinitionSchema and the engine's
 * validate(), survive a JSON / parseDefinition round trip unchanged, carry
 * every setting over, and compute the same numbers whether subject groups are
 * the school's own (conversion) or the RTB categories (adapter). Pure.
 */
import { schemeToDefinition } from "../services/reportCardEngineAdapter";
import { TemplateDefinitionSchema, parseDefinition } from "../services/reportCardTemplates/definition";
import { gradingOf } from "../services/reportCardBuilders";
import {
  DEFAULT_GRADING_BANDS,
  DEFAULT_REPORT_CARD_SCHEME,
  DEFAULT_TVET_OPTIONS,
  NGA_GRADING_BANDS,
  normalizeScheme,
  type GradeBand,
  type ModuleCategory,
  type ReportCardScheme,
} from "../services/tenantSettings";
import { compute, rng, validate, type CohortData, type OkTermCell, type TemplateDefinition } from "../vendor/report-card-engine";

const scheme = (over: Partial<ReportCardScheme>): ReportCardScheme => {
  const s = normalizeScheme({ ...DEFAULT_REPORT_CARD_SCHEME, ...over, tvet: { ...DEFAULT_TVET_OPTIONS, ...(over.tvet ?? {}) } });
  if (typeof s === "string") throw new Error(s);
  return s;
};

const SCHEMES: Array<[string, ReportCardScheme, readonly GradeBand[]]> = [
  ["Normal default", scheme({}), DEFAULT_GRADING_BANDS],
  ["Normal NGA bands, custom weights, school groups", scheme({ category_weights: { CW: 20, HW: 0, MD: 30, EOT: 50 }, subject_groups: [{ name: "Core subjects", subject_ids: [1, 2] }, { name: "Other subjects", subject_ids: [3] }] }), NGA_GRADING_BANDS],
  ["Normal decimal weights, everything hidden", scheme({ category_weights: { CW: 12.5, HW: 12.5, MD: 25, EOT: 50 }, show_position: false, show_class_average: false, show_subject_teacher: false, pass_mark: 45.5 }), DEFAULT_GRADING_BANDS],
  ["TVET default", scheme({ builder: "tvet" }), DEFAULT_GRADING_BANDS],
  [
    "TVET RTB groups and options",
    scheme({
      builder: "tvet",
      subject_groups: [
        { name: "Complementary modules", subject_ids: [10] },
        { name: "General modules", subject_ids: [11] },
        { name: "Specific modules", subject_ids: [12, 13] },
      ],
      competence_thresholds: { specific: 75.5, general: 45, complementary: 40 },
      tvet: { ...DEFAULT_TVET_OPTIONS, default_module_weight: 60, module_weights: { "12": 80 } },
    }),
    NGA_GRADING_BANDS,
  ],
  [
    "TVET free group names (core, electives, digits, 60 characters)",
    scheme({
      builder: "tvet",
      subject_groups: [
        { name: "Core modules", subject_ids: [20] },
        { name: "Electives", subject_ids: [21] },
        { name: "1st year modules", subject_ids: [22] },
        { name: "G".repeat(60), subject_ids: [23] },
      ],
    }),
    DEFAULT_GRADING_BANDS,
  ],
  [
    "group names that slug alike or carry markup",
    scheme({
      subject_groups: [
        { name: "Core Subjects", subject_ids: [30] },
        { name: "core subjects", subject_ids: [31] },
        { name: "Core-subjects!", subject_ids: [32] },
        { name: "Maths <b>& Science</b>", subject_ids: [33] },
        { name: "!!!", subject_ids: [34] },
      ],
    }),
    DEFAULT_GRADING_BANDS,
  ],
];

const blockersOf = (def: unknown) => validate(def).filter((i) => i.severity === "blocker");

describe.each(SCHEMES)("schemeToDefinition: %s", (_label, s, bands) => {
  const weights = gradingOf(s).weights;
  const forms: Array<["scheme" | "rtb", TemplateDefinition]> = [
    ["scheme", schemeToDefinition(s, bands, { weights, groups: "scheme" })],
    ["rtb", schemeToDefinition(s, bands, { weights, groups: "rtb" })],
  ];

  it.each(forms)("groups %s: passes validate() with no blockers", (_g, def) => {
    expect(blockersOf(def)).toEqual([]);
  });

  it.each(forms)("groups %s: passes the zod TemplateDefinitionSchema", (_g, def) => {
    const r = TemplateDefinitionSchema.safeParse(def);
    expect(r.success ? [] : r.error.issues).toEqual([]);
  });

  it.each(forms)("groups %s: JSON + parseDefinition round trip is lossless", (_g, def) => {
    const back = parseDefinition(JSON.parse(JSON.stringify(def)));
    expect(back).toEqual(def);
    expect(blockersOf(back)).toEqual([]);
  });

  it.each(forms)("groups %s: carries every setting over", (g, def) => {
    const c = def.calculation;
    const tvet = s.builder === "tvet";
    expect(c.compat).toBe("tm_legacy");
    expect(c.term_total.op).toBe(tvet ? "sum_scaled" : "weighted_mean");
    expect(c.annual.op).toBe(tvet ? "sum_of_terms" : "mean_of_terms");
    expect(c.overall.weighting).toBe(tvet ? "by_max" : "equal");
    expect(c.grade.type).toBe(tvet ? "competence" : "band");
    expect(c.grade.pass_mark).toBe(s.pass_mark);
    expect(c.grade.bands).toEqual(bands.map((b) => ({ letter: b.letter, min: b.min, remark: b.remark })));
    expect(c.rank).toEqual({ enabled: true, per_subject: true });
    if (tvet) {
      expect(c.term_total.default_weight).toBe(s.tvet.default_module_weight);
      expect(c.decision).toMatchObject({ mode: "rule", rule: "all_passed", on: "annual", options: ["Promoted", "Re-assessment required"] });
    } else {
      expect(def.structure.components.map((x) => [x.code, x.weight])).toEqual([
        ["CW", s.category_weights.CW],
        ["HW", s.category_weights.HW],
        ["MD", s.category_weights.MD],
        ["EOT", s.category_weights.EOT],
      ]);
      expect(c.decision.mode).toBe("none");
      expect(def.layout.table.period.includes("class_avg")).toBe(s.show_class_average);
      expect(def.layout.table.trailing.includes("teacher")).toBe(s.show_subject_teacher);
    }
    expect(def.layout.table.summary.includes("position")).toBe(s.show_position);
    // Group keys are unique and every group has a pass line from its RTB category.
    const keys = def.structure.subject_groups.map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(typeof c.grade.thresholds![k]).toBe("number");
    expect(c.grade.default_threshold).toBe(s.competence_thresholds.specific);
    if (g === "rtb" || !s.subject_groups.length) expect(keys).toEqual(["complementary", "general", "specific"]);
    else expect(def.structure.subject_groups.map((x) => x.label.length <= 40)).toEqual(s.subject_groups.map(() => true));
    // A verification block is present (V8) and the definition is a fresh copy.
    expect(def.layout.blocks.filter((b) => b.type === "verification" && !b.hidden)).toHaveLength(1);
  });

  it("school groups and RTB groups compute the same numbers (thresholds follow the category)", () => {
    const [[, schemeDef], [, rtbDef]] = forms;
    const r = rng(s.subject_groups.length * 31 + (s.builder === "tvet" ? 7 : 3));
    const categoryOfName = (n: string): ModuleCategory | null => {
      const x = n.toLowerCase();
      return x.includes("complementary") ? "complementary" : x.includes("general") ? "general" : x.includes("specific") || x.includes("core") ? "specific" : null;
    };
    const subjectIds = s.subject_groups.length ? s.subject_groups.flatMap((gr) => gr.subject_ids) : [1, 2, 3];
    const schemeGroupKey = (sid: number) => {
      const i = s.subject_groups.findIndex((gr) => gr.subject_ids.includes(sid));
      return i < 0 ? "specific" : schemeDef.structure.subject_groups[i].key;
    };
    const rtbGroup = (sid: number) => {
      const gr = s.subject_groups.find((x) => x.subject_ids.includes(sid));
      return (gr && categoryOfName(gr.name)) ?? "specific";
    };
    const students = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      marks: {
        1: Object.fromEntries(
          subjectIds.map((sid) => [String(sid), s.builder === "tvet" ? { FA: Math.round(r() * 10000) / 100, CA: Math.round(r() * 10000) / 100 } : { CW: Math.round(r() * 100), HW: Math.round(r() * 100), MD: Math.round(r() * 100), EOT: Math.round(r() * 100) }]),
        ),
      },
    }));
    const data = (groupOf: (sid: number) => string): CohortData => ({
      terms: [1],
      subjects: subjectIds.map((sid) => ({ code: String(sid), name: `S${sid}`, group: groupOf(sid), weight: s.builder === "tvet" ? 40 : null })),
      students,
    });
    const A = compute(schemeDef, data(schemeGroupKey), { kind: "termly", term: 1 });
    const B = compute(rtbDef, data(rtbGroup), { kind: "termly", term: 1 });
    for (let i = 0; i < students.length; i++) {
      for (const sid of subjectIds) {
        const a = A.students[i].cells[String(sid)][1] as OkTermCell;
        const b = B.students[i].cells[String(sid)][1] as OkTermCell;
        // Same marks, letter, pass and competence; only the explanation names the group differently.
        const { explain: _ea, ...ga } = a.grade!;
        const { explain: _eb, ...gb } = b.grade!;
        expect([sid, a.score_pct, ga]).toEqual([sid, b.score_pct, gb]);
      }
      expect(A.students[i].summary[1]).toEqual(B.students[i].summary[1]);
    }
    expect(A.positions).toEqual(B.positions);
  });
});
