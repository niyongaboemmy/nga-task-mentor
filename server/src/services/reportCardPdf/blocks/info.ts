import type { Block, CustomField } from "../../../vendor/report-card-engine";
import { PDF_STRINGS as S } from "../strings";
import { bold, drawRuns, drawText, note, px, runsHeight, textHeight, textWidth, type Ctx, type Laid, type Run } from "../context";
import { boxed, pairGrid, panel, within } from "./text";

/** Decision, deliberation, key, attendance, attributes, next term and school fields. */

export function decision(b: Block, ctx: Ctx): Laid | null {
  const d = ctx.def.calculation.decision;
  if (d.mode === "none") return note(ctx, S.decisionOff);
  if (d.on === "annual" && !ctx.R.annual) return note(ctx, S.decisionAnnualOnly);
  const value = ctx.s.decision?.value ?? null;
  const size = px(ctx.theme.base_size);
  const labelFont = ctx.fonts.body.bold;
  return boxed(
    ctx,
    (x, w) => {
      if (b.style === "checkboxes") {
        const label = `${S.decision}:`;
        const box = size * 0.85;
        const items = d.options.map((o) => ({ o, w: box + px(4) + textWidth(ctx, o, { font: ctx.fonts.body.regular, size }) }));
        const lw = textWidth(ctx, label, { font: labelFont, size });
        const line = size * 1.3;
        const free = w - lw - items.reduce((a, i) => a + i.w, 0);
        // justify-content: space-between, at least 16 px apart; wraps to more lines if the options don't fit.
        const fits = free >= px(16) * items.length;
        const h = fits ? line : line * (1 + Math.ceil(items.reduce((a, i) => a + i.w + px(16), 0) / Math.max(1, w)));
        return {
          h,
          draw: (y) => {
            drawText(ctx, label, x, y, lw + 1, { font: labelFont, size, wrap: false });
            let cx = x + lw + (fits ? free / items.length : px(16));
            let cy = y;
            for (const it of items) {
              if (!fits && cx + it.w > x + w) {
                cx = x;
                cy += line;
              }
              const by = cy + (line - box) / 2;
              ctx.pdf.save();
              ctx.pdf.lineWidth(0.8).undash().rect(cx, by, box, box).stroke(ctx.theme.ink);
              if (it.o === value) {
                ctx.pdf
                  .lineWidth(1.2)
                  .moveTo(cx + box * 0.2, by + box * 0.55)
                  .lineTo(cx + box * 0.42, by + box * 0.78)
                  .lineTo(cx + box * 0.82, by + box * 0.22)
                  .stroke(ctx.theme.ink);
              }
              ctx.pdf.restore();
              drawText(ctx, it.o, cx + box + px(4), cy, it.w, { font: ctx.fonts.body.regular, size, wrap: false });
              cx += it.w + (fits ? free / items.length : px(16));
            }
          },
        };
      }
      const runs: Run[] = [
        { text: `${S.decision}: `, font: labelFont },
        { text: value || S.notDecided, font: ctx.fonts.body.bold },
      ];
      return { h: runsHeight(ctx, runs, w, size), draw: (y) => drawRuns(ctx, runs, x, y, w, size, ctx.theme.ink) };
    },
    8,
    12,
    1.5,
  );
}

export function deliberation(_b: Block, ctx: Ctx): Laid {
  const g = ctx.def.calculation.grade;
  const lines: string[] = [S.deliberationEach];
  if (g.type === "competence") for (const [k, v] of Object.entries(g.thresholds || {})) lines.push(S.deliberationPassLine(k, v));
  else lines.push(S.deliberationPassMark(g.pass_mark ?? 50));
  return panel(ctx, S.deliberationHeading, lines);
}

/** The key, generated from the columns this card actually shows. */
export function key(_b: Block, ctx: Ctx): Laid | null {
  const { def, R } = ctx;
  const T = def.layout.table;
  const L = def.layout.labels;
  const competence = def.calculation.grade.type === "competence";
  const pArr = R.annual && Array.isArray(T.period_annual) && T.period_annual.length ? T.period_annual : T.period;
  const used = new Set([...pArr, ...(R.annual ? T.annual : []), ...(T.leading || [])]);
  const items: Array<[string, string]> = [];
  for (const k of used) {
    if (k.startsWith("comp:")) {
      const code = k.slice(5);
      items.push([code, def.structure.components.find((c) => c.code === code)?.label || code]);
    } else if (k === "grade") items.push([competence ? S.keyCompetence : L.grade || S.keyGrade, competence ? S.keyCompetenceMeaning : S.keyGrade]);
    else if (k === "total") items.push([L.total || S.keyTotal, S.keyTotal]);
    else if (k === "class_avg") items.push([L.class_avg || S.keyClassAverage, S.keyClassAverage]);
    else if (k === "weight") items.push([L.weight || "W", S.keyWeight]);
    else if (k === "pct") items.push(["%", S.keyPercentage]);
  }
  if (R.annual && L.annual_total) items.push([L.annual_total, S.keyAnnualTotal]);
  const seen = new Set<string>();
  const uniq = items.filter(([a]) => (seen.has(a) ? false : (seen.add(a), true)));
  if (!uniq.length) return null;
  const size = px(10);
  const B = ctx.fonts.body.bold;
  const N = ctx.fonts.body.regular;
  const runs: Run[] = [{ text: `${S.key} `, font: B }];
  uniq.forEach(([a, m], i) => {
    runs.push({ text: `${a}:`, font: B }, { text: ` ${m}${i < uniq.length - 1 ? ", " : ""}`, font: N });
  });
  return { h: runsHeight(ctx, runs, ctx.width, size), draw: (y) => drawRuns(ctx, runs, ctx.x, y, ctx.width, size, ctx.theme.ink, "center") };
}

export function attendance(_b: Block, ctx: Ctx): Laid | null {
  const a = ctx.extras.attendance;
  const keys = ["present", "absent", "excused", "late", "sick", "total"] as const;
  const parts = a ? keys.filter((k) => a[k] != null).map((k) => `${S.attendance[k]}: ${a[k]}`) : [];
  if (!parts.length && ctx.mode !== "preview") return panel(ctx, S.attendanceHeading, [""]);
  return panel(ctx, S.attendanceHeading, [parts.length ? parts.join("  ·  ") : S.attendanceNone]);
}

export function attributes(_b: Block, ctx: Ctx): Laid {
  const list = ctx.extras.attributes || [];
  if (!list.length) return panel(ctx, S.attributesHeading, [ctx.mode === "preview" ? S.attributesNone : ""]);
  return boxed(
    ctx,
    (x, w) => {
      const inner = within(ctx, x, w);
      const hs = bold(ctx, 10, { spacing: px(10) * 0.03 });
      const hh = textHeight(ctx, S.attributesHeading, w, hs);
      const grid = pairGrid(inner, list.map((r) => [r.name, r.rating] as [string, string]), 10, 30, 2);
      return {
        h: hh + px(2) + grid.h,
        draw: (y) => {
          drawText(ctx, S.attributesHeading, x, y, w, hs);
          grid.draw(y + hh + px(2));
        },
      };
    },
    6,
    8,
  );
}

/** "12 January 2027" for ISO dates; other strings as they are. */
export function displayDate(v: unknown): string {
  if (v == null || v === "") return "";
  const s = String(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return s;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function nextTerm(_b: Block, ctx: Ctx): Laid | null {
  const date = displayDate(ctx.extras.next_term_begins_on);
  if (!date && ctx.mode !== "preview") return null;
  const size = px(10.5);
  const runs: Run[] = [
    { text: `${S.nextTerm}: `, font: ctx.fonts.body.bold },
    { text: date || S.empty, font: ctx.fonts.body.regular },
  ];
  return { h: runsHeight(ctx, runs, ctx.width, size), draw: (y) => drawRuns(ctx, runs, ctx.x, y, ctx.width, size, ctx.theme.ink) };
}

function fieldValue(f: CustomField, ctx: Ctx): string {
  const raw = f.level === "class" ? ctx.extras.class_fields?.[f.key] : ctx.s.st.fields?.[f.key];
  if (raw == null || raw === "") return ctx.mode === "preview" ? S.empty : "";
  if (f.type === "boolean") return raw === true || raw === "true" || raw === 1 ? S.yes : S.no;
  if (f.type === "date") return displayDate(raw);
  return String(raw);
}

/** School-defined fields (plan 11.1): label: value in two columns. */
export function customFields(b: Block, ctx: Ctx): Laid | null {
  const all = ctx.def.structure.fields || [];
  const listed = b.fields && b.fields.length ? new Set(b.fields) : null;
  const fields = all.filter((f) => (!listed || listed.has(f.key)) && (f.period !== "year" || ctx.R.annual));
  if (!fields.length) return null;
  const labels = b.field_labels || {};
  const pairs = fields.map((f) => [labels[f.key] || f.label, fieldValue(f, ctx)] as [string, string]);
  if (b.style === "list") {
    // One per line, label in bold.
    const size = px(10.5);
    const rows = pairs.map(([l, v]) => [{ text: `${l}: `, font: ctx.fonts.body.bold }, { text: v, font: ctx.fonts.body.regular }] as Run[]);
    const hs = rows.map((r) => runsHeight(ctx, r, ctx.width, size));
    const gap = px(3);
    return {
      h: hs.reduce((a, v) => a + v, 0) + gap * Math.max(0, rows.length - 1),
      draw: (y) => {
        let cy = y;
        rows.forEach((r, i) => {
          drawRuns(ctx, r, ctx.x, cy, ctx.width, size, ctx.theme.ink);
          cy += hs[i] + gap;
        });
      },
    };
  }
  return pairGrid(ctx, pairs, 10.5, 30, 4);
}
