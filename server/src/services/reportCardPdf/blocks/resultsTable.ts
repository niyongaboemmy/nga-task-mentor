import { METRICS, SUMMARY, bandFallback, fillTokens, fmt, mix, resultGroupSize, type Block, type CohortSubject } from "../../../vendor/report-card-engine";
import { PDF_STRINGS as S } from "../strings";
import { drawText, ellipsize, preferredName, px, setDash, textHeight, textWidth, type Ctx, type Laid, type TextStyle } from "../context";

/**
 * The results table: leading columns, one group per term (or a collapsed
 * "Not enrolled" column), the year block, trailing columns, group bands and
 * summary rows. It auto-fits like the screen's fitTables(): the type shrinks
 * in 0.25 px steps (down to 6 px) until the table is no wider than the card.
 * Rows split across pages with the header repeated.
 */

type Kind = "subj" | "lead" | "n" | "an" | "ne" | "cmt" | "tch" | "tc" | "head" | "group" | "band" | "sum";

interface Cell {
  text: string;
  /** Second header line (e.g. "/100"). */
  sub?: string;
  /** Band rows: "(not in the average)" after the label. */
  suffix?: string;
  kind: Kind;
  span: number;
  rowspan?: number;
  bold?: boolean;
  muted?: boolean;
  bad?: boolean;
  /** A leading column that holds a figure (the weight): sized with the score columns. */
  fig?: boolean;
  align: "left" | "center";
  wrap: boolean;
}

interface Row {
  type: "head" | "band" | "body" | "sum";
  cells: Cell[];
  /** Position of the row in tbody (1-based) for striping, like :nth-child. */
  nth?: number;
}

interface Metrics {
  fs: number;
  padX: number;
  padY: number;
}

const MIN_FS = 6;
const COLORS = { annualBg: "#F7F9FC", neBg: "#F1F3F6", muted: "#9CA3AF", bad: "#B42318" };

function componentLabel(ctx: Ctx, code: string): string {
  return ctx.def.structure.components.find((c) => c.code === code)?.label || code;
}

function headerFor(ctx: Ctx, key: string): { label: string; sub: string } {
  const { def } = ctx;
  const L = def.layout.labels;
  if (key.startsWith("comp:")) {
    const code = key.slice(5);
    const c = def.structure.components.find((k) => k.code === code);
    return { label: code, sub: def.calculation.term_total.op === "sum_scaled" ? "/W" : c ? `/${c.weight}` : "" };
  }
  if (key === "total") return { label: L.total || "Total", sub: def.calculation.term_total.op === "weighted_mean" ? `/${def.calculation.term_total.scale_to || 100}` : "" };
  if (key === "grade") return { label: L.grade || (def.calculation.grade.type === "competence" ? "C/NYC" : "Grade"), sub: "" };
  return { label: L[key] || METRICS[key]?.name || key, sub: "" };
}

function cellValue(ctx: Ctx, subj: CohortSubject, period: number | "annual", key: string): { text: string; muted?: boolean; bad?: boolean } {
  const { def, R, s } = ctx;
  const f = def.layout.table.formats || {};
  if (key === "class_avg") {
    const ca = R.classAvg[subj.code]?.[period];
    return ca ? { text: fmt(ca.value, f.class_avg || "fixed2") } : { text: "" };
  }
  const cell = period === "annual" ? s.annualCells[subj.code] : s.cells[subj.code]?.[period];
  if (!cell || cell.status !== "ok") return { text: cell?.status === "not_assessed" ? "–" : "", muted: true };
  if (key.startsWith("comp:")) {
    if (!("parts" in cell)) return { text: "–", muted: true };
    const p = cell.parts[key.slice(5)];
    return p ? { text: fmt(p.mark, f.comp || "auto2") } : { text: "–", muted: true };
  }
  if (key === "total") return { text: fmt(cell.total, f.total || "auto1") };
  if (key === "max") return { text: fmt(cell.max, f.max || "auto2") };
  if (key === "pct") return { text: fmt(cell.pct, f.pct || "fixed2") };
  if (key === "grade") return { text: cell.grade?.label || "", bad: !!cell.grade && !cell.grade.ok && def.calculation.grade.type === "competence" };
  return { text: "" };
}

function subjectComment(ctx: Ctx, subj: CohortSubject): string {
  const { s, data, R } = ctx;
  const own = s.st.comments?.[subj.code];
  let text = own && own.trim() ? own : "";
  if (!text && ctx.mode === "preview") {
    const cell = R.annual ? s.annualCells[subj.code] : s.cells[subj.code]?.[R.periods[0]];
    const bank = data.comment_bank || {};
    if (cell?.status === "ok") {
      const p = cell.pct;
      text = bank[p >= 85 ? "top" : p >= 70 ? "good" : p >= 55 ? "fair" : "low"] || "";
    }
  }
  if (!text) return "";
  return fillTokens(text, {
    student: { preferred_name: preferredName(ctx), name: s.st.name, first_name: String(s.st.name || "").split(/\s+/)[0] },
    subject: { name: subj.name, code: subj.code },
    class: { name: data.class_name },
  });
}

/** Builds the rows (header + body + summary) and the number of leaf columns. */
function buildRows(ctx: Ctx): { rows: Row[]; nCols: number; commentCol: number; teacherCol: number } {
  const { def, R, s, data } = ctx;
  const T = def.layout.table;
  const L = def.layout.labels;
  const f = T.formats || {};
  const periods = R.periods;
  const showAnnual = R.annual && T.annual.length > 0;
  const notEnrolled = (t: number) => data.subjects.length > 0 && data.subjects.every((subj) => s.cells[subj.code]?.[t]?.status === "not_enrolled");
  const pArr = R.annual && Array.isArray(T.period_annual) && T.period_annual.length ? T.period_annual : T.period;
  const periodCols = (t: number) => (notEnrolled(t) && T.not_enrolled === "collapse" ? ["__ne"] : pArr);
  const annualOk = data.subjects.map((subj) => s.annualCells[subj.code]).filter((c) => c?.status === "ok");
  const annualMax = annualOk.length && annualOk[0].status === "ok" ? annualOk[0].max : undefined;
  const sameMax = annualOk.every((c) => c.status === "ok" && c.max === annualMax);
  const lead = T.leading || [];
  const trail = T.trailing || [];
  const groupCols = periods.reduce((a, t) => a + periodCols(t).length, 0) + (showAnnual ? T.annual.length : 0);
  const twoRows = groupCols > 0;
  const rs = twoRows ? 2 : 1;

  const h1: Cell[] = [{ text: L.subjects || "Subjects", kind: "head", span: 1, rowspan: rs, bold: true, align: "left", wrap: false }];
  for (const k of lead) h1.push({ text: L[k] || k, kind: "head", span: 1, rowspan: rs, bold: true, align: "center", wrap: false });
  const h2: Cell[] = [];
  for (const t of periods) {
    const cols = periodCols(t);
    const res = resultGroupSize(T, cols, R.annual);
    if (res) {
      h1.push({ text: S.term(t).toUpperCase(), kind: "group", span: cols.length - res, bold: true, align: "center", wrap: false });
      h1.push({ text: S.termResult, kind: "group", span: res, bold: true, align: "center", wrap: false });
    } else h1.push({ text: S.term(t), kind: "group", span: cols.length, bold: true, align: "center", wrap: false });
    for (const k of cols) {
      if (k === "__ne") h2.push({ text: S.notEnrolled, kind: "ne", span: 1, bold: true, align: "center", wrap: true });
      else {
        const hh = headerFor(ctx, k);
        h2.push({ text: hh.label, sub: hh.sub, kind: "head", span: 1, bold: true, align: "center", wrap: false });
      }
    }
  }
  if (showAnnual) {
    h1.push({ text: L.annual || S.annual, kind: "group", span: T.annual.length, bold: true, align: "center", wrap: false });
    for (const k of T.annual) {
      const hh = k === "total" ? { label: L.annual_total || L.total || "Total", sub: sameMax && annualMax ? `/${annualMax}` : "" } : headerFor(ctx, k);
      h2.push({ text: hh.label, sub: hh.sub, kind: "head", span: 1, bold: true, align: "center", wrap: false });
    }
  }
  for (const k of trail) h1.push({ text: L[k] || k, kind: "head", span: 1, rowspan: rs, bold: true, align: "center", wrap: k === "comment" });

  const nCols = 1 + lead.length + groupCols + trail.length;
  const commentCol = trail.indexOf("comment") >= 0 ? 1 + lead.length + groupCols + trail.indexOf("comment") : -1;
  const teacherCol = trail.indexOf("teacher") >= 0 ? 1 + lead.length + groupCols + trail.indexOf("teacher") : -1;

  const rows: Row[] = [{ type: "head", cells: h1 }];
  if (twoRows) rows.push({ type: "head", cells: h2 });

  // Subjects by group (in template order), then any subject in no group.
  const groups = def.structure.subject_groups;
  const ordered: Array<{ label: string; out: boolean; subs: CohortSubject[] }> = [];
  for (const g of groups) {
    const subs = data.subjects.filter((x) => x.group === g.key);
    if (subs.length) ordered.push({ label: g.label, out: g.counts_in_average === false, subs });
  }
  const loose = data.subjects.filter((x) => !groups.some((g) => g.key === x.group));
  if (loose.length) ordered.push({ label: S.otherSubjects, out: false, subs: loose });

  let nth = 0;
  for (const g of ordered) {
    if (T.group_bands) {
      nth++;
      rows.push({ type: "band", nth, cells: [{ text: g.label, suffix: g.out ? ` ${S.notInAverage}` : "", kind: "band", span: nCols, bold: true, align: "left", wrap: true }] });
    }
    for (const subj of g.subs) {
      nth++;
      const cells: Cell[] = [{ text: subj.name, kind: "subj", span: 1, align: "left", wrap: false }];
      for (const k of lead) cells.push({ text: k === "weight" ? (subj.weight == null ? "" : String(subj.weight)) : subj.code, kind: "lead", fig: k === "weight", span: 1, align: "center", wrap: false });
      for (const t of periods) {
        for (const k of periodCols(t)) {
          if (k === "__ne") {
            cells.push({ text: "", kind: "ne", span: 1, align: "center", wrap: false });
            continue;
          }
          const v = cellValue(ctx, subj, t, k);
          cells.push({ text: v.text, kind: "n", span: 1, muted: v.muted, bad: v.bad, bold: v.bad, align: "center", wrap: false });
        }
      }
      if (showAnnual)
        for (const k of T.annual) {
          const v = cellValue(ctx, subj, "annual", k);
          cells.push({ text: v.text, kind: "an", span: 1, muted: v.muted, bad: v.bad, bold: v.bad, align: "center", wrap: false });
        }
      for (const k of trail) {
        if (k === "comment") cells.push({ text: subjectComment(ctx, subj), kind: "cmt", span: 1, align: "left", wrap: true });
        else cells.push({ text: String(subj.teacher || "").toUpperCase(), kind: "tch", span: 1, align: "left", wrap: true });
      }
      rows.push({ type: "body", nth, cells });
    }
  }

  // Summary rows, laid out as on the official card: TOTALS puts the maximum under
  // the weight column and a total under each component and under the total column;
  // percentage, position and conduct are centred across the whole term.
  const wAt = lead.indexOf("weight");
  // On a term card the PERCENTAGE row already gives the overall percentage: TOTALS does not repeat it under the % column.
  const overallRow = !R.annual && (T.summary || []).includes("overall");
  for (const key of T.summary || []) {
    nth++;
    const cells: Cell[] = [];
    const blank = (n: number) => {
      if (n > 0) cells.push({ text: "", kind: "sum", span: n, align: "center", wrap: false });
    };
    const value = (text: string, n = 1) => cells.push({ text, kind: "sum", span: n, bold: true, align: "center", wrap: false });
    const label = (n: number) => cells.push({ text: L[key] || SUMMARY[key] || key, kind: "sum", span: n, bold: true, align: "left", wrap: false });
    if (key === "totals") {
      const maxOf = s.summary[showAnnual ? "annual" : periods[0]];
      if (wAt >= 0) {
        label(1 + wAt);
        value(maxOf ? fmt(maxOf.max, "auto2") : "");
        blank(lead.length - wAt - 1);
      } else label(1 + lead.length);
      const block = (k: number | "annual", cols: string[]) => {
        const sm = s.summary[k];
        for (const col of cols) {
          if (!sm) value("");
          else if (col.startsWith("comp:")) {
            const v = sm.parts?.[col.slice(5)];
            value(v == null ? "–" : fmt(v, f.comp || "auto2"));
          } else if (col === "total") value(wAt >= 0 ? fmt(sm.total, "auto2") : `${fmt(sm.total, "auto2")} / ${fmt(sm.max, "auto2")}`);
          else if (col === "max") value(fmt(sm.max, "auto2"));
          else if (col === "pct") value(overallRow ? "" : `${fmt(sm.pct, f.overall || "fixed2")}%`);
          else value("");
        }
      };
      for (const t of periods) block(t, periodCols(t));
      if (showAnnual) block("annual", T.annual);
      blank(trail.length);
      rows.push({ type: "sum", nth, cells });
      continue;
    }
    label(1 + lead.length);
    const add = (k: number | "annual", n: number) => {
      if (n <= 0) return;
      if (key === "term_comment") {
        const txt = k === "annual" ? "" : s.st.term_comments?.[k] || "";
        cells.push({ text: txt, kind: "tc", span: n, align: "left", wrap: true });
        return;
      }
      let text = "";
      const sm = s.summary[k];
      if (key === "overall" && sm) text = `${fmt(sm.pct, f.overall || "fixed2")}%`;
      if (key === "position") {
        const P = R.positions[k];
        const place = P ? P.ranks[String(s.st.id)] : undefined;
        if (P && place != null) text = `${place} / ${P.of}`;
        else if (!def.calculation.rank?.enabled) text = S.rankingOff;
      }
      if (key === "conduct") {
        const v = s.behaviour?.[k];
        text = v == null ? "" : String(v);
      }
      value(text, n);
    };
    for (const t of periods) {
      const cols = periodCols(t);
      // With a result group, the figure sits under the marks group and the result group stays empty.
      const res = key === "term_comment" ? 0 : resultGroupSize(T, cols, R.annual);
      add(t, cols.length - res);
      blank(res);
    }
    if (showAnnual) add("annual", T.annual.length);
    blank(trail.length);
    rows.push({ type: "sum", nth, cells });
  }
  return { rows, nCols, commentCol, teacherCol };
}

/** Text style of a cell at table font size fs (points). */
function styleOf(ctx: Ctx, c: Cell, fs: number, rowType: Row["type"]): TextStyle {
  const F = ctx.fonts.body;
  const modern = ctx.def.layout.page.style === "modern";
  const head = rowType === "head";
  const size = c.kind === "cmt" ? fs * 0.95 : c.kind === "tch" || c.kind === "tc" ? fs * 0.9 : c.kind === "ne" ? fs * 0.85 : fs;
  const boldFace = head || c.bold || rowType === "sum" || rowType === "band";
  const color = c.bad ? COLORS.bad : c.muted ? COLORS.muted : head && modern ? ctx.theme.accent : ctx.theme.ink;
  return { font: c.kind === "tc" ? F.regular : boldFace ? F.bold : F.regular, size, color, align: c.align, wrap: c.wrap };
}

const subStyle = (ctx: Ctx, fs: number, color: string): TextStyle => ({ font: ctx.fonts.body.regular, size: fs * 0.82, color, align: "center", wrap: false });

/** Leaf column index of each cell in a row (accounts for rowspans from the row above). */
function placeRow(row: Row, rowIndex: number, occupied: Set<string>): number[] {
  const at: number[] = [];
  let ci = 0;
  for (const c of row.cells) {
    while (occupied.has(`${rowIndex}:${ci}`)) ci++;
    at.push(ci);
    for (let r = 1; r < (c.rowspan || 1); r++) for (let k = 0; k < c.span; k++) occupied.add(`${rowIndex + r}:${ci + k}`);
    ci += c.span;
  }
  return at;
}

function naturalWidths(ctx: Ctx, rows: Row[], nCols: number, m: Metrics, commentCol: number, teacherCol: number, out?: { scoreCols?: Set<number> }): number[] {
  const w = new Array<number>(nCols).fill(0);
  const pad = m.padX * 2;
  const occupied = new Set<string>();
  const spans: Array<{ at: number; span: number; need: number }> = [];
  /** FA, IA, CA, TO… of every term and the year: drawn at one width, as an even grid. */
  const scoreCols = new Set<number>();
  rows.forEach((row, ri) => {
    const at = placeRow(row, ri, occupied);
    row.cells.forEach((c, i) => {
      const st = styleOf(ctx, c, m.fs, row.type);
      let need: number;
      if (c.kind === "cmt" || (row.type === "head" && at[i] === commentCol)) need = m.fs * 0.95 * 15 + pad; // min-width: 15em
      else if (c.kind === "tch" || (row.type === "head" && at[i] === teacherCol)) need = Math.min(textWidth(ctx, c.text, { ...st, wrap: false }), px(140)) + pad;
      else if (c.kind === "band" || c.kind === "tc") need = 0;
      else if (c.kind === "ne") need = Math.min(textWidth(ctx, c.text, st), m.fs * 4) + pad;
      else need = textWidth(ctx, c.text, st) + pad;
      if (c.sub) need = Math.max(need, textWidth(ctx, c.sub, subStyle(ctx, m.fs, ctx.theme.ink)) + pad);
      if (c.span === 1) w[at[i]] = Math.max(w[at[i]], need);
      else if (need > 0) spans.push({ at: at[i], span: c.span, need });
      // The weight column (W) is a figure column too: same width as FA, CA, TO and %.
      if (c.span === 1 && (c.kind === "n" || c.kind === "an" || (c.kind === "lead" && c.fig))) scoreCols.add(at[i]);
    });
  });
  // Spanning cells (term groups, summary labels) widen their columns when needed.
  for (const sp of spans) {
    const have = w.slice(sp.at, sp.at + sp.span).reduce((a, v) => a + v, 0);
    if (have < sp.need) {
      const add = (sp.need - have) / sp.span;
      for (let k = sp.at; k < sp.at + sp.span; k++) w[k] += add;
    }
  }
  if (out) out.scoreCols = scoreCols;
  return w;
}

/**
 * Every score column as wide as the widest one, when the table has the room
 * for it (the room left over is then shared evenly too). A table already at
 * the edge of its page keeps its natural widths: names are never squeezed
 * for the sake of an even grid.
 */
function evenScoreColumns(widths: number[], scoreCols: Set<number>, avail: number): number[] {
  if (scoreCols.size < 2) return widths;
  const widest = Math.max(...[...scoreCols].map((k) => widths[k]));
  const even = widths.map((v, k) => (scoreCols.has(k) ? widest : v));
  return even.reduce((a, v) => a + v, 0) <= avail + 0.5 ? even : widths;
}

interface Layout {
  m: Metrics;
  widths: number[];
  rows: Row[];
  heights: number[];
  /** Leaf column of each cell, per row. */
  at: number[][];
}

function layoutTable(ctx: Ctx): Layout {
  const { rows, nCols, commentCol, teacherCol } = buildRows(ctx);
  const page = ctx.def.layout.page;
  const compact = page.style === "compact";
  const dense = !compact && nCols > 13 && page.orientation === "portrait";
  const base = compact ? 9 : dense ? 8.4 : 10;
  const m: Metrics = { fs: px(base), padX: px(compact ? 3 : dense ? 2 : 4), padY: px(compact || dense ? 2 : 3) };
  const avail = ctx.width;
  let widths = naturalWidths(ctx, rows, nCols, m, commentCol, teacherCol);
  let guard = 0;
  while (widths.reduce((a, v) => a + v, 0) > avail + 0.5 && m.fs > px(MIN_FS) && guard++ < 40) {
    m.fs = Math.max(px(MIN_FS), m.fs - px(0.25));
    widths = naturalWidths(ctx, rows, nCols, m, commentCol, teacherCol);
  }
  const found: { scoreCols?: Set<number> } = {};
  naturalWidths(ctx, rows, nCols, m, commentCol, teacherCol, found);
  widths = evenScoreColumns(widths, found.scoreCols ?? new Set(), avail);
  const total = widths.reduce((a, v) => a + v, 0);
  if (total < avail) {
    // width: 100%: the comment column takes the room, else every column shares it.
    if (commentCol >= 0) widths[commentCol] += avail - total;
    else widths = widths.map((v) => v + ((avail - total) * v) / (total || 1));
  } else if (total > avail) {
    widths = widths.map((v) => (v * avail) / total);
  }

  // Row heights.
  const occupied = new Set<string>();
  const at = rows.map((row, ri) => placeRow(row, ri, occupied));
  const lineH = (st: TextStyle) => st.size * 1.3;
  const cellW = (ri: number, i: number) => widths.slice(at[ri][i], at[ri][i] + rows[ri].cells[i].span).reduce((a, v) => a + v, 0);
  const contentH = (ri: number, i: number): number => {
    const c = rows[ri].cells[i];
    const st = styleOf(ctx, c, m.fs, rows[ri].type);
    const w = cellW(ri, i) - m.padX * 2;
    const text = c.text + (c.suffix || "");
    let h = c.wrap && text ? textHeight(ctx, text, w, st) : lineH(st);
    if (c.sub) h += lineH(subStyle(ctx, m.fs, ctx.theme.ink));
    return h + m.padY * 2;
  };
  const heights = rows.map((row, ri) => Math.max(0, ...row.cells.map((c, i) => ((c.rowspan || 1) > 1 ? 0 : contentH(ri, i)))));
  rows.forEach((row, ri) =>
    row.cells.forEach((c, i) => {
      const rs = c.rowspan || 1;
      if (rs <= 1) return;
      const need = contentH(ri, i);
      const have = heights.slice(ri, ri + rs).reduce((a, v) => a + v, 0);
      if (need > have) heights[ri + rs - 1] += need - have;
    }),
  );
  return { m, widths, rows, heights, at };
}

/** Draws rows [from, to) of the layout plus the header rows, starting at y. */
function drawPart(ctx: Ctx, L: Layout, bodyRows: number[], y: number): void {
  const pdf = ctx.pdf;
  const t = ctx.theme;
  const headBg = t.head_band || bandFallback("head_band", t);
  const groupBg = t.group_band || bandFallback("group_band", t);
  const stripeBg = t.stripe || bandFallback("stripe", t);
  const lw = px(t.table_w);
  const lineColor = t.borders === "none" ? mix(t.rule, 0.3) : t.rule;
  const colX = (c: number) => ctx.x + L.widths.slice(0, c).reduce((a, v) => a + v, 0);
  const headRows = L.rows.map((r, i) => (r.type === "head" ? i : -1)).filter((i) => i >= 0);
  const order = [...headRows, ...bodyRows];
  const rowY = new Map<number, number>();
  let cy = y;
  for (const ri of order) {
    rowY.set(ri, cy);
    cy += L.heights[ri];
  }
  const bottom = cy;
  const right = ctx.x + ctx.width;

  // Backgrounds, then text, then lines (lines stay on top of fills).
  const lines: Array<[number, number, number, number]> = [];
  for (const ri of order) {
    const row = L.rows[ri];
    const ry = rowY.get(ri)!;
    row.cells.forEach((c, i) => {
      const x = colX(L.at[ri][i]);
      const w = L.widths.slice(L.at[ri][i], L.at[ri][i] + c.span).reduce((a, v) => a + v, 0);
      const rs = c.rowspan || 1;
      const h = order.slice(order.indexOf(ri), order.indexOf(ri) + rs).reduce((a, r) => a + L.heights[r], 0);
      let bg: string | null = null;
      if (row.type === "head" || row.type === "sum") bg = headBg;
      else if (row.type === "band") bg = groupBg;
      else if (c.kind === "ne") bg = COLORS.neBg;
      else if (t.striped && row.nth != null && row.nth % 2 === 0) bg = stripeBg;
      else if (c.kind === "an") bg = COLORS.annualBg;
      if (c.kind === "ne" && row.type === "head") bg = COLORS.neBg;
      if (bg) pdf.rect(x, ry, w, h).fill(bg);

      const st = styleOf(ctx, c, L.m.fs, row.type);
      const iw = w - L.m.padX * 2;
      const sub = c.sub ? subStyle(ctx, L.m.fs, st.color || t.ink) : null;
      const text = c.text;
      const th = c.wrap && (text || c.suffix) ? textHeight(ctx, text + (c.suffix || ""), iw, st) : st.size * 1.3;
      const contentH = th + (sub ? sub.size * 1.3 : 0);
      const ty = ry + (h - contentH) / 2;
      if (c.suffix) {
        // Band label in bold, the "(not in the average)" note in regular.
        const lab = ellipsize(ctx, text, iw, st);
        drawText(ctx, lab, x + L.m.padX, ty, iw, { ...st, wrap: false });
        const lwid = textWidth(ctx, lab, st);
        drawText(ctx, c.suffix, x + L.m.padX + lwid, ty, Math.max(1, iw - lwid), { ...st, font: ctx.fonts.body.regular, wrap: false });
      } else if (text) drawText(ctx, text, x + L.m.padX, ty, iw, st);
      if (sub && c.sub) drawText(ctx, c.sub, x + L.m.padX, ty + th, iw, sub);

      if (lw > 0) {
        if (t.borders === "none") lines.push([x, ry + h, x + w, ry + h]);
        else {
          lines.push([x, ry, x + w, ry]);
          if (t.borders === "full") {
            lines.push([x, ry, x, ry + h]);
            if (Math.abs(x + w - right) < 0.5) lines.push([x + w, ry, x + w, ry + h]);
          }
        }
      }
    });
  }
  if (lw > 0 && t.borders !== "none") lines.push([ctx.x, bottom, right, bottom]);
  if (lines.length) {
    pdf.save();
    pdf.lineWidth(lw).lineCap("butt");
    setDash(pdf, t.table_style, lw);
    for (const [x1, y1, x2, y2] of lines) pdf.moveTo(x1, y1).lineTo(x2, y2);
    pdf.stroke(lineColor);
    pdf.restore();
  }
}

function partLaid(ctx: Ctx, L: Layout, bodyRows: number[]): Laid {
  const headH = L.rows.reduce((a, r, i) => a + (r.type === "head" ? L.heights[i] : 0), 0);
  const h = headH + bodyRows.reduce((a, r) => a + L.heights[r], 0);
  return {
    h,
    draw: (y) => drawPart(ctx, L, bodyRows, y),
    split: (avail) => {
      let used = headH;
      let k = 0;
      while (k < bodyRows.length && used + L.heights[bodyRows[k]] <= avail) used += L.heights[bodyRows[k++]];
      // A group band never ends a page on its own.
      while (k > 0 && L.rows[bodyRows[k - 1]].type === "band") k--;
      if (k <= 0 || k >= bodyRows.length) return null;
      return [partLaid(ctx, L, bodyRows.slice(0, k)), partLaid(ctx, L, bodyRows.slice(k))];
    },
  };
}

export function resultsTable(_b: Block, ctx: Ctx): Laid {
  const L = layoutTable(ctx);
  const bodyRows = L.rows.map((r, i) => (r.type === "head" ? -1 : i)).filter((i) => i >= 0);
  return partLaid(ctx, L, bodyRows);
}
