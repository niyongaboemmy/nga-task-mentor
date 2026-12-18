/**
 * The Image Studio's edit, as plain data: what was done to the picture, never
 * the pixels. The original is kept as it was, so every tool can be changed or
 * undone at any time. render.ts turns this into pixels.
 *
 * Points and rectangles are fractions (0..1) of the *oriented box*: the source
 * after flip, quarter turns and straightening, before the crop. Sizes of
 * brushes and text are fractions of the source's longer side.
 */

export interface Size {
  w: number;
  h: number;
}
export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Stroke {
  id: number;
  mode: "pen" | "erase";
  color: string;
  size: number;
  points: Pt[];
}

export interface TextItem extends Pt {
  id: number;
  text: string;
  color: string;
  size: number;
  bold: boolean;
}

/** Colour settings, each -100..100 (0 = as it was) unless noted. */
export interface Adjust {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  /** 0..100 */
  sharpness: number;
  invert: boolean;
  /** Redraw the picture in one colour (dark parts take it, white stays white). */
  tint: string | null;
}

export interface Cutout {
  on: boolean;
  /** Colour to remove; null = the colour found in the corners. */
  color: string | null;
  /** 0..100 */
  tolerance: number;
  /** Also remove that colour inside the picture, not only what touches its edges. */
  everywhere: boolean;
}

export interface Frame {
  /** Space around the picture, % of its longer side. */
  padding: number;
  /** "" = transparent. */
  background: string;
  /** 0 = square corners, 100 = fully round. */
  radius: number;
  /** Border width, % of the shorter side. */
  border: number;
  borderColor: string;
}

export type Quarter = 0 | 1 | 2 | 3;

export interface EditState {
  quarter: Quarter;
  flipH: boolean;
  flipV: boolean;
  /** Degrees, -45..45. */
  straighten: number;
  crop: Rect;
  adjust: Adjust;
  /** 0..100 */
  opacity: number;
  cutout: Cutout;
  frame: Frame;
  /** Output size as a factor of the natural size; x and y differ only when the ratio is unlocked. */
  scale: Pt;
  strokes: Stroke[];
  texts: TextItem[];
}

export const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, sharpness: 0, invert: false, tint: null };

export const initialState = (): EditState => ({
  quarter: 0,
  flipH: false,
  flipV: false,
  straighten: 0,
  crop: { ...FULL },
  adjust: { ...NO_ADJUST },
  opacity: 100,
  cutout: { on: false, color: null, tolerance: 18, everywhere: false },
  frame: { padding: 0, background: "", radius: 0, border: 0, borderColor: "#111827" },
  scale: { x: 1, y: 1 },
  strokes: [],
  texts: [],
});

export const isEdited = (s: EditState): boolean => JSON.stringify(s) !== JSON.stringify(initialState());

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ─── Geometry ────────────────────────────────────────────────────────────────

type Pose = Pick<EditState, "quarter" | "flipH" | "flipV" | "straighten">;

/** Size of the box that holds the source once it is turned and straightened. */
export function orientedSize(src: Size, s: Pick<EditState, "quarter" | "straighten">): Size {
  const [a, b] = s.quarter % 2 ? [src.h, src.w] : [src.w, src.h];
  const t = (Math.abs(s.straighten) * Math.PI) / 180;
  const c = Math.cos(t);
  const n = Math.sin(t);
  return { w: a * c + b * n, h: a * n + b * c };
}

function turn(p: Pt, rad: number): Pt {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}
const angle = (s: Pose) => (s.quarter * Math.PI) / 2 + (s.straighten * Math.PI) / 180;

/** Oriented-box fraction -> source pixels, measured from the source's centre. */
export function toSource(src: Size, s: Pose, p: Pt): Pt {
  const o = orientedSize(src, s);
  const q = turn({ x: (p.x - 0.5) * o.w, y: (p.y - 0.5) * o.h }, -angle(s));
  return { x: s.flipH ? -q.x : q.x, y: s.flipV ? -q.y : q.y };
}

/** The inverse of toSource. */
export function fromSource(src: Size, s: Pose, p: Pt): Pt {
  const o = orientedSize(src, s);
  const q = turn({ x: s.flipH ? -p.x : p.x, y: s.flipV ? -p.y : p.y }, angle(s));
  return { x: q.x / o.w + 0.5, y: q.y / o.h + 0.5 };
}

/** Change the pose and carry drawings, texts (and, unless only straightening, the crop) with the picture. */
function repose(src: Size, s: EditState, pose: Partial<Pose>, moveCrop: boolean): EditState {
  const next: EditState = { ...s, ...pose };
  const map = (p: Pt) => fromSource(src, next, toSource(src, s, p));
  if (moveCrop) {
    const a = map({ x: s.crop.x, y: s.crop.y });
    const b = map({ x: s.crop.x + s.crop.w, y: s.crop.y + s.crop.h });
    next.crop = cleanRect({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  }
  next.strokes = s.strokes.map((k) => ({ ...k, points: k.points.map(map) }));
  next.texts = s.texts.map((t) => ({ ...t, ...map(t) }));
  return next;
}

/** Round off floating-point dust so a full crop stays exactly full after turning. */
function cleanRect(r: Rect): Rect {
  const f = (v: number) => Math.round(v * 1e6) / 1e6;
  const x = clamp(f(r.x), 0, 1);
  const y = clamp(f(r.y), 0, 1);
  return { x, y, w: Math.min(f(r.w), 1 - x), h: Math.min(f(r.h), 1 - y) };
}

const quarter = (n: number) => (((n % 4) + 4) % 4) as Quarter;

export function rotate90(src: Size, s: EditState, dir: 1 | -1): EditState {
  const next = repose(src, s, { quarter: quarter(s.quarter + dir) }, true);
  return { ...next, scale: { x: s.scale.y, y: s.scale.x } };
}

/** Mirror what is on screen, whatever its rotation. */
export function flip(src: Size, s: EditState, axis: "h" | "v"): EditState {
  const pose: Partial<Pose> = { quarter: quarter(-s.quarter), straighten: s.straighten ? -s.straighten : 0 };
  if (axis === "h") pose.flipH = !s.flipH;
  else pose.flipV = !s.flipV;
  return repose(src, s, pose, true);
}

export function straighten(src: Size, s: EditState, deg: number): EditState {
  return repose(src, s, { straighten: clamp(deg, -45, 45) }, false);
}

/** The largest crop (same proportions as the picture) with no empty corner after straightening. */
export function insideCrop(src: Size, s: EditState): Rect {
  if (!s.straighten) return { ...FULL };
  const [w, h] = s.quarter % 2 ? [src.h, src.w] : [src.w, src.h];
  const t = (Math.abs(s.straighten) * Math.PI) / 180;
  const k = Math.min(w / (w * Math.cos(t) + h * Math.sin(t)), h / (w * Math.sin(t) + h * Math.cos(t)));
  const o = orientedSize(src, s);
  const rw = (w * k) / o.w;
  const rh = (h * k) / o.h;
  return { x: (1 - rw) / 2, y: (1 - rh) / 2, w: rw, h: rh };
}

// ─── Crop ────────────────────────────────────────────────────────────────────

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export const MIN_CROP = 0.02;

export function moveCrop(r: Rect, dx: number, dy: number): Rect {
  return { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) };
}

/**
 * Drag a handle by (dx, dy). `ratio` is width / height in the box's own
 * fractions (aspect x box height / box width), or null for a free crop.
 */
export function resizeCrop(r: Rect, handle: Handle, dx: number, dy: number, ratio: number | null): Rect {
  let left = r.x;
  let top = r.y;
  let right = r.x + r.w;
  let bottom = r.y + r.h;
  if (handle.includes("w")) left = clamp(left + dx, 0, right - MIN_CROP);
  if (handle.includes("e")) right = clamp(right + dx, left + MIN_CROP, 1);
  if (handle.includes("n")) top = clamp(top + dy, 0, bottom - MIN_CROP);
  if (handle.includes("s")) bottom = clamp(bottom + dy, top + MIN_CROP, 1);
  if (!ratio) return { x: left, y: top, w: right - left, h: bottom - top };

  // Locked: the opposite corner (or the middle of the opposite side) stays put.
  const horizontal = handle === "e" || handle === "w";
  const vertical = handle === "n" || handle === "s";
  let w = vertical ? (bottom - top) * ratio : right - left;
  if (!horizontal && !vertical) w = Math.max(w, (bottom - top) * ratio);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const roomX = vertical ? 2 * Math.min(cx, 1 - cx) : handle.includes("w") ? r.x + r.w : 1 - r.x;
  const roomY = horizontal ? 2 * Math.min(cy, 1 - cy) : handle.includes("n") ? r.y + r.h : 1 - r.y;
  w = Math.min(w, roomX, roomY * ratio);
  const h = w / ratio;
  const x = vertical ? cx - w / 2 : handle.includes("w") ? r.x + r.w - w : r.x;
  const y = horizontal ? cy - h / 2 : handle.includes("n") ? r.y + r.h - h : r.y;
  return { x, y, w, h };
}

/** The largest rectangle of that ratio inside `r`, centred. */
export function fitRatio(r: Rect, ratio: number | null): Rect {
  if (!ratio) return r;
  const w = Math.min(r.w, r.h * ratio);
  const h = w / ratio;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

// ─── Output size ─────────────────────────────────────────────────────────────

/** Size of the result before resizing: the crop plus the space around it. */
export function naturalSize(src: Size, s: EditState): Size & { pad: number; cw: number; ch: number } {
  const o = orientedSize(src, s);
  const cw = Math.max(1, s.crop.w * o.w);
  const ch = Math.max(1, s.crop.h * o.h);
  const pad = (s.frame.padding / 100) * Math.max(cw, ch);
  return { w: cw + pad * 2, h: ch + pad * 2, pad, cw, ch };
}

/** Pixels of the saved file, never larger than `maxPx` on a side. */
export function outputSize(src: Size, s: EditState, maxPx: number): Size {
  const n = naturalSize(src, s);
  const w = n.w * s.scale.x;
  const h = n.h * s.scale.y;
  const k = Math.min(1, maxPx / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The scale that gives this width or height (both when the ratio is locked). */
export function scaleFor(src: Size, s: EditState, side: "w" | "h", px: number, lock: boolean, maxPx: number): Pt {
  const n = naturalSize(src, s);
  const v = clamp(Math.round(px) || 1, 1, maxPx) / n[side];
  const own = side === "w" ? "x" : "y";
  if (!lock) return { ...s.scale, [own]: v };
  const k = v / s.scale[own];
  return { x: s.scale.x * k, y: s.scale.y * k };
}

// ─── History ─────────────────────────────────────────────────────────────────

export interface History {
  past: EditState[];
  present: EditState;
  future: EditState[];
  /** The control being dragged: its changes are one undo step. */
  key: string | null;
  at: number;
}

export const newHistory = (s: EditState = initialState()): History => ({ past: [], present: s, future: [], key: null, at: 0 });

const MERGE_MS = 900;
const MAX_STEPS = 80;

export function push(h: History, next: EditState, key: string | null = null, now = Date.now()): History {
  if (next === h.present) return h;
  if (key && key === h.key && now - h.at < MERGE_MS) return { ...h, present: next, future: [], at: now };
  return { past: [...h.past, h.present].slice(-MAX_STEPS), present: next, future: [], key, at: now };
}
export const undo = (h: History): History =>
  h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], key: null, at: 0 } : h;
export const redo = (h: History): History =>
  h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), key: null, at: 0 } : h;

// ─── Crop shapes ───

export interface AspectOption {
  id: string;
  label: string;
  /** width / height; null = free. */
  value: number | null;
}
export const ASPECTS: AspectOption[] = [
  { id: "free", label: "Free", value: null },
  { id: "original", label: "Original", value: -1 },
  { id: "1:1", label: "Square", value: 1 },
  { id: "4:3", label: "4:3", value: 4 / 3 },
  { id: "3:4", label: "3:4", value: 3 / 4 },
  { id: "16:9", label: "16:9", value: 16 / 9 },
  { id: "3:1", label: "Banner 3:1", value: 3 },
];

/** The aspect as a ratio of box fractions, which is what the crop works in. */
export function ratioOf(src: Size, s: EditState, a: AspectOption): number | null {
  if (a.value == null) return null;
  const o = orientedSize(src, s);
  const px = a.value === -1 ? (s.quarter % 2 ? src.h / src.w : src.w / src.h) : a.value;
  return (px * o.h) / o.w;
}
