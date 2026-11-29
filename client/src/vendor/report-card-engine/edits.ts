// DO NOT EDIT - synced from shared/report-card-engine/src/edits.ts
// Re-sync with: node scripts/sync-report-card-engine.cjs
// sha256:582240bf6bec531a8f1c3e453325f2c8b2949d36956e6b76379894951e9fe784
/**
 * Pure editing helpers shared by the Studio and the server-side fixes. They
 * mutate the definition they are given (the Studio edits an immer draft);
 * callers that need immutability clone first.
 */

import type { Block, BlockType, TemplateDefinition } from "./types";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Default settings of a newly added block (prototype newBlock). */
export const BLOCK_DEFAULTS: Partial<Record<BlockType, Partial<Block>>> = {
  header: { variant: "centered", show_tagline: true },
  title: { termly: "REPORT CARD", annual: "ANNUAL REPORT" },
  identity: { fields: ["name", "class", "year"] },
  comments: { who: ["class_teacher"] },
  signatures: { signatures: ["class_teacher", "principal"] },
  decision: { style: "statement" },
  grading_scale: { signatures: [] },
  verification: { size: "md", align: "left", text: "Verify this card", show_link: true },
  custom_fields: { style: "list" },
};

/** A block id not used in `def` (b1, b2, ...). */
export function nextBlockId(def: Pick<TemplateDefinition, "layout">, prefix = "b"): string {
  const used = new Set(def.layout.blocks.map((b) => b.id));
  let n = def.layout.blocks.length + 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function newBlock(def: Pick<TemplateDefinition, "layout">, type: BlockType): Block {
  return Object.assign({ id: nextBlockId(def), type }, clone(BLOCK_DEFAULTS[type] || {})) as Block;
}

export function isShown(def: Pick<TemplateDefinition, "layout">, type: BlockType): boolean {
  return def.layout.blocks.some((b) => b.type === type && !b.hidden);
}

/** Show or hide a block type; a missing block is added after the results table. */
export function setBlockShown(def: Pick<TemplateDefinition, "layout">, type: BlockType, on: boolean): void {
  const blocks = def.layout.blocks;
  let b = blocks.find((z) => z.type === type);
  if (on && !b) {
    b = newBlock(def, type);
    const i = blocks.findIndex((z) => z.type === "results_table");
    blocks.splice(i < 0 ? blocks.length : i + 1, 0, b);
  }
  if (b) b.hidden = !on;
}

/** Add or remove `key` in a list (at index `at` when adding). */
export function toggleIn(arr: string[], key: string, on: boolean, at?: number): void {
  const i = arr.indexOf(key);
  if (on && i < 0) arr.splice(at == null ? arr.length : at, 0, key);
  if (!on && i >= 0) arr.splice(i, 1);
}

/**
 * Whole numbers proportional to `raw` that add up to exactly `total`
 * (largest-remainder rounding). Never negative: rounding each share on its
 * own and giving the last one what is left could push it below 0
 * (e.g. 1, 1, 1 … over 9 parts rounds every share up).
 */
export function apportion(raw: readonly number[], total: number): number[] {
  if (!raw.length) return [];
  const t = Math.max(0, Math.round(total));
  const clean = raw.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = clean.reduce((a, x) => a + x, 0);
  const exact = sum > 0 ? clean.map((x) => (x / sum) * t) : clean.map(() => t / clean.length);
  const out = exact.map((x) => Math.floor(x + 1e-9));
  let left = t - out.reduce((a, x) => a + x, 0);
  // Hand the remaining units to the largest remainders (ties: earlier first).
  const order = exact.map((x, i) => ({ i, r: x - out[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k].i]++;
  return out;
}

/**
 * Self-balancing sliders: set component i to v (0-100, whole numbers) and
 * spread the rest over the others in proportion, so the sum stays 100.
 */
export function balanceWeights(def: Pick<TemplateDefinition, "structure">, i: number, v: number): void {
  const cs = def.structure.components;
  if (!cs[i]) return;
  v = Math.max(0, Math.min(100, Math.round(v)));
  cs[i].weight = v;
  const others = cs.filter((_, j) => j !== i);
  const shares = apportion(
    others.map((c) => Number(c.weight) || 0),
    100 - v,
  );
  others.forEach((c, k) => (c.weight = shares[k]));
}

/** Rescale every weight in proportion so they add up to 100 (the "Balance to 100" fix). */
export function balanceToHundred(def: Pick<TemplateDefinition, "structure">): void {
  const cs = def.structure.components;
  if (!cs.length) return;
  const shares = apportion(
    cs.map((k) => Number(k.weight) || 0),
    100,
  );
  cs.forEach((k, i) => (k.weight = shares[i]));
}

/**
 * Set a text at an editor path (on-card editing):
 *  labels.<key> · group:<key> · block:<id>:<key> · block:<id>:field_labels.<field>
 * Returns false when the path does not exist. "school.*" paths belong to the
 * school profile and are handled by the caller.
 */
export function setTextAtPath(def: TemplateDefinition, path: string, text: string): boolean {
  if (path.indexOf("labels.") === 0) {
    def.layout.labels[path.slice(7)] = text;
    return true;
  }
  if (path.indexOf("group:") === 0) {
    const g = def.structure.subject_groups.find((z) => z.key === path.slice(6));
    if (!g) return false;
    g.label = text;
    return true;
  }
  if (path.indexOf("block:") === 0) {
    const [, id, key] = path.split(":");
    const b = def.layout.blocks.find((z) => z.id === id);
    if (!b || !key) return false;
    if (key.indexOf("field_labels.") === 0) b.field_labels = Object.assign({}, b.field_labels, { [key.slice(13)]: text });
    else if (key === "termly" || key === "annual" || key === "text") b[key] = text;
    else return false;
    return true;
  }
  return false;
}
