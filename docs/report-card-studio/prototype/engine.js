/*
 * Report card template engine (prototype).
 *
 * One pure function turns (template definition, class data, view) into a
 * ResultSet: every number the card can show, each with a sentence that
 * explains how it was worked out. Layout never computes; it only reads
 * metric keys from the ResultSet. Runs in the browser (window.RCEngine) and
 * in Node (require), so the same checks run in both.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RCEngine = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ── numbers ────────────────────────────────────────────────────────────────
  const round = (n, d = 2) => (n == null || !isFinite(n) ? null : Math.round((n + Math.sign(n) * 1e-9) * 10 ** d) / 10 ** d);
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const mean = (xs) => (xs.length ? sum(xs) / xs.length : null);

  /** Format a value the way the template asks: "auto1" keeps up to 1 decimal (92.5, 79), "fixedN" always N decimals. */
  function fmt(n, style = "fixed2") {
    if (n == null) return "";
    if (style === "int") return String(Math.round(n));
    if (style.startsWith("auto")) {
      const d = Number(style.slice(4) || 1);
      return String(round(n, d));
    }
    const d = Number(style.replace("fixed", "") || 2);
    return round(n, d).toFixed(d);
  }

  // ── operators ──────────────────────────────────────────────────────────────
  // Each one is a pure function of its inputs plus its params, and says what it did.

  /** A component's % from the stored categories it reads (mean of those present). */
  function componentPct(component, stored) {
    const vals = (component.reads || [component.code]).map((k) => stored?.[k]).filter((v) => v != null);
    return vals.length ? mean(vals) : null;
  }

  const TERM_OPS = {
    /** Normal / Cambridge: weighted mean over the components that have marks, out of scale_to. */
    weighted_mean(components, pcts, params) {
      const present = components.filter((c) => pcts[c.code] != null);
      if (!present.length) return null;
      const w = sum(present.map((c) => c.weight));
      const pct = w > 0 ? sum(present.map((c) => pcts[c.code] * c.weight)) / w : mean(present.map((c) => pcts[c.code]));
      const scale = params.scale_to || 100;
      const parts = {};
      for (const c of present) parts[c.code] = { pct: pcts[c.code], mark: (pcts[c.code] * c.weight) / 100, max: c.weight };
      const partial = w < sum(components.map((c) => c.weight));
      return {
        total: (pct * scale) / 100,
        max: scale,
        pct,
        parts,
        explain:
          present.map((c) => `${c.code} ${round(pcts[c.code], 1)}%×${c.weight}`).join(" + ") +
          ` ÷ ${w}${partial ? ` (assessed weight only, of ${sum(components.map((c) => c.weight))})` : ""} = ${round(pct, 2)}%`,
      };
    },
    /** TVET: every component is a mark out of the module weight W; the total is their sum, out of W × the number assessed. */
    sum_scaled(components, pcts, params, subject) {
      const present = components.filter((c) => pcts[c.code] != null);
      if (!present.length) return null;
      const W = subject.weight || params.default_weight || 100;
      const parts = {};
      for (const c of present) parts[c.code] = { pct: pcts[c.code], mark: round((pcts[c.code] * W) / 100, 2), max: W };
      const total = round(sum(present.map((c) => parts[c.code].mark)), 2);
      const max = W * present.length;
      return {
        total,
        max,
        pct: (total / max) * 100,
        parts,
        explain: present.map((c) => `${c.code} ${round(pcts[c.code], 2)}% of ${W} = ${parts[c.code].mark}`).join("; ") + ` → TO ${total} / ${max}`,
      };
    },
  };

  const ANNUAL_OPS = {
    /** Cambridge / TVET: add the terms up, out of the sum of their maxima (a term not enrolled drops out). */
    sum_of_terms(terms) {
      const total = sum(terms.map((t) => t.res.total));
      const max = sum(terms.map((t) => t.res.max));
      return { total, max, pct: (total / max) * 100, explain: `${terms.map((t) => `T${t.term} ${fmt(t.res.total, "auto2")}`).join(" + ")} = ${fmt(total, "auto2")} / ${max}` };
    },
    /** Normal (current Task Mentor): the mean of the term percentages present. */
    mean_of_terms(terms, params) {
      const pct = mean(terms.map((t) => t.res.pct));
      const scale = params.scale_to || 100;
      return { total: (pct * scale) / 100, max: scale, pct, explain: `mean of ${terms.map((t) => `T${t.term} ${round(t.res.pct, 2)}%`).join(", ")} = ${round(pct, 2)}%` };
    },
    /** Weighted terms (e.g. 30 / 30 / 40), rescaled over the terms present. */
    weighted_terms(terms, params) {
      const w = params.term_weights || {};
      const ws = terms.map((t) => Number(w[t.term] ?? 1));
      const pct = sum(terms.map((t, i) => t.res.pct * ws[i])) / sum(ws);
      const scale = params.scale_to || 100;
      return { total: (pct * scale) / 100, max: scale, pct, explain: terms.map((t, i) => `T${t.term} ${round(t.res.pct, 2)}%×${ws[i]}`).join(" + ") + ` ÷ ${sum(ws)} = ${round(pct, 2)}%` };
    },
  };

  /** Letter band or competence for a %. Bands are sorted high → low by min. */
  function grade(cfg, pct, subject) {
    if (pct == null) return null;
    if (cfg.type === "competence") {
      const thr = cfg.thresholds?.[subject.group] ?? cfg.default_threshold ?? 50;
      const ok = round(pct, 2) >= thr;
      return { label: ok ? "C" : "NYC", ok, explain: `${round(pct, 2)}% ${ok ? "≥" : "<"} ${thr}% (${subject.group} pass line)` };
    }
    const bands = [...cfg.bands].sort((a, b) => b.min - a.min);
    const p = round(pct, 2);
    const b = bands.find((x) => p >= x.min) || bands[bands.length - 1];
    return { label: b.letter, ok: p >= (cfg.pass_mark ?? 50), remark: b.remark || "", explain: `${p}% → ${b.letter} (${b.min}+)` };
  }

  /** Standard competition ranking (1, 1, 3) on a value, higher first. */
  function rank(entries) {
    const sorted = entries.filter((e) => e.value != null).sort((a, b) => b.value - a.value);
    const out = new Map();
    sorted.forEach((e, i) => {
      const prev = sorted[i - 1];
      out.set(e.id, prev && round(prev.value, 4) === round(e.value, 4) ? out.get(prev.id) : i + 1);
    });
    return { ranks: out, of: sorted.length };
  }

  // ── the pipeline ───────────────────────────────────────────────────────────

  /**
   * view: { kind: "termly", term: n } | { kind: "annual" }
   * data: { terms: [1,2,3], subjects: [{code,name,group,teacher,weight}], students: [{id,name,enrolled:[..],marks:{term:{subject:{CAT:pct}}},behaviour:{term:n},decision?,comments?}] }
   */
  function compute(def, data, view) {
    const calc = def.calculation;
    const components = def.structure.components;
    const periods = view.kind === "termly" ? [view.term] : data.terms.slice();
    const annual = view.kind === "annual";
    const groups = Object.fromEntries((def.structure.subject_groups || []).map((g) => [g.key, g]));
    const counts = (s) => groups[s.group]?.counts_in_average !== false;

    const students = data.students.map((st) => {
      const cells = {};
      const annualCells = {};
      for (const subj of data.subjects) {
        cells[subj.code] = {};
        const termResults = [];
        for (const t of data.terms) {
          if (!(st.enrolled || data.terms).includes(t)) {
            if (periods.includes(t)) cells[subj.code][t] = { status: "not_enrolled" };
            continue;
          }
          const stored = st.marks?.[t]?.[subj.code];
          const pcts = Object.fromEntries(components.map((c) => [c.code, componentPct(c, stored)]));
          const res = TERM_OPS[calc.term_total.op](components, pcts, calc.term_total, subj);
          if (res) {
            res.grade = grade(calc.grade, res.pct, subj);
            termResults.push({ term: t, res });
          }
          if (periods.includes(t)) cells[subj.code][t] = res ? { status: "ok", ...res } : { status: "not_assessed" };
        }
        if (annual) {
          const used = termResults.filter((x) => periods.includes(x.term));
          if (used.length) {
            const a = ANNUAL_OPS[calc.annual.op](used, calc.annual);
            a.grade = grade(calc.grade, a.pct, subj);
            annualCells[subj.code] = { status: "ok", ...a };
          } else annualCells[subj.code] = { status: "not_assessed" };
        }
      }
      return { st, cells, annualCells };
    });

    // Per-period summaries (overall average, totals) for each learner.
    const summarize = (entries) => {
      const ok = entries.filter((e) => e.cell?.status === "ok" && counts(e.subj));
      if (!ok.length) return null;
      const total = sum(ok.map((e) => e.cell.total));
      const max = sum(ok.map((e) => e.cell.max));
      const pct = calc.overall.weighting === "by_max" ? (total / max) * 100 : mean(ok.map((e) => e.cell.pct));
      const explain =
        calc.overall.weighting === "by_max"
          ? `Σ ${fmt(total, "auto2")} ÷ Σ ${max} = ${round(pct, 2)}% (weighted by each subject's maximum)`
          : `mean of ${ok.length} subject % = ${round(pct, 2)}% (every subject counts the same)`;
      return { total, max, pct, n: ok.length, explain };
    };
    for (const s of students) {
      s.summary = {};
      for (const t of periods) s.summary[t] = summarize(data.subjects.map((subj) => ({ subj, cell: s.cells[subj.code][t] })));
      if (annual) s.summary.annual = summarize(data.subjects.map((subj) => ({ subj, cell: s.annualCells[subj.code] })));
      const beh = periods.map((t) => s.st.behaviour?.[t]).filter((v) => v != null);
      s.behaviour = Object.fromEntries(periods.map((t) => [t, s.st.behaviour?.[t] ?? null]));
      if (annual && beh.length) s.behaviour.annual = round(mean(beh), 1);
    }

    // Class averages (per subject × period, in %) and positions.
    const classAvg = {};
    for (const subj of data.subjects) {
      classAvg[subj.code] = {};
      for (const t of periods) {
        const v = students.map((s) => s.cells[subj.code][t]).filter((c) => c?.status === "ok").map((c) => c.pct);
        classAvg[subj.code][t] = v.length ? { value: mean(v), explain: `mean of ${v.length} learners' Term ${t} %` } : null;
      }
      if (annual) {
        const v = students.map((s) => s.annualCells[subj.code]).filter((c) => c?.status === "ok").map((c) => c.pct);
        classAvg[subj.code].annual = v.length ? { value: mean(v), explain: `mean of ${v.length} learners' annual %` } : null;
      }
    }
    const positions = {};
    if (calc.rank?.enabled) {
      for (const k of [...periods, ...(annual ? ["annual"] : [])]) {
        positions[k] = rank(students.map((s) => ({ id: s.st.id, value: s.summary[k]?.pct ?? null })));
      }
    }

    // Decision.
    for (const s of students) {
      const d = calc.decision;
      s.decision = null;
      if (!annual && d.on === "annual") continue;
      if (d.mode === "manual") s.decision = { value: s.st.decision ?? null, explain: "chosen by the class teacher, approved by the reviewer" };
      else if (d.rule === "all_passed") {
        const cellsUsed = data.subjects.map((subj) => (annual ? s.annualCells[subj.code] : s.cells[subj.code][periods[0]])).filter((c) => c?.status === "ok");
        const fails = cellsUsed.filter((c) => !c.grade?.ok).length;
        s.decision = { value: fails === 0 ? d.options[0] : d.options[1], explain: fails === 0 ? "every subject passed" : `${fails} subject(s) below the pass line` };
      } else if (d.rule === "average_at_least") {
        const p = s.summary[annual ? "annual" : periods[0]]?.pct;
        s.decision = { value: p != null && p >= d.threshold ? d.options[0] : d.options[1], explain: `overall ${round(p, 2)}% ${p >= d.threshold ? "≥" : "<"} ${d.threshold}%` };
      }
    }

    return { def, data, view, periods, annual, students, classAvg, positions };
  }

  /** Fill {{tokens}} in template text. Only a closed set of tokens exists: no code, no HTML. */
  function fillTokens(text, ctx) {
    return String(text || "").replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (_, k) => {
      const v = k.split(".").reduce((o, p) => (o == null ? o : o[p]), ctx);
      return v == null ? "" : String(v);
    });
  }

  /** Checks a definition before it can be published. Returns a list of problems (empty = valid). */
  function validate(def) {
    const errs = [];
    const c = def.calculation;
    if (!def.structure.components.length) errs.push("Add at least one component.");
    if (c.term_total.op === "weighted_mean") {
      const w = sum(def.structure.components.map((x) => Number(x.weight) || 0));
      if (Math.abs(w - 100) > 0.001) errs.push(`Component weights add up to ${w}, not 100.`);
    }
    if (c.grade.type === "band") {
      const mins = c.grade.bands.map((b) => b.min);
      if (!mins.includes(0)) errs.push("The grade bands must start at 0.");
    }
    const tbl = def.layout.table || {};
    const usesRank = [...(tbl.summary || []), ...(tbl.period || []), ...(tbl.annual || [])].includes("position");
    if (usesRank && !c.rank?.enabled) errs.push("The card shows a position but ranking is off.");
    if (!(def.layout.blocks || []).some((b) => b.type === "verification" && !b.hidden)) errs.push("Every card needs its QR verification.");
    if (c.annual.op === "weighted_terms") {
      const w = c.annual.term_weights || {};
      if (!Object.values(w).some((x) => Number(x) > 0)) errs.push("Give the terms a weight.");
    }
    return errs;
  }

  return { compute, fmt, round, grade, rank, validate, fillTokens, TERM_OPS, ANNUAL_OPS, componentPct };
});
