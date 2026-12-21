import { decideCardAccess, resolveRelease, countsInClass, missingMarksOf, type Audience, type CardAccessFacts } from "../reportCardRelease";
import {
  DEFAULT_RELEASE_SETTINGS,
  normalizeRelease,
  normalizeScheme,
  normalizeSubjectWeights,
  schemeEtag,
  type ReleaseSettings,
  type ReportCardScheme,
} from "../tenantSettings";
import { normalAverage } from "../reportCardDocument";
import { hasSubjectWeights, schemeToDefinition, subjectWeightOf } from "../reportCardEngineAdapter";
import { compute, presetDefinition, type CohortData } from "../../vendor/report-card-engine";

/**
 * Report card controls: the pure rules. Who may view / download / print a
 * card, how a class's settings resolve, the validation of the new settings,
 * and the two calculation rules (weighted average, uncounted learners).
 */

const on: ReleaseSettings = { ...DEFAULT_RELEASE_SETTINGS };
const card = (over: Partial<CardAccessFacts> = {}): CardAccessFacts => ({ status: "published", view_hold: false, download_hold: false, print_hold: false, ...over });
const codeOf = (d: ReturnType<typeof decideCardAccess>) => (d.allowed ? "OK" : d.code);

describe("decideCardAccess", () => {
  it("lets students and parents see and download a published card by default", () => {
    for (const a of ["student", "parent"] as Audience[]) {
      expect(codeOf(decideCardAccess("view", a, card(), on))).toBe("OK");
      expect(codeOf(decideCardAccess("download", a, card(), on))).toBe("OK");
    }
  });

  it("approved is not published: students and parents see nothing until it is", () => {
    for (const status of ["draft", "reviewed", "approved"]) {
      expect(codeOf(decideCardAccess("view", "student", card({ status }), on))).toBe("NOT_PUBLISHED");
      expect(codeOf(decideCardAccess("view", "parent", card({ status }), on))).toBe("NOT_PUBLISHED");
    }
  });

  it("students and parents each have a switch, and closing students closes parents too", () => {
    const s = { ...on, audience_student: false };
    expect(codeOf(decideCardAccess("view", "student", card(), s))).toBe("AUDIENCE_OFF");
    for (const action of ["view", "download", "print"] as const) expect(codeOf(decideCardAccess(action, "parent", card(), s))).toBe("AUDIENCE_OFF");
    // Staff are not touched by the students' switch.
    expect(codeOf(decideCardAccess("view", "teacher", card(), s))).toBe("OK");
    expect(codeOf(decideCardAccess("view", "manager", card(), s))).toBe("OK");
    const p = { ...on, audience_parent: false };
    expect(codeOf(decideCardAccess("view", "parent", card(), p))).toBe("AUDIENCE_OFF");
    expect(codeOf(decideCardAccess("view", "student", card(), p))).toBe("OK");
  });

  it("teachers work on unpublished cards; the published card follows the teacher switch", () => {
    const off = { ...on, audience_teacher: false };
    for (const status of ["draft", "reviewed", "approved"]) expect(codeOf(decideCardAccess("view", "teacher", card({ status }), off))).toBe("OK");
    expect(codeOf(decideCardAccess("view", "teacher", card(), off))).toBe("AUDIENCE_OFF");
    expect(codeOf(decideCardAccess("view", "teacher", card(), on))).toBe("OK");
  });

  it("people who review, approve or publish always see the card", () => {
    const allOff: ReleaseSettings = { ...on, audience_student: false, audience_parent: false, audience_teacher: false, student_download: false };
    expect(codeOf(decideCardAccess("view", "manager", card({ view_hold: true, download_hold: true }), allOff))).toBe("OK");
    expect(codeOf(decideCardAccess("download", "manager", card({ view_hold: true, download_hold: true }), allOff))).toBe("OK");
  });

  it("a held student or family reads the hold's message even while the switches are off, but not before publishing", () => {
    const allOff: ReleaseSettings = { ...on, audience_student: false, audience_parent: false };
    for (const who of ["student", "parent"] as const) {
      expect(codeOf(decideCardAccess("view", who, card({ view_hold: true }), allOff))).toBe("VIEW_HELD");
      expect(codeOf(decideCardAccess("view", who, card({ view_hold: true, status: "approved" }), allOff))).toBe("NOT_PUBLISHED");
    }
  });

  it("a view hold hides one student's card; the student's classmates are unaffected", () => {
    expect(codeOf(decideCardAccess("view", "student", card({ view_hold: true }), on))).toBe("VIEW_HELD");
    expect(codeOf(decideCardAccess("view", "parent", card({ view_hold: true }), on))).toBe("VIEW_HELD");
    expect(codeOf(decideCardAccess("view", "student", card(), on))).toBe("OK");
  });

  it("download can be off for the class or held for one student, while the card stays readable", () => {
    expect(codeOf(decideCardAccess("view", "student", card({ download_hold: true }), on))).toBe("OK");
    expect(codeOf(decideCardAccess("download", "student", card({ download_hold: true }), on))).toBe("DOWNLOAD_HELD");
    const off = { ...on, student_download: false };
    expect(codeOf(decideCardAccess("view", "student", card(), off))).toBe("OK");
    expect(codeOf(decideCardAccess("download", "student", card(), off))).toBe("DOWNLOAD_OFF");
  });

  it("a print hold stops every PDF and print-out, for everyone, and nothing else", () => {
    const held = card({ print_hold: true });
    for (const a of ["manager", "teacher", "student", "parent"] as Audience[]) {
      expect(codeOf(decideCardAccess("print", a, held, on))).toBe("PRINT_HELD");
      expect(codeOf(decideCardAccess("download", a, held, on))).toBe("PRINT_HELD");
      expect(codeOf(decideCardAccess("view", a, held, on))).toBe("OK");
    }
  });

  it("the school's admins view, download and print any card: no status, hold, switch or 'no card' stops them", () => {
    const allOff = { ...on, audience_student: false, audience_parent: false, audience_teacher: false, student_download: false };
    for (const status of ["draft", "reviewed", "approved", "published"]) {
      const worst = card({ status, view_hold: true, download_hold: true, print_hold: true, no_card: true });
      for (const action of ["view", "download", "print"] as const) {
        expect([status, action, codeOf(decideCardAccess(action, "admin", worst, allOff))]).toEqual([status, action, "OK"]);
      }
    }
  });

  it("refusals carry a message a person can act on", () => {
    const d = decideCardAccess("view", "student", card(), { ...on, audience_student: false });
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.message).toMatch(/not released it to students/);
  });
});

describe("resolveRelease", () => {
  it("takes the class's value, else the grade's, else the school's, and says where each came from", () => {
    const school: ReleaseSettings = { ...on, complete_marks_only: false, student_download: true };
    const r = resolveRelease(school, { complete_marks_only: true, audience_parent: false }, { audience_parent: true, student_download: null });
    // "Complete marks only" is retired: stored on or off, it resolves to off.
    expect(r.settings).toMatchObject({ complete_marks_only: false, audience_parent: true, student_download: true, audience_student: true });
    expect(r.sources).toMatchObject({ audience_parent: "class_group", student_download: "school", audience_student: "school" });
  });

  it("null means inherit, never off", () => {
    const r = resolveRelease(on, { audience_student: null }, { audience_student: null });
    expect(r.settings.audience_student).toBe(true);
    expect(r.sources.audience_student).toBe("school");
  });

  it("a class with no rows is the school's default", () => {
    expect(resolveRelease(on, null, null).settings).toEqual(on);
  });
});

describe("completeness", () => {
  const g = (...n: number[]) => ({ missingBySubject: new Map(n.map((x, i) => [i + 1, x])) });
  it("counts the marks still missing on a card", () => {
    expect(missingMarksOf(g())).toBe(0);
    expect(missingMarksOf(g(2, 0, 1))).toBe(3);
  });
  it("every card counts, marks missing or not, whatever the old switch says", () => {
    expect(countsInClass(on, g(3))).toBe(true);
    expect(countsInClass({ ...on, complete_marks_only: true }, g(3))).toBe(true);
    expect(countsInClass({ ...on, complete_marks_only: true }, g(0, 0))).toBe(true);
  });
});

describe("settings validation", () => {
  it("release settings default to today's behaviour and refuse anything but on / off", () => {
    expect(normalizeRelease(undefined)).toEqual(DEFAULT_RELEASE_SETTINGS);
    expect(normalizeRelease({ audience_parent: false })).toMatchObject({ audience_parent: false, audience_student: true });
    expect(normalizeRelease({ audience_parent: "no" })).toMatch(/must be on or off/);
    expect(normalizeRelease([])).toMatch(/must be an object/);
  });

  it("subject weights: more than 0, at most 1000, two decimals, 1 is not stored", () => {
    expect(normalizeSubjectWeights({ "12": 2, "13": 1, "14": 1.234 })).toEqual({ "12": 2, "14": 1.23 });
    expect(normalizeSubjectWeights({ "12": 0 })).toMatch(/more than 0/);
    expect(normalizeSubjectWeights({ "12": -3 })).toMatch(/more than 0/);
    expect(normalizeSubjectWeights({ "12": 1001 })).toMatch(/at most 1000/);
    expect(normalizeSubjectWeights({ "12": "abc" })).toMatch(/more than 0/);
    expect(normalizeSubjectWeights({ maths: 2 })).toMatch(/keyed by subject id/);
    expect(normalizeSubjectWeights([2])).toMatch(/must be an object/);
  });

  it("an old stored scheme gains the new fields with their defaults", () => {
    const s = normalizeScheme({ pass_mark: 40 }) as ReportCardScheme;
    expect(s.release).toEqual(DEFAULT_RELEASE_SETTINGS);
    expect(s.subject_weights).toEqual({});
  });

  it("more than 10 subject groups is an error, not a silent cut", () => {
    const groups = Array.from({ length: 11 }, (_, i) => ({ name: `G${i}`, subject_ids: [] }));
    expect(normalizeScheme({ subject_groups: groups })).toMatch(/at most 10/);
  });

  it("the scheme's version tag changes when any setting does", () => {
    const a = normalizeScheme({}) as ReportCardScheme;
    const b = normalizeScheme({ release: { audience_parent: false } }) as ReportCardScheme;
    expect(schemeEtag(a)).toBe(schemeEtag(normalizeScheme({}) as ReportCardScheme));
    expect(schemeEtag(a)).not.toBe(schemeEtag(b));
  });
});

describe("Normal card: subject weights in the overall average", () => {
  const grades = [
    { subject_id: 1, total_score: 80 },
    { subject_id: 2, total_score: 50 },
  ];
  it("is the plain mean while the school sets no weight", () => {
    expect(normalAverage(grades)).toBe(65);
    expect(normalAverage(grades, {})).toBe(65);
  });
  it("counts each subject by its weight once any is set (a subject without one weighs 1)", () => {
    expect(normalAverage(grades, { "1": 3 })).toBe(72.5); // (80x3 + 50x1) / 4
    expect(normalAverage(grades, { "1": 1, "2": 1 })).toBe(65);
    expect(normalAverage([], { "1": 3 })).toBeNull();
  });
  it("the engine computes the same weighted average", () => {
    const scheme = normalizeScheme({ subject_weights: { "1": 3 } }) as ReportCardScheme;
    expect(hasSubjectWeights(scheme)).toBe(true);
    expect(subjectWeightOf(scheme, 1)).toBe(3);
    expect(subjectWeightOf(scheme, 2)).toBe(1);
    const def = schemeToDefinition(scheme, [{ min: 0, letter: "A", remark: "" }], { groups: "rtb" });
    expect(def.calculation.overall.weighting).toBe("by_weight");
    const data: CohortData = {
      terms: [1],
      subjects: [
        { code: "1", name: "Maths", group: "specific", weight: 3 },
        { code: "2", name: "Art", group: "specific", weight: 1 },
      ],
      students: [{ id: 10, enrolled: [1], marks: { 1: { "1": { EOT: 80 }, "2": { EOT: 50 } } } }],
    };
    const R = compute(def, data, { kind: "termly", term: 1 });
    expect(R.students[0].summary[1]?.pct).toBe(72.5);
  });
  it("a school without subject weights keeps the plain mean in the engine", () => {
    const scheme = normalizeScheme({}) as ReportCardScheme;
    expect(schemeToDefinition(scheme, [], { groups: "rtb" }).calculation.overall.weighting).toBe("equal");
    expect(subjectWeightOf(scheme, 1)).toBeNull();
  });
});

describe("engine: uncounted learners", () => {
  const def = presetDefinition("normal");
  const marks = (pct: number) => ({ 1: { M: { EOT: pct, MD: pct, CW: pct, HW: pct } } });
  const data = (unranked: boolean): CohortData => ({
    terms: [1],
    subjects: [{ code: "M", name: "Maths", group: def.structure.subject_groups?.[0]?.key ?? "core" }],
    students: [
      { id: 1, enrolled: [1], marks: marks(90) },
      { id: 2, enrolled: [1], marks: marks(60) },
      { id: 3, enrolled: [1], marks: marks(30), ...(unranked ? { unranked: true } : {}) },
    ],
  });

  it("ranks everyone by default", () => {
    const R = compute(def, data(false), { kind: "termly", term: 1 });
    expect(R.positions[1]?.of).toBe(3);
    expect(R.positions[1]?.ranks["3"]).toBe(3);
    expect(R.classOverall[1]?.value).toBe(60);
  });

  it("leaves an uncounted learner out of the class average and positions, keeping their own result", () => {
    const R = compute(def, data(true), { kind: "termly", term: 1 });
    expect(R.positions[1]?.of).toBe(2);
    expect(R.positions[1]?.ranks["3"]).toBeUndefined();
    expect(R.positions[1]?.ranks["1"]).toBe(1);
    expect(R.classOverall[1]?.value).toBe(75);
    expect(R.classAvg.M[1]?.value).toBe(75);
    expect(R.students.find((s) => s.st.id === 3)?.summary[1]?.pct).toBe(30);
  });
});
