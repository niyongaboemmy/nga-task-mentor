import { ROLE_LABELS, type Block } from "../../../vendor/report-card-engine";
import { drawImage, fitImage } from "../assets";
import { PDF_STRINGS as S } from "../strings";
import { body, bold, boxLine, drawText, px, setDash, textHeight, textWidth, type Ctx, type Laid } from "../context";

/** Signatures (with signature images and the school stamp) and the grading scale. */

const HEAD_ROLES = new Set(["principal", "head_teacher", "headmaster"]);

interface SigCell {
  w: number;
  h: number;
  draw: (x: number, y: number) => void;
}

function signatureCell(ctx: Ctx, role: string, maxW: number): SigCell {
  const name = role === "class_teacher" ? ctx.data.class_teacher || "" : HEAD_ROLES.has(role) ? ctx.school.head_name || "" : "";
  const titleText = S.signatureOf(ROLE_LABELS[role] || role);
  const ts = bold(ctx, 10);
  const ns = body(ctx, 10);
  const img = ctx.images.signatures[role] || null;
  const stamp = HEAD_ROLES.has(role) ? ctx.images.stamp : null;
  const natural = Math.max(px(150), textWidth(ctx, titleText, ts), name ? textWidth(ctx, name, ns) : 0);
  const w = Math.min(maxW, natural);
  const gap = px(3);
  const th = textHeight(ctx, titleText, w, ts);
  const nh = name ? textHeight(ctx, name, w, ns) : ns.size * 1.3;
  const mark = img ? fitImage(img, px(160), px(34)) : null;
  const mh = mark ? px(34) : ns.size * 1.3;
  const h = th + gap + nh + gap + mh;
  return {
    w,
    h,
    draw: (x, y) => {
      drawText(ctx, titleText, x, y, w, ts);
      if (name) drawText(ctx, name, x, y + th + gap, w, ns);
      const my = y + th + gap + nh + gap;
      if (img && mark) drawImage(ctx.pdf, img, x, my + (px(34) - mark.h) / 2, mark.w, mark.h);
      else drawText(ctx, S.signatureLine, x, my, w, { ...ns, wrap: false });
      if (stamp) {
        // Prototype: 74 px square, 12 px past the right edge, 10 px above, 85% opacity.
        const s = fitImage(stamp, px(74), px(74));
        ctx.pdf.save();
        ctx.pdf.opacity(0.85);
        drawImage(ctx.pdf, stamp, x + w + px(12) - s.w, y - px(10), s.w, s.h);
        ctx.pdf.restore();
      }
    },
  };
}

/** Signature cells in a row, spread across `width` (justify-content: space-between). */
function signatureRow(ctx: Ctx, roles: string[], x: number, width: number, gapPx: number, spread: boolean): Laid & { w: number } {
  if (!roles.length) return { h: 0, w: 0, draw: () => undefined };
  const gap = px(gapPx);
  const maxW = (width - gap * (roles.length - 1)) / roles.length;
  const cells = roles.map((r) => signatureCell(ctx, r, Math.max(px(60), maxW)));
  const used = cells.reduce((a, c) => a + c.w, 0);
  const between = spread && cells.length > 1 ? (width - used) / (cells.length - 1) : gap;
  const h = Math.max(...cells.map((c) => c.h));
  return {
    h,
    w: used + between * (cells.length - 1),
    draw: (y) => {
      let cx = x;
      for (const c of cells) {
        c.draw(cx, y);
        cx += c.w + between;
      }
    },
  };
}

export function signatures(b: Block, ctx: Ctx): Laid | null {
  const roles = b.signatures || [];
  if (!roles.length) return null;
  const row = signatureRow(ctx, roles, ctx.x, ctx.width, 30, true);
  return { h: row.h + px(6), draw: (y) => row.draw(y + px(6)) };
}

interface GsCell {
  text: string;
  head?: boolean;
  span?: number;
  rowspan?: number;
}

/** The grading scale table, with signatures to its right when the block asks. */
export function gradingScale(b: Block, ctx: Ctx): Laid {
  const g = ctx.def.calculation.grade;
  const roles = b.signatures || [];
  const sigGap = px(14);
  const sigNatural = roles.length ? signatureRow(ctx, roles, 0, ctx.width / 2, 18, false) : null;
  const sigW = sigNatural ? Math.min(sigNatural.w, ctx.width / 2) : 0;
  const tableW = ctx.width - (sigW ? sigW + sigGap : 0);
  const size = px(10);
  const padX = px(6);
  const padY = px(3);
  const cellH = size * 1.3 + padY * 2;
  const { lw, style } = boxLine(ctx);
  const B = ctx.fonts.body.bold;
  const N = ctx.fonts.body.regular;

  // Rows of cells; widths: first column natural, the rest share what is left.
  let rows: GsCell[][];
  let cols: number;
  if (g.type === "competence") {
    const pass = Object.entries(g.thresholds || {})
      .map(([k, v]) => `${k} ${v}%`)
      .join(" · ");
    rows = [
      [{ text: S.result, head: true }, { text: S.competent, head: true }, { text: S.notYetCompetent, head: true }],
      [{ text: S.passLine, head: true }, { text: pass, span: 2 }],
    ];
    cols = 3;
  } else {
    const bands = [...g.bands].sort((a, z) => z.min - a.min);
    const ranges = bands.map((bd, i) => `${bd.min}-${i === 0 ? 100 : bands[i - 1].min - 1}`);
    rows = [[{ text: S.gradingScale, head: true, rowspan: 2 }, ...bands.map((bd) => ({ text: bd.letter }))], ranges.map((r) => ({ text: r }))];
    cols = 1 + bands.length;
  }
  const firstW = Math.min(tableW * 0.4, textWidth(ctx, rows[0][0].text, { font: B, size }) + padX * 2 + lw);
  const restW = cols > 1 ? (tableW - firstW) / (cols - 1) : 0;
  const colX = (i: number) => (i === 0 ? 0 : firstW + (i - 1) * restW);
  const colW = (i: number, span = 1) => (i === 0 ? firstW + (span - 1) * restW : restW * span);
  const tableH = cellH * rows.length;
  const h = Math.max(tableH, sigNatural ? sigNatural.h : 0);

  return {
    h,
    draw: (y) => {
      const pdf = ctx.pdf;
      const x0 = ctx.x;
      // Cells (a rowspan cell occupies column 0 of both rows, so row 2 starts at column 1).
      const occupied = new Set<string>();
      rows.forEach((row, ri) => {
        let ci = 0;
        for (const cell of row) {
          while (occupied.has(`${ri}:${ci}`)) ci++;
          const span = cell.span || 1;
          const rs = cell.rowspan || 1;
          for (let r = 0; r < rs; r++) for (let c = 0; c < span; c++) occupied.add(`${ri + r}:${ci + c}`);
          const cx = x0 + colX(ci);
          const cw = colW(ci, span);
          const cy = y + ri * cellH;
          const ch = cellH * rs;
          pdf.save().lineWidth(lw);
          setDash(pdf, style, lw);
          if (lw > 0) pdf.rect(cx, cy, cw, ch).stroke(ctx.theme.rule);
          pdf.restore();
          drawText(ctx, cell.text, cx + padX, cy + (ch - size * 1.3) / 2, cw - padX * 2, { font: cell.head ? B : N, size, align: "center", wrap: false });
          ci += span;
        }
      });
      if (sigNatural && roles.length) {
        const row = signatureRow(ctx, roles, x0 + tableW + sigGap, sigW, 18, false);
        row.draw(y);
      }
    },
  };
}
