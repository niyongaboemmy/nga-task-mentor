import type { Request } from "express";
import { currentTenantOrNull } from "../vendor/nga-tenancy";
import { THEME_RANGES, DEFAULT_THEME, type Theme } from "../vendor/report-card-engine";
import { actorName } from "../utils/reportCardAccess";
import { getBrand, saveBrand, type BrandState } from "./reportCardTemplates/brand";
import { signedAssetUrl, uploadAsset } from "./reportCardTemplates/assets";
import { notify } from "./reportCardTemplates/notifications";
import { usersWithPermission } from "./reportCardTemplates/people";
import { ASSET_KIND_LABEL, NOTIFY_MESSAGES } from "./reportCardTemplates/strings";
import { getSchoolProfile } from "./schoolProfile";

/**
 * The logo on the school's report cards, for every school (with or without
 * Report Card Studio). It is the brand kit's logo (report_card_brand.theme:
 * logo, logo_height, logo_max_width), so the Studio, the Normal and TVET
 * cards and the settings page all read and write the same one.
 *
 * While none is set, the primary school's cards print its built-in logo and
 * other schools' cards print their name; `school_logo_url` is the logo the
 * MIS has, offered as a starting point.
 */

export interface CardLogo {
  /** "card" = uploaded for the cards, "builtin" = the logo shipped with the app, "none" = the name is printed. */
  source: "card" | "builtin" | "none";
  url: string | null;
  logo_height: number;
  logo_max_width: number;
  /** Version of the brand kit this was read from; a save sends it back. */
  etag: string | null;
  can_edit: boolean;
  school: {
    name: string | null;
    /** The logo the MIS holds for documents, else the school's app logo. */
    logo_url: string | null;
    has_documents_logo: boolean;
    /** May the caller change the school's logo in the MIS? */
    can_edit: boolean;
  };
}

const size = (theme: Partial<Theme>, key: "logo_height" | "logo_max_width"): number => {
  const [lo, hi] = THEME_RANGES[key];
  const v = Number(theme[key] ?? DEFAULT_THEME[key]);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : DEFAULT_THEME[key];
};
const assetId = (ref: unknown): number | null => {
  const m = /^asset:(\d{1,12})$/.exec(String(ref ?? ""));
  return m ? Number(m[1]) : null;
};

export async function getCardLogo(req: Request, canEdit: boolean): Promise<CardLogo> {
  const [brand, school] = await Promise.all([getBrand(), getSchoolProfile(req)]);
  return describe(brand, school, canEdit);
}

function describe(brand: BrandState, school: Awaited<ReturnType<typeof getSchoolProfile>>, canEdit: boolean): CardLogo {
  const id = assetId(brand.theme.logo);
  const tenant = currentTenantOrNull();
  const primary = !tenant || tenant.isPrimary;
  return {
    source: id ? "card" : primary ? "builtin" : "none",
    url: id ? signedAssetUrl(id) : null,
    logo_height: size(brand.theme, "logo_height"),
    logo_max_width: size(brand.theme, "logo_max_width"),
    etag: brand.etag,
    can_edit: canEdit,
    school: {
      name: school.profile?.name ?? tenant?.name ?? null,
      logo_url: school.profile?.documents_logo_url ?? school.profile?.logo_url ?? null,
      has_documents_logo: !!school.profile?.documents_logo_url,
      can_edit: school.canEdit && school.profile?.school_id != null,
    },
  };
}

export interface CardLogoPatch {
  file?: Buffer | null;
  logo_height?: number;
  logo_max_width?: number;
}

/** Saves the image and/or its size in the brand kit. `ifMatch` guards against overwriting someone else's change. */
export async function saveCardLogo(req: Request, patch: CardLogoPatch, ifMatch: string | null): Promise<CardLogo> {
  const theme: Partial<Theme> = {};
  if (patch.file) theme.logo = `asset:${(await uploadAsset(req, { kind: "logo", buffer: patch.file })).asset.id}`;
  if (patch.logo_height !== undefined) theme.logo_height = patch.logo_height;
  if (patch.logo_max_width !== undefined) theme.logo_max_width = patch.logo_max_width;
  const out = await saveBrand(req, { theme, merge: true }, ifMatch);
  if (out.changed.includes("logo")) await tellManagers(req);
  return describe(out.brand, await getSchoolProfile(req), true);
}

/** The people who manage the cards hear about a new logo, as they do when the Studio changes it. */
async function tellManagers(req: Request): Promise<void> {
  try {
    const by = (await actorName(req)) ?? "Someone";
    const me = (req as any).user?.id;
    const to = (await usersWithPermission(["REPORT_CARD_TEMPLATES_MANAGE"])).filter((u) => u !== me);
    await notify(to, { kind: "asset_changed", scope: "brand:logo", ...NOTIFY_MESSAGES.assetChanged(ASSET_KIND_LABEL.logo ?? "Logo", by), link: "/report-cards/settings" });
  } catch (e: any) {
    // The logo is saved; only the notice failed.
    console.error("cardLogo: notice not sent:", e?.message ?? e);
  }
}

/** What a Normal or TVET card document records about its logo, so an issued card keeps the one it had. */
export interface DocumentLogo {
  logo_ref?: string;
  logo_height?: number;
  logo_max_width?: number;
}

export async function documentLogo(): Promise<DocumentLogo> {
  try {
    const { theme } = await getBrand();
    if (!assetId(theme.logo)) return {};
    return { logo_ref: theme.logo as string, logo_height: size(theme, "logo_height"), logo_max_width: size(theme, "logo_max_width") };
  } catch (e: any) {
    // A card without its logo is better than no card.
    console.error("cardLogo: brand kit unavailable:", e?.message ?? e);
    return {};
  }
}

/** A fresh signed address for a document's logo (null when it has none of its own). */
export function documentLogoUrl(ref: string | null | undefined): string | null {
  const id = assetId(ref);
  return id ? signedAssetUrl(id) : null;
}
