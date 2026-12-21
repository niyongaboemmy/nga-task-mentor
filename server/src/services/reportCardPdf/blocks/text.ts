import { FIELD_LABELS, ROLE_LABELS, inFramedHeader, type Block } from "../../../vendor/report-card-engine";
import { PDF_STRINGS as S } from "../strings";
import {
  applyCase,
  body,
  bold,
  boxLine,
  cardPeriod,
  drawRuns,
  drawText,
  note,
  preferredName,
  px,
  ruleLaid,
  runsHeight,
  stack,
  strokeBox,
  textHeight,
  type Ctx,
  type Laid,
  type Run,
  type TextStyle,
} from "../context";

/** Text blocks: title, identity, qualification, comments, footer. */

/** The title's text for this card (termly or annual), in the theme's case. */
export const titleText = (b: Block, ctx: Ctx): string => applyCase(String((ctx.R.annual ? b.annual : b.termly) || ""), ctx.theme.title_case);

export function title(b: Block, ctx: Ctx): Laid | null {
  if (inFramedHeader(ctx.def.layout.blocks, b)) return null;
  const t = ctx.theme;
  const modern = ctx.def.layout.page.style === "modern";
  const text = applyCase(String((ctx.R.annual ? b.annual : b.termly) || ""), t.title_case);
  const st: TextStyle = {
    font: ctx.fonts.head.bold,
    size: px(t.title_size),
    align: t.title_align,
    spacing: px(t.title_size) * 0.04,
    color: modern ? t.accent : t.ink,
  };
  const th = textHeight(ctx, text, ctx.width, st);
  const label: Laid = { h: th + px(8), draw: (y) => drawText(ctx, text, ctx.x, y, ctx.width, st) };
  return stack([label, ruleLaid(ctx, t.title_rule_w, t.title_rule_style, t.title_rule_color)]);
}

/** Label: value pairs in a two-column grid (identity, qualification, school fields). */
export function pairGrid(ctx: Ctx, pairs: Array<[string, string]>, sizePx: number, colGapPx: number, rowGapPx: number, inset = 0): Laid {
  const colGap = px(colGapPx);
  const rowGap = px(rowGapPx);
  const colW = (ctx.width - inset * 2 - colGap) / 2;
  const size = px(sizePx);
  const runsOf = ([label, value]: [string, string]): Run[] => [
    { text: `${label}: `, font: ctx.fonts.body.bold },
    { text: value, font: ctx.fonts.body.bold },
  ];
  const rows: Array<{ h: number; cells: Run[][] }> = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const cells = pairs.slice(i, i + 2).map(runsOf);
    rows.push({ h: Math.max(...cells.map((c) => runsHeight(ctx, c, colW, size))), cells });
  }
  const h = rows.reduce((a, r) => a + r.h, 0) + rowGap * Math.max(0, rows.length - 1);
  return {
    h,
    draw: (y) => {
      let cy = y;
      for (const r of rows) {
        r.cells.forEach((c, i) => drawRuns(ctx, c, ctx.x + inset + i * (colW + colGap), cy, colW, size, ctx.theme.ink));
        cy += r.h + rowGap;
      }
    },
  };
}

/** The learner details a card shows: [label, value] for each chosen field. */
export function identityPairs(b: Block, ctx: Ctx): Array<[string, string]> {
  const { s, data, R } = ctx;
  const val: Record<string, string> = {
    name: s.st.name || "",
    class: data.class_name || "",
    registration: s.st.registration || "",
    year: data.year || "",
    term: R.annual ? S.annual : S.term(R.periods[0]),
    program: data.program || "",
  };
  const labels: Record<string, string> = { ...FIELD_LABELS, ...(b.field_labels || {}) };
  return (b.fields || []).map((f) => [labels[f] || f, val[f] ?? ""] as [string, string]);
}

export function identity(b: Block, ctx: Ctx): Laid | null {
  if (inFramedHeader(ctx.def.layout.blocks, b)) return null;
  return pairGrid(ctx, identityPairs(b, ctx), 10.5, 30, 4);
}

/** Qualification title, trade, RQF level and sector as [label, value]. */
export function qualificationPairs(ctx: Ctx): Array<[string, string]> {
  const q = ctx.data.qualification ?? {};
  return [
    [S.qualificationTitle, q.title || ""],
    [S.trade, q.trade || ""],
    [S.rqfLevel, q.rqf || ""],
    [S.sector, q.sector || ""],
  ];
}

/** A bordered box around inner content (padding in px). */
export function boxed(ctx: Ctx, inner: (x: number, w: number) => Laid, padYPx: number, padXPx: number, k = 1): Laid {
  const { lw, style, radius } = boxLine(ctx, k);
  const padY = px(padYPx) + lw;
  const padX = px(padXPx) + lw;
  const laid = inner(ctx.x + padX, ctx.width - padX * 2);
  const h = laid.h + padY * 2;
  return {
    h,
    draw: (y) => {
      strokeBox(ctx.pdf, ctx.x, y, ctx.width, h, lw, style, ctx.theme.rule, radius);
      laid.draw(y + padY);
    },
  };
}

/** Same context with a narrower content box. */
export const within = (ctx: Ctx, x: number, width: number): Ctx => ({ ...ctx, x, width });

export function qualification(b: Block, ctx: Ctx): Laid | null {
  if (inFramedHeader(ctx.def.layout.blocks, b)) return null;
  // PDFs are real cards: no editor hint, the box prints with empty values when nothing is known.
  return boxed(ctx, (x, w) => pairGrid(within(ctx, x, w), qualificationPairs(ctx), 10, 30, 3), 6, 8);
}

/** A panel: bordered, heading in bold, then lines (deliberation, attendance, attributes). */
export function panel(ctx: Ctx, heading: string, lines: string[]): Laid {
  return boxed(
    ctx,
    (x, w) => {
      const parts: Laid[] = [];
      const hs = bold(ctx, 10, { spacing: px(10) * 0.03 });
      parts.push({ h: textHeight(ctx, heading, w, hs), draw: (y) => drawText(ctx, heading, x, y, w, hs) });
      const ls = body(ctx, 10);
      for (const l of lines) parts.push({ h: textHeight(ctx, l, w, ls), draw: (y) => drawText(ctx, l, x, y, w, ls) });
      return stack(parts, px(2));
    },
    6,
    8,
  );
}

export function comments(b: Block, ctx: Ctx): Laid | null {
  const who = (b.who || []).filter((w) => !!ROLE_LABELS[w]);
  if (!who.length) return null;
  const k = cardPeriod(ctx);
  const pct = ctx.s.summary[k]?.pct ?? 0;
  const textFor = (w: string): string => {
    const own = ctx.extras.comments?.[w as "class_teacher" | "head_teacher"];
    if (own && own.trim()) return own.trim();
    if (ctx.mode !== "preview") return "";
    return w === "class_teacher" ? S.sampleClassTeacher(preferredName(ctx), pct, ctx.R.annual) : S.sampleHeadTeacher;
  };
  const gap = px(10);
  const colW = (ctx.width - gap) / 2;
  const { lw, style, radius } = boxLine(ctx);
  const pad = { y: px(6) + lw, x: px(8) + lw };
  const hs = bold(ctx, 10);
  const ts = body(ctx, 10);
  const boxes = who.map((w) => {
    const heading = S.commentOf(ROLE_LABELS[w]);
    const text = textFor(w);
    const iw = colW - pad.x * 2;
    const hh = textHeight(ctx, heading, iw, hs);
    const tt = text ? textHeight(ctx, text, iw, ts) : 0;
    return { heading, text, hh, h: Math.max(px(52), pad.y * 2 + hh + (tt ? px(3) + tt : 0)) };
  });
  const rows: Array<typeof boxes> = [];
  for (let i = 0; i < boxes.length; i += 2) rows.push(boxes.slice(i, i + 2));
  const rowH = rows.map((r) => Math.max(...r.map((x) => x.h)));
  const h = rowH.reduce((a, v) => a + v, 0) + gap * Math.max(0, rows.length - 1);
  return {
    h,
    draw: (y) => {
      let cy = y;
      rows.forEach((r, ri) => {
        r.forEach((bx, i) => {
          const x = ctx.x + i * (colW + gap);
          strokeBox(ctx.pdf, x, cy, colW, rowH[ri], lw, style, ctx.theme.rule, radius);
          drawText(ctx, bx.heading, x + pad.x, cy + pad.y, colW - pad.x * 2, hs);
          if (bx.text) drawText(ctx, bx.text, x + pad.x, cy + pad.y + bx.hh + px(3), colW - pad.x * 2, ts);
        });
        cy += rowH[ri] + gap;
      });
    },
  };
}

export function footer(_b: Block, ctx: Ctx): Laid | null {
  const sc = ctx.school;
  const parts = [sc.website, sc.email, sc.phone].filter(Boolean);
  const text = parts.length ? `${S.schoolContacts}: ${parts.join(" / ")}` : sc.contact_line ? `${S.schoolContacts}: ${sc.contact_line}` : "";
  if (!text) return null;
  const st = body(ctx, 9, { align: "center" });
  return { h: textHeight(ctx, text, ctx.width, st), draw: (y) => drawText(ctx, text, ctx.x, y, ctx.width, st) };
}
