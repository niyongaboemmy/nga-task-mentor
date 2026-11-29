/** Contrast guard (V12) for brand colours: the ratio against what each colour sits on, and its fix. */
import { bandFallback, contrast, darken } from "../../../../vendor/report-card-engine";
import type { Theme } from "../../../../vendor/report-card-engine";
import { BRAND_STRINGS as B } from "../strings";

export type ColourKey = "accent" | "ink" | "rule" | "head_band" | "group_band" | "stripe";
export const BANDS = new Set<ColourKey>(["head_band", "group_band", "stripe"]);

export interface ContrastGuard {
  ratio: number;
  need: number;
  level: "warn" | "bad";
  fixLabel: string;
  fix: Partial<Theme>;
}

/** The contrast check for a colour field, or null when it has none. Mirrors the engine's V12 suggestions. */
export function guardFor(key: ColourKey, t: Theme): ContrastGuard | null {
  const white = "#FFFFFF";
  if (key === "ink") return { ratio: contrast(t.ink, white), need: 4.5, level: "bad", fixLabel: B.contrast.inkFix, fix: { ink: "#111827" } };
  if (key === "accent") return { ratio: contrast(t.accent, white), need: 3, level: "warn", fixLabel: B.contrast.accentFix, fix: { accent: darken(t.accent, 0.55) } };
  if (BANDS.has(key)) {
    const bg = (t[key] as string) || bandFallback(key as "head_band" | "group_band" | "stripe", t);
    return { ratio: contrast(t.ink, bg), need: 4.5, level: "warn", fixLabel: B.contrast.bandFix, fix: { [key]: "" } as Partial<Theme> };
  }
  return null;
}

