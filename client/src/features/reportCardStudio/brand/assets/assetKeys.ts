/**
 * Asset keys as the card names them in data-asset hooks:
 * logo | accreditation_logo | stamp | signature:<role>.
 */
import { ROLE_LABELS } from "../../../../vendor/report-card-engine";
import type { TemplateDefinition, Theme } from "../../../../vendor/report-card-engine";
import type { AssetKind } from "../../api/types";
import { BRAND_STRINGS as B } from "../strings";

export const FIXED_ASSET_KEYS = ["logo", "accreditation_logo", "stamp"] as const;

export function isAssetKey(key: string | null | undefined): key is string {
  if (!key) return false;
  if ((FIXED_ASSET_KEYS as readonly string[]).includes(key)) return true;
  return /^signature:[a-z][a-z0-9_]{0,31}$/.test(key);
}

export function kindOf(key: string): { kind: AssetKind; role: string | null } {
  if (key.startsWith("signature:")) return { kind: "signature", role: key.slice(10) };
  return { kind: key as AssetKind, role: null };
}

export function keyFor(kind: AssetKind, role: string | null): string {
  return kind === "signature" ? `signature:${role || "class_teacher"}` : kind;
}

export const roleLabel = (role: string) => ROLE_LABELS[role] || role.replace(/_/g, " ");

export function assetName(key: string): string {
  if (key.startsWith("signature:")) return B.assets.signature(roleLabel(key.slice(10)));
  return B.assets.items[key]?.[0] || key;
}

export function assetHint(key: string): string {
  if (key.startsWith("signature:")) return B.assets.signatureHint;
  return B.assets.items[key]?.[1] || "";
}

/** Signature roles the card prints (signatures and grading-scale blocks) plus any with an image already. */
export function signatureRoles(def: TemplateDefinition | null | undefined, ...themes: Array<Partial<Theme> | null | undefined>): string[] {
  const out = new Set<string>();
  for (const b of def?.layout.blocks || []) if (!b.hidden && (b.type === "signatures" || b.type === "grading_scale")) (b.signatures || []).forEach((r) => out.add(r));
  for (const t of themes) Object.keys(t?.signatures || {}).forEach((r) => out.add(r));
  return Array.from(out);
}
