import type { CSSProperties } from "react";
import ngaLogo from "../../../assets/branding/nga-logo-horizontal.png";
import { DEFAULT_THEME } from "../../../vendor/report-card-engine";
import { apiFileUrl } from "../../../services/cardLogoApi";
import type { ReportCardDocument } from "../../../services/reportCardApi";

const BUILT_IN: Record<string, string> = { nga: ngaLogo };

/**
 * The logo a Normal or TVET card prints: the school's own card logo at the
 * size it chose, else the built-in one at the template's standard size. The
 * PDF does the same (server: reportCardPdfCommon.logoSize).
 */
export function cardLogoOf(
  school: ReportCardDocument["school"],
  box: { height: number; width: number; maxHeight: number; maxWidth: number },
): { src: string; style: CSSProperties } | null {
  if (school.logo_url) {
    const height = (box.height * (school.logo_height ?? DEFAULT_THEME.logo_height)) / DEFAULT_THEME.logo_height;
    const maxWidth = (box.width * (school.logo_max_width ?? DEFAULT_THEME.logo_max_width)) / DEFAULT_THEME.logo_max_width;
    return { src: apiFileUrl(school.logo_url), style: { height: Math.min(height, box.maxHeight), width: "auto", maxWidth: Math.min(maxWidth, box.maxWidth) } };
  }
  const src = school.logo ? BUILT_IN[school.logo] : undefined;
  return src ? { src, style: { height: box.height, width: "auto" } } : null;
}
