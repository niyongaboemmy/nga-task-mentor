/**
 * Report Card Studio engine: buildFromSpec (Build it from my example). Hand-
 * written CardSpecs as a vision model would return them for the printed
 * Cambridge annual samples, an RTB/CAMIS TVET card, a general-education card
 * and partial / garbage answers. Every result must pass validate() with no
 * blockers. Pure: no database, no AI.
 */
import { buildFromSpec, hasBlockers, specCode, specPreset, validate, type CardSpec, type TemplateDefinition } from "../vendor/report-card-engine";

const blockers = (def: TemplateDefinition) => validate(def).filter((i) => i.severity === "blocker");
const blockOf = (def: TemplateDefinition, type: string) => def.layout.blocks.find((b) => b.type === type);
const shown = (def: TemplateDefinition, type: string) => def.layout.blocks.some((b) => b.type === type && !b.hidden);

const CAMBRIDGE_ANNUAL: CardSpec = {
  kind: "cambridge",
  orientation: "landscape",
  header: { variant: "crest_contacts_accreditation", has_accreditation_logo: true, title_termly: "STUDENT TERM REPORT", title_annual: "STUDENT ANNUAL REPORT" },
  identity: [{ field: "name", label: "NAME" }, { field: "class", label: "GRADE" }, { field: "registration" }, { field: "year", label: "ACADEMIC YEAR" }],
  qualification: false,
  table: {
    per_term: ["total", "grade", "class_avg"],
    year: ["total", "grade", "class_avg"],
    before: [],
    after: ["comment", "teacher"],
    summary_rows: ["overall"],
    groups: [{ label: "Core subjects" }, { label: "Non Core Subjects", counts_in_average: true }],
  },
  grading: {
    type: "letters",
    bands: [
      { letter: "A*", min: 90 },
      { letter: "A", min: 80 },
      { letter: "B", min: 70 },
      { letter: "C", min: 60 },
      { letter: "D", min: 50 },
      { letter: "E", min: 40 },
      { letter: "F", min: 30 },
      { letter: "G", min: 20 },
      { letter: "U", min: 0 },
    ],
  },
  comments: { per_subject: true, per_term: false, class_teacher: false, head_teacher: false },
  decision: { mode: "manual", options: ["Promoted", "Advised to repeat", "Dismissed"] },
  signatures: ["class_teacher", "principal"],
  key: true,
  colors: { accent: "#1f3a8a" },
  labels: { total: "TOT", grade: "G.R", class_avg: "C.A", overall: "Overall Average" },
};

const TVET_RTB: CardSpec = {
  kind: "tvet",
  orientation: "portrait",
  header: { variant: "government", has_accreditation_logo: false, title_termly: "LEARNER'S ASSESSMENT REPORT", title_annual: "LEARNER'S ASSESSMENT REPORT" },
  identity: [{ field: "year" }, { field: "class" }, { field: "name", label: "LEARNER'S NAME" }, { field: "registration", label: "SDMS ID" }],
  qualification: true,
  table: {
    per_term: ["comp:FA", "comp:IA", "comp:CA", "total"],
    year: ["total", "pct", "grade"],
    before: ["weight"],
    after: [],
    summary_rows: ["totals", "overall", "position", "conduct", "term_comment"],
    groups: [{ label: "COMPLEMENTARY MODULES" }, { label: "CORE MODULES · GENERAL" }, { label: "CORE MODULES · SPECIFIC" }],
  },
  components: [
    { code: "FA", label: "Formative assessment" },
    { code: "IA", label: "Integrated assessment" },
    { code: "CA", label: "Comprehensive assessment" },
  ],
  grading: { type: "competence", pass_mark: 50, thresholds: { "CORE MODULES · SPECIFIC": 70, "CORE MODULES · GENERAL": 50, "COMPLEMENTARY MODULES": 50 } },
  comments: { per_subject: false, per_term: true, class_teacher: false, head_teacher: false },
  decision: { mode: "rule", options: ["Promoted", "Re-assessment required"] },
  signatures: ["headmaster"],
  key: true,
  deliberation: true,
  conduct: { max: 40 },
};

const NORMAL: CardSpec = {
  kind: "normal",
  orientation: "portrait",
  header: { variant: "centered", title_termly: "END OF TERM REPORT" },
  identity: [{ field: "name" }, { field: "class" }, { field: "term" }, { field: "year" }],
  table: {
    per_term: ["comp:CAT", "comp:EX", "total", "grade", "position"],
    year: [],
    after: ["teacher"],
    summary_rows: ["overall"],
  },
  components: [
    { code: "CAT", label: "Continuous assessment", weight: 40 },
    { code: "EX", label: "Exam", weight: 60 },
  ],
  grading: {
    type: "letters",
    bands: [
      { letter: "A", min: 75 },
      { letter: "B", min: 65 },
      { letter: "C", min: 50 },
      { letter: "D", min: 35 },
    ],
    pass_mark: 50,
  },
  comments: { class_teacher: true, head_teacher: true },
  decision: { mode: "none" },
  signatures: ["class_teacher", "head teacher", "Parent/Guardian"],
};

describe("buildFromSpec: Cambridge annual (printed samples)", () => {
  const r = buildFromSpec(CAMBRIDGE_ANNUAL);
  const d = r.definition;

  it("is a valid card from the Cambridge preset", () => {
    expect(blockers(d)).toEqual([]);
    expect(d.key).toBe("cambridge");
    expect(r.built[0]).toMatch(/Cambridge/);
  });

  it("sets the page, header, titles and learner details", () => {
    expect(d.layout.page.orientation).toBe("landscape");
    expect(blockOf(d, "header")).toMatchObject({ variant: "crest_contacts_accreditation", accreditation: true });
    expect(blockOf(d, "title")).toMatchObject({ termly: "STUDENT TERM REPORT", annual: "STUDENT ANNUAL REPORT" });
    expect(blockOf(d, "identity")).toMatchObject({ fields: ["name", "class", "registration", "year"], field_labels: { name: "NAME", class: "GRADE", year: "ACADEMIC YEAR" } });
    expect(shown(d, "qualification")).toBe(false);
  });

  it("builds the table lanes and the A* to U scale", () => {
    expect(d.layout.table).toMatchObject({ period: ["total", "grade", "class_avg"], annual: ["total", "grade", "class_avg"], leading: [], trailing: ["comment", "teacher"], summary: ["overall"] });
    expect(d.layout.table.period_annual).toBeUndefined();
    expect(d.calculation.grade.bands.map((b) => b.letter)).toEqual(["A*", "A", "B", "C", "D", "E", "F", "G", "U"]);
    expect(d.calculation.grade.bands[8].min).toBe(0);
    expect(d.structure.subject_groups.map((g) => g.label)).toEqual(["Core subjects", "Non Core Subjects"]);
    expect(d.structure.comments.per_subject).toBe(true);
    expect(d.layout.labels).toMatchObject({ total: "TOT", grade: "G.R", class_avg: "C.A", overall: "Overall Average" });
  });

  it("keeps the decision, signatures on the grading scale, key and QR; sets the colour", () => {
    expect(d.calculation.decision).toMatchObject({ mode: "manual", options: ["Promoted", "Advised to repeat", "Dismissed"] });
    expect(blockOf(d, "grading_scale")?.signatures).toEqual(["class_teacher", "principal"]);
    expect(shown(d, "key")).toBe(true);
    expect(shown(d, "verification")).toBe(true);
    expect(d.layout.theme?.accent).toBe("#1F3A8A");
  });

  it("says what was built in plain sentences", () => {
    expect(r.built).toEqual(expect.arrayContaining(["Landscape page", "Columns per term: TOT, G.R, C.A", "Grading scale A* to U (9 bands)", "QR verification kept (required on every card)"]));
    expect(r.check).toEqual(expect.arrayContaining([expect.stringMatching(/accreditation logo/)]));
  });
});

describe("buildFromSpec: TVET RTB / CAMIS", () => {
  const r = buildFromSpec(TVET_RTB);
  const d = r.definition;

  it("is a valid competence card from the TVET preset", () => {
    expect(blockers(d)).toEqual([]);
    expect(d.key).toBe("tvet");
    expect(d.calculation.term_total.op).toBe("sum_scaled");
    expect(d.calculation.grade.type).toBe("competence");
  });

  it("maps the module columns, groups and pass lines", () => {
    expect(d.structure.components.map((c) => c.code)).toEqual(["FA", "IA", "CA"]);
    expect(d.structure.components.find((c) => c.code === "FA")?.reads).toEqual(["FA", "CW", "HW", "MD"]);
    expect(d.layout.table).toMatchObject({ leading: ["weight"], period: ["comp:FA", "comp:IA", "comp:CA", "total"], annual: ["total", "pct", "grade"], summary: ["totals", "overall", "position", "conduct", "term_comment"] });
    const keys = d.structure.subject_groups.map((g) => g.key);
    expect(keys).toHaveLength(3);
    const byLabel = Object.fromEntries(d.structure.subject_groups.map((g) => [g.label, g.key]));
    expect(d.calculation.grade.thresholds?.[byLabel["CORE MODULES · SPECIFIC"]]).toBe(70);
    expect(d.calculation.grade.thresholds?.[byLabel["COMPLEMENTARY MODULES"]]).toBe(50);
    expect(d.calculation.rank.enabled).toBe(true);
  });

  it("keeps the TVET blocks and the rule decision", () => {
    expect(blockOf(d, "header")?.variant).toBe("government");
    expect(shown(d, "qualification")).toBe(true);
    expect(shown(d, "deliberation")).toBe(true);
    expect(blockOf(d, "signatures")?.signatures).toEqual(["headmaster"]);
    expect(d.calculation.decision).toMatchObject({ mode: "rule", rule: "all_passed", options: ["Promoted", "Re-assessment required"] });
    expect(d.structure.conduct_max).toBe(40);
    expect(d.layout.labels.conduct).toBe("Conduct /40");
    expect(r.check).toEqual(expect.arrayContaining([expect.stringMatching(/module's weight/)]));
  });
});

describe("buildFromSpec: Normal (general education)", () => {
  const r = buildFromSpec(NORMAL);
  const d = r.definition;

  it("is valid, with the printed parts and weights", () => {
    expect(blockers(d)).toEqual([]);
    expect(d.key).toBe("normal");
    expect(d.structure.components).toEqual([
      { code: "CAT", label: "Continuous assessment", weight: 40, reads: ["CW"] },
      { code: "EX", label: "Exam", weight: 60, reads: ["EOT"] },
    ]);
  });

  it("moves a position column to the summary and turns ranking on", () => {
    expect(d.layout.table.period).toEqual(["comp:CAT", "comp:EX", "total", "grade"]);
    expect(d.layout.table.summary).toEqual(["overall", "position"]);
    expect(d.calculation.rank.enabled).toBe(true);
    expect(d.layout.table.annual).toEqual([]);
    expect(d.layout.table.period_annual).toBeUndefined();
  });

  it("fills the lowest band down to 0 and reports it", () => {
    expect(d.calculation.grade.bands.map((b) => [b.letter, b.min])).toEqual([
      ["A", 75],
      ["B", 65],
      ["C", 50],
      ["D", 0],
    ]);
    expect(r.check).toEqual(expect.arrayContaining([expect.stringMatching(/lowest band \(D\) started at 35%/)]));
    expect(d.calculation.grade.pass_mark).toBe(50);
  });

  it("comments, signatures (synonyms), titles and no decision", () => {
    expect(blockOf(d, "comments")).toMatchObject({ who: ["class_teacher", "head_teacher"] });
    expect(blockOf(d, "signatures")?.signatures).toEqual(["class_teacher", "head_teacher", "parent"]);
    expect(blockOf(d, "title")?.termly).toBe("END OF TERM REPORT");
    expect(r.check).toEqual(expect.arrayContaining([expect.stringMatching(/Only the term card title/)]));
    expect(shown(d, "decision")).toBe(false);
  });
});

describe("buildFromSpec: partial and garbage answers", () => {
  it("an empty spec is the normal preset, still valid", () => {
    const r = buildFromSpec({});
    expect(blockers(r.definition)).toEqual([]);
    expect(r.definition.key).toBe("normal");
    expect(r.built).toEqual(["Started from the Normal (general education) card", "QR verification kept (required on every card)"]);
  });

  it("non-object input never throws", () => {
    for (const bad of [null, undefined, 42, "card", [1, 2]] as unknown[]) {
      const r = buildFromSpec(bad as CardSpec);
      expect(hasBlockers(validate(r.definition))).toBe(false);
    }
    expect(buildFromSpec(null as unknown as CardSpec).check[0]).toMatch(/could not be read/);
  });

  it("garbage values are ignored field by field and listed in check[]", () => {
    const spec = {
      kind: "other",
      orientation: "sideways",
      header: { variant: "fancy", title_termly: "<script>alert(1)</script>REPORT" },
      identity: [{ field: "shoe_size" }, { field: "learner", label: "PUPIL" }],
      table: { per_term: ["comp:ZZ", "banana", "total"], year: "lots", summary_rows: ["average", "weather"] },
      components: [{ code: "!!!" }],
      grading: { bands: [{ letter: "A", min: 200 }, { letter: "B", min: "x" }], pass_mark: 140 },
      decision: { mode: "rule", options: ["Only one"] },
      signatures: ["janitor"],
      key: "maybe",
      colors: { accent: "blue-ish" },
      conduct: { max: -3 },
      mystery: true,
    } as unknown as CardSpec;
    const r = buildFromSpec(spec);
    const d = r.definition;
    expect(blockers(d)).toEqual([]);
    expect(d.layout.page.orientation).toBe("portrait");
    expect(blockOf(d, "header")?.variant).toBe("centered");
    expect(blockOf(d, "title")?.termly).not.toMatch(/[<>]/);
    expect(blockOf(d, "identity")).toMatchObject({ fields: ["name"], field_labels: { name: "PUPIL" } });
    expect(d.layout.table.period).toEqual(["total"]);
    expect(d.layout.table.summary).toEqual(["overall"]);
    expect(d.calculation.grade.pass_mark).toBe(50);
    expect(d.calculation.grade.bands.length).toBeGreaterThanOrEqual(2);
    expect(d.calculation.decision.options.length).toBeGreaterThanOrEqual(2);
    expect(d.layout.theme?.accent).toBeUndefined();
    const all = r.check.join("\n");
    for (const re of [/Ignored "mystery"/, /orientation "sideways"/, /Header layout "fancy"/, /shoe_size/, /banana/, /weather/, /janitor/, /"key" was not yes or no/, /Colour "blue-ish"/, /conduct maximum/, /Pass mark 140/, /did not look like a Normal/])
      expect(all).toMatch(re);
  });

  it("weights that do not add up are scaled to 100; missing weights split equally", () => {
    const scaled = buildFromSpec({ components: [{ code: "CW", weight: 20 }, { code: "EOT", weight: 60 }] });
    expect(scaled.definition.structure.components.map((c) => c.weight)).toEqual([25, 75]);
    expect(scaled.check.join()).toMatch(/added up to 80: scaled to 100 \(25\/75\)/);
    const equal = buildFromSpec({ components: [{ code: "T1" }, { code: "T2" }, { code: "T3" }] });
    expect(equal.definition.structure.components.map((c) => c.weight)).toEqual([34, 33, 33]);
    expect(equal.check.join()).toMatch(/Weights were not printed: split equally as 34\/33\/33/);
    const kept = buildFromSpec({ components: [{ code: "CW" }, { code: "HW" }, { code: "MD" }, { code: "EOT" }] });
    expect(kept.check.join()).toMatch(/Weights were not printed: kept 15\/10\/25\/50/);
    for (const r of [scaled, equal, kept]) expect(blockers(r.definition)).toEqual([]);
  });

  it("components come from comp: columns when not listed; a step that would break the card is skipped", () => {
    const r = buildFromSpec({ table: { per_term: ["comp:CW", "comp:EOT", "total"] } });
    expect(r.definition.structure.components.map((c) => c.code)).toEqual(["CW", "EOT"]);
    expect(r.definition.layout.table.period).toEqual(["comp:CW", "comp:EOT", "total"]);
    expect(blockers(r.definition)).toEqual([]);
    const bad = buildFromSpec({ decision: { mode: "manual", options: ["Yes", "yes"] } });
    expect(blockers(bad.definition)).toEqual([]);
  });

  it("picks the preset from the evidence when kind is missing", () => {
    expect(specPreset({ components: [{ code: "FA" }] })).toBe("tvet");
    expect(specPreset({ grading: { type: "competence" } })).toBe("tvet");
    expect(specPreset({ table: { before: ["W"] } })).toBe("tvet");
    expect(specPreset({ grading: { bands: [{ letter: "A*", min: 90 }] } })).toBe("cambridge");
    expect(specPreset({ table: { per_term: ["total", "grade", "class_avg"], year: ["total"] } })).toBe("cambridge");
    expect(specPreset({ table: { per_term: ["comp:CW", "total"] } })).toBe("normal");
    expect(specCode("C.A")).toBe("CA");
    expect(specCode("1st test")).toBe("C1STTEST");
    expect(specCode("")).toBeNull();
  });
});
