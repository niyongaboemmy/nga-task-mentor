/**
 * Minimal JSON patches for undo / redo. diff(a, b) lists the smallest
 * replacements that turn a into b (objects key by key, equal-length arrays
 * index by index, anything else replaced whole); applyPatches returns a new
 * value with structural sharing. No dependency: immer's patch plugin is not
 * part of the app's declared dependencies.
 */

export type PatchPath = Array<string | number>;

export interface Patch {
  path: PatchPath;
  /** New value (absent with remove). */
  value?: unknown;
  remove?: true;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export function diff(a: unknown, b: unknown, path: PatchPath = [], out: Patch[] = []): Patch[] {
  if (a === b) return out;
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) if (!(k in b) || b[k] === undefined) {
      if (a[k] !== undefined) out.push({ path: [...path, k], remove: true });
    }
    for (const k of Object.keys(b)) {
      if (b[k] === undefined) continue;
      if (!(k in a) || a[k] === undefined) out.push({ path: [...path, k], value: clone(b[k]) });
      else diff(a[k], b[k], [...path, k], out);
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], [...path, i], out);
    return out;
  }
  if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) return out;
  out.push({ path, value: clone(b) });
  return out;
}

function setIn(node: unknown, path: PatchPath, i: number, p: Patch): unknown {
  if (i === path.length) return p.remove ? undefined : clone(p.value);
  const key = path[i];
  if (Array.isArray(node)) {
    const copy = node.slice();
    const idx = Number(key);
    if (p.remove && i === path.length - 1) copy.splice(idx, 1);
    else copy[idx] = setIn(copy[idx], path, i + 1, p);
    return copy;
  }
  const base: Obj = isObj(node) ? { ...node } : {};
  if (p.remove && i === path.length - 1) delete base[String(key)];
  else base[String(key)] = setIn(base[String(key)], path, i + 1, p);
  return base;
}

export function applyPatches<T>(root: T, patches: readonly Patch[]): T {
  let out: unknown = root;
  for (const p of patches) out = setIn(out, p.path, 0, p);
  return out as T;
}

/** Top-level keys a patch list touches (e.g. "draft", "brand", "name"). */
export function touchedRoots(patches: readonly Patch[]): Set<string> {
  const s = new Set<string>();
  for (const p of patches) s.add(String(p.path[0] ?? ""));
  return s;
}

/** Human summary of changed areas between two definitions (conflict dialog, publish dialog). */
export function changedAreas(a: unknown, b: unknown): string[] {
  const names: Record<string, string> = {
    structure: "What is assessed",
    calculation: "How marks are worked out",
    "layout.table": "Columns and rows",
    "layout.blocks": "Blocks",
    "layout.labels": "Headings",
    "layout.page": "Page",
    "layout.theme": "Look",
  };
  const out = new Set<string>();
  for (const p of diff(a, b)) {
    const two = p.path.slice(0, 2).join(".");
    const one = String(p.path[0] ?? "");
    out.add(names[two] || names[one] || one);
  }
  return Array.from(out).filter(Boolean);
}
