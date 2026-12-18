// DO NOT EDIT - synced from shared/report-card-engine/src/theme.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:4567b6ab9dff3502b07b4e5751e6c51e4f9efa2ee3bd1c45e72f26eb9a721342
/**
 * Brand kit: defaults, then the school brand, then this card's overrides.
 * resolveTheme never throws: an invalid value falls back to its default, and
 * validateTheme() reports it (plan V15) so the editor can show "Reset field".
 */

import type { BoxLineStyle, FontKey, PageConfig, RuleStyle, TemplateDefinition, Theme, ValidationIssue } from "./types";

export const FONTS: Record<FontKey, string> = {
  times: '"Times New Roman", Tinos, Georgia, serif',
  georgia: 'Georgia, "Times New Roman", serif',
  source_serif: '"Source Serif 4", Georgia, serif',
  inter: 'Inter, "Segoe UI", system-ui, sans-serif',
  nunito: '"Nunito Sans", "Segoe UI", system-ui, sans-serif',
  grotesk: '"Space Grotesk", "Segoe UI", system-ui, sans-serif',
};

export const FONT_LABELS: Record<FontKey, string> = {
  times: "Times (classic)",
  georgia: "Georgia",
  source_serif: "Source Serif",
  inter: "Inter",
  nunito: "Nunito Sans",
  grotesk: "Space Grotesk",
};

export const DEFAULT_THEME: Theme = {
  accent: "#16324F",
  ink: "#111827",
  rule: "#1F2937",
  head_band: "",
  group_band: "",
  stripe: "",
  body_font: "",
  heading_font: "",
  base_size: 11,
  title_size: 14,
  title_align: "center",
  title_case: "none",
  borders: "full",
  striped: false,
  margin: 30,
  watermark: "SAMPLE",
  watermark_opacity: 5,
  logo: null,
  logo_height: 64,
  logo_max_width: 200,
  accreditation_logo: null,
  signatures: {},
  stamp: null,
  title_rule_w: 3,
  title_rule_style: "solid",
  title_rule_color: "",
  header_rule_w: -1,
  header_rule_style: "solid",
  header_rule_color: "",
  table_w: 1,
  table_style: "solid",
  box_w: 1,
  box_style: "solid",
  box_radius: 0,
  block_gap: 12,
};

export const LINE_STYLES: RuleStyle[] = ["solid", "double", "dashed", "dotted"];
export const BOX_LINE_STYLES: BoxLineStyle[] = ["solid", "dashed", "dotted"];
export const HEX = /^#[0-9a-fA-F]{6}$/;
/** An uploaded asset reference (production) or an inline image (prototype / local preview). */
export const IMG = /^(asset:[0-9]{1,12}|data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+)$/;

/** Numeric ranges of the theme (V15): [min, max, default]. */
export const THEME_RANGES: Record<string, [number, number, number]> = {
  base_size: [8, 13, 11],
  title_size: [10, 26, 14],
  margin: [10, 50, 30],
  logo_height: [24, 220, 64],
  logo_max_width: [75, 480, 200],
  watermark_opacity: [0, 20, 5],
  title_rule_w: [0, 8, 3],
  header_rule_w: [0, 8, -1],
  table_w: [0, 3, 1],
  box_w: [0, 4, 1],
  box_radius: [0, 16, 0],
  block_gap: [4, 28, 12],
};

const ENUMS: Record<string, readonly string[]> = {
  title_align: ["left", "center", "right"],
  title_case: ["none", "uppercase", "capitalize"],
  borders: ["full", "h", "none"],
  title_rule_style: LINE_STYLES,
  header_rule_style: LINE_STYLES,
  table_style: BOX_LINE_STYLES,
  box_style: BOX_LINE_STYLES,
};

const num = (v: unknown, lo: number, hi: number, d: number) => (v !== "" && v != null && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
const has = (o: object | null | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k);

export interface SchoolBrandInput {
  brand?: Partial<Theme> | null;
}

export interface ResolveThemeOptions {
  /** Turn an image reference into a URL the renderer can load (e.g. a signed asset URL). */
  resolveAsset?: (ref: string) => string | null;
}

/** Effective look of a card. Invalid values fall back to their defaults. */
export function resolveTheme(def: Pick<TemplateDefinition, "layout">, school?: SchoolBrandInput | null, opts: ResolveThemeOptions = {}): Theme {
  const brand: Partial<Theme> = (school && school.brand) || {};
  const own: Partial<Theme> = (def.layout && def.layout.theme) || {};
  const t = Object.assign({}, DEFAULT_THEME, brand, own) as Theme & Record<string, unknown>;
  t.signatures = Object.assign({}, brand.signatures || {}, own.signatures || {});
  const page: Partial<PageConfig> = (def.layout && def.layout.page) || {};
  if (!has(brand, "accent") && !has(own, "accent") && HEX.test(page.accent || "")) t.accent = page.accent as string;
  for (const k of ["accent", "ink", "rule"] as const) if (!HEX.test(t[k] || "")) t[k] = DEFAULT_THEME[k];
  for (const k of ["head_band", "group_band", "stripe"] as const) if (!HEX.test(t[k] || "")) t[k] = "";
  if (!(t.body_font && FONTS[t.body_font as FontKey])) t.body_font = page.font === "serif" ? "times" : "inter";
  if (!(t.heading_font && FONTS[t.heading_font as FontKey])) t.heading_font = "";
  const compact = page.style === "compact" && !has(brand, "base_size") && !has(own, "base_size");
  t.base_size = compact ? 10 : num(t.base_size, 8, 13, 11);
  t.title_size = num(t.title_size, 10, 26, 14);
  t.margin = num(t.margin, 10, 50, 30);
  t.logo_height = num(t.logo_height, 24, 220, 64);
  t.logo_max_width = num(t.logo_max_width, 75, 480, 200);
  t.watermark_opacity = num(t.watermark_opacity, 0, 20, 5);
  t.watermark = String(t.watermark || "").slice(0, 24);
  for (const k of ["title_align", "title_case", "borders"] as const) if (ENUMS[k].indexOf(t[k] as string) < 0) (t as Record<string, unknown>)[k] = DEFAULT_THEME[k];
  // Only a real boolean counts ("false" or "no" from a stored brand would be truthy).
  t.striped = typeof t.striped === "boolean" ? t.striped : DEFAULT_THEME.striped;
  t.title_rule_w = num(t.title_rule_w, 0, 8, 3);
  t.header_rule_w = Number(t.header_rule_w) === -1 ? -1 : num(t.header_rule_w, 0, 8, -1);
  t.table_w = num(t.table_w, 0, 3, 1);
  t.box_w = num(t.box_w, 0, 4, 1);
  t.box_radius = num(t.box_radius, 0, 16, 0);
  t.block_gap = num(t.block_gap, 4, 28, 12);
  for (const k of ["title_rule_style", "header_rule_style"] as const) if (LINE_STYLES.indexOf(t[k]) < 0) t[k] = "solid";
  for (const k of ["table_style", "box_style"] as const) if (BOX_LINE_STYLES.indexOf(t[k]) < 0) t[k] = "solid";
  for (const k of ["title_rule_color", "header_rule_color"] as const) if (!HEX.test(t[k] || "")) t[k] = "";
  const img = (v: unknown): string | null => {
    if (typeof v !== "string" || !IMG.test(v)) return null;
    return opts.resolveAsset ? opts.resolveAsset(v) : v;
  };
  t.logo = img(t.logo);
  t.accreditation_logo = img(t.accreditation_logo);
  t.stamp = img(t.stamp);
  const sigs: Record<string, string> = {};
  for (const role of Object.keys(t.signatures)) {
    const u = img(t.signatures[role]);
    if (u) sigs[role] = u;
  }
  t.signatures = sigs;
  return t;
}

/**
 * Both limits of the logo for one size: the box keeps the default 200 x 64
 * shape, so a wide logo grows with the slider as much as a tall one does.
 */
export function logoSizePatch(height: number): Pick<Theme, "logo_height" | "logo_max_width"> {
  const [lo, hi] = THEME_RANGES.logo_height;
  const [wLo, wHi] = THEME_RANGES.logo_max_width;
  const h = Math.min(hi, Math.max(lo, Math.round(height)));
  return { logo_height: h, logo_max_width: Math.min(wHi, Math.max(wLo, Math.round((h * DEFAULT_THEME.logo_max_width) / DEFAULT_THEME.logo_height))) };
}

/** The widest logo the crest layout has room for (the school's name and contacts sit beside it). */
export const CREST_LOGO_MAX_WIDTH = 230;

/** Width of the line under the header: automatic (-1) = none under the crest layout, 2 otherwise. */
export function headerRuleWidth(block: { variant?: string } | null | undefined, t: Pick<Theme, "header_rule_w">): number {
  return t.header_rule_w === -1 ? (block && block.variant === "crest_contacts_accreditation" ? 0 : 2) : t.header_rule_w;
}

/** Theme values that would be replaced by resolveTheme (V15), as issues at `basePath`. */
export function validateTheme(theme: Partial<Theme> | null | undefined, basePath: string): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  if (theme == null) return out;
  if (typeof theme !== "object" || Array.isArray(theme)) {
    return [{ path: basePath, code: "V15_THEME", message: "The look settings are not valid.", severity: "blocker" }];
  }
  const bad = (k: string, message: string) =>
    out.push({ path: `${basePath}.${k}`, code: "V15_THEME", message, severity: "blocker", fix: { id: "reset_theme_field", label: "Reset field", params: { key: k } } });
  const t = theme as Record<string, unknown>;
  for (const k of ["accent", "ink", "rule"]) if (has(t, k) && !HEX.test(String(t[k] ?? ""))) bad(k, `Colour "${k}" must look like #1F4FA8.`);
  for (const k of ["head_band", "group_band", "stripe", "title_rule_color", "header_rule_color"])
    if (has(t, k) && t[k] !== "" && !HEX.test(String(t[k] ?? ""))) bad(k, `Colour "${k}" must look like #1F4FA8 or be empty.`);
  for (const k of ["body_font", "heading_font"]) if (has(t, k) && t[k] !== "" && !FONTS[t[k] as FontKey]) bad(k, "Pick a font from the list.");
  for (const k of Object.keys(THEME_RANGES)) {
    if (!has(t, k)) continue;
    const [lo, hi] = THEME_RANGES[k];
    const v = Number(t[k]);
    if (k === "header_rule_w" && v === -1) continue;
    if (!Number.isFinite(v) || v < lo || v > hi) bad(k, `"${k}" must be between ${lo} and ${hi}.`);
  }
  for (const k of Object.keys(ENUMS)) if (has(t, k) && ENUMS[k].indexOf(String(t[k])) < 0) bad(k, `"${k}" must be one of ${ENUMS[k].join(", ")}.`);
  if (has(t, "striped") && typeof t.striped !== "boolean") bad("striped", "Stripes are on or off.");
  if (has(t, "watermark") && (typeof t.watermark !== "string" || t.watermark.length > 24)) bad("watermark", "The watermark is at most 24 characters.");
  for (const k of ["logo", "accreditation_logo", "stamp"]) if (has(t, k) && t[k] != null && !IMG.test(String(t[k]))) bad(k, "Upload the image again.");
  if (has(t, "signatures")) {
    const s = t.signatures;
    if (s == null || typeof s !== "object" || Array.isArray(s)) bad("signatures", "Signatures are not valid.");
    else for (const [role, v] of Object.entries(s as Record<string, unknown>)) if (!IMG.test(String(v ?? ""))) bad(`signatures.${role}`, "Upload the signature again.");
  }
  return out;
}

/** The value a "Reset field" fix restores. */
export function themeDefault<K extends keyof Theme>(key: K): Theme[K] {
  return DEFAULT_THEME[key];
}

// ─── colour helpers (contrast checks, V12) ─────────────────────────────────

/** Relative luminance (WCAG) of #RRGGBB. */
export function luminance(hex: string): number {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG contrast ratio of two #RRGGBB colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Multiply each channel by f (0-1). */
export function darken(hex: string, f: number): string {
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, "0")).join("");
}

/** Mix a colour with white: a = share of the colour (0-1). */
export function mix(hex: string, a: number): string {
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * a + 255 * (1 - a)).toString(16).padStart(2, "0")).join("");
}

/** Band colours used when the theme leaves them empty. */
export function bandFallback(key: "head_band" | "group_band" | "stripe", t: Pick<Theme, "accent">): string {
  return key === "head_band" ? mix(t.accent, 0.11) : key === "group_band" ? mix(t.accent, 0.17) : mix(t.accent, 0.05);
}

/** Theme presets offered in the brand kit (school colours are allowed on the card). */
export const THEME_PRESETS: Array<{ name: string; theme: Partial<Theme> }> = [
  { name: "Navy classic", theme: { accent: "#16324F", rule: "#1F2937", ink: "#111827", body_font: "times", heading_font: "times" } },
  { name: "Royal modern", theme: { accent: "#1F4FA8", rule: "#B8C4D4", ink: "#111827", body_font: "inter", heading_font: "grotesk", borders: "h", striped: true } },
  {
    name: "Crimson & gold",
    theme: { accent: "#9B1C1C", rule: "#5B1A1A", ink: "#1F1414", head_band: "#F6E7C1", group_band: "#FBF1D9", body_font: "source_serif", heading_font: "source_serif" },
  },
  { name: "Forest", theme: { accent: "#1E5631", rule: "#24412E", ink: "#13241A", body_font: "nunito", heading_font: "nunito", striped: true } },
  { name: "Ocean", theme: { accent: "#0F4C81", rule: "#33506B", ink: "#0F1B2A", head_band: "#E3EEF8", body_font: "nunito", heading_font: "grotesk" } },
  { name: "Minimal", theme: { accent: "#222222", rule: "#BDBDBD", ink: "#1A1A1A", body_font: "inter", heading_font: "inter", borders: "none" } },
];

/** Applying a preset clears these first, so presets don't inherit each other's bands. */
export const STYLE_RESET: Partial<Theme> = { head_band: "", group_band: "", stripe: "", borders: "full", striped: false };
