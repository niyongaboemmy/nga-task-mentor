import { describe, expect, it } from "vitest";
import {
  FULL, fitRatio, flip, fromSource, initialState, insideCrop, moveCrop, naturalSize, newHistory, orientedSize, outputSize, push, redo, resizeCrop, rotate90, scaleFor, straighten, toSource, undo,
  type EditState,
} from "../components/imageStudio/model";
import { applyAdjust, contentRect, cornerColor, removeBackground, type Pixels } from "../components/imageStudio/pixels";
import { NO_ADJUST } from "../components/imageStudio/model";
import { logoSizePatch } from "../vendor/report-card-engine";

const SRC = { w: 400, h: 200 };
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 5);
  expect(a.y).toBeCloseTo(b.y, 5);
};

describe("image studio: geometry", () => {
  it("maps points to the source and back in any pose", () => {
    for (const quarter of [0, 1, 2, 3] as const)
      for (const flipH of [false, true])
        for (const deg of [0, 12, -30]) {
          const s = { ...initialState(), quarter, flipH, flipV: quarter === 2, straighten: deg };
          near(fromSource(SRC, s, toSource(SRC, s, { x: 0.2, y: 0.7 })), { x: 0.2, y: 0.7 });
        }
  });

  it("turns the crop and the drawings with the picture", () => {
    const s: EditState = { ...initialState(), crop: { x: 0, y: 0, w: 0.5, h: 0.25 }, strokes: [{ id: 1, mode: "pen", color: "#000000", size: 0.1, points: [{ x: 0.1, y: 0.2 }] }] };
    const r = rotate90(SRC, s, 1);
    expect(orientedSize(SRC, r).w).toBeCloseTo(200);
    // The top left corner of the picture is now its top right.
    expect(r.crop).toEqual({ x: 0.75, y: 0, w: 0.25, h: 0.5 });
    near(r.strokes[0].points[0], { x: 0.8, y: 0.1 });
    let back = r;
    for (let i = 0; i < 3; i++) back = rotate90(SRC, back, 1);
    expect(back.crop).toEqual(s.crop);
  });

  it("mirrors what is on screen, also when turned and straightened", () => {
    const s: EditState = { ...initialState(), quarter: 1, straighten: 10, crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } };
    const m = flip(SRC, s, "h");
    expect(m.straighten).toBe(-10);
    expect(m.crop.x).toBeCloseTo(0.6, 5);
    expect(m.crop.y).toBeCloseTo(0.2, 5);
    expect(flip(SRC, m, "h").crop.x).toBeCloseTo(0.1, 5);
  });

  it("a full crop stays exactly full through turns and flips", () => {
    let s = initialState();
    s = flip(SRC, rotate90(SRC, flip(SRC, s, "h"), 1), "v");
    expect(s.crop).toEqual(FULL);
  });

  it("the inside crop has no empty corner", () => {
    const s = straighten(SRC, initialState(), 20);
    const c = insideCrop(SRC, s);
    for (const [x, y] of [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]]) {
      const p = toSource(SRC, s, { x, y });
      expect(Math.abs(p.x)).toBeLessThanOrEqual(SRC.w / 2 + 1e-6);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(SRC.h / 2 + 1e-6);
    }
  });
});

describe("image studio: crop, size and history", () => {
  it("keeps the crop inside the picture and at its ratio", () => {
    expect(moveCrop({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, 1, -1)).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
    expect(resizeCrop(FULL, "se", -0.5, -0.25, null)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.75 });
    for (const h of ["n", "e", "s", "w", "ne", "nw", "se", "sw"] as const) {
      const r = resizeCrop({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, h, 0.9, 0.9, 1);
      expect(r.w / r.h).toBeCloseTo(1, 6);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(fitRatio(FULL, 0.5)).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
  });

  it("sizes the file from the crop, the space around it and the limit", () => {
    const s: EditState = { ...initialState(), crop: { x: 0, y: 0, w: 0.5, h: 1 }, frame: { ...initialState().frame, padding: 10 } };
    expect(naturalSize(SRC, s).w).toBeCloseTo(240);
    expect(outputSize(SRC, s, 1000)).toEqual({ w: 240, h: 240 });
    const wide = { ...initialState(), scale: scaleFor(SRC, initialState(), "w", 800, true, 1000) };
    expect(outputSize(SRC, wide, 1000)).toEqual({ w: 800, h: 400 });
    const free = { ...initialState(), scale: scaleFor(SRC, initialState(), "h", 400, false, 1000) };
    expect(outputSize(SRC, free, 1000)).toEqual({ w: 400, h: 400 });
    expect(outputSize(SRC, { ...initialState(), scale: { x: 9, y: 9 } }, 1000)).toEqual({ w: 1000, h: 500 });
  });

  it("makes one undo step of a drag", () => {
    const a = { ...initialState(), opacity: 80 };
    const b = { ...initialState(), opacity: 60 };
    let h = push(push(newHistory(), a, "opacity", 1000), b, "opacity", 1200);
    expect(h.past).toHaveLength(1);
    h = undo(h);
    expect(h.present.opacity).toBe(100);
    expect(redo(h).present.opacity).toBe(60);
    expect(push(push(newHistory(), a, "opacity", 1000), b, "opacity", 5000).past).toHaveLength(2);
  });
});

/** A white 10 x 10 picture with a black ring (3..6) around one white pixel pair. */
function ring(): Pixels {
  const data = new Uint8ClampedArray(400).fill(255);
  const set = (x: number, y: number) => data.set([0, 0, 0, 255], (y * 10 + x) * 4);
  for (let i = 3; i <= 6; i++) {
    set(i, 3);
    set(i, 6);
    set(3, i);
    set(6, i);
  }
  return { data, width: 10, height: 10 };
}
const alpha = (p: Pixels, x: number, y: number) => p.data[(y * 10 + x) * 4 + 3];

describe("image studio: pixels", () => {
  it("removes the background from the edges, and inside only when asked", () => {
    const cut = { on: true, color: null, tolerance: 18, everywhere: false };
    const p = ring();
    expect(cornerColor(p)).toEqual([255, 255, 255]);
    expect(removeBackground(p, cut)).toBe(true);
    expect([alpha(p, 0, 0), alpha(p, 3, 3), alpha(p, 4, 4)]).toEqual([0, 255, 255]);
    const all = ring();
    removeBackground(all, { ...cut, everywhere: true });
    expect([alpha(all, 3, 3), alpha(all, 4, 4)]).toEqual([255, 0]);
  });

  it("finds the content inside white or see-through margins", () => {
    const want = { x: 0.2, y: 0.2, w: 0.6, h: 0.6 };
    expect(contentRect(ring())).toEqual(want);
    const p = ring();
    removeBackground(p, { on: true, color: null, tolerance: 18, everywhere: false });
    expect(contentRect(p)).toEqual(want);
    expect(contentRect({ data: new Uint8ClampedArray(400).fill(255), width: 10, height: 10 })).toBeNull();
  });

  it("redraws dark parts in one colour and leaves white alone", () => {
    const p = ring();
    applyAdjust(p, { ...NO_ADJUST, tint: "#2563eb" });
    expect(Array.from(p.data.slice((3 * 10 + 3) * 4, (3 * 10 + 3) * 4 + 4))).toEqual([37, 99, 235, 255]);
    expect(Array.from(p.data.slice(0, 4))).toEqual([255, 255, 255, 255]);
  });
});

describe("logo size on the card", () => {
  it("grows both limits, so a wide logo gets larger too", () => {
    expect(logoSizePatch(64)).toEqual({ logo_height: 64, logo_max_width: 200 });
    expect(logoSizePatch(128)).toEqual({ logo_height: 128, logo_max_width: 400 });
    expect(logoSizePatch(999)).toEqual({ logo_height: 220, logo_max_width: 480 });
  });
});
