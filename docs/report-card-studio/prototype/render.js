/*
 * Block renderer (prototype). One function per block type turns the
 * ResultSet into card HTML. In production each block would also have a
 * pdfkit twin; here the screen version is enough to judge the design.
 * Every number carries data-x (how it was worked out) and every block
 * carries data-block (so an editor can select it by clicking the card).
 */
(function (root, factory) {
  const api = factory(root.RCEngine || (typeof require === "function" ? require("./engine.js") : null));
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RCRender = api;
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const x = (s) => (s ? ` data-x="${esc(s)}"` : "");

  /** Every metric a column can show, with what it means (used by editors and the generated key). */
  const METRICS = {
    total: { name: "Term total", scope: "both" },
    max: { name: "Maximum", scope: "both" },
    pct: { name: "Percentage", scope: "both" },
    grade: { name: "Grade / competence", scope: "both" },
    class_avg: { name: "Class average", scope: "both" },
  };
  const LEADING = { weight: "Module weight (W)", code: "Subject code" };
  const TRAILING = { comment: "Subject comment", teacher: "Subject teacher" };
  const SUMMARY = { overall: "Overall average", totals: "Totals", position: "Position in class", conduct: "Conduct / behaviour", term_comment: "Comment per term" };
  const BLOCKS = {
    header: "Header (logos and school details)",
    title: "Title",
    identity: "Learner details",
    qualification: "Qualification (TVET)",
    results_table: "Results table",
    comments: "Teacher comments",
    decision: "Decision",
    deliberation: "Deliberation conditions",
    grading_scale: "Grading scale",
    key: "Key / abbreviations",
    signatures: "Signatures",
    verification: "QR verification",
    footer_contacts: "Contacts footer",
  };
  const FIELD_LABELS = { name: "NAME", class: "CLASS", registration: "REGISTRATION NUMBER", year: "ACADEMIC YEAR", term: "TERM", program: "PROGRAMME" };
  const ROLE_LABELS = { class_teacher: "Class Teacher", principal: "Principal", head_teacher: "Head Teacher", headmaster: "Headmaster", parent: "Parent / Guardian" };

  const metricKeys = () => Object.keys(METRICS);

  function componentLabel(def, code) {
    return def.structure.components.find((c) => c.code === code)?.label || code;
  }

  function headerFor(def, key, ctx) {
    const L = def.layout.labels;
    if (key.startsWith("comp:")) {
      const code = key.slice(5);
      const c = def.structure.components.find((k) => k.code === code);
      const sub = def.calculation.term_total.op === "sum_scaled" ? "/W" : c ? `/${c.weight}` : "";
      return { label: code, sub };
    }
    if (key === "total") {
      if (ctx === "annual") return { label: L.annual_total || L.total, sub: ctx.max ? `/${ctx.max}` : "" };
      return { label: L.total, sub: def.calculation.term_total.op === "weighted_mean" ? `/${def.calculation.term_total.scale_to || 100}` : "" };
    }
    if (key === "grade") return { label: def.calculation.grade.type === "competence" ? L.grade || "C/NYC" : L.grade };
    return { label: L[key] || METRICS[key]?.name || key, sub: "" };
  }

  function cellValue(def, R, s, subj, period, key) {
    const f = def.layout.table.formats || {};
    const cell = period === "annual" ? s.annualCells[subj.code] : s.cells[subj.code][period];
    if (key === "class_avg") {
      const ca = R.classAvg[subj.code]?.[period];
      return ca ? { text: E.fmt(ca.value, f.class_avg || "fixed2"), x: `Class average: ${ca.explain} = ${E.fmt(ca.value, "fixed2")}%` } : { text: "" };
    }
    if (!cell || cell.status !== "ok") return { text: cell?.status === "not_assessed" ? "–" : "", muted: true };
    if (key.startsWith("comp:")) {
      const p = cell.parts?.[key.slice(5)];
      return p ? { text: E.fmt(p.mark, f.comp || "auto2"), x: `${componentLabel(def, key.slice(5))}: ${E.fmt(p.pct, "auto2")}% of ${p.max} = ${E.fmt(p.mark, "auto2")}` } : { text: "–", muted: true };
    }
    if (key === "total") return { text: E.fmt(cell.total, f.total || "auto1"), x: `${subj.name}, ${period === "annual" ? "year" : "Term " + period}: ${cell.explain}` };
    if (key === "max") return { text: E.fmt(cell.max, "auto2") };
    if (key === "pct") return { text: E.fmt(cell.pct, f.pct || "fixed2"), x: `${E.fmt(cell.total, "auto2")} ÷ ${cell.max} × 100` };
    if (key === "grade") return { text: cell.grade?.label || "", x: cell.grade?.explain, bad: cell.grade && !cell.grade.ok && def.calculation.grade.type === "competence" };
    return { text: "" };
  }


  // ── brand kit: school brand, overridden per card, every value validated ────
  const FONTS = {
    times: '"Times New Roman", Tinos, Georgia, serif',
    georgia: 'Georgia, "Times New Roman", serif',
    source_serif: '"Source Serif 4", Georgia, serif',
    inter: 'Inter, "Segoe UI", system-ui, sans-serif',
    nunito: '"Nunito Sans", "Segoe UI", system-ui, sans-serif',
    grotesk: '"Space Grotesk", "Segoe UI", system-ui, sans-serif',
  };
  const FONT_LABELS = { times: "Times (classic)", georgia: "Georgia", source_serif: "Source Serif", inter: "Inter", nunito: "Nunito Sans", grotesk: "Space Grotesk" };
  const DEFAULT_THEME = {
    accent: "#16324F", ink: "#111827", rule: "#1F2937", head_band: "", group_band: "", stripe: "",
    body_font: "", heading_font: "", base_size: 11, title_size: 14, title_align: "center", title_case: "none",
    borders: "full", striped: false, margin: 30, watermark: "SAMPLE", watermark_opacity: 5,
    logo: null, logo_height: 64, accreditation_logo: null, signatures: {}, stamp: null,
    title_rule_w: 3, title_rule_style: "solid", title_rule_color: "",
    header_rule_w: -1, header_rule_style: "solid", header_rule_color: "",
    table_w: 1, table_style: "solid", box_w: 1, box_style: "solid", box_radius: 0, block_gap: 12,
  };
  const LINE_STYLES = ["solid", "double", "dashed", "dotted"];
  const HEX = /^#[0-9a-fA-F]{6}$/;
  const IMG = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

  /** Effective look of a card: defaults, then the school brand, then this card's overrides. Invalid values fall back. */
  function resolveTheme(def, school) {
    const brand = (school && school.brand) || {};
    const own = (def.layout && def.layout.theme) || {};
    const t = Object.assign({}, DEFAULT_THEME, brand, own);
    t.signatures = Object.assign({}, brand.signatures || {}, own.signatures || {});
    const page = def.layout.page || {};
    if (!("accent" in brand) && !("accent" in own) && HEX.test(page.accent || "")) t.accent = page.accent;
    for (const k of ["accent", "ink", "rule"]) if (!HEX.test(t[k] || "")) t[k] = DEFAULT_THEME[k];
    for (const k of ["head_band", "group_band", "stripe"]) if (!HEX.test(t[k] || "")) t[k] = "";
    if (!FONTS[t.body_font]) t.body_font = page.font === "serif" ? "times" : "inter";
    if (!FONTS[t.heading_font]) t.heading_font = "";
    const compact = page.style === "compact" && !("base_size" in brand) && !("base_size" in own);
    t.base_size = compact ? 10 : num(t.base_size, 8, 13, 11);
    t.title_size = num(t.title_size, 10, 26, 14);
    t.margin = num(t.margin, 10, 50, 30);
    t.logo_height = num(t.logo_height, 32, 110, 64);
    t.watermark_opacity = num(t.watermark_opacity, 0, 20, 5);
    t.watermark = String(t.watermark || "").slice(0, 24);
    if (!["left", "center", "right"].includes(t.title_align)) t.title_align = "center";
    if (!["none", "uppercase", "capitalize"].includes(t.title_case)) t.title_case = "none";
    if (!["full", "h", "none"].includes(t.borders)) t.borders = "full";
    t.striped = !!t.striped;
    t.title_rule_w = num(t.title_rule_w, 0, 8, 3);
    t.header_rule_w = Number(t.header_rule_w) === -1 ? -1 : num(t.header_rule_w, 0, 8, -1);
    t.table_w = num(t.table_w, 0, 3, 1);
    t.box_w = num(t.box_w, 0, 4, 1);
    t.box_radius = num(t.box_radius, 0, 16, 0);
    t.block_gap = num(t.block_gap, 4, 28, 12);
    for (const k of ["title_rule_style", "header_rule_style"]) if (!LINE_STYLES.includes(t[k])) t[k] = "solid";
    for (const k of ["table_style", "box_style"]) if (!["solid", "dashed", "dotted"].includes(t[k])) t[k] = "solid";
    for (const k of ["title_rule_color", "header_rule_color"]) if (!HEX.test(t[k] || "")) t[k] = "";
    for (const k of ["logo", "accreditation_logo", "stamp"]) if (!IMG.test(t[k] || "")) t[k] = null;
    for (const r of Object.keys(t.signatures)) if (!IMG.test(t.signatures[r] || "")) delete t.signatures[r];
    return t;
  }

  /** A rule (line) the editor can click. Width 0 keeps an invisible placeholder that only shows while editing. */
  function ruleEl(key, w, style, color) {
    if (!w) return `<div class="rl rl-off" data-line="${key}"></div>`;
    return `<div class="rl" data-line="${key}" style="border-top:${w}px ${style} ${color || "var(--rule)"}"></div>`;
  }
  const headerRuleWidth = (b, t) => (t.header_rule_w === -1 ? (b.variant === "crest_contacts_accreditation" ? 0 : 2) : t.header_rule_w);

  function logo(ctx, size) {
    const t = ctx.theme;
    if (t.logo) return `<img class="logo-img" data-asset="logo" src="${esc(t.logo)}" alt="School logo" style="height:${t.logo_height}px">`;
    return `<span class="logo-slot" data-asset="logo">${crest(Math.round((size * t.logo_height) / 64))}</span>`;
  }

  // ── blocks ─────────────────────────────────────────────────────────────────

  function crest(size = 64) {
    return `<svg class="crest" width="${size}" height="${size * 1.15}" viewBox="0 0 100 115" aria-hidden="true"><path d="M50 3 L95 15 V55 C95 85 72 104 50 112 C28 104 5 85 5 55 V15 Z" fill="currentColor"/><path d="M50 14 L84 23 V55 C84 78 67 93 50 100 C33 93 16 78 16 55 V23 Z" fill="none" stroke="#9FB8D9" stroke-width="3"/><path d="M50 32 C58 46 63 56 50 82 C37 56 42 46 50 32 Z" fill="#F4F7FB"/></svg>`;
  }

  function header(b, ctx) {
    const t = ctx.theme;
    return headerInner(b, ctx) + ruleEl("header_rule", headerRuleWidth(b, t), t.header_rule_style, t.header_rule_color);
  }
  function headerInner(b, ctx) {
    const S = ctx.school;
    const contacts = `<div>Tel: ${esc(S.phone)}</div><div>Website: ${esc(S.website)}</div><div>Email: ${esc(S.email)}</div>`;
    const t = ctx.theme;
    const accreditation = !b.accreditation ? "<div></div>" : t.accreditation_logo ? `<img class="acc-img" data-asset="accreditation_logo" src="${esc(t.accreditation_logo)}" alt="Accreditation logo">` : `<div class="acc" data-asset="accreditation_logo">Accreditation logo<br><small>click to upload</small></div>`;
    if (b.variant === "government") {
      return `<div class="hd gov"><div class="gov-l"><div>${esc(S.country_line)}</div><div>${esc(S.ministry_line)}</div><div>DISTRICT: ${esc(S.district)}</div><div><b>${esc(S.name.toUpperCase())}</b></div><div>EMAIL: ${esc(S.email)}</div><div>TEL: ${esc(S.phone)}</div></div>${logo(ctx, 58)}</div>`;
    }
    if (b.variant === "centered") {
      return `<div class="hd ctr">${logo(ctx, 56)}<div class="ctr-name" data-edit="school.name">${esc(S.name)}</div>${b.show_tagline ? `<div class="tag" data-edit="school.tagline">${esc(S.tagline)}</div>` : ""}<div class="ctr-contacts">${esc(S.phone)} · ${esc(S.email)} · ${esc(S.website)}</div></div>`;
    }
    return `<div class="hd cca"><div class="cca-l">${logo(ctx, 64)}<div><div class="cca-name" data-edit="school.name">${esc(S.name)}</div>${b.show_tagline ? `<div class="tag" data-edit="school.tagline">${esc(S.tagline.toUpperCase())}</div>` : ""}</div></div><div class="cca-c">${contacts}</div>${accreditation}</div>`;
  }

  function title(b, ctx) {
    const t = ctx.theme;
    return `<div class="ttl"><span data-edit="block:${b.id}:${ctx.R.annual ? "annual" : "termly"}">${esc(ctx.R.annual ? b.annual : b.termly)}</span></div>${ruleEl("title_rule", t.title_rule_w, t.title_rule_style, t.title_rule_color)}`;
  }

  function identity(b, ctx) {
    const { s, data, R } = ctx;
    const val = {
      name: s.st.name, class: data.class_name, registration: s.st.registration, year: data.year,
      term: R.annual ? "Annual" : `Term ${R.periods[0]}`, program: data.program,
    };
    const labels = { ...FIELD_LABELS, ...(b.field_labels || {}) };
    const items = (b.fields || []).map((f) => `<div class="idf"><span><span data-edit="block:${b.id}:field_labels.${f}">${esc(labels[f])}</span>:</span> <b>${esc(val[f])}</b></div>`).join("");
    return `<div class="idn">${items}</div>`;
  }

  function qualification(b, ctx) {
    const q = ctx.data.qualification;
    if (!q) return `<div class="note">This class has no qualification details.</div>`;
    return `<div data-lines="box" class="qual"><div><span>QUALIFICATION TITLE:</span> <b>${esc(q.title)}</b></div><div><span>TRADE:</span> <b>${esc(q.trade)}</b></div><div><span>RQF LEVEL:</span> <b>${esc(q.rqf)}</b></div><div><span>SECTOR:</span> <b>${esc(q.sector)}</b></div></div>`;
  }

  function subjectComment(def, ctx, subj) {
    const { s, data, R } = ctx;
    const own = s.st.comments?.[subj.code];
    const cell = R.annual ? s.annualCells[subj.code] : s.cells[subj.code][R.periods[0]];
    let text = own;
    if (!text && cell?.status === "ok") {
      const p = cell.pct;
      text = data.comment_bank[p >= 85 ? "top" : p >= 70 ? "good" : p >= 55 ? "fair" : "low"];
    }
    if (!text) return "";
    return E.fillTokens(text, { student: { preferred_name: s.st.preferred_name, name: s.st.name }, subject: { name: subj.name } });
  }

  function resultsTable(b, ctx) {
    const { def, R, s, data } = ctx;
    const T = def.layout.table;
    const L = def.layout.labels;
    const f = T.formats || {};
    const periods = R.periods;
    const showAnnual = R.annual && T.annual.length > 0;
    const notEnrolled = (t) => data.subjects.every((subj) => s.cells[subj.code][t]?.status === "not_enrolled");
    // The year card may show fewer columns per term (e.g. totals only) than a term card.
    const pLane = R.annual && Array.isArray(T.period_annual) && T.period_annual.length ? "period_annual" : "period";
    const pArr = T[pLane];
    const periodCols = (t) => (notEnrolled(t) && T.not_enrolled === "collapse" ? ["__ne"] : pArr);
    const annualMax = data.subjects.map((subj) => s.annualCells[subj.code]).find((c) => c?.status === "ok")?.max;
    const sameMax = data.subjects.every((subj) => { const c = s.annualCells[subj.code]; return !c || c.status !== "ok" || c.max === annualMax; });

    const lead = T.leading || [];
    const trail = T.trailing || [];
    // header
    let h1 = `<th rowspan="2" class="subj"><span data-edit="labels.subjects">${esc(L.subjects)}</span></th>` + lead.map((k, i) => `<th rowspan="2" data-col="leading:${i}"><span data-edit="labels.${k}">${esc(L[k] || k)}</span></th>`).join("");
    let h2 = "";
    for (const t of periods) {
      const cols = periodCols(t);
      h1 += `<th colspan="${cols.length}" class="grp">Term ${t}</th>`;
      h2 += cols.map((k, i) => (k === "__ne" ? `<th class="ne">Not<br>enrolled</th>` : (() => { const hh = headerFor(def, k, "term"); const lab = k.startsWith("comp:") ? esc(hh.label) : `<span data-edit="labels.${k}">${esc(hh.label)}</span>`; return `<th data-col="${pLane}:${i}">${lab}${hh.sub ? `<small>${esc(hh.sub)}</small>` : ""}</th>`; })())).join("");
    }
    if (showAnnual) {
      h1 += `<th colspan="${T.annual.length}" class="grp"><span data-edit="labels.annual">${esc(L.annual)}</span></th>`;
      h2 += T.annual.map((k, i) => {
        let hh = headerFor(def, k, "annual");
        if (k === "total") hh = { label: L.annual_total || L.total, sub: sameMax && annualMax ? `/${annualMax}` : "" };
        return `<th data-col="annual:${i}"><span data-edit="labels.${k === "total" && L.annual_total ? "annual_total" : k}">${esc(hh.label)}</span>${hh.sub ? `<small>${esc(hh.sub)}</small>` : ""}</th>`;
      }).join("");
    }
    h1 += trail.map((k, i) => `<th rowspan="2" data-col="trailing:${i}" class="${k === "comment" ? "cmt" : "tch"}"><span data-edit="labels.${k}">${esc(L[k] || k)}</span></th>`).join("");

    const totalCols = 1 + lead.length + periods.reduce((a, t) => a + periodCols(t).length, 0) + (showAnnual ? T.annual.length : 0) + trail.length;

    // body
    let body = "";
    const groups = def.structure.subject_groups;
    const ordered = [];
    for (const g of groups) {
      const subs = data.subjects.filter((x) => x.group === g.key);
      if (subs.length) ordered.push({ g, subs });
    }
    const loose = data.subjects.filter((x) => !groups.some((g) => g.key === x.group));
    if (loose.length) ordered.push({ g: { key: "_", label: "Other subjects" }, subs: loose });

    for (const { g, subs } of ordered) {
      if (T.group_bands) body += `<tr class="band"><td colspan="${totalCols}"><span data-edit="group:${g.key}">${esc(g.label)}</span>${g.counts_in_average === false ? ' <i>(not in the average)</i>' : ""}</td></tr>`;
      for (const subj of subs) {
        let row = `<td class="subj">${esc(subj.name)}</td>`;
        row += lead.map((k, i) => `<td class="n" data-col="leading:${i}">${esc(k === "weight" ? subj.weight ?? "" : subj.code)}</td>`).join("");
        for (const t of periods) {
          for (const k of periodCols(t)) {
            if (k === "__ne") { row += `<td class="ne"></td>`; continue; }
            const v = cellValue(def, R, s, subj, t, k);
            row += `<td class="n${v.muted ? " mu" : ""}${v.bad ? " bad" : ""}" data-col="${pLane}:${pArr.indexOf(k)}"${x(v.x)}>${esc(v.text)}</td>`;
          }
        }
        if (showAnnual) for (const k of T.annual) {
          const v = cellValue(def, R, s, subj, "annual", k);
          row += `<td class="n an${v.muted ? " mu" : ""}${v.bad ? " bad" : ""}" data-col="annual:${T.annual.indexOf(k)}"${x(v.x)}>${esc(v.text)}</td>`;
        }
        for (const k of trail) {
          if (k === "comment") row += `<td class="cmt${s.st.comments?.[subj.code] ? "" : " drafted"}" data-col="trailing:${trail.indexOf(k)}">${esc(subjectComment(def, ctx, subj))}</td>`;
          else row += `<td class="tch" data-col="trailing:${trail.indexOf(k)}">${esc(subj.teacher || "")}</td>`;
        }
        body += `<tr>${row}</tr>`;
      }
    }

    // summary rows
    for (const key of T.summary || []) {
      let row = `<td class="subj" colspan="${1 + lead.length}"><b data-edit="labels.${key}">${esc(L[key] || SUMMARY[key])}</b></td>`;
      const cellsFor = (k, n) => {
        if (key === "term_comment") {
          const txt = k === "annual" ? "" : s.st.term_comments?.[k] || "";
          return `<td colspan="${n}" class="tc">${esc(txt)}</td>`;
        }
        let text = "", ex = "";
        const sm = s.summary[k];
        if (key === "overall" && sm) { text = E.fmt(sm.pct, f.overall || "fixed2") + "%"; ex = `Overall average: ${sm.explain}`; }
        if (key === "totals" && sm) { text = `${E.fmt(sm.total, "auto2")} / ${E.fmt(sm.max, "auto2")}`; ex = `Sum of ${sm.n} subject totals over their maxima`; }
        if (key === "position") {
          const P = R.positions[k];
          if (P && P.ranks.has(s.st.id)) { text = `${P.ranks.get(s.st.id)} / ${P.of}`; ex = `Ranked on the overall average among ${P.of} learners (ties share a place)`; }
          else if (!def.calculation.rank?.enabled) { text = "ranking off"; }
        }
        if (key === "conduct") { const v = s.behaviour?.[k]; text = v == null ? "" : String(v); ex = v == null ? "" : k === "annual" ? "Mean of the term conduct marks" : "Entered by the class teacher, out of 40"; }
        return `<td class="n sm"${x(ex)}>${esc(text)}</td>` + (n > 1 ? `<td colspan="${n - 1}"></td>` : "");
      };
      for (const t of periods) row += cellsFor(t, periodCols(t).length);
      if (showAnnual) row += cellsFor("annual", T.annual.length);
      if (trail.length) row += `<td colspan="${trail.length}"></td>`;
      body += `<tr class="sumrow">${row}</tr>`;
    }

    return `<div class="tblwrap"><table data-lines="table" class="res${totalCols > 13 && def.layout.page.orientation === "portrait" ? " dense" : ""}"><thead><tr>${h1}</tr><tr>${h2}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function decision(b, ctx) {
    const { def, s, R } = ctx;
    const d = def.calculation.decision;
    if (d.mode === "none") return `<div class="note">No decision on this card (decision is off).</div>`;
    if (d.on === "annual" && !R.annual) return `<div class="note">The decision appears on the annual card.</div>`;
    const v = s.decision?.value;
    if (b.style === "checkboxes") {
      const opts = d.options.map((o) => `<span class="opt">${o === v ? "☑" : "☐"} ${esc(o)}</span>`).join("");
      return `<div data-lines="box" class="dec chk"${x(s.decision?.explain)}><b>DECISION:</b>${opts}</div>`;
    }
    return `<div data-lines="box" class="dec st"${x(s.decision?.explain)}><b>DECISION:</b> <span class="decv">${esc(v || "Not yet decided")}</span></div>`;
  }

  function deliberation(b, ctx) {
    const g = ctx.def.calculation.grade;
    const lines = ["Each module is deliberated on its own."];
    if (g.type === "competence") for (const [k, v] of Object.entries(g.thresholds || {})) lines.push(`The pass line for ${k} modules is ${v}%.`);
    else lines.push(`The pass mark is ${g.pass_mark}%.`);
    return `<div data-lines="box" class="panel"><div class="ph">DELIBERATION CONDITIONS</div>${lines.map((l) => `<div>${esc(l)}</div>`).join("")}</div>`;
  }

  function signatureCells(roles, ctx) {
    return roles.map((r) => {
      const name = r === "class_teacher" ? ctx.data.class_teacher : r === "principal" || r === "head_teacher" || r === "headmaster" ? ctx.school.head_name : "";
      const t = ctx.theme;
      const img = t.signatures[r];
      const head = r === "principal" || r === "head_teacher" || r === "headmaster";
      const mark = img ? `<img class="sig-img" data-asset="signature:${r}" src="${esc(img)}" alt="Signature">` : `<div class="sigl" data-asset="signature:${r}">.....................</div>`;
      return `<div class="sig"><div class="sigt">Signature of ${esc(ROLE_LABELS[r] || r)}:</div><div class="sign">${esc(name || "")}</div>${mark}${head && t.stamp ? `<img class="stamp" data-asset="stamp" src="${esc(t.stamp)}" alt="School stamp">` : ""}</div>`;
    }).join("");
  }

  function gradingScale(b, ctx) {
    const g = ctx.def.calculation.grade;
    let tbl;
    if (g.type === "competence") {
      tbl = `<table data-lines="box" class="gs"><tr><th>Result</th><th>C · Competent</th><th>NYC · Not yet competent</th></tr><tr><th>Pass line</th><td colspan="2">${Object.entries(g.thresholds).map(([k, v]) => `${esc(k)} ${v}%`).join(" · ")}</td></tr></table>`;
    } else {
      const bands = [...g.bands].sort((a, z) => z.min - a.min);
      const ranges = bands.map((bd, i) => `${bd.min}-${i === 0 ? 100 : bands[i - 1].min - 1}`);
      tbl = `<table data-lines="box" class="gs"><tr><th rowspan="2">Grading Scale</th>${bands.map((bd) => `<td>${esc(bd.letter)}</td>`).join("")}</tr><tr>${ranges.map((r) => `<td>${r}</td>`).join("")}</tr></table>`;
    }
    const sig = (b.signatures || []).length ? `<div class="gs-sigs">${signatureCells(b.signatures, ctx)}</div>` : "";
    return `<div class="gsrow">${tbl}${sig}</div>`;
  }

  function key(b, ctx) {
    const { def } = ctx;
    const T = def.layout.table;
    const L = def.layout.labels;
    const pArr = ctx.R.annual && Array.isArray(T.period_annual) && T.period_annual.length ? T.period_annual : T.period;
    const used = new Set([...pArr, ...(ctx.R.annual ? T.annual : []), ...(T.leading || [])]);
    const items = [];
    for (const k of used) {
      if (k.startsWith("comp:")) items.push([k.slice(5), componentLabel(def, k.slice(5))]);
      else if (k === "grade") items.push([def.calculation.grade.type === "competence" ? "C / NYC" : L.grade, def.calculation.grade.type === "competence" ? "Competent / Not Yet Competent" : "Grade"]);
      else if (k === "total") items.push([L.total, "Total"]);
      else if (k === "class_avg") items.push([L.class_avg, "Class Average"]);
      else if (k === "weight") items.push([L.weight, "Module weight"]);
      else if (k === "pct") items.push(["%", "Percentage"]);
    }
    if (ctx.R.annual && L.annual_total) items.push([L.annual_total, "Annual total"]);
    const seen = new Set();
    const uniq = items.filter(([a]) => (seen.has(a) ? false : seen.add(a)));
    return `<div class="key"><b>KEY</b> ${uniq.map(([a, m]) => `<span><b>${esc(a)}:</b> ${esc(m)}</span>`).join(", ")}</div>`;
  }

  function signatures(b, ctx) {
    return `<div class="sigs">${signatureCells(b.signatures || [], ctx)}</div>`;
  }

  function comments(b, ctx) {
    const p = ctx.s.summary[ctx.R.annual ? "annual" : ctx.R.periods[0]]?.pct ?? 0;
    const name = ctx.s.st.preferred_name;
    const ct = p >= 80 ? `${name} has had an excellent ${ctx.R.annual ? "year" : "term"}.` : p >= 60 ? `${name} is working well; keep up the effort.` : `${name} needs more support and regular practice.`;
    const box = (who, t) => `<div data-lines="box" class="cbox"><div class="ph">${esc(ROLE_LABELS[who])}'s comment</div><div>${esc(t)}</div></div>`;
    return `<div class="cmts">${(b.who || []).map((w) => box(w, w === "class_teacher" ? ct : "Promoted to the next class with encouragement.")).join("")}</div>`;
  }

  // ── QR verification (required on every card) ─────────────────────────────
  // Real codes come from qrcode-generator (loaded by the page); without it, a
  // labelled placeholder is drawn so nothing breaks offline or in Node checks.
  const QR_SIZES = { sm: 56, md: 72, lg: 96 };
  const qrCache = new Map();
  function qrLib() { const g = typeof self !== "undefined" ? self : typeof globalThis !== "undefined" ? globalThis : {}; return typeof g.qrcode === "function" ? g.qrcode : null; }
  /** SVG for `text`, `px` wide, with a 2-module quiet zone. Returns { svg, real }. */
  function qrSvg(text, px) {
    const lib = qrLib();
    const key = (lib ? "r" : "p") + text;
    let shape = qrCache.get(key);
    if (!shape) {
      if (lib) {
        const q = lib(0, "M"); q.addData(text); q.make();
        const n = q.getModuleCount(); let d = "";
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
        shape = { n: n + 4, d, real: true };
      } else {
        let seed = 0; for (const ch of text) seed = (seed * 31 + ch.charCodeAt(0)) & 0x7fffffff;
        let d = "";
        for (let i = 0; i < 21; i++) for (let j = 0; j < 21; j++) {
          seed = (seed * 1103515245 + 12345) & 0x7fffffff;
          const finder = (i < 7 && j < 7) || (i < 7 && j > 13) || (i > 13 && j < 7);
          const on = finder ? (i % 6 === 0 || j % 6 === 0 || (i % 7 > 1 && i % 7 < 5 && j % 7 > 1 && j % 7 < 5) || i === 20 || j === 20) : seed % 3 === 0;
          if (on) d += `M${j + 2} ${i + 2}h1v1h-1z`;
        }
        shape = { n: 25, d, real: false };
      }
      qrCache.set(key, shape);
    }
    return { real: shape.real, svg: `<svg class="qr" viewBox="0 0 ${shape.n} ${shape.n}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="QR code to verify this card"><rect width="${shape.n}" height="${shape.n}" fill="#fff"/><path d="${shape.d}" fill="#000"/></svg>` };
  }
  /** The verification code and link of one learner's card (production: the snapshot's verification URL). */
  function verifyInfo(ctx) {
    const yr = String(ctx.data.year || "").replace(/[^0-9]/g, "").slice(0, 4);
    const kind = ctx.R.annual ? "Y" : "T" + ctx.R.periods[0];
    const code = `${(ctx.school.code || "HLS").toUpperCase()}-${yr}-${kind}-${String(ctx.s.st.id).padStart(4, "0")}`;
    const version = ctx.version || 1;
    const base = (ctx.school.verify_base || "https://verify.example/rc").replace(/\/+$/, "");
    return { code, version, url: `${base}/${code}?v=${version}` };
  }
  function verification(b, ctx) {
    const v = verifyInfo(ctx);
    const px = QR_SIZES[b.size] || QR_SIZES.md;
    const q = qrSvg(v.url, px);
    const align = ["left", "center", "right"].includes(b.align) ? b.align : "left";
    const heading = String(b.text || "Verify this card").slice(0, 60);
    return `<div class="ver ver-${align}" data-qr="${q.real ? "real" : "placeholder"}">${q.svg}<div class="ver-t"><b data-edit="block:${b.id}:text">${esc(heading)}</b><span>Scan with a phone camera. Code <b>${esc(v.code)}</b> · version ${v.version}</span>${b.show_link === false ? "" : `<span class="ver-url">${esc(v.url.replace(/^https?:\/\//, ""))}</span>`}${q.real ? "" : `<small>Placeholder: the QR library did not load</small>`}</div></div>`;
  }

  function footer(b, ctx) {
    const S = ctx.school;
    return `<div class="ftr">School contacts: ${esc(S.website)} / ${esc(S.email)} / ${esc(S.phone)}</div>`;
  }


  /** The same template as a phone card for learners and parents: summary first, one card per subject. */
  function renderMobile(def, R, studentId, school, opts = {}) {
    const s = R.students.find((z) => z.st.id === studentId) || R.students[0];
    const ctx = { def, R, s, data: R.data, school };
    const T = def.layout.table, L = def.layout.labels, f = T.formats || {};
    const k = R.annual ? "annual" : R.periods[0];
    const sm = s.summary[k];
    const P = R.positions[k];
    const th = resolveTheme(def, school);
    const accent = th.accent;
    const titleB = def.layout.blocks.find((b) => b.type === "title");
    const chips = [];
    if (T.summary.includes("position") && P?.ranks.has(s.st.id)) chips.push(`<span class="mchip2">Position ${P.ranks.get(s.st.id)} of ${P.of}</span>`);
    if (s.decision?.value) chips.push(`<span class="mchip2 strong">${esc(s.decision.value)}</span>`);
    if (T.summary.includes("conduct") && s.behaviour?.[k] != null) chips.push(`<span class="mchip2">Conduct ${s.behaviour[k]} / 40</span>`);
    const groups = def.structure.subject_groups;
    let list = "";
    for (const g of groups) {
      const subs = R.data.subjects.filter((z) => z.group === g.key);
      if (!subs.length) continue;
      list += `<div class="mgrp">${esc(g.label)}</div>`;
      for (const subj of subs) {
        const c = R.annual ? s.annualCells[subj.code] : s.cells[subj.code][k];
        const ok = c?.status === "ok";
        const main = ok ? `${E.fmt(c.total, f.total || "auto1")}<small>/${E.fmt(c.max, "auto2")}</small>` : `<small>${c?.status === "not_enrolled" ? "Not enrolled" : "Not assessed"}</small>`;
        const g2 = ok && c.grade ? `<span class="mgrade${c.grade.ok ? "" : " low"}">${esc(c.grade.label)}</span>` : "";
        const terms = R.annual ? `<div class="mterms">${R.periods.map((t) => { const tc = s.cells[subj.code][t]; return `<span>T${t} <b>${tc?.status === "ok" ? E.fmt(tc.total, f.total || "auto1") : "–"}</b></span>`; }).join("")}</div>` : "";
        const ca = T.period.includes("class_avg") && R.classAvg[subj.code]?.[k] ? `<span class="mca">Class ${E.fmt(R.classAvg[subj.code][k].value, "fixed1")}%</span>` : "";
        const cm = T.trailing.includes("comment") ? `<p class="mcm">${esc(subjectComment(def, ctx, subj))}</p>` : "";
        const tc = T.trailing.includes("teacher") && subj.teacher ? `<span class="mteach">${esc(subj.teacher)}</span>` : "";
        list += `<div class="msub"><div class="mrow"><div><div class="mname">${esc(subj.name)}</div>${tc}</div><div class="mval">${main}${g2}</div></div>${terms}<div class="mfoot">${ca}</div>${cm}</div>`;
      }
    }
    return `<div class="mcard" style="--navy:${accent}"><div class="mtop">${th.logo ? `<img class="mlogo" src="${esc(th.logo)}" alt="">` : ""}<div class="mschool">${esc(school.name)}</div><div class="mttl">${esc(titleB ? (R.annual ? titleB.annual : titleB.termly) : "Report")}</div></div>
      <div class="mhero"><div class="mlearner">${esc(s.st.name)}</div><div class="mmeta">${esc(R.data.class_name)} · ${esc(R.data.year)} · ${R.annual ? "Year" : "Term " + k}</div>
      <div class="mbig">${sm ? E.fmt(sm.pct, f.overall || "fixed2") : "–"}<small>%</small></div><div class="mbigl">${esc(L.overall || "Overall average")}</div><div class="mchips">${chips.join("")}</div></div>
      <div class="mlist">${list}</div>${(() => { const v = verifyInfo({ ...ctx, school, version: opts.version }); const q = qrSvg(v.url, 76); return `<div class="mver">${q.svg}<div><b>Verify this card</b><span>Code ${esc(v.code)} · version ${v.version}</span><span>Anyone can scan it to check the card is genuine.</span></div></div>`; })()}<div class="mfoot2">Issued by ${esc(school.name)}</div></div>`;
  }


  /**
   * Make every results table fit its page: shrink the type step by step until
   * the table is no wider than the card (down to 6 px). Returns the tables that
   * still overflow, so an editor can suggest landscape.
   */
  function fitTables(root) {
    const left = [];
    root.querySelectorAll("table.res").forEach((t) => {
      t.style.fontSize = "";
      const box = t.parentElement.clientWidth;
      let fs = parseFloat(getComputedStyle(t).fontSize) || 10;
      let guard = 0;
      while (t.scrollWidth > box + 1 && fs > 6 && guard++ < 40) { fs -= 0.25; t.style.fontSize = fs + "px"; }
      if (t.scrollWidth > box + 1) left.push(t);
    });
    return left;
  }

  const RENDER = { header, title, identity, qualification, results_table: resultsTable, comments, decision, deliberation, grading_scale: gradingScale, key, signatures, verification, footer_contacts: footer };

  /** The whole card for one learner. */
  function renderCard(def, R, studentId, school, opts = {}) {
    const s = R.students.find((z) => z.st.id === studentId) || R.students[0];
    const ctx = { def, R, s, data: R.data, school, theme: resolveTheme(def, school), version: opts.version };
    const page = def.layout.page;
    const blocks = def.layout.blocks
      .filter((b) => !b.hidden)
      .map((b) => {
        const fn = RENDER[b.type];
        const inner = fn ? fn(b, ctx) : `<div class="note">Unknown block ${esc(b.type)}</div>`;
        return `<section class="blk${opts.selected === b.id ? " sel" : ""}" data-block="${esc(b.id)}">${inner}</section>`;
      })
      .join("");
    const t = ctx.theme;
    const vars = [
      `--navy:${t.accent}`, `--ink:${t.ink}`, `--rule:${t.rule}`,
      t.head_band && `--band:${t.head_band}`, t.group_band && `--band-2:${t.group_band}`, t.stripe && `--stripe:${t.stripe}`,
      `--title-size:${t.title_size}px`, `--title-align:${t.title_align}`, `--title-case:${t.title_case}`,
      `--head-font:${FONTS[t.heading_font] || "inherit"}`, `font-family:${FONTS[t.body_font]}`, `font-size:${t.base_size}px`,
      `padding:${Math.round(t.margin * 0.9)}px ${t.margin}px`,
      `--tb-w:${t.table_w}px`, `--tb-style:${t.table_style}`, `--bx-w:${t.box_w}px`, `--bx-style:${t.box_style}`, `--bx-r:${t.box_radius}px`, `--gap:${t.block_gap}px`,
    ].filter(Boolean).join(";");
    const wm = t.watermark ? `<div class="wm" style="opacity:${t.watermark_opacity / 100}">${esc(t.watermark)}</div>` : "";
    return `<div class="card ${page.orientation} ${page.font} style-${esc(page.style || "classic")} borders-${t.borders}${t.striped ? " striped" : ""}" style='${vars}'>${wm}${blocks}</div>`;
  }

  return { renderCard, renderMobile, qrSvg, verifyInfo, QR_SIZES, fitTables, resolveTheme, headerRuleWidth, LINE_STYLES, FONTS, FONT_LABELS, DEFAULT_THEME, METRICS, LEADING, TRAILING, SUMMARY, BLOCKS, FIELD_LABELS, ROLE_LABELS, metricKeys, esc };
});
