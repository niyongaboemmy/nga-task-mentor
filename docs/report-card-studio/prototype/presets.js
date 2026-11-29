/*
 * Presets (Normal, TVET, Cambridge), sample classes and the engine checks.
 *
 * All people, schools and IDs here are invented. The marks of learner
 * "Amani Keza" and "Teta Ineza" reuse the mark patterns of two printed
 * Cambridge cards (Sample G1 and Sample G6) so the checks can compare the
 * engine against numbers a real card printed. No real names are used.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RCPresets = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const clone = (x) => JSON.parse(JSON.stringify(x));

  // ── school (invented) ──────────────────────────────────────────────────────
  const SCHOOL = {
    name: "Hillside Academy",
    tagline: "Learning for life",
    phone: "+250 700 000 000",
    email: "office@hillside.example",
    website: "www.hillside.example",
    district: "Sample District",
    head_name: "J. Head Teacher",
    country_line: "REPUBLIC OF RWANDA",
    ministry_line: "MINISTRY OF EDUCATION",
  };

  // ── grading bands ──────────────────────────────────────────────────────────
  const BANDS = {
    cambridge: [
      { letter: "A*", min: 90 }, { letter: "A", min: 80 }, { letter: "B", min: 70 }, { letter: "C", min: 60 },
      { letter: "D", min: 50 }, { letter: "E", min: 40 }, { letter: "F", min: 30 }, { letter: "G", min: 20 }, { letter: "U", min: 0 },
    ],
    general: [
      { letter: "A", min: 80, remark: "Excellent" }, { letter: "B", min: 70, remark: "Very good" }, { letter: "C", min: 60, remark: "Good" },
      { letter: "D", min: 50, remark: "Satisfactory" }, { letter: "E", min: 40, remark: "Fair" }, { letter: "F", min: 0, remark: "Fail" },
    ],
  };

  // ── presets ────────────────────────────────────────────────────────────────
  const PRESETS = {
    cambridge: {
      key: "cambridge",
      name: "Cambridge annual",
      dataset: "primary",
      structure: {
        components: [
          { code: "CW", label: "Class work", weight: 15, reads: ["CW"] },
          { code: "HW", label: "Homework", weight: 10, reads: ["HW"] },
          { code: "MD", label: "Mid-term", weight: 25, reads: ["MD"] },
          { code: "EOT", label: "End of term", weight: 50, reads: ["EOT"] },
        ],
        subject_groups: [
          { key: "core", label: "Core subjects", counts_in_average: true },
          { key: "non_core", label: "Non Core Subjects", counts_in_average: true },
        ],
        comments: { per_subject: true, per_term: false, class_teacher: false, head_teacher: false },
      },
      calculation: {
        term_total: { op: "weighted_mean", scale_to: 100 },
        annual: { op: "sum_of_terms", term_weights: { 1: 1, 2: 1, 3: 1 } },
        grade: { type: "band", bands: clone(BANDS.cambridge), band_set: "cambridge", pass_mark: 50 },
        overall: { weighting: "equal" },
        rank: { enabled: false },
        decision: { mode: "manual", on: "annual", options: ["Promoted", "Advised to repeat", "Dismissed"], rule: "average_at_least", threshold: 50 },
      },
      layout: {
        page: { size: "A4", orientation: "landscape", font: "serif" },
        table: {
          leading: [],
          period: ["total", "grade", "class_avg"],
          annual: ["total", "grade", "class_avg"],
          trailing: ["comment", "teacher"],
          summary: ["overall"],
          group_bands: true,
          not_enrolled: "collapse",
          formats: { total: "auto1", pct: "fixed2", class_avg: "fixed2", overall: "fixed2" },
        },
        labels: {
          total: "TOT", grade: "G.R", class_avg: "C.A", pct: "%", max: "MAX", weight: "W", comment: "Comment", teacher: "Teacher",
          overall: "Overall Average", totals: "Totals", position: "Position", conduct: "Conduct", subjects: "SUBJECTS", annual: "Annual",
        },
        blocks: [
          { id: "b1", type: "header", variant: "crest_contacts_accreditation", accreditation: true, show_tagline: true },
          { id: "b2", type: "title", termly: "STUDENT TERM REPORT", annual: "STUDENT ANNUAL REPORT" },
          { id: "b3", type: "identity", fields: ["name", "class", "registration", "year"], field_labels: { class: "GRADE" } },
          { id: "b4", type: "results_table" },
          { id: "b5", type: "decision", style: "checkboxes" },
          { id: "b6", type: "grading_scale", signatures: ["class_teacher", "principal"] },
          { id: "b7", type: "key" },
          { id: "b11", type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true },
          { id: "b8", type: "footer_contacts" },
        ],
      },
    },

    tvet: {
      key: "tvet",
      name: "TVET (RTB / CAMIS style)",
      dataset: "tvet",
      structure: {
        components: [
          { code: "FA", label: "Formative assessment", weight: 100, reads: ["FA", "CW", "HW", "MD"] },
          { code: "IA", label: "Integrated assessment", weight: 100, reads: ["IA"] },
          { code: "CA", label: "Comprehensive assessment", weight: 100, reads: ["CA", "EOT"] },
        ],
        subject_groups: [
          { key: "complementary", label: "COMPLEMENTARY MODULES", counts_in_average: true },
          { key: "general", label: "CORE MODULES · GENERAL", counts_in_average: true },
          { key: "specific", label: "CORE MODULES · SPECIFIC", counts_in_average: true },
        ],
        comments: { per_subject: false, per_term: true, class_teacher: false, head_teacher: false },
      },
      calculation: {
        term_total: { op: "sum_scaled", default_weight: 100 },
        annual: { op: "sum_of_terms", term_weights: { 1: 1, 2: 1, 3: 1 } },
        grade: { type: "competence", thresholds: { specific: 70, general: 50, complementary: 50 }, default_threshold: 50, bands: clone(BANDS.general), band_set: "general" },
        overall: { weighting: "by_max" },
        rank: { enabled: true },
        decision: { mode: "rule", on: "annual", rule: "all_passed", options: ["Promoted", "Re-assessment required"], threshold: 50 },
      },
      layout: {
        page: { size: "A4", orientation: "portrait", font: "sans" },
        table: {
          leading: ["weight"],
          period: ["comp:FA", "comp:IA", "comp:CA", "total"],
          annual: ["total", "pct", "grade"],
          trailing: [],
          summary: ["totals", "overall", "position", "conduct", "term_comment"],
          group_bands: true,
          not_enrolled: "collapse",
          formats: { total: "auto2", pct: "fixed1", class_avg: "fixed1", overall: "fixed1", comp: "auto2" },
        },
        labels: {
          total: "TO", grade: "C/NYC", class_avg: "C.A", pct: "%", max: "MAX", weight: "W", comment: "Comment", teacher: "Trainer",
          overall: "PERCENTAGE", totals: "TOTALS", position: "POSITION", conduct: "Conduct /40", subjects: "MODULES", annual: "ANNUAL",
          term_comment: "Class trainer's comment", annual_total: "AT",
        },
        blocks: [
          { id: "b1", type: "header", variant: "government", accreditation: false, show_tagline: false },
          { id: "b2", type: "title", termly: "LEARNER'S ASSESSMENT REPORT", annual: "LEARNER'S ASSESSMENT REPORT" },
          { id: "b3", type: "identity", fields: ["year", "class", "name", "registration"], field_labels: { name: "LEARNER'S NAME", registration: "SDMS ID" } },
          { id: "b9", type: "qualification" },
          { id: "b4", type: "results_table" },
          { id: "b10", type: "deliberation" },
          { id: "b5", type: "decision", style: "statement" },
          { id: "b7", type: "key" },
          { id: "b6", type: "signatures", signatures: ["headmaster"] },
          { id: "b11", type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true },
        ],
      },
    },

    normal: {
      key: "normal",
      name: "Normal (general education)",
      dataset: "primary",
      structure: {
        components: [
          { code: "CW", label: "Class work", weight: 15, reads: ["CW"] },
          { code: "HW", label: "Homework", weight: 10, reads: ["HW"] },
          { code: "MD", label: "Mid-term", weight: 25, reads: ["MD", "FA"] },
          { code: "EOT", label: "End of term", weight: 50, reads: ["EOT", "CA"] },
        ],
        subject_groups: [
          { key: "core", label: "Core subjects", counts_in_average: true },
          { key: "non_core", label: "Other subjects", counts_in_average: true },
        ],
        comments: { per_subject: false, per_term: false, class_teacher: true, head_teacher: true },
      },
      calculation: {
        term_total: { op: "weighted_mean", scale_to: 100 },
        annual: { op: "mean_of_terms", term_weights: { 1: 1, 2: 1, 3: 1 } },
        grade: { type: "band", bands: clone(BANDS.general), band_set: "general", pass_mark: 50 },
        overall: { weighting: "equal" },
        rank: { enabled: true },
        decision: { mode: "none", on: "annual", options: ["Promoted", "Repeat"], rule: "average_at_least", threshold: 50 },
      },
      layout: {
        page: { size: "A4", orientation: "portrait", font: "sans" },
        table: {
          leading: [],
          period: ["comp:CW", "comp:HW", "comp:MD", "comp:EOT", "total", "grade", "class_avg"],
          period_annual: ["total", "grade"],
          annual: ["total", "grade"],
          trailing: ["teacher"],
          summary: ["overall", "position"],
          group_bands: true,
          not_enrolled: "collapse",
          formats: { total: "fixed1", pct: "fixed1", class_avg: "fixed1", overall: "fixed2", comp: "fixed1" },
        },
        labels: {
          total: "Total", grade: "Grade", class_avg: "Class avg", pct: "%", max: "Max", weight: "W", comment: "Comment", teacher: "Teacher",
          overall: "Average", totals: "Totals", position: "Position", conduct: "Conduct", subjects: "Subject", annual: "Year",
        },
        blocks: [
          { id: "b1", type: "header", variant: "centered", accreditation: false, show_tagline: true },
          { id: "b2", type: "title", termly: "REPORT CARD", annual: "END OF YEAR REPORT CARD" },
          { id: "b3", type: "identity", fields: ["name", "registration", "class", "term", "year"] },
          { id: "b4", type: "results_table" },
          { id: "b12", type: "comments", who: ["class_teacher", "head_teacher"] },
          { id: "b6", type: "grading_scale", signatures: [] },
          { id: "b13", type: "signatures", signatures: ["class_teacher", "head_teacher", "parent"] },
          { id: "b11", type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true },
        ],
      },
    },
  };

  // ── sample classes (invented learners) ─────────────────────────────────────
  function rng(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  /** Spread a term total over CW/HW/MD/EOT (15/10/25/50) so the weighted mean gives the total back exactly. */
  function splitTotal(t) {
    const clamp = (x) => Math.max(0, Math.min(100, x));
    const CW = clamp(t + 6), HW = clamp(t - 4), MD = clamp(t + 2);
    const EOT = (100 * t - 15 * CW - 10 * HW - 25 * MD) / 50;
    if (EOT < 0 || EOT > 100) return { CW: t, HW: t, MD: t, EOT: t };
    return { CW, HW, MD, EOT };
  }

  const PRIMARY_SUBJECTS = [
    { code: "COD", name: "Coding & Robotics", group: "core", teacher: "A. Uwimana" },
    { code: "ENG", name: "English", group: "core", teacher: "B. Mukamana" },
    { code: "FRE", name: "French", group: "core", teacher: "C. Habimana" },
    { code: "KIN", name: "Kinyarwanda", group: "core", teacher: "C. Habimana" },
    { code: "MAT", name: "Mathematics", group: "core", teacher: "D. Kamanzi" },
    { code: "SCI", name: "Science", group: "core", teacher: "E. Uwase" },
    { code: "SSB", name: "Social Studies & Bible Studies", group: "core", teacher: "C. Habimana" },
    { code: "MUS", name: "Music", group: "non_core", teacher: "F. Ndayisenga" },
    { code: "PES", name: "Physical Education", group: "non_core", teacher: "G. Ishimwe" },
  ];

  // Sample G1 pattern (three terms) and Sample G6 pattern (Terms 2 and 3, Term 1 not enrolled), by subject.
  const G1 = { COD: [79, 73, 88], ENG: [71, 77, 81], FRE: [85, 87, 87], KIN: [82, 94, 85], MAT: [67, 76, 75], SCI: [64, 66, 81], SSB: [75, 84, 76], MUS: [63, 68, 77], PES: [74, 77, 91] };
  const G6 = { COD: [63, 60], ENG: [84, 88], FRE: [59, 75], KIN: [93, 80], MAT: [39, 49], SCI: [46, 59], SSB: [70, 69], MUS: [57, 67], PES: [80, 88] };

  const COMMENT_BANK = {
    top: "{{student.preferred_name}} is outstanding in {{subject.name}}. Keep setting high goals.",
    good: "{{student.preferred_name}} works steadily in {{subject.name}} and is making good progress.",
    fair: "{{student.preferred_name}} is improving in {{subject.name}}; regular practice will help.",
    low: "{{student.preferred_name}} needs support in {{subject.name}}. Let us work on it together next year.",
  };

  function primaryClass() {
    const r = rng(7);
    const students = [];
    const mk = (id, name, preferred, reg, totalsBySubject, enrolled, decision, comments) => {
      const marks = {};
      for (const t of [1, 2, 3]) {
        if (!enrolled.includes(t)) continue;
        marks[t] = {};
        const idx = enrolled.indexOf(t);
        for (const s of PRIMARY_SUBJECTS) marks[t][s.code] = splitTotal(totalsBySubject[s.code][idx]);
      }
      students.push({ id, name, preferred_name: preferred, registration: reg, enrolled, marks, decision, comments: comments || {} });
    };
    mk(1, "Amani Keza", "Amani", "DEMO-25-0001", G1, [1, 2, 3], "Promoted", {
      COD: "{{student.preferred_name}} shows great enthusiasm for robotics and coding activities.",
      MAT: "{{student.preferred_name}} has improved a lot in mathematics. Keep it up!",
    });
    mk(2, "Teta Ineza", "Teta", "DEMO-26-0002", G6, [2, 3], "Promoted");
    const others = [
      ["Ganza Mugabo", "Ganza", 84], ["Keza Uwera", "Keza", 76], ["Hirwa Nshuti", "Hirwa", 69],
      ["Isaro Umutoni", "Isaro", 88], ["Bwiza Ikirezi", "Bwiza", 62], ["Shema Kalisa", "Shema", 47],
    ];
    others.forEach(([name, pref, level], i) => {
      const totals = {};
      for (const s of PRIMARY_SUBJECTS) {
        const bias = (r() - 0.5) * 16;
        totals[s.code] = [0, 1, 2].map(() => Math.round(Math.max(30, Math.min(99, level + bias + (r() - 0.5) * 12))));
      }
      mk(3 + i, name, pref, `DEMO-25-00${String(3 + i).padStart(2, "0")}`, totals, [1, 2, 3], level < 50 ? "Advised to repeat" : "Promoted");
    });
    return {
      key: "primary",
      class_name: "Grade 1 A",
      year: "2025-2026",
      program: "Primary",
      class_teacher: "B. Mukamana",
      terms: [1, 2, 3],
      subjects: PRIMARY_SUBJECTS,
      students,
      comment_bank: COMMENT_BANK,
    };
  }

  const TVET_SUBJECTS = [
    { code: "CCMEN302", name: "Communicate in English", group: "complementary", weight: 30, teacher: "H. Mugeni" },
    { code: "CCMEP302", name: "Entrepreneurship", group: "complementary", weight: 30, teacher: "I. Rukundo" },
    { code: "GENAM302", name: "Applied mathematics", group: "general", weight: 50, teacher: "J. Tuyishime" },
    { code: "GENAP302", name: "Applied physics", group: "general", weight: 40, teacher: "J. Tuyishime" },
    { code: "SWDWD302", name: "Web design", group: "specific", weight: 60, teacher: "K. Niyonsaba" },
    { code: "SWDBE302", name: "Backend development", group: "specific", weight: 80, teacher: "K. Niyonsaba" },
    { code: "SWDDB302", name: "Database design", group: "specific", weight: 70, teacher: "L. Iradukunda" },
    { code: "SWDNF302", name: "Network fundamentals", group: "specific", weight: 50, teacher: "L. Iradukunda" },
  ];

  function tvetClass() {
    const r = rng(11);
    const names = [
      ["Nshuti Divine", "Divine"], ["Uwase Grace", "Grace"], ["Iradukunda Yves", "Yves"],
      ["Mutesi Aline", "Aline"], ["Habimana Olivier", "Olivier"], ["Ingabire Clarisse", "Clarisse"],
    ];
    const levels = [86, 74, 66, 91, 58, 79];
    const students = names.map(([name, pref], i) => {
      const marks = {};
      for (const t of [1, 2, 3]) {
        marks[t] = {};
        for (const s of TVET_SUBJECTS) {
          const v = () => Math.round(Math.max(35, Math.min(99, levels[i] + (r() - 0.5) * 22)) * 10) / 10;
          marks[t][s.code] = { FA: v(), CA: v() };
          if (t === 3 && s.group === "specific") marks[t][s.code].IA = v();
        }
      }
      return {
        id: 101 + i, name, preferred_name: pref, registration: `SDMS-DEMO-${1001 + i}`, enrolled: [1, 2, 3], marks,
        behaviour: { 1: 30 + Math.round(r() * 9), 2: 30 + Math.round(r() * 9), 3: 30 + Math.round(r() * 9) },
        term_comments: { 1: "Good start; keep practising.", 2: "Steady progress this term.", 3: "Well done this year." },
      };
    });
    // Fixed marks behind the checks: W 30 → FA 22.5 + CA 27.5 = 50; W 80 module → AT 477.9 / 560.
    students[0].marks[1].CCMEN302 = { FA: 75, CA: (27.5 / 30) * 100 };
    students[0].marks[1].SWDBE302 = { FA: 87.5, CA: 90 };
    students[0].marks[2].SWDBE302 = { FA: 85, CA: 88 };
    students[0].marks[3].SWDBE302 = { FA: 83.125, CA: 76.25, IA: 87.5 };
    return {
      key: "tvet",
      class_name: "Level 3 SWD A",
      year: "2025-2026",
      program: "Software Development",
      qualification: { title: "TVET Certificate III in Software Development", trade: "Software Development", rqf: "3", sector: "ICT & Multimedia" },
      class_teacher: "K. Niyonsaba",
      terms: [1, 2, 3],
      subjects: TVET_SUBJECTS,
      students,
      comment_bank: COMMENT_BANK,
    };
  }

  const DATASETS = { primary: primaryClass(), tvet: tvetClass() };

  // ── checks: the engine against printed numbers ─────────────────────────────
  function runChecks(E) {
    const out = [];
    const near = (a, b, d = 0.01) => a != null && Math.abs(a - b) <= d;
    const add = (name, expected, actual, pass, source) => out.push({ name, expected, actual, pass, source });

    const cam = clone(PRESETS.cambridge);
    const prim = DATASETS.primary;
    const ann = E.compute(cam, prim, { kind: "annual" });
    const s1 = ann.students.find((s) => s.st.id === 1);
    const s2 = ann.students.find((s) => s.st.id === 2);
    const cod = s1.annualCells.COD;
    add("Annual Coding = 79 + 73 + 88 out of 300, grade A", "240 / 300 · A", `${E.fmt(cod.total, "auto1")} / ${cod.max} · ${cod.grade.label}`, cod.total === 240 && cod.max === 300 && cod.grade.label === "A", "Sample G1");
    const mus = s1.annualCells.MUS;
    add("Annual Music 208 / 300 = 69.33% → C", "208 / 300 · C", `${E.fmt(mus.total, "auto1")} / ${mus.max} · ${mus.grade.label}`, mus.total === 208 && mus.grade.label === "C", "Sample G1");
    for (const [t, exp] of [[1, 73.33], [2, 78], [3, 82.33]]) {
      const v = s1.summary[t].pct;
      add(`Term ${t} overall average (plain mean of 9 subjects)`, `${exp}%`, `${E.fmt(v)}%`, near(v, exp), "Sample G1");
    }
    add("Annual overall average = 2103 / 2700", "77.89%", `${E.fmt(s1.summary.annual.pct)}%`, near(s1.summary.annual.pct, 77.89), "Sample G1");
    const m2 = s2.annualCells.MAT;
    add("Term 1 not enrolled: annual Maths 39 + 49 out of 200 → E", "88 / 200 · E", `${E.fmt(m2.total, "auto1")} / ${m2.max} · ${m2.grade.label}`, m2.total === 88 && m2.max === 200 && m2.grade.label === "E", "Sample G6");
    add("Not-enrolled learner's annual overall = 1226 / 1800", "68.11%", `${E.fmt(s2.summary.annual.pct)}%`, near(s2.summary.annual.pct, 68.11), "Sample G6");
    add("Term 1 cell is marked not enrolled", "not_enrolled", ann.students.find((s) => s.st.id === 2).cells.COD[1].status, ann.students.find((s) => s.st.id === 2).cells.COD[1].status === "not_enrolled", "Sample G6");

    // Sample G8: 13 subjects, core and non-core counted the same; a decimal term mark.
    const g8 = [79, 71, 97, 87, 72, 56, 74, 94, 89, 90, 88, 83, 87];
    const g8data = {
      terms: [1], subjects: g8.map((_, i) => ({ code: "S" + i, name: "S" + i, group: i < 8 ? "core" : "non_core" })),
      students: [{ id: 1, enrolled: [1], marks: { 1: Object.fromEntries(g8.map((v, i) => ["S" + i, splitTotal(v)])) } }],
    };
    const g8r = E.compute(cam, g8data, { kind: "termly", term: 1 });
    add("13 subjects, core = non-core: 1067 / 13", "82.08%", `${E.fmt(g8r.students[0].summary[1].pct)}%`, near(g8r.students[0].summary[1].pct, 82.08), "Sample G8");
    const dec = { terms: [1, 2, 3], subjects: [{ code: "C", name: "Coding", group: "core" }], students: [{ id: 1, enrolled: [1, 2, 3], marks: { 1: { C: splitTotal(97) }, 2: { C: splitTotal(91) }, 3: { C: splitTotal(92.5) } } }] };
    const decR = E.compute(cam, dec, { kind: "annual" }).students[0].annualCells.C;
    add("Decimal term mark kept: 97 + 91 + 92.5 → A*", "280.5 / 300 · A*", `${E.fmt(decR.total, "auto1")} / ${decR.max} · ${decR.grade.label}`, near(decR.total, 280.5) && decR.grade.label === "A*", "Sample G8");

    // TVET maths from the issued Level 3 card.
    const tv = clone(PRESETS.tvet);
    const tvR = E.compute(tv, DATASETS.tvet, { kind: "annual" });
    const d0 = tvR.students[0];
    const eng = d0.cells.CCMEN302[1];
    add("TVET W 30: FA 75% → 22.5, CA → 27.5, TO 50 / 60", "22.5 + 27.5 = 50 / 60", `${eng.parts.FA.mark} + ${eng.parts.CA.mark} = ${eng.total} / ${eng.max}`, eng.parts.FA.mark === 22.5 && eng.parts.CA.mark === 27.5 && eng.total === 50 && eng.max === 60, "TVET sample");
    const be = d0.annualCells.SWDBE302;
    add("TVET W 80 with IA once: AT = Σ TO out of 560", "477.9 / 560 = 85.34% · C", `${E.fmt(be.total, "auto2")} / ${be.max} = ${E.fmt(be.pct)}% · ${be.grade.label}`, near(be.total, 477.9) && be.max === 560 && be.grade.label === "C", "TVET sample");

    // Normal: a subject without an end-of-term mark is scored over the weight assessed (TM #117 rule).
    const nm = clone(PRESETS.normal);
    const part = { terms: [1], subjects: [{ code: "X", name: "X", group: "core" }], students: [{ id: 1, enrolled: [1], marks: { 1: { X: { CW: 80, HW: 70 } } } }] };
    const pr = E.compute(nm, part, { kind: "termly", term: 1 }).students[0].cells.X[1];
    add("Normal partial term: (80×15 + 70×10) ÷ 25", "76.00%", `${E.fmt(pr.pct)}%`, near(pr.pct, 76), "Task Mentor #117");

    for (const k of Object.keys(PRESETS)) {
      const errs = E.validate(PRESETS[k]);
      add(`Preset "${PRESETS[k].name}" passes validation`, "no problems", errs.length ? errs.join(" ") : "no problems", errs.length === 0, "validator");
    }
    return out;
  }

  return { SCHOOL, BANDS, PRESETS, DATASETS, runChecks, clone, splitTotal };
});
