import { QR_SIZES, type Block } from "../../../vendor/report-card-engine";
import { drawQr } from "../qr";
import { PDF_STRINGS as S } from "../strings";
import { NO_PAGE_BREAK, body, bold, drawRuns, drawText, px, runsHeight, runsWidth, strokeBox, textHeight, textWidth, type Ctx, type Laid, type Run, type TextStyle } from "../context";

/**
 * QR verification (required on every card). Issued cards print a real QR of
 * their verification URL with their code; a saved card that is not approved
 * yet prints its QR as a preview (no code). Only a card with no record at
 * all leaves the slot empty.
 */
export function verification(b: Block, ctx: Ctx): Laid {
  const v = ctx.verification;
  const qr = px(QR_SIZES[b.size || "md"] || QR_SIZES.md);
  const align = b.align === "center" || b.align === "right" ? b.align : "left";
  const gap = px(12);
  const heading = String(b.text || S.verifyHeading).slice(0, 60);
  const hs: TextStyle = bold(ctx, 10.5, { align: align === "right" ? "right" : "left" });
  const size = px(9.5);
  const lines: Array<{ runs?: Run[]; text?: string; style?: TextStyle }> = [];
  if (v && !v.code) {
    // Not approved yet: the QR is real, and scanning it says the card is still a preview.
    lines.push({ text: S.verifyPreview, style: body(ctx, 9.5, { align: align === "right" ? "right" : "left" }) });
  } else if (v) {
    lines.push({
      runs: [
        { text: S.verifyScan, font: ctx.fonts.body.regular },
        { text: v.code, font: ctx.fonts.body.bold },
        { text: S.verifyVersion(v.version), font: ctx.fonts.body.regular },
      ],
    });
    if (b.show_link !== false) lines.push({ text: v.url.replace(/^https?:\/\//, ""), style: { font: ctx.fonts.mono, size: px(8.5), color: "#374151", align: align === "right" ? "right" : "left" } });
  } else {
    lines.push({ text: S.verifyPending, style: body(ctx, 9.5, { align: align === "right" ? "right" : "left" }) });
  }
  const maxText = ctx.width - qr - gap;
  // Natural width of the text column (centre alignment keeps the group compact).
  const natural = Math.min(
    maxText,
    Math.max(
      textWidth(ctx, heading, hs),
      ...lines.map((l) => (l.runs ? runsWidth(ctx, l.runs, size) : textWidth(ctx, l.text || "", l.style!))),
    ) + 1,
  );
  const textW = align === "center" ? natural : maxText;
  const lineH = (l: (typeof lines)[number]) => (l.runs ? runsHeight(ctx, l.runs, textW, size) : textHeight(ctx, l.text || "", textW, l.style!));
  const textH = textHeight(ctx, heading, textW, hs) + lines.reduce((a, l) => a + px(2) + lineH(l), 0);
  const h = Math.max(qr, textH);
  return {
    h,
    draw: (y) => {
      const groupW = qr + gap + textW;
      const gx = align === "center" ? ctx.x + (ctx.width - groupW) / 2 : ctx.x;
      const qx = align === "right" ? ctx.x + ctx.width - qr : gx;
      const tx = align === "right" ? ctx.x : gx + qr + gap;
      const qy = y + (h - qr) / 2;
      if (v) {
        drawQr(ctx.pdf, v.url, qx, qy, qr);
        ctx.pdf.link(qx, qy, qr, qr, v.url);
      }
      else strokeBox(ctx.pdf, qx, qy, qr, qr, 1, "dashed", "#9AA9BC", 2);
      let ty = y + (h - textH) / 2;
      drawText(ctx, heading, tx, ty, textW, hs);
      ty += textHeight(ctx, heading, textW, hs);
      for (const l of lines) {
        ty += px(2);
        if (l.runs) drawRuns(ctx, l.runs, tx, ty, textW, size, ctx.theme.ink, align === "right" ? "right" : "left");
        else drawText(ctx, l.text || "", tx, ty, textW, l.style!);
        ty += lineH(l);
      }
    },
  };
}

/** The faint diagonal watermark across the page (theme text colour = accent, theme opacity). */
export function drawWatermark(pdf: PDFKit.PDFDocument, text: string | null, opts: { font: string; color: string; opacity: number; standardFont: boolean }): void {
  if (!text) return;
  const W = pdf.page.width;
  const H = pdf.page.height;
  const t = opts.standardFont ? text.replace(/[^\x20-\x7E -ÿ]/g, "?") : text;
  let size = px(120);
  pdf.font(opts.font).fontSize(size);
  const spacing = () => size * 0.1;
  // Longest line through the centre at -24 degrees that stays on the page.
  const a = (24 * Math.PI) / 180;
  const diag = Math.min(W / Math.cos(a), H / Math.sin(a)) * 0.85;
  while (size > 24 && pdf.fontSize(size).widthOfString(t, { characterSpacing: spacing() }) > diag) size -= 4;
  pdf.save();
  pdf.rotate(-24, { origin: [W / 2, H / 2] });
  pdf.fontSize(size).fillColor(opts.color).fillOpacity(Math.max(0, Math.min(1, opts.opacity)));
  pdf.text(t, -W, H / 2 - size * 0.45, { width: W * 3, align: "center", lineBreak: false, characterSpacing: spacing(), height: NO_PAGE_BREAK });
  pdf.restore();
  pdf.fillOpacity(1);
}
