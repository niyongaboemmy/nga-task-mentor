/**
 * Report Card Studio engine: validate() rules V1-V15 and V21 (one valid and
 * one invalid case per rule), suggestions() / applyFix(), resolveTheme(),
 * requirements() / checkRequirementValue() (V22), verification codes and
 * links, and the editing helpers. Pure: no database.
 */
import crypto from "crypto";
import {
  CODE_ALPHABET,
  CODE_PATTERN,
  DATASETS,
  DEFAULT_THEME,
  PRESET_KEYS,
  applyFix,
  balanceToHundred,
  balanceWeights,
  contrast,
  ensureVerification,
  generateVerificationCode,
  hasBlockers,
  headerRuleWidth,
  isVerificationCode,
  newBlock,
  normalizeVerificationCode,
  presetDefinition,
  previewVerifyInfo,
  requirements,
  checkRequirementValue,
  resolveTheme,
  setBlockShown,
  setTextAtPath,
  suggestions,
  validate,
  validateTheme,
  verificationUrl,
  verifyInfo,
  type CustomField,
  type PresetKey,
  type Requirement,
  type TemplateDefinition,
  type ValidationIssue,
} from "../vendor/report-card-engine";

const codes = (issues: ValidationIssue[], severity?: "blocker" | "warning") => issues.filter((i) => !severity || i.severity === severity).map((i) => i.code);
const blockers = (def: unknown, opts?: Parameters<typeof validate>[1]) => codes(validate(def, opts), "blocker");
const warnings = (def: unknown, opts?: Parameters<typeof validate>[1]) => codes(validate(def, opts), "warning");
const normal = () => presetDefinition("normal");
const tvet = () => presetDefinition("tvet");
const cambridge = () => presetDefinition("cambridge");
const field = (over: Partial<CustomField> = {}): CustomField => ({
  key: "clubs",
  label: "Clubs",
  type: "text",
  level: "learner",
  period: "term",
  required: true,
  enteredBy: "class_teacher",
  ...over,
});

// ─── validate ────────────────────────────────────────────────────────────────

describe("validate: presets and robustness", () => {
  it.each(PRESET_KEYS)("preset %s has no blockers", (k) => {
    expect(blockers(presetDefinition(k))).toEqual([]);
  });
  it("only the TVET preset carries a warning: its portrait year card has 17 columns (as the issued RTB card and the prototype)", () => {
    expect(warnings(normal())).toEqual([]);
    expect(warnings(cambridge())).toEqual([]);
    expect(warnings(tvet())).toEqual(["V13_COLUMNS"]);
  });
  it.each([null, undefined, 0, "x", [], {}, { structure: 1, calculation: [], layout: "a" }, { structure: {}, calculation: {}, layout: {} }])(
    "never throws on garbage (%p) and reports a blocker",
    (garbage) => {
      const issues = validate(garbage);
      expect(hasBlockers(issues)).toBe(true);
    },
  );
  it("survives a definition whose nested values are the wrong types", () => {
    const d = normal() as unknown as Record<string, any>;
    d.structure.components = [null, 5, { code: 7, weight: "x", reads: "CW" }];
    d.layout.blocks = [null, { id: 3 }];
    d.layout.table.formats = { total: 9 };
    d.layout.labels = { total: 4 };
    expect(() => validate(d)).not.toThrow();
    expect(hasBlockers(validate(d))).toBe(true);
  });
});

describe("validate V1: weighted_mean weights add up to 100", () => {
  it("valid at 100", () => expect(blockers(normal())).not.toContain("V1_WEIGHTS_SUM"));
  it("blocks at 99 with the Balance fix", () => {
    const d = normal();
    d.structure.components[0].weight = 14;
    const i = validate(d).find((x) => x.code === "V1_WEIGHTS_SUM")!;
    expect(i.severity).toBe("blocker");
    expect(i.fix!.id).toBe("balance_weights");
  });
  it("does not apply to sum_scaled (TVET weights are 100 each)", () => expect(blockers(tvet())).not.toContain("V1_WEIGHTS_SUM"));
});

describe("validate V2: components", () => {
  it("valid codes", () => expect(blockers(normal()).filter((c) => c.startsWith("V2"))).toEqual([]));
  it("at least one component", () => {
    const d = normal();
    d.structure.components = [];
    expect(blockers(d)).toContain("V2_COMPONENTS");
  });
  it.each(["cw", "1A", "TOOLONGCODE", "", "C-W"])("bad code %p", (code) => {
    const d = normal();
    d.structure.components[0].code = code;
    expect(blockers(d)).toContain("V2_CODE_PATTERN");
  });
  it.each(["A", "Z9", "ABCDEFGH"])("good code %p", (code) => {
    const d = normal();
    d.structure.components[0].code = code;
    d.structure.components[0].reads = ["CW"];
    d.layout.table.period = d.layout.table.period.filter((k) => k !== "comp:CW");
    expect(blockers(d)).not.toContain("V2_CODE_PATTERN");
  });
  it("duplicate codes", () => {
    const d = normal();
    d.structure.components[1].code = "CW";
    expect(blockers(d)).toContain("V2_CODE_DUPLICATE");
  });
  it("negative weight", () => {
    const d = normal();
    d.structure.components[0].weight = -5;
    expect(blockers(d)).toContain("V2_WEIGHT");
  });
});

describe("validate V3: reads only known stored categories", () => {
  it("valid", () => expect(blockers(tvet())).not.toContain("V3_READS_UNKNOWN"));
  it("unknown category", () => {
    const d = normal();
    d.structure.components[0].reads = ["CW", "QUIZ"];
    expect(blockers(d)).toContain("V3_READS_UNKNOWN");
  });
  it("a component with no reads reads its own code (unknown code -> blocker)", () => {
    const d = normal();
    d.structure.components[0] = { code: "PRJ", label: "Project", weight: 15, reads: [] };
    d.layout.table.period = d.layout.table.period.filter((k) => k !== "comp:CW");
    expect(blockers(d)).toContain("V3_READS_UNKNOWN");
    expect(blockers(d, { knownCategories: ["PRJ", "HW", "MD", "FA", "EOT", "CA"] })).not.toContain("V3_READS_UNKNOWN");
  });
});

describe("validate V4: grade bands", () => {
  it("valid", () => expect(blockers(cambridge())).not.toContain("V4_BANDS"));
  it("must start at 0 (gap at the bottom), with the sort fix", () => {
    const d = normal();
    d.calculation.grade.bands = d.calculation.grade.bands.filter((b) => b.min !== 0);
    const i = validate(d).find((x) => x.code === "V4_BANDS")!;
    expect(i.fix!.id).toBe("sort_bands");
  });
  it("two bands starting at the same % (overlap)", () => {
    const d = normal();
    d.calculation.grade.bands[1].min = d.calculation.grade.bands[0].min;
    expect(blockers(d)).toContain("V4_BANDS");
  });
  it("duplicate letters", () => {
    const d = normal();
    d.calculation.grade.bands[1].letter = "A";
    expect(blockers(d)).toContain("V4_BANDS");
  });
  it("letter length 1-4 and min within 0-100", () => {
    const d = normal();
    d.calculation.grade.bands[0].letter = "ABCDE";
    expect(blockers(d)).toContain("V4_BANDS");
    const e = normal();
    e.calculation.grade.bands[0].min = 101;
    expect(blockers(e)).toContain("V4_BANDS");
  });
  it("letter grades need bands", () => {
    const d = normal();
    d.calculation.grade.bands = [];
    expect(blockers(d)).toContain("V4_BANDS");
  });
});

describe("validate V5: competence thresholds", () => {
  it("valid", () => expect(blockers(tvet())).not.toContain("V5_THRESHOLDS"));
  it("a group without a pass line and no default", () => {
    const d = tvet();
    d.calculation.grade.thresholds = { specific: 70, general: 50 };
    delete d.calculation.grade.default_threshold;
    expect(blockers(d)).toContain("V5_THRESHOLDS");
  });
  it("the default covers a group without its own pass line", () => {
    const d = tvet();
    d.calculation.grade.thresholds = { specific: 70 };
    d.calculation.grade.default_threshold = 50;
    expect(blockers(d)).not.toContain("V5_THRESHOLDS");
  });
  it("out of range", () => {
    const d = tvet();
    d.calculation.grade.thresholds!.general = 120;
    expect(blockers(d)).toContain("V5_THRESHOLDS");
    const e = tvet();
    e.calculation.grade.default_threshold = -1;
    expect(blockers(e)).toContain("V5_THRESHOLDS");
  });
});

describe("validate V6: layout references only what exists", () => {
  it("valid", () => expect(blockers(normal()).filter((c) => c.startsWith("V6"))).toEqual([]));
  it("unknown metric, with the Remove column fix", () => {
    const d = normal();
    d.layout.table.period.push("median");
    const i = validate(d).find((x) => x.code === "V6_COLUMN_UNKNOWN")!;
    expect(i.fix).toEqual({ id: "remove_column", label: "Remove column", params: { lane: "period", key: "median" } });
  });
  it("a column for a component the template doesn't have", () => {
    const d = normal();
    d.layout.table.period.push("comp:FA");
    expect(blockers(d)).toContain("V6_COLUMN_UNKNOWN");
  });
  it("a component column in the annual lane is not allowed", () => {
    const d = normal();
    d.layout.table.annual.push("comp:CW");
    expect(blockers(d)).toContain("V6_COLUMN_UNKNOWN");
  });
  it("a column shown twice", () => {
    const d = normal();
    d.layout.table.period.push("total");
    expect(blockers(d)).toContain("V6_COLUMN_DUPLICATE");
  });
  it("no column per term", () => {
    const d = normal();
    d.layout.table.period = [];
    expect(blockers(d)).toContain("V6_COLUMN_UNKNOWN");
  });
  it("a number format that doesn't exist", () => {
    const d = normal();
    d.layout.table.formats.total = "fixed9";
    expect(blockers(d)).toContain("V6_FORMAT");
  });
  it("an unknown block type or header variant", () => {
    const d = normal();
    d.layout.blocks.push({ id: "zz", type: "chart" as never });
    expect(blockers(d)).toContain("V6_BLOCK_UNKNOWN");
    const e = normal();
    e.layout.blocks[0].variant = "fancy" as never;
    expect(blockers(e)).toContain("V6_BLOCK_UNKNOWN");
  });
});

describe("validate V7: position shown needs ranking", () => {
  it("valid", () => expect(blockers(normal())).not.toContain("V7_RANK_OFF"));
  it("blocks with the Turn ranking on fix", () => {
    const d = normal();
    d.calculation.rank.enabled = false;
    expect(validate(d).find((x) => x.code === "V7_RANK_OFF")!.fix!.id).toBe("turn_ranking_on");
  });
  it("ranking off is fine when no position is shown", () => {
    const d = normal();
    d.calculation.rank.enabled = false;
    d.layout.table.summary = ["overall"];
    expect(blockers(d)).not.toContain("V7_RANK_OFF");
  });
});

describe("validate V8: exactly one visible QR verification block", () => {
  it("valid", () => expect(blockers(normal())).not.toContain("V8_VERIFICATION"));
  it("missing, with the Add it fix", () => {
    const d = normal();
    d.layout.blocks = d.layout.blocks.filter((b) => b.type !== "verification");
    expect(validate(d).find((x) => x.code === "V8_VERIFICATION")!.fix!.id).toBe("add_verification");
  });
  it("hidden", () => {
    const d = normal();
    d.layout.blocks.find((b) => b.type === "verification")!.hidden = true;
    expect(blockers(d)).toContain("V8_VERIFICATION");
  });
  it("two blocks", () => {
    const d = normal();
    d.layout.blocks.push({ id: "qr2", type: "verification" });
    expect(blockers(d)).toContain("V8_VERIFICATION");
  });
});

describe("validate V9: one header, one title, one results table; unique block ids", () => {
  it("valid", () => expect(blockers(normal()).filter((c) => c.startsWith("V9"))).toEqual([]));
  it.each(["header", "title", "results_table"] as const)("missing %s", (t) => {
    const d = normal();
    d.layout.blocks = d.layout.blocks.filter((b) => b.type !== t);
    const i = validate(d).find((x) => x.code === "V9_REQUIRED_BLOCK")!;
    expect(i.fix).toEqual({ id: "add_block", label: "Add it", params: { type: t } });
  });
  it.each(["header", "title", "results_table"] as const)("two %s blocks", (t) => {
    const d = normal();
    d.layout.blocks.push({ id: `dup_${t}`, type: t, termly: "X", annual: "Y" });
    expect(blockers(d)).toContain("V9_REQUIRED_BLOCK");
  });
  it("hidden results table", () => {
    const d = normal();
    d.layout.blocks.find((b) => b.type === "results_table")!.hidden = true;
    expect(blockers(d)).toContain("V9_REQUIRED_BLOCK");
  });
  it("two blocks share an id", () => {
    const d = normal();
    d.layout.blocks[1].id = d.layout.blocks[0].id;
    expect(blockers(d)).toContain("V9_BLOCK_ID");
  });
});

describe("validate V10: weighted terms need a weight", () => {
  const weighted = (w: Record<string, number>) => {
    const d = normal();
    d.calculation.annual = { op: "weighted_terms", term_weights: w };
    return d;
  };
  it("valid", () => expect(blockers(weighted({ 1: 30, 2: 30, 3: 40 }))).not.toContain("V10_TERM_WEIGHTS"));
  it("one zero weight is fine", () => expect(blockers(weighted({ 1: 0, 2: 50, 3: 50 }))).not.toContain("V10_TERM_WEIGHTS"));
  it("every weight 0", () => expect(blockers(weighted({ 1: 0, 2: 0, 3: 0 }))).toContain("V10_TERM_WEIGHTS"));
  it("no weights", () => expect(blockers(weighted({}))).toContain("V10_TERM_WEIGHTS"));
  it("negative weight", () => expect(blockers(weighted({ 1: -1, 2: 50 }))).toContain("V10_TERM_WEIGHTS"));
});

describe("validate V11: decision options", () => {
  it("valid (manual and rule)", () => {
    expect(blockers(cambridge())).not.toContain("V11_DECISION_OPTIONS");
    expect(blockers(tvet())).not.toContain("V11_DECISION_OPTIONS");
  });
  it("not checked when the decision is off", () => {
    const d = normal();
    d.calculation.decision.options = [];
    expect(blockers(d)).not.toContain("V11_DECISION_OPTIONS");
  });
  it("fewer than 2 or more than 5", () => {
    const d = cambridge();
    d.calculation.decision.options = ["Promoted"];
    expect(blockers(d)).toContain("V11_DECISION_OPTIONS");
    d.calculation.decision.options = ["a", "b", "c", "d", "e", "f"];
    expect(blockers(d)).toContain("V11_DECISION_OPTIONS");
  });
  it("duplicates ignoring case and spaces", () => {
    const d = cambridge();
    d.calculation.decision.options = ["Promoted", " promoted"];
    expect(blockers(d)).toContain("V11_DECISION_OPTIONS");
  });
  it("an option longer than 32 characters (V14 text rule on the option)", () => {
    const d = cambridge();
    d.calculation.decision.options = ["Promoted", "x".repeat(33)];
    expect(blockers(d)).toContain("V14_TEXT");
    d.calculation.decision.options = ["Promoted", "x".repeat(32)];
    expect(blockers(d)).not.toContain("V14_TEXT");
  });
  it("rule mode needs a rule, and average_at_least a 0-100 threshold", () => {
    const d = tvet();
    delete d.calculation.decision.rule;
    expect(blockers(d)).toContain("V11_DECISION_OPTIONS");
    const e = tvet();
    e.calculation.decision.rule = "average_at_least";
    e.calculation.decision.threshold = 150;
    expect(blockers(e)).toContain("V11_DECISION_OPTIONS");
  });
});

describe("validate V12: contrast (warnings)", () => {
  it("valid", () => expect(warnings(normal())).not.toContain("V12_CONTRAST"));
  it("light text", () => {
    const d = normal();
    d.layout.theme = { ink: "#BBBBBB" };
    const i = validate(d).find((x) => x.code === "V12_CONTRAST")!;
    expect(i.severity).toBe("warning");
    expect(i.fix!.id).toBe("use_dark_text");
  });
  it("light accent", () => {
    const d = normal();
    d.layout.theme = { accent: "#FFE680" };
    expect(validate(d).find((x) => x.path === "layout.theme.accent")!.fix!.id).toBe("darken_accent");
  });
  it("dark table heading band", () => {
    const d = normal();
    d.layout.theme = { head_band: "#1F2937" };
    expect(validate(d).find((x) => x.path === "layout.theme.head_band")!.fix!.id).toBe("reset_head_band");
  });
  it("reads the school brand too", () => {
    expect(warnings(normal(), { brand: { ink: "#CCCCCC" } })).toContain("V12_CONTRAST");
    expect(hasBlockers(validate(normal(), { brand: { ink: "#CCCCCC" } }))).toBe(false);
  });
});

describe("validate V13: columns on a portrait page (warning)", () => {
  it("valid", () => expect(warnings(normal())).not.toContain("V13_COLUMNS"));
  it("more than 15 columns", () => {
    const d = normal();
    delete d.layout.table.period_annual;
    // 1 + 0 + 7×3 + 2 + 1 = 25
    const i = validate(d).find((x) => x.code === "V13_COLUMNS")!;
    expect(i.severity).toBe("warning");
    expect(i.fix!.id).toBe("use_landscape");
    expect(i.message).toMatch(/^25 columns/);
  });
  it("landscape is never warned", () => {
    const d = normal();
    delete d.layout.table.period_annual;
    d.layout.page.orientation = "landscape";
    expect(warnings(d)).not.toContain("V13_COLUMNS");
  });
});

describe("validate V14: text", () => {
  it("valid", () => expect(blockers(normal())).not.toContain("V14_TEXT"));
  it("a label over 40 characters", () => {
    const d = normal();
    d.layout.labels.total = "x".repeat(41);
    expect(blockers(d)).toContain("V14_TEXT");
  });
  it("a title over 80 characters; 80 is fine", () => {
    const d = normal();
    const t = d.layout.blocks.find((b) => b.type === "title")!;
    t.termly = "x".repeat(80);
    expect(blockers(d)).not.toContain("V14_TEXT");
    t.termly = "x".repeat(81);
    expect(blockers(d)).toContain("V14_TEXT");
  });
  it("HTML or control characters", () => {
    const d = normal();
    d.layout.labels.total = "<b>Total</b>";
    expect(blockers(d)).toContain("V14_TEXT");
    const e = normal();
    e.structure.components[0].label = "Class\u0007work";
    expect(blockers(e)).toContain("V14_TEXT");
  });
  it("an empty component label or title", () => {
    const d = normal();
    d.structure.components[0].label = "";
    expect(blockers(d)).toContain("V14_TEXT");
    const e = normal();
    e.layout.blocks.find((b) => b.type === "title")!.annual = "";
    expect(blockers(e)).toContain("V14_TEXT");
  });
  it("comment length limits", () => {
    const d = normal();
    d.structure.comments.max_chars = 10;
    expect(blockers(d)).toContain("V14_TEXT");
  });
});

describe("validate V15: theme values", () => {
  it("valid", () => {
    const d = normal();
    d.layout.theme = { accent: "#1F4FA8", base_size: 12, body_font: "inter", header_rule_w: -1, logo: "asset:12" };
    expect(blockers(d)).not.toContain("V15_THEME");
  });
  it.each([
    ["accent", "blue"],
    ["base_size", 40],
    ["margin", 2],
    ["body_font", "comic"],
    ["title_align", "justify"],
    ["header_rule_w", 9],
    ["box_radius", 30],
    ["striped", "yes"],
    ["logo", "https://example.com/x.png"],
    ["watermark", "x".repeat(25)],
  ])("%s = %p blocks with Reset field", (key, value) => {
    const d = normal();
    d.layout.theme = { [key]: value } as never;
    const i = validate(d).find((x) => x.code === "V15_THEME")!;
    expect(i.path).toBe(`layout.theme.${key}`);
    expect(i.fix).toEqual({ id: "reset_theme_field", label: "Reset field", params: { key } });
  });
  it("page settings", () => {
    const d = normal();
    (d.layout.page as { size: string }).size = "A3";
    expect(blockers(d)).toContain("V15_THEME");
  });
  it("a bad school brand value is a warning, not a blocker", () => {
    const issues = validate(normal(), { brand: { accent: "red" } });
    expect(issues.find((x) => x.path === "brand.accent")!.severity).toBe("warning");
  });
});

describe("validate V21: school fields", () => {
  const withFields = (fields: unknown[]) => {
    const d = normal();
    (d.structure as { fields?: unknown }).fields = fields;
    d.layout.blocks.push({ id: "bf", type: "custom_fields" });
    return d;
  };
  it("valid", () => {
    expect(blockers(withFields([field(), field({ key: "house", type: "select", options: ["Red", "Blue"] })]))).toEqual([]);
  });
  it("at most 12", () => expect(blockers(withFields(Array.from({ length: 13 }, (_, i) => field({ key: `f_${i}` }))))).toContain("V21_FIELDS"));
  it.each([
    ["bad key", field({ key: "Clubs" })],
    ["empty label", field({ label: " " })],
    ["long label", field({ label: "x".repeat(41) })],
    ["bad type", field({ type: "file" as never })],
    ["bad level", field({ level: "school" as never })],
    ["bad period", field({ period: "week" as never })],
    ["required not boolean", field({ required: "yes" as never })],
    ["bad enteredBy", field({ enteredBy: "parent" as never })],
    ["select with 1 option", field({ type: "select", options: ["Only"] })],
    ["select duplicate options", field({ type: "select", options: ["Red", "red"] })],
    ["min above max", field({ type: "number", min: 10, max: 5 })],
    ["step 0", field({ type: "number", step: 0 })],
    ["maxChars over 1000", field({ maxChars: 1001 })],
    ["help over 200", field({ help: "x".repeat(201) })],
  ])("%s", (_label, f) => {
    expect(blockers(withFields([f]))).toContain("V21_FIELDS");
  });
  it("duplicate keys", () => expect(blockers(withFields([field(), field()]))).toContain("V21_FIELDS"));
  it("a fields block without fields is a warning", () => {
    expect(warnings(withFields([]))).toContain("V21_FIELDS");
    expect(blockers(withFields([]))).toEqual([]);
  });
});

// ─── suggestions and fixes ───────────────────────────────────────────────────

describe("suggestions() and applyFix()", () => {
  const ids = (def: TemplateDefinition, opts?: Parameters<typeof suggestions>[1]) => suggestions(def, opts).map((s) => s.id);
  const fixOf = (def: TemplateDefinition, id: string, opts?: Parameters<typeof suggestions>[1]) => suggestions(def, opts).find((s) => s.id === id)!.fix!;

  it("presets raise no 'bad' suggestion", () => {
    for (const k of PRESET_KEYS) expect(suggestions(presetDefinition(k)).filter((s) => s.level === "bad")).toEqual([]);
  });

  it("weights: suggestion, fix balances to exactly 100, validation clears", () => {
    const d = normal();
    d.structure.components.forEach((c, i) => (c.weight = [10, 10, 10, 3][i]));
    const r = applyFix(d, fixOf(d, "weights_sum"));
    expect(r.applied).toBe(true);
    expect(r.definition.structure.components.reduce((a, c) => a + c.weight, 0)).toBe(100);
    expect(codes(validate(r.definition))).not.toContain("V1_WEIGHTS_SUM");
    expect(d.structure.components[0].weight).toBe(10); // input untouched
  });

  it("rank off: fix turns ranking on", () => {
    const d = normal();
    d.calculation.rank.enabled = false;
    expect(applyFix(d, fixOf(d, "rank_off")).definition.calculation.rank.enabled).toBe(true);
  });

  it("too many columns: landscape", () => {
    const d = normal();
    delete d.layout.table.period_annual;
    expect(applyFix(d, fixOf(d, "too_many_columns")).definition.layout.page.orientation).toBe("landscape");
  });

  it("year card repeats parts: totals only keeps total/grade/class average", () => {
    const d = normal();
    delete d.layout.table.period_annual;
    expect(applyFix(d, fixOf(d, "year_repeats_parts")).definition.layout.table.period_annual).toEqual(["total", "grade", "class_avg"]);
  });

  it("ink contrast: the fix lands on the brand (school scope) or the card", () => {
    const d = normal();
    const brand = { ink: "#C0C0C0" };
    const fix = fixOf(d, "ink_contrast", { brand });
    const school = applyFix(d, fix, { brand });
    expect(school.brand.ink).toBe("#111827");
    expect(contrast(resolveTheme(school.definition, { brand: school.brand }).ink, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(brand.ink).toBe("#C0C0C0");
    const card = applyFix(d, fix, { brand, scope: "card" });
    expect(card.definition.layout.theme!.ink).toBe("#111827");
    expect(card.brand.ink).toBe("#C0C0C0");
  });

  it("accent contrast: darken until headings pass 3:1", () => {
    const d = normal();
    d.layout.theme = { accent: "#FFE680" };
    const r = applyFix(d, fixOf(d, "accent_contrast"), { scope: "card" });
    const t = resolveTheme(r.definition);
    expect(contrast(t.accent, "#FFFFFF")).toBeGreaterThanOrEqual(3);
    expect(ids(r.definition)).not.toContain("accent_contrast");
  });

  it("head band contrast: reset", () => {
    const d = normal();
    d.layout.theme = { head_band: "#222222" };
    const r = applyFix(d, fixOf(d, "head_band_contrast"), { scope: "card" });
    expect(r.definition.layout.theme!.head_band).toBe("");
    expect(ids(r.definition)).not.toContain("head_band_contrast");
  });

  it("decision hidden / no grading scale / no key: add the block", () => {
    const d = cambridge();
    d.layout.blocks = d.layout.blocks.filter((b) => !["decision", "grading_scale", "key"].includes(b.type));
    for (const [id, type] of [
      ["decision_hidden", "decision"],
      ["no_grading_scale", "grading_scale"],
      ["no_key", "key"],
    ] as const) {
      const r = applyFix(d, fixOf(d, id));
      const b = r.definition.layout.blocks.find((x) => x.type === type)!;
      expect(b.hidden).toBe(false);
      const i = r.definition.layout.blocks.indexOf(b);
      expect(r.definition.layout.blocks[i - 1].type).toBe("results_table");
      expect(codes(validate(r.definition), "blocker")).toEqual([]);
    }
  });

  it("data-based: learners who joined mid-year (collapse) and drafted comments", () => {
    const d = cambridge();
    d.layout.table.not_enrolled = "blank";
    const s = ids(d, { data: DATASETS.primary });
    expect(s).toContain("joined_mid_year");
    expect(s).toContain("drafted_comments");
    expect(applyFix(d, fixOf(d, "joined_mid_year", { data: DATASETS.primary })).definition.layout.table.not_enrolled).toBe("collapse");
    expect(ids(d)).not.toContain("joined_mid_year");
  });

  it("validation fixes apply: add verification, sort bands, remove column, reset theme field", () => {
    const d = normal();
    d.layout.blocks = d.layout.blocks.filter((b) => b.type !== "verification");
    d.calculation.grade.bands = [
      { letter: "A", min: 80 },
      { letter: "B", min: 80 },
      { letter: "C", min: 40 },
    ];
    d.layout.table.period.push("median");
    d.layout.theme = { margin: 99, signatures: { principal: "javascript:alert(1)" } };
    let def = d;
    let brand = {};
    for (const issue of validate(d)) {
      if (!issue.fix) continue;
      const r = applyFix(def, issue.fix, { brand, scope: "card" });
      def = r.definition;
      brand = r.brand;
    }
    const after = validate(def);
    expect(codes(after, "blocker").filter((c) => ["V8_VERIFICATION", "V4_BANDS", "V6_COLUMN_UNKNOWN"].includes(c))).toEqual([]);
    expect(def.calculation.grade.bands.map((b) => b.min)).toEqual([80, 0]);
    expect(def.layout.theme!.margin).toBeUndefined();
    expect(def.layout.theme!.signatures).toEqual({});
    expect(def.layout.blocks.filter((b) => b.type === "verification")).toHaveLength(1);
  });

  it("an unknown fix or missing params returns copies unchanged", () => {
    const d = normal();
    expect(applyFix(d, { id: "nope" as never, label: "x" }).applied).toBe(false);
    expect(applyFix(d, { id: "remove_column", label: "x", params: { lane: "nope", key: "total" } }).applied).toBe(false);
    expect(applyFix(d, { id: "add_block", label: "x" }).applied).toBe(false);
    expect(applyFix(d, { id: "reset_theme_field", label: "x" }).applied).toBe(false);
    expect(applyFix(d, { id: "nope" as never, label: "x" }).definition).toEqual(d);
  });
});

// ─── theme ───────────────────────────────────────────────────────────────────

describe("resolveTheme", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgo=";
  it("defaults when nothing is set (serif page → Times, sans → Inter)", () => {
    const t = resolveTheme(normal());
    expect(t).toMatchObject({ ...DEFAULT_THEME, body_font: "inter", accent: "#16324F", signatures: {} });
    expect(resolveTheme(cambridge()).body_font).toBe("times");
  });
  it("school brand, then the card's own overrides", () => {
    const d = normal();
    d.layout.theme = { ink: "#0A0A0A", signatures: { principal: "asset:2" } };
    const t = resolveTheme(d, { brand: { accent: "#9B1C1C", ink: "#222222", signatures: { class_teacher: "asset:1", principal: "asset:9" } } });
    expect(t.accent).toBe("#9B1C1C");
    expect(t.ink).toBe("#0A0A0A");
    expect(t.signatures).toEqual({ class_teacher: "asset:1", principal: "asset:2" });
  });
  it("the legacy page accent is used only when neither brand nor card sets one", () => {
    const d = normal();
    d.layout.page.accent = "#1E5631";
    expect(resolveTheme(d).accent).toBe("#1E5631");
    expect(resolveTheme(d, { brand: { accent: "#9B1C1C" } }).accent).toBe("#9B1C1C");
  });
  it("invalid values fall back to their defaults and numbers are clamped", () => {
    const d = normal();
    d.layout.theme = {
      accent: "navy",
      head_band: "nope",
      body_font: "comic" as never,
      base_size: 99,
      margin: -4,
      title_align: "justify" as never,
      table_style: "double" as never,
      title_rule_color: "#12",
      watermark: "x".repeat(40),
      striped: "yes" as never,
    };
    const t = resolveTheme(d);
    expect(t).toMatchObject({ accent: "#16324F", head_band: "", body_font: "inter", base_size: 13, margin: 10, title_align: "center", table_style: "solid", title_rule_color: "", striped: false });
    expect(t.watermark).toHaveLength(24);
  });
  it("compact pages use 10 pt unless a size is set", () => {
    const d = normal();
    d.layout.page.style = "compact";
    expect(resolveTheme(d).base_size).toBe(10);
    d.layout.theme = { base_size: 12 };
    expect(resolveTheme(d).base_size).toBe(12);
  });
  it("images: asset refs and data URLs pass, anything else is dropped; resolveAsset maps refs", () => {
    const d = normal();
    d.layout.theme = { logo: "asset:42", stamp: PNG, accreditation_logo: "https://evil.example/x.png", signatures: { principal: "asset:7", parent: "javascript:x" } };
    const t = resolveTheme(d);
    expect(t.logo).toBe("asset:42");
    expect(t.stamp).toBe(PNG);
    expect(t.accreditation_logo).toBeNull();
    expect(t.signatures).toEqual({ principal: "asset:7" });
    const r = resolveTheme(d, null, { resolveAsset: (ref) => (ref.startsWith("asset:") ? `https://cdn.example/${ref.slice(6)}` : ref) });
    expect(r.logo).toBe("https://cdn.example/42");
    expect(r.signatures.principal).toBe("https://cdn.example/7");
    expect(r.stamp).toBe(PNG);
  });
  it("line widths: ranges, and -1 = automatic header rule", () => {
    const d = normal();
    d.layout.theme = { title_rule_w: 20, table_w: -2, box_w: 4, header_rule_w: -1 };
    const t = resolveTheme(d);
    expect([t.title_rule_w, t.table_w, t.box_w, t.header_rule_w]).toEqual([8, 0, 4, -1]);
    d.layout.theme.header_rule_w = 5;
    expect(resolveTheme(d).header_rule_w).toBe(5);
  });
  it("automatic header rule: none under the crest layout, 2 under the others; an explicit width wins", () => {
    expect(headerRuleWidth({ variant: "crest_contacts_accreditation" }, { header_rule_w: -1 })).toBe(0);
    expect(headerRuleWidth({ variant: "government" }, { header_rule_w: -1 })).toBe(2);
    expect(headerRuleWidth({ variant: "centered" }, { header_rule_w: -1 })).toBe(2);
    expect(headerRuleWidth(null, { header_rule_w: -1 })).toBe(2);
    expect(headerRuleWidth({ variant: "crest_contacts_accreditation" }, { header_rule_w: 3 })).toBe(3);
  });
  it("validateTheme reports exactly what resolveTheme would replace", () => {
    expect(validateTheme({ accent: "#1F4FA8", header_rule_w: -1, logo: "asset:1", logo_height: 64 }, "t")).toEqual([]);
    expect(validateTheme(null, "t")).toEqual([]);
    expect(validateTheme([] as never, "t")[0].code).toBe("V15_THEME");
    expect(validateTheme({ signatures: [] as never }, "t")[0].path).toBe("t.signatures");
  });
});

// ─── requirements (plan 11.1) and V22 ────────────────────────────────────────

describe("requirements()", () => {
  const keys = (def: TemplateDefinition, kind: "termly" | "annual" = "termly", ctx = {}) => requirements(def, kind, ctx).map((r) => r.key);

  it("normal preset", () => {
    expect(keys(normal())).toEqual([
      "marks:CW",
      "marks:HW",
      "marks:MD",
      "marks:EOT",
      "class_teacher_comment",
      "head_teacher_comment",
      "signature:class_teacher",
      "signature:head_teacher",
      "stamp",
      "logo",
      "registration",
    ]);
    const md = requirements(normal(), "termly").find((r) => r.key === "marks:MD")!;
    expect(md.meta).toEqual({ component: "MD", reads: ["MD", "FA"] });
    expect(md.required).toBe(true);
  });

  it("tvet preset", () => {
    expect(keys(tvet())).toEqual([
      "marks:FA",
      "marks:IA",
      "marks:CA",
      "conduct",
      "term_comment",
      "signature:headmaster",
      "stamp",
      "logo",
      "school_details",
      "module_weight",
      "registration",
    ]);
    const conduct = requirements(tvet(), "termly").find((r) => r.key === "conduct")!;
    expect(conduct.validation).toEqual({ type: "number", min: 0, max: 40, step: 0.5 });
  });

  it("cambridge preset: decision only on the year card", () => {
    expect(keys(cambridge())).toEqual([
      "marks:CW",
      "marks:HW",
      "marks:MD",
      "marks:EOT",
      "subject_comment",
      "signature:class_teacher",
      "signature:principal",
      "stamp",
      "logo",
      "registration",
    ]);
    expect(keys(cambridge(), "annual")).toContain("decision");
    const dec = requirements(cambridge(), "annual").find((r) => r.key === "decision")!;
    expect(dec.validation.options).toEqual(["Promoted", "Advised to repeat", "Dismissed"]);
    const d = cambridge();
    d.calculation.decision.on = "term";
    expect(keys(d)).toContain("decision");
    d.calculation.decision.mode = "rule";
    expect(keys(d, "annual")).not.toContain("decision");
  });

  it("parent signatures are signed by hand; hidden blocks ask for nothing", () => {
    expect(keys(normal())).not.toContain("signature:parent");
    const d = normal();
    d.layout.blocks.forEach((b) => {
      if (b.type === "comments" || b.type === "signatures" || b.type === "header") b.hidden = true;
    });
    const k = keys(d);
    expect(k).not.toContain("class_teacher_comment");
    expect(k).not.toContain("stamp");
    expect(k).not.toContain("logo");
  });

  it("attendance / attributes / next term blocks", () => {
    const d = normal();
    d.layout.blocks.push({ id: "x1", type: "attendance" }, { id: "x2", type: "attributes" }, { id: "x3", type: "next_term" });
    const r = requirements(d, "termly");
    expect(r.find((x) => x.key === "attendance")!.source).toBe("tendo");
    expect(r.find((x) => x.key === "attributes")!.level).toBe("learner_attribute");
    expect(r.find((x) => x.key === "next_term")!.validation.type).toBe("date");
  });

  it("preferred name only when a comment uses the token", () => {
    expect(keys(normal(), "termly", { commentTexts: ["Well done {{student.name}}"] })).not.toContain("preferred_name");
    expect(keys(normal(), "termly", { commentTexts: ["Well done {{ student.preferred_name }}"] })).toContain("preferred_name");
  });

  it("custom fields per type, level and period, only the listed ones", () => {
    const d = normal();
    d.structure.fields = [
      field({ key: "clubs", type: "text", maxChars: 80 }),
      field({ key: "days_off", type: "number", min: 0, max: 60, step: 1, level: "learner", period: "year" }),
      field({ key: "house", type: "select", options: ["Red", "Blue"], required: false }),
      field({ key: "trip_on", type: "date", level: "class" }),
      field({ key: "swims", type: "boolean", level: "class", period: "year", enteredBy: "admin" }),
    ];
    d.layout.blocks.push({ id: "bf", type: "custom_fields" });
    const term = requirements(d, "termly").filter((r) => r.kind === "custom_field");
    expect(term.map((r) => r.key)).toEqual(["field:clubs", "field:house", "field:trip_on"]);
    const year = requirements(d, "annual").filter((r) => r.kind === "custom_field");
    expect(year.map((r) => [r.key, r.level])).toEqual([
      ["field:clubs", "learner_term"],
      ["field:days_off", "learner_year"],
      ["field:house", "learner_term"],
      ["field:trip_on", "class_term"],
      ["field:swims", "class_year"],
    ]);
    expect(year.find((r) => r.key === "field:clubs")!.validation).toMatchObject({ type: "text", maxChars: 80 });
    expect(year.find((r) => r.key === "field:house")!.required).toBe(false);
    expect(year.find((r) => r.key === "field:swims")!.entered_by).toBe("admin");
    d.layout.blocks[d.layout.blocks.length - 1].fields = ["house"];
    expect(requirements(d, "annual").filter((r) => r.kind === "custom_field").map((r) => r.key)).toEqual(["field:house"]);
    d.layout.blocks[d.layout.blocks.length - 1].hidden = true;
    expect(requirements(d, "annual").filter((r) => r.kind === "custom_field")).toEqual([]);
  });

  it("every requirement has a key, label, help and storage", () => {
    for (const k of PRESET_KEYS as PresetKey[])
      for (const kind of ["termly", "annual"] as const)
        for (const r of requirements(presetDefinition(k), kind)) {
          expect(r.key && r.label && r.help && r.storage).toBeTruthy();
        }
  });
});

describe("checkRequirementValue (V22)", () => {
  const req = (validation: Requirement["validation"], required = true): Requirement => ({
    key: "k",
    kind: "custom_field",
    label: "K",
    level: "learner_term",
    entered_by: "class_teacher",
    source: "workbench",
    required,
    storage: "input:k",
    validation,
    help: "h",
  });
  it("required vs optional empty values", () => {
    expect(checkRequirementValue(req({ type: "text" }), "")).toBe("This is required.");
    expect(checkRequirementValue(req({ type: "text" }), null)).toBe("This is required.");
    expect(checkRequirementValue(req({ type: "text" }, false), "")).toBeNull();
  });
  it("number: min, max, step (from min), not a number", () => {
    const r = req({ type: "number", min: 0, max: 40, step: 0.5 });
    expect(checkRequirementValue(r, 35.5)).toBeNull();
    expect(checkRequirementValue(r, "35.5")).toBeNull();
    expect(checkRequirementValue(r, 40)).toBeNull();
    expect(checkRequirementValue(r, -1)).toMatch(/At least 0/);
    expect(checkRequirementValue(r, 41)).toMatch(/At most 40/);
    expect(checkRequirementValue(r, 35.3)).toMatch(/steps of 0.5/);
    expect(checkRequirementValue(r, "abc")).toBe("Enter a number.");
    expect(checkRequirementValue(req({ type: "number", min: 1, step: 2 }), 3)).toBeNull();
    expect(checkRequirementValue(req({ type: "number", min: 1, step: 2 }), 4)).toMatch(/steps/);
  });
  it("text: trimmed length and unclosed tokens", () => {
    const r = req({ type: "text", minChars: 10, maxChars: 20 });
    expect(checkRequirementValue(r, "Works hard daily")).toBeNull();
    expect(checkRequirementValue(r, "   short   ")).toMatch(/At least 10/);
    expect(checkRequirementValue(r, "x".repeat(21))).toMatch(/At most 20/);
    expect(checkRequirementValue(r, "Great {{student.name")).toMatch(/not closed/);
    expect(checkRequirementValue(r, "Great {{ }} work")).toMatch(/not closed/);
    expect(checkRequirementValue(r, 42)).toBe("Enter text.");
  });
  it("select", () => {
    const r = req({ type: "select", options: ["Promoted", "Repeat"] });
    expect(checkRequirementValue(r, "Repeat")).toBeNull();
    expect(checkRequirementValue(r, "Expelled")).toBe("Pick one of the options.");
    expect(checkRequirementValue(r, 1)).toBe("Pick an option.");
  });
  it("date", () => {
    const r = req({ type: "date" });
    expect(checkRequirementValue(r, "2026-09-07")).toBeNull();
    expect(checkRequirementValue(r, "07/09/2026")).toMatch(/YYYY-MM-DD/);
    expect(checkRequirementValue(r, "2026-13-45")).toMatch(/YYYY-MM-DD/);
  });
  it("boolean", () => {
    const r = req({ type: "boolean" });
    expect(checkRequirementValue(r, false)).toBeNull();
    expect(checkRequirementValue(r, "yes")).toBe("Yes or no.");
  });
  it("every preset requirement accepts a sensible value and refuses a bad one", () => {
    const good: Record<string, unknown> = { number: 10, text: "A good term of steady work", select: undefined, date: "2026-09-07", boolean: true };
    for (const k of PRESET_KEYS as PresetKey[])
      for (const r of requirements(presetDefinition(k), "annual")) {
        if (r.validation.type === "marks" || r.validation.type === "asset") continue;
        const v = r.validation.type === "select" ? (r.validation.options || [])[0] : good[r.validation.type];
        expect([r.key, checkRequirementValue(r, v)]).toEqual([r.key, null]);
        expect(checkRequirementValue(r, { x: 1 })).not.toBeNull();
      }
  });
});

// ─── verification ────────────────────────────────────────────────────────────

describe("verification codes and links", () => {
  it("a code is 16 Crockford symbols in 4 groups (80 bits from the random source)", () => {
    let asked = 0;
    const code = generateVerificationCode((n) => {
      asked = n;
      return crypto.randomBytes(n);
    });
    expect(asked * 8).toBeGreaterThanOrEqual(64);
    expect(code).toMatch(CODE_PATTERN);
    expect(isVerificationCode(code)).toBe(true);
    expect(code.replace(/-/g, "")).toHaveLength(16);
  });
  it("uses every random bit: different bytes give different codes, all bits reach the code", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) seen.add(generateVerificationCode((n) => crypto.randomBytes(n)));
    expect(seen.size).toBe(2000);
    // Flip each of the 80 bits: every flip changes the code (no bit is dropped).
    const base = new Uint8Array(10);
    const c0 = generateVerificationCode(() => base);
    expect(c0).toBe("0000-0000-0000-0000");
    for (let bit = 0; bit < 80; bit++) {
      const b = new Uint8Array(10);
      b[bit >> 3] = 1 << (7 - (bit & 7));
      expect(generateVerificationCode(() => b)).not.toBe(c0);
    }
    expect(generateVerificationCode(() => new Uint8Array(10).fill(255))).toBe("ZZZZ-ZZZZ-ZZZZ-ZZZZ");
  });
  it("only uses the Crockford alphabet (no I, L, O, U)", () => {
    for (let i = 0; i < 200; i++) expect(generateVerificationCode((n) => crypto.randomBytes(n))).not.toMatch(/[ILOU]/);
    expect(CODE_ALPHABET).toHaveLength(32);
  });
  it("refuses a short random source", () => {
    expect(() => generateVerificationCode(() => new Uint8Array(9))).toThrow(/too few bytes/);
  });
  it("normalises what a person types", () => {
    expect(normalizeVerificationCode("7kq2 m9tx 4bhd zr0c")).toBe("7KQ2-M9TX-4BHD-ZR0C");
    expect(normalizeVerificationCode("7KQ2-M9TX-4BHD-ZROC")).toBe("7KQ2-M9TX-4BHD-ZR0C");
    expect(normalizeVerificationCode("iL00-0000-0000-0000")).toBe("1100-0000-0000-0000");
    expect(normalizeVerificationCode("7KQ2-M9TX-4BHD")).toBeNull();
    expect(normalizeVerificationCode("UUUU-UUUU-UUUU-UUUU")).toBeNull();
    expect(normalizeVerificationCode(null)).toBeNull();
  });
  it("url shape: <base>/<code>?v=<version>, trailing slashes trimmed, version at least 1", () => {
    expect(verificationUrl("https://app.example/taskmentor/verify/", "7KQ2-M9TX-4BHD-ZR0C", 3)).toBe("https://app.example/taskmentor/verify/7KQ2-M9TX-4BHD-ZR0C?v=3");
    expect(verifyInfo({ code: "7KQ2-M9TX-4BHD-ZR0C", version: 0, base: "https://v.example//" })).toEqual({
      code: "7KQ2-M9TX-4BHD-ZR0C",
      version: 1,
      url: "https://v.example/7KQ2-M9TX-4BHD-ZR0C?v=1",
    });
    expect(verifyInfo({ code: "X", version: 2.7, base: "b" }).version).toBe(2);
    expect(new URL(verificationUrl("https://v.example", "A B", 1)).pathname).toBe("/A%20B");
  });
  it("preview codes are readable and never a real code", () => {
    const p = previewVerifyInfo({ year: "2025-2026", annual: true, studentId: 7 });
    expect(p.code).toBe("HLS-2025-Y-0007");
    expect(isVerificationCode(p.code)).toBe(false);
    expect(normalizeVerificationCode(p.code)).toBeNull();
    expect(previewVerifyInfo({ annual: false, term: 2, studentId: 1, schoolCode: "abc", base: "https://x.example/" }).url).toBe("https://x.example/ABC--T2-0001?v=1");
  });
  it("ensureVerification adds one QR block before the footer, or shows the hidden one", () => {
    const d = cambridge();
    d.layout.blocks = d.layout.blocks.filter((b) => b.type !== "verification");
    ensureVerification(d);
    const i = d.layout.blocks.findIndex((b) => b.type === "verification");
    expect(d.layout.blocks[i + 1].type).toBe("footer_contacts");
    ensureVerification(d);
    expect(d.layout.blocks.filter((b) => b.type === "verification")).toHaveLength(1);
    d.layout.blocks[i].hidden = true;
    ensureVerification(d);
    expect(d.layout.blocks[i].hidden).toBe(false);
  });
});

// ─── edits helpers ───────────────────────────────────────────────────────────

describe("edits helpers", () => {
  it("balanceWeights always sums to 100 (property, 5000 random edits)", () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let n = 0; n < 5000; n++) {
      const count = 1 + Math.floor(rnd() * 6);
      const def = { structure: { components: Array.from({ length: count }, (_, i) => ({ code: `C${i}`, label: "x", weight: Math.floor(rnd() * 100), reads: [] })) } } as unknown as TemplateDefinition;
      if (rnd() < 0.1) def.structure.components.forEach((c) => (c.weight = 0));
      const i = Math.floor(rnd() * count);
      const v = rnd() * 140 - 20;
      balanceWeights(def, i, v);
      const ws = def.structure.components.map((c) => c.weight);
      expect(ws.reduce((a, b) => a + b, 0)).toBe(count === 1 ? Math.max(0, Math.min(100, Math.round(v))) : 100);
      expect(ws[i]).toBe(Math.max(0, Math.min(100, Math.round(v))));
      for (const w of ws) {
        expect(Number.isInteger(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it("balanceWeights ignores an index out of range", () => {
    const d = normal();
    balanceWeights(d, 9, 50);
    expect(d.structure.components.map((c) => c.weight)).toEqual([15, 10, 25, 50]);
  });
  it("balanceToHundred always sums to 100 with non-negative whole weights", () => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let n = 0; n < 3000; n++) {
      const count = 1 + Math.floor(rnd() * 8);
      const def = { structure: { components: Array.from({ length: count }, () => ({ weight: rnd() < 0.2 ? 0 : Math.round(rnd() * 300) })) } } as unknown as TemplateDefinition;
      balanceToHundred(def);
      const ws = def.structure.components.map((c) => c.weight);
      expect(ws.reduce((a, b) => a + b, 0)).toBe(100);
      for (const w of ws) {
        expect(Number.isInteger(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it("newBlock / setBlockShown / setTextAtPath", () => {
    const d = normal();
    const b = newBlock(d, "verification");
    expect(d.layout.blocks.some((x) => x.id === b.id)).toBe(false);
    setBlockShown(d, "attendance", true);
    const i = d.layout.blocks.findIndex((x) => x.type === "attendance");
    expect(d.layout.blocks[i - 1].type).toBe("results_table");
    setBlockShown(d, "attendance", false);
    expect(d.layout.blocks[i].hidden).toBe(true);
    expect(setTextAtPath(d, "labels.total", "TOTAL")).toBe(true);
    expect(d.layout.labels.total).toBe("TOTAL");
    expect(setTextAtPath(d, "group:core", "Core")).toBe(true);
    expect(setTextAtPath(d, "group:nope", "x")).toBe(false);
    expect(setTextAtPath(d, "block:b2:termly", "TERM REPORT")).toBe(true);
    expect(setTextAtPath(d, "block:b3:field_labels.name", "LEARNER")).toBe(true);
    expect(d.layout.blocks.find((x) => x.id === "b3")!.field_labels).toEqual({ name: "LEARNER" });
    expect(setTextAtPath(d, "block:b2:variant", "x")).toBe(false);
    expect(setTextAtPath(d, "block:zz:termly", "x")).toBe(false);
    expect(setTextAtPath(d, "school.name", "x")).toBe(false);
    expect(validate(d).filter((x) => x.severity === "blocker")).toEqual([]);
  });
});
