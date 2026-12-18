import { CREST_LOGO_MAX_WIDTH, headerRuleWidth, type Block } from "../../../vendor/report-card-engine";
import { drawImage, fitImage } from "../assets";
import { PDF_STRINGS as S } from "../strings";
import { body, drawText, px, ruleLaid, stack, strokeBox, textHeight, type Ctx, type Laid, type TextStyle } from "../context";

/** The header: crest + contacts + accreditation, government, or centred; then its rule. */

/** The built-in crest (prototype SVG, viewBox 100 x 115), `size` points wide. */
function drawCrest(ctx: Ctx, x: number, y: number, size: number) {
  const pdf = ctx.pdf;
  const k = size / 100;
  pdf.save();
  pdf.translate(x, y).scale(k);
  pdf.path("M50 3 L95 15 V55 C95 85 72 104 50 112 C28 104 5 85 5 55 V15 Z").fill(ctx.theme.accent);
  pdf.path("M50 14 L84 23 V55 C84 78 67 93 50 100 C33 93 16 78 16 55 V23 Z").lineWidth(3).undash().stroke("#9FB8D9");
  pdf.path("M50 32 C58 46 63 56 50 82 C37 56 42 46 50 32 Z").fill("#F4F7FB");
  pdf.restore();
}

/** The school logo (uploaded, else the crest): its box and a drawer. */
export function logoBox(ctx: Ctx, crestPx: number, maxWidthPx = Infinity): { w: number; h: number; draw: (x: number, y: number) => void } {
  const t = ctx.theme;
  const img = ctx.images.logo;
  if (img) {
    const { w, h } = fitImage(img, px(Math.min(maxWidthPx, t.logo_max_width)), px(t.logo_height));
    return { w, h, draw: (x, y) => drawImage(ctx.pdf, img, x, y, w, h) };
  }
  const size = px(Math.round((crestPx * t.logo_height) / 64));
  return { w: size, h: size * 1.15, draw: (x, y) => drawCrest(ctx, x, y, size) };
}

const nameStyle = (ctx: Ctx, sizePx: number): TextStyle => ({ font: ctx.fonts.head.bold, size: px(sizePx), color: ctx.theme.accent, lh: 1.15 });

function contactLines(ctx: Ctx): string[] {
  const sc = ctx.school;
  const split = [sc.phone && `${S.tel}: ${sc.phone}`, sc.website && `${S.website}: ${sc.website}`, sc.email && `${S.email}: ${sc.email}`].filter(Boolean) as string[];
  if (split.length) return split;
  return [sc.address_line, sc.contact_line].filter((v): v is string => !!v && !!v.trim());
}

function crestContacts(b: Block, ctx: Ctx): Laid {
  const t = ctx.theme;
  const gap = px(12);
  const colW = (ctx.width - gap * 2) / 3;
  const logo = logoBox(ctx, 64, CREST_LOGO_MAX_WIDTH);
  const name = ctx.school.name || "";
  const nameW = Math.max(px(60), Math.min(colW + colW / 2 - logo.w - gap, px(230)));
  const ns = nameStyle(ctx, 19);
  const tag = b.show_tagline && ctx.school.tagline ? ctx.school.tagline.toUpperCase() : "";
  const ts = body(ctx, 10, { spacing: px(10) * 0.06 });
  const nameH = textHeight(ctx, name, nameW, ns) + (tag ? px(4) + textHeight(ctx, tag, nameW, ts) : 0);
  const leftH = Math.max(logo.h, nameH);

  const lines = contactLines(ctx);
  const cs = body(ctx, 11.5, { lh: 1.6, align: "center" });
  const centerH = lines.reduce((a, l) => a + textHeight(ctx, l, colW, cs), 0);

  let right: { w: number; h: number; draw: (x: number, y: number) => void } | null = null;
  if (b.accreditation) {
    const img = ctx.images.accreditation;
    if (img) {
      const { w, h } = fitImage(img, Math.min(px(240), colW), px(66));
      right = { w, h, draw: (x, y) => drawImage(ctx.pdf, img, x, y, w, h) };
    } else if (ctx.mode === "preview") {
      const w = Math.min(px(220), colW);
      const h = px(58);
      right = {
        w,
        h,
        draw: (x, y) => {
          strokeBox(ctx.pdf, x, y, w, h, px(1.5), "dashed", "#9AA9BC", px(6));
          drawText(ctx, S.accreditationPlaceholder, x, y + h / 2 - px(7), w, body(ctx, 11, { color: "#6B7A90", align: "center" }));
        },
      };
    }
  }
  const h = Math.max(leftH, centerH, right ? right.h : 0);
  return {
    h,
    draw: (y) => {
      const x0 = ctx.x;
      logo.draw(x0, y + (h - logo.h) / 2);
      const nx = x0 + logo.w + gap;
      let ny = y + (h - nameH) / 2;
      drawText(ctx, name, nx, ny, nameW, ns);
      ny += textHeight(ctx, name, nameW, ns);
      if (tag) drawText(ctx, tag, nx, ny + px(4), nameW, { ...ts, color: t.ink });
      let cy = y + (h - centerH) / 2;
      const cx = x0 + colW + gap;
      for (const l of lines) {
        drawText(ctx, l, cx, cy, colW, cs);
        cy += textHeight(ctx, l, colW, cs);
      }
      if (right) right.draw(x0 + ctx.width - right.w, y + (h - right.h) / 2);
    },
  };
}

function government(ctx: Ctx): Laid {
  const sc = ctx.school;
  const logo = logoBox(ctx, 58);
  const textW = ctx.width - logo.w - px(12);
  const st = body(ctx, 10.5, { lh: 1.55 });
  const lines: Array<{ text: string; bold?: boolean }> = [
    { text: sc.country_line || "" },
    { text: sc.ministry_line || "" },
    { text: sc.district ? `${S.district}: ${sc.district}` : "" },
    { text: (sc.name || "").toUpperCase(), bold: true },
    { text: sc.email ? `${S.emailUpper}: ${sc.email}` : "" },
    { text: sc.phone ? `${S.telUpper}: ${sc.phone}` : "" },
  ].filter((l) => l.text);
  const styleOf = (l: { bold?: boolean }) => (l.bold ? { ...st, font: ctx.fonts.body.bold } : st);
  const textH = lines.reduce((a, l) => a + textHeight(ctx, l.text, textW, styleOf(l)), 0);
  const h = Math.max(textH, logo.h) + px(8);
  return {
    h,
    draw: (y) => {
      let cy = y;
      for (const l of lines) {
        drawText(ctx, l.text, ctx.x, cy, textW, styleOf(l));
        cy += textHeight(ctx, l.text, textW, styleOf(l));
      }
      logo.draw(ctx.x + ctx.width - logo.w, y);
    },
  };
}

function centered(b: Block, ctx: Ctx): Laid {
  const sc = ctx.school;
  const logo = logoBox(ctx, 56);
  const W = ctx.width;
  const ns = { ...nameStyle(ctx, 20), align: "center" as const, lh: 1.3 };
  const tag = b.show_tagline ? sc.tagline || "" : "";
  const ts = body(ctx, 10, { align: "center" });
  const contacts = [sc.phone, sc.email, sc.website].filter(Boolean).join(" · ") || [sc.address_line, sc.contact_line].filter(Boolean).join(" · ");
  const cs = body(ctx, 10, { align: "center", color: "#374151" });
  const gap = px(2);
  const parts: Array<{ h: number; draw: (y: number) => void }> = [
    { h: logo.h, draw: (y) => logo.draw(ctx.x + (W - logo.w) / 2, y) },
    { h: textHeight(ctx, sc.name || "", W, ns), draw: (y) => drawText(ctx, sc.name || "", ctx.x, y, W, ns) },
  ];
  if (tag) parts.push({ h: textHeight(ctx, tag, W, ts), draw: (y) => drawText(ctx, tag, ctx.x, y, W, ts) });
  if (contacts) parts.push({ h: textHeight(ctx, contacts, W, cs), draw: (y) => drawText(ctx, contacts, ctx.x, y, W, cs) });
  const inner = stack(parts, gap);
  return { h: inner.h + px(8), draw: (y) => inner.draw(y) };
}

export function header(b: Block, ctx: Ctx): Laid {
  const t = ctx.theme;
  const inner = b.variant === "government" ? government(ctx) : b.variant === "centered" ? centered(b, ctx) : crestContacts(b, ctx);
  return stack([inner, ruleLaid(ctx, headerRuleWidth(b, t), t.header_rule_style, t.header_rule_color)]);
}
