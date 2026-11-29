import type { NextFunction, Request, Response } from "express";
import { AppSetting } from "../../models/AiSettings.model";
import { tk } from "../../tenancy/keys";
import { STUDIO_MESSAGES } from "./strings";

/**
 * Per-tenant feature flag `studio.enabled` (app_settings, JSON boolean,
 * default false). It gates the Studio UI and every Studio API except the
 * public verification endpoint. Cached 30 s per tenant.
 */

export const STUDIO_FLAG_KEY = "studio.enabled";
const TTL_MS = 30_000;
const cache = new Map<string, { at: number; on: boolean }>();

export async function studioEnabled(): Promise<boolean> {
  const key = tk("studio-enabled");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
  let on = false;
  try {
    const row = await AppSetting.findByPk(STUDIO_FLAG_KEY);
    if (row?.value != null) on = JSON.parse(String(row.value)) === true;
  } catch (e: any) {
    // An unreadable flag keeps the last known answer (else off: the legacy pages still work),
    // and is never cached: one failed read used to switch the Studio off for 30 s.
    console.warn("[report-card-studio] studio.enabled unreadable:", e?.message ?? e);
    return hit?.on ?? false;
  }
  cache.set(key, { at: Date.now(), on });
  return on;
}

export async function setStudioEnabled(on: boolean, by: number | null): Promise<void> {
  await AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: JSON.stringify(on), updated_by: by, updated_at: new Date() } as any);
  cache.delete(tk("studio-enabled"));
}

/** 404 FEATURE_DISABLED while the tenant's Studio is off. */
export function requireStudio() {
  return async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (await studioEnabled()) return next();
      return res.status(404).json({ code: "FEATURE_DISABLED", message: STUDIO_MESSAGES.featureDisabled });
    } catch (e) {
      return next(e);
    }
  };
}

/** Tests only. */
export function clearStudioFlagCache() {
  cache.clear();
}
