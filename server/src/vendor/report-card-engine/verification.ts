// DO NOT EDIT - synced from shared/report-card-engine/src/verification.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:5de629c81635e7699a3368359df6a754e796df27fbdff9e7c3ea40f9676200d2
/**
 * QR verification codes and links.
 *
 * A real code is random (>= 64 bits, here 80) and is generated once per
 * approved snapshot by the server; the random source is injected so the
 * engine stays dependency-free (crypto.randomBytes on the server,
 * crypto.getRandomValues in the browser). The Studio preview uses a
 * readable, deterministic sample code that can never verify.
 */

import type { Block, TemplateDefinition } from "./types";

/** Crockford base32 (no I, L, O, U): easy to read aloud and type. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 16 symbols x 5 bits = 80 bits of randomness. */
export const CODE_SYMBOLS = 16;
export const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/;

export interface VerifyInfo {
  code: string;
  version: number;
  url: string;
}

/**
 * A new random verification code, e.g. "7KQ2-M9TX-4BHD-ZR0C".
 * `randomBytes(n)` must return n cryptographically random bytes.
 */
export function generateVerificationCode(randomBytes: (n: number) => Uint8Array | ArrayLike<number>): string {
  const bytes = randomBytes(10); // 80 bits
  if (!bytes || bytes.length < 10) throw new Error("generateVerificationCode: the random source returned too few bytes");
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < 10; i++) {
    buffer = (buffer << 8) | (bytes[i] & 0xff);
    bits += 8;
    while (bits >= 5) {
      out += CODE_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  return out.slice(0, CODE_SYMBOLS).replace(/(.{4})(?=.)/g, "$1-");
}

/** Normalise what a person typed (lower case, spaces, O for 0, I/L for 1) to a code; null if it isn't one. */
export function normalizeVerificationCode(input: string | null | undefined): string | null {
  const raw = String(input || "")
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (raw.length !== CODE_SYMBOLS) return null;
  const code = raw.replace(/(.{4})(?=.)/g, "$1-");
  return CODE_PATTERN.test(code) ? code : null;
}

export function isVerificationCode(s: string | null | undefined): boolean {
  return CODE_PATTERN.test(String(s || ""));
}

/** The link a card's QR opens: `<base>/<code>?v=<version>`. */
export function verificationUrl(base: string, code: string, version: number): string {
  return `${String(base || "").replace(/\/+$/, "")}/${encodeURIComponent(code)}?v=${version}`;
}

export function verifyInfo(input: { code: string; version: number; base: string }): VerifyInfo {
  const version = input.version > 0 ? Math.floor(input.version) : 1;
  return { code: input.code, version, url: verificationUrl(input.base, input.code, version) };
}

/**
 * The Studio's sample code for a learner (prototype format, e.g.
 * HLS-2025-Y-0001). Clearly not a real code: it never verifies.
 */
export function previewVerifyInfo(input: {
  schoolCode?: string | null;
  year?: string | null;
  annual: boolean;
  term?: number | null;
  studentId: number | string;
  version?: number;
  base?: string | null;
}): VerifyInfo {
  const yr = String(input.year || "").replace(/[^0-9]/g, "").slice(0, 4);
  const kind = input.annual ? "Y" : `T${input.term ?? 1}`;
  const code = `${String(input.schoolCode || "HLS").toUpperCase()}-${yr}-${kind}-${String(input.studentId).padStart(4, "0")}`;
  const version = input.version || 1;
  const base = String(input.base || "https://verify.example/rc").replace(/\/+$/, "");
  return { code, version, url: `${base}/${code}?v=${version}` };
}

export const QR_SIZES: Record<"sm" | "md" | "lg", number> = { sm: 56, md: 72, lg: 96 };

/** A fresh QR verification block with the default settings. `id` must be unique in the template. */
export function verificationBlock(id: string): Block {
  return { id, type: "verification", size: "md", align: "left", text: "Verify this card", show_link: true };
}

/**
 * Make sure a definition has one visible QR block (added before the contacts
 * footer when missing). Mutates and returns `def`, like the prototype.
 */
export function ensureVerification<T extends Pick<TemplateDefinition, "layout">>(def: T): T {
  const blocks = def.layout.blocks;
  const b = blocks.find((x) => x.type === "verification");
  if (!b) {
    const used = new Set(blocks.map((x) => x.id));
    let n = 1;
    while (used.has(`bqr${n}`)) n++;
    const f = blocks.findIndex((x) => x.type === "footer_contacts");
    blocks.splice(f < 0 ? blocks.length : f, 0, verificationBlock(`bqr${n}`));
  } else {
    b.hidden = false;
    if (!b.size) Object.assign(b, { size: "md", align: "left", text: "Verify this card", show_link: true });
  }
  return def;
}
