/**
 * Brand scopes: defaults < school brand (doc.brand) < this card's overrides
 * (draft.layout.theme). Edits go to the scope chosen in the Studio
 * (state.scope); "reset" removes the key from that scope so the next layer
 * shows through again.
 */
import type { Theme } from "../../../vendor/report-card-engine";
import type { StudioDoc } from "../store/studioSlice";

export type BrandScope = "school" | "card";
export type Origin = "card" | "school" | "default";

const has = (o: object | null | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k);

/** The theme object a scope writes to; `create` adds the card's theme when missing. */
export function scopeTheme(doc: StudioDoc, scope: BrandScope, create = false): Partial<Theme> {
  if (scope === "card") {
    if (!doc.draft.layout.theme && create) doc.draft.layout.theme = {};
    return doc.draft.layout.theme || {};
  }
  return doc.brand;
}

/** Is this key set in the given scope (so a reset would change something)? */
export function isSetIn(doc: StudioDoc | null | undefined, scope: BrandScope, key: string): boolean {
  if (!doc) return false;
  if (key.startsWith("signature:")) {
    const role = key.slice(10);
    const sigs = scope === "card" ? doc.draft.layout.theme?.signatures : doc.brand.signatures;
    return !!sigs && has(sigs, role);
  }
  return has(scope === "card" ? doc.draft.layout.theme : doc.brand, key);
}

/** Where the effective value of a key comes from. */
export function originOf(doc: StudioDoc | null | undefined, key: string): Origin {
  if (isSetIn(doc, "card", key)) return "card";
  if (isSetIn(doc, "school", key)) return "school";
  return "default";
}

/** How many settings this card overrides (signatures count one each). */
export function overrideCount(doc: StudioDoc | null | undefined): number {
  const own = doc?.draft.layout.theme;
  if (!own) return 0;
  return Object.keys(own).reduce((n, k) => n + (k === "signatures" ? Object.keys(own.signatures || {}).length : 1), 0);
}

/** Read an asset key (logo | accreditation_logo | stamp | signature:<role>) from a theme. */
export function assetRefIn(theme: Partial<Theme> | null | undefined, key: string): string | null {
  if (!theme) return null;
  if (key.startsWith("signature:")) return theme.signatures?.[key.slice(10)] ?? null;
  const v = (theme as Record<string, unknown>)[key];
  return typeof v === "string" ? v : null;
}

/** Write (or with null remove) an asset key in a theme object. */
export function writeAssetRef(theme: Partial<Theme>, key: string, ref: string | null): void {
  if (key.startsWith("signature:")) {
    const role = key.slice(10);
    const sigs = { ...(theme.signatures || {}) };
    if (ref) sigs[role] = ref;
    else delete sigs[role];
    if (Object.keys(sigs).length) theme.signatures = sigs;
    else delete theme.signatures;
    return;
  }
  const t = theme as Record<string, unknown>;
  if (ref) t[key] = ref;
  else delete t[key];
}
