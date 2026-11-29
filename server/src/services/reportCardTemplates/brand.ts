import type { Request } from "express";
import { sequelize } from "../../config/database";
import { ReportCardBrand } from "../../models/ReportCardTemplate.models";
import { tk } from "../../tenancy/keys";
import { hasBlockers, validateTheme, type Theme } from "../../vendor/report-card-engine";
import { assetIssues, assetRefs, newEtag, stripControl } from "./definition";
import { existingAssetIds } from "./assets";
import { StudioError } from "./errors";
import { audit } from "./audit";
import { STUDIO_MESSAGES } from "./strings";

/**
 * The school brand kit (report_card_brand, one row id 1): colours, fonts,
 * lines, spacing and images that every card of the school inherits unless a
 * template overrides them (layout.theme). Optimistic concurrency by etag,
 * like template drafts. Cached 60 s per tenant for document building.
 */

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; brand: BrandState }>();

export interface BrandState {
  theme: Partial<Theme>;
  etag: string | null;
  updated_by: number | null;
  updated_at: Date | null;
}

export async function getBrand(): Promise<BrandState> {
  const key = tk("rc-brand");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.brand;
  const row = await ReportCardBrand.findByPk(1);
  const brand: BrandState = row
    ? { theme: (row.theme ?? {}) as Partial<Theme>, etag: row.etag, updated_by: row.updated_by, updated_at: row.updated_at }
    : { theme: {}, etag: null, updated_by: null, updated_at: null };
  cache.set(key, { at: Date.now(), brand });
  return brand;
}

export function invalidateBrand(): void {
  cache.delete(tk("rc-brand"));
}

/** Theme issues (V15 + V16 asset rules). */
export async function brandIssues(theme: Partial<Theme>) {
  const issues = validateTheme(theme, "theme");
  issues.push(...assetIssues(theme, "theme", await existingAssetIds(assetRefs(theme))));
  return issues;
}

/**
 * Replace the brand theme (or merge into it). `ifMatch` must equal the
 * stored etag once a brand row exists (412 when missing, 409 CONFLICT with
 * the server copy when stale).
 */
export async function saveBrand(
  req: Request,
  input: { theme: Partial<Theme>; merge?: boolean },
  ifMatch: string | null,
): Promise<{ brand: BrandState; changed: string[]; previous: Partial<Theme> }> {
  const userId = (req as any).user?.id ?? null;
  const result = await sequelize.transaction(async (t) => {
    const row = await ReportCardBrand.findByPk(1, { transaction: t, lock: t.LOCK.UPDATE });
    if (row?.etag) {
      if (!ifMatch) throw new StudioError(428, "PRECONDITION_REQUIRED", STUDIO_MESSAGES.etagRequired);
      if (ifMatch !== row.etag) {
        throw new StudioError(409, "CONFLICT", STUDIO_MESSAGES.brandConflict, {
          server: { theme: row.theme, etag: row.etag, updated_by: row.updated_by, updated_at: row.updated_at },
        });
      }
    }
    const previous = ((row?.theme ?? {}) as Partial<Theme>) || {};
    const incoming = stripControl(input.theme ?? {}) as Partial<Theme>;
    const theme = input.merge ? { ...previous, ...incoming } : incoming;
    const issues = await brandIssues(theme);
    if (hasBlockers(issues)) throw new StudioError(422, "INVALID_THEME", STUDIO_MESSAGES.invalidTheme, issues);
    const etag = newEtag();
    const now = new Date();
    if (row) await row.update({ theme, etag, updated_by: userId, updated_at: now }, { transaction: t });
    else await ReportCardBrand.create({ id: 1, theme, etag, updated_by: userId, updated_at: now } as any, { transaction: t });
    const keys = new Set([...Object.keys(previous), ...Object.keys(theme)]);
    const changed = [...keys].filter((k) => JSON.stringify((previous as any)[k]) !== JSON.stringify((theme as any)[k]));
    await audit(req, { entity: "brand", entityId: 1, action: "update", summary: `Brand kit changed: ${changed.join(", ") || "no changes"}`.slice(0, 500), details: { changed } }, t);
    return { brand: { theme, etag, updated_by: userId, updated_at: now }, changed, previous };
  });
  invalidateBrand();
  return result;
}
