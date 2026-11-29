/**
 * Turns theme image references ("asset:<id>") into object URLs the card can
 * load. Assets need the session's auth header, so they are fetched once as
 * blobs and cached for the page's lifetime. Data URLs pass through.
 */
import { useEffect, useMemo, useState } from "react";
import type { Theme } from "../../../vendor/report-card-engine";
import { studioApi } from "./studioApi";

const urls = new Map<number, string>();
const pending = new Map<number, Promise<string | null>>();

export function assetIdOf(ref: string | null | undefined): number | null {
  const m = /^asset:(\d{1,12})$/.exec(String(ref || ""));
  return m ? Number(m[1]) : null;
}

export function cachedAssetUrl(ref: string): string | null {
  if (ref.startsWith("data:")) return ref;
  const id = assetIdOf(ref);
  return id == null ? null : urls.get(id) ?? null;
}

export function loadAsset(id: number): Promise<string | null> {
  const hit = urls.get(id);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(id);
  if (!p) {
    p = studioApi
      .assetBlob(id)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        urls.set(id, url);
        return url;
      })
      .catch(() => null)
      .finally(() => pending.delete(id));
    pending.set(id, p);
  }
  return p;
}

/** Every asset reference a theme uses. */
export function themeAssetRefs(theme: Partial<Theme> | null | undefined): string[] {
  if (!theme) return [];
  const out = [theme.logo, theme.accreditation_logo, theme.stamp, ...Object.values(theme.signatures || {})];
  return out.filter((v): v is string => typeof v === "string" && v.startsWith("asset:"));
}

/**
 * A resolveAsset callback for resolveTheme that knows every asset of the
 * given themes; it changes identity when a new asset finishes loading, so
 * cards re-render with the image.
 */
export function useAssetResolver(...themes: Array<Partial<Theme> | null | undefined>): (ref: string) => string | null {
  const refs = themes.flatMap(themeAssetRefs);
  const key = Array.from(new Set(refs)).sort().join(",");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const ids = key ? key.split(",").map(assetIdOf).filter((x): x is number => x != null) : [];
    const missing = ids.filter((id) => !urls.has(id));
    if (!missing.length) return;
    Promise.all(missing.map(loadAsset)).then(() => {
      if (live) setTick((t) => t + 1);
    });
    return () => {
      live = false;
    };
  }, [key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (ref: string) => cachedAssetUrl(ref), [key, tick]);
}
