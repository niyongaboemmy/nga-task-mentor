/**
 * Pixel work of the Image Studio on plain { data, width, height } buffers (an
 * ImageData in the browser). Done by hand because Safari and the WebKit in NGA
 * Desktop have no canvas `filter`.
 */
import type { Adjust, Cutout, Rect } from "./model";

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = ([r, g, b]: Rgb): string => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** 0 (same) .. 100 (black against white). */
function distance(d: Uint8ClampedArray, i: number, c: Rgb): number {
  const r = d[i] - c[0];
  const g = d[i + 1] - c[1];
  const b = d[i + 2] - c[2];
  return Math.sqrt(r * r + g * g + b * b) / 4.4167;
}

/** The colour behind the picture, read from its four corners; null when they are see-through or differ. */
export function cornerColor(px: Pixels): Rgb | null {
  const { data, width: w, height: h } = px;
  const at = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + w - 1) * 4];
  const solid = at.filter((i) => data[i + 3] > 200);
  if (solid.length < 3) return null;
  const c: Rgb = [0, 0, 0];
  for (const i of solid) for (let k = 0; k < 3; k++) c[k] += data[i + k] / solid.length;
  return solid.every((i) => distance(data, i, c) < 8) ? c : null;
}

export const hasTransparency = (px: Pixels): boolean => {
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] < 250) return true;
  return false;
};

/** Soft edge around a removed area, in the same 0..100 units as the tolerance. */
const SOFT = 8;

/** Make the background transparent. Returns false when there is no background colour to remove. */
export function removeBackground(px: Pixels, cut: Cutout): boolean {
  const target = cut.color ? hexToRgb(cut.color) : cornerColor(px);
  if (!target) return false;
  const { data, width: w, height: h } = px;
  const fade = (i: number) => {
    const d = distance(data, i, target);
    if (d <= cut.tolerance) {
      data[i + 3] = 0;
      return true;
    }
    if (d < cut.tolerance + SOFT) data[i + 3] = Math.round((data[i + 3] * (d - cut.tolerance)) / SOFT);
    return false;
  };
  if (cut.everywhere) {
    for (let i = 0; i < data.length; i += 4) fade(i);
    return true;
  }
  // Flood from the edges: the same colour inside the picture (a white letter) stays.
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const add = (p: number) => {
    if (!seen[p]) {
      seen[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    add(x);
    add((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    add(y * w);
    add(y * w + w - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    const clear = data[p * 4 + 3] === 0;
    if (!clear && !fade(p * 4)) continue;
    const x = p % w;
    if (x > 0) add(p - 1);
    if (x < w - 1) add(p + 1);
    if (p >= w) add(p - w);
    if (p < (h - 1) * w) add(p + w);
  }
  return true;
}

export const adjustIsNeutral = (a: Adjust) => !a.brightness && !a.contrast && !a.saturation && !a.warmth && !a.sharpness && !a.invert && !a.tint;

export function applyAdjust(px: Pixels, a: Adjust): void {
  if (adjustIsNeutral(a)) return;
  const { data } = px;
  if (a.sharpness > 0) sharpen(px, a.sharpness / 100);
  const bright = a.brightness * 1.6;
  const c = a.contrast >= 0 ? 1 + (a.contrast / 100) * 2 : 1 + a.contrast / 100;
  const sat = a.saturation >= 0 ? 1 + a.saturation / 60 : 1 + a.saturation / 100;
  const warm = a.warmth * 0.5;
  const tint = a.tint ? hexToRgb(a.tint) : null;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    let r = (data[i] - 128) * c + 128 + bright + warm;
    let g = (data[i + 1] - 128) * c + 128 + bright;
    let b = (data[i + 2] - 128) * c + 128 + bright - warm;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = lum + (r - lum) * sat;
    g = lum + (g - lum) * sat;
    b = lum + (b - lum) * sat;
    if (a.invert) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }
    if (tint) {
      const l = Math.min(1, Math.max(0, (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255));
      r = tint[0] + (255 - tint[0]) * l;
      g = tint[1] + (255 - tint[1]) * l;
      b = tint[2] + (255 - tint[2]) * l;
    }
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

/** Unsharp mask with the four neighbours. */
function sharpen(px: Pixels, amount: number): void {
  const { data, width: w, height: h } = px;
  const src = new Uint8ClampedArray(data);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      if (!src[i + 3]) continue;
      for (let k = 0; k < 3; k++) {
        // A see-through neighbour has no colour of its own: use this pixel's.
        const at = (j: number) => (src[j - k + 3] ? src[j] : src[i + k]);
        const mean = (at(i + k - 4) + at(i + k + 4) + at(i + k - w * 4) + at(i + k + w * 4)) / 4;
        data[i + k] = src[i + k] + (src[i + k] - mean) * amount * 2;
      }
    }
  }
}

/** The part of the picture that is not empty margin, as fractions; null when it is all (or not) empty. */
export function contentRect(px: Pixels): Rect | null {
  const { data, width: w, height: h } = px;
  const bg = cornerColor(px);
  const filled = (i: number) => data[i + 3] > 12 && (!bg || distance(data, i, bg) > 5);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled((y * w + x) * 4)) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  if (x1 < 0) return null;
  // One pixel of air so soft edges are not cut.
  x0 = Math.max(0, x0 - 1);
  y0 = Math.max(0, y0 - 1);
  x1 = Math.min(w - 1, x1 + 1);
  y1 = Math.min(h - 1, y1 + 1);
  if (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1) return null;
  return { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h };
}
