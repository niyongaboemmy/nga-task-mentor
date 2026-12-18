/**
 * The picture being edited: live canvas on a checkerboard, the crop frame
 * with its handles, and the pointer work of the brush, the texts and the
 * colour picker. Everything it reports is in oriented-box fractions.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  moveCrop,
  naturalSize,
  orientedSize,
  resizeCrop,
  type EditState,
  type Handle,
  type Pt,
  type Rect,
  type Stroke,
} from "./model";
import { renderOriented, renderResult, type LoadedImage } from "./render";

export type Backdrop = "checker" | "white" | "dark";
export type StageMode = "view" | "crop" | "draw" | "text" | "pick";

const HANDLES: Array<{ h: Handle; pos: string; cursor: string; label: string }> = [
  { h: "nw", pos: "left-0 top-0", cursor: "nwse-resize", label: "top left" },
  { h: "n", pos: "left-1/2 top-0", cursor: "ns-resize", label: "top" },
  { h: "ne", pos: "left-full top-0", cursor: "nesw-resize", label: "top right" },
  { h: "e", pos: "left-full top-1/2", cursor: "ew-resize", label: "right" },
  { h: "se", pos: "left-full top-full", cursor: "nwse-resize", label: "bottom right" },
  { h: "s", pos: "left-1/2 top-full", cursor: "ns-resize", label: "bottom" },
  { h: "sw", pos: "left-0 top-full", cursor: "nesw-resize", label: "bottom left" },
  { h: "w", pos: "left-0 top-1/2", cursor: "ew-resize", label: "left" },
];

const BACKDROP: Record<Backdrop, React.CSSProperties> = {
  checker: { backgroundColor: "#fff", backgroundImage: "repeating-conic-gradient(#e5e7eb 0% 25%, transparent 0% 50%)", backgroundSize: "18px 18px" },
  white: { background: "#fff" },
  dark: { background: "#1f2937" },
};

interface Props {
  img: LoadedImage;
  pic: HTMLCanvasElement;
  state: EditState;
  mode: StageMode;
  backdrop: Backdrop;
  /** 1 = fits the space. */
  zoom: number;
  ratio: number | null;
  brush: { mode: Stroke["mode"]; color: string; size: number };
  activeText: number | null;
  onCrop: (r: Rect) => void;
  onStroke: (points: Pt[]) => void;
  onMoveText: (id: number, p: Pt) => void;
  onPickText: (id: number | null) => void;
  onPickColor: (p: Pt) => void;
}

export default function Stage(p: Props) {
  const { img, pic, state, mode, zoom } = p;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [line, setLine] = useState<Pt[] | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const read = () => setRoom({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The crop tool and the colour picker show the whole picture; the other tools the result.
  const whole = mode === "crop" || mode === "pick";
  const natural = naturalSize(img.size, state);
  const oriented = orientedSize(img.size, state);
  const shape = useMemo(
    () => (whole ? { w: oriented.w, h: oriented.h } : { w: natural.w * state.scale.x, h: natural.h * state.scale.y }),
    [whole, oriented.w, oriented.h, natural.w, natural.h, state.scale.x, state.scale.y],
  );
  const gap = room.w < 520 ? 40 : 72;
  const fit = Math.max(0.01, Math.min((room.w - gap) / shape.w, (room.h - gap) / shape.h));
  const view = { w: Math.max(1, shape.w * fit * zoom), h: Math.max(1, shape.h * fit * zoom) };

  const shown = useMemo<EditState>(
    () => (line ? { ...state, strokes: [...state.strokes, { id: -1, mode: p.brush.mode, color: p.brush.color, size: p.brush.size, points: line }] } : state),
    [state, line, p.brush.mode, p.brush.color, p.brush.size],
  );

  useEffect(() => {
    const el = canvas.current;
    if (!el || !room.w) return;
    const frame = requestAnimationFrame(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const k = Math.min(1, 1800 / (Math.max(view.w, view.h) * dpr));
      const out = { w: Math.max(1, Math.round(view.w * dpr * k)), h: Math.max(1, Math.round(view.h * dpr * k)) };
      const src = whole ? renderOriented(pic, img.size, shown, Math.max(out.w, out.h)) : renderResult(pic, img.size, shown, out);
      el.width = src.width;
      el.height = src.height;
      el.getContext("2d")?.drawImage(src, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [pic, img, shown, whole, view.w, view.h, room.w]);

  /** Pointer position as an oriented-box fraction. */
  const at = (e: { clientX: number; clientY: number }): Pt => {
    const r = box.current!.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (whole) return { x, y };
    return {
      x: state.crop.x + ((x * natural.w - natural.pad) / natural.cw) * state.crop.w,
      y: state.crop.y + ((y * natural.h - natural.pad) / natural.ch) * state.crop.h,
    };
  };
  /** Oriented-box fraction -> % of the visible picture. */
  const place = (q: Pt): Pt => ({
    x: ((natural.pad + ((q.x - state.crop.x) / state.crop.w) * natural.cw) / natural.w) * 100,
    y: ((natural.pad + ((q.y - state.crop.y) / state.crop.h) * natural.ch) / natural.h) * 100,
  });

  /** Follow the pointer until it is released, wherever it goes. */
  const drag = (e: React.PointerEvent, move: (ev: PointerEvent) => void, end?: () => void) => {
    e.preventDefault();
    const id = e.pointerId;
    const onMove = (ev: PointerEvent) => ev.pointerId === id && move(ev);
    const stop = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      end?.();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  const startCrop = (e: React.PointerEvent, handle: Handle | null) => {
    e.stopPropagation();
    const from = at(e);
    const start = state.crop;
    drag(e, (ev) => {
      const q = at(ev);
      p.onCrop(handle ? resizeCrop(start, handle, q.x - from.x, q.y - from.y, p.ratio) : moveCrop(start, q.x - from.x, q.y - from.y));
    });
  };
  const nudge = (e: React.KeyboardEvent, handle: Handle | null) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    p.onCrop(handle ? resizeCrop(state.crop, handle, d[0], d[1], p.ratio) : moveCrop(state.crop, d[0], d[1]));
  };

  const onBoxDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (mode === "pick") {
      p.onPickColor(at(e));
      return;
    }
    if (mode === "text") p.onPickText(null);
    if (mode !== "draw") return;
    let points = [at(e)];
    setLine(points);
    drag(
      e,
      (ev) => {
        const q = at(ev);
        const last = points[points.length - 1];
        if (Math.hypot(q.x - last.x, q.y - last.y) < 0.002) return;
        points = [...points, q];
        setLine(points);
      },
      () => {
        setLine(null);
        p.onStroke(points);
      },
    );
  };

  const c = state.crop;
  return (
    <div ref={wrap} className="relative h-full w-full overflow-auto overscroll-contain bg-gray-100 dark:bg-black" data-testid="image-studio-stage">
      <div className="grid min-h-full min-w-full place-items-center" style={{ width: view.w + gap, height: view.h + gap }}>
        <div
          ref={box}
          onPointerDown={onBoxDown}
          className="relative select-none"
          style={{
            width: view.w,
            height: view.h,
            ...BACKDROP[p.backdrop],
            touchAction: mode === "view" ? "auto" : "none",
            cursor: mode === "draw" || mode === "pick" ? "crosshair" : undefined,
          }}
        >
          <canvas ref={canvas} role="img" aria-label="Picture being edited" className="absolute inset-0 h-full w-full" />

          {mode === "crop" ? (
            <>
              {/* The part that will be cut off */}
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <div
                  className="absolute outline outline-[9999px] outline-black/50"
                  style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}
                />
              </div>
              <div
                role="group"
                tabIndex={0}
                aria-label="Crop area. Arrow keys move it."
                data-testid="crop-area"
                onPointerDown={(e) => startCrop(e, null)}
                onKeyDown={(e) => nudge(e, null)}
                className="absolute cursor-move border-2 border-blue-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
                style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}
              >
                {[1, 2].map((i) => (
                  <span key={i} className="pointer-events-none absolute inset-y-0 w-px bg-blue-400/50" style={{ left: `${(i * 100) / 3}%` }} />
                ))}
                {[1, 2].map((i) => (
                  <span key={i} className="pointer-events-none absolute inset-x-0 h-px bg-blue-400/50" style={{ top: `${(i * 100) / 3}%` }} />
                ))}
                {HANDLES.map((h) => (
                  <button
                    key={h.h}
                    type="button"
                    aria-label={`Drag the ${h.label} of the crop`}
                    data-testid={`crop-${h.h}`}
                    onPointerDown={(e) => startCrop(e, h.h)}
                    onKeyDown={(e) => nudge(e, h.h)}
                    className={`absolute ${h.pos} grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400`}
                    style={{ cursor: h.cursor, touchAction: "none" }}
                  >
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-white bg-blue-600" />
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {mode === "text"
            ? state.texts.map((t) => {
                const q = place(t);
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={`Move the text "${t.text}"`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      p.onPickText(t.id);
                      const from = at(e);
                      drag(e, (ev) => {
                        const n = at(ev);
                        p.onMoveText(t.id, { x: t.x + n.x - from.x, y: t.y + n.y - from.y });
                      });
                    }}
                    onKeyDown={(e) => {
                      const d = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
                      if (!d) return;
                      e.preventDefault();
                      p.onMoveText(t.id, { x: t.x + d[0], y: t.y + d[1] });
                    }}
                    className={`absolute grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 cursor-move place-items-center rounded-full border-2 focus:outline-none ${
                      p.activeText === t.id ? "border-blue-600 bg-blue-500/15" : "border-dashed border-blue-400/70"
                    }`}
                    style={{ left: `${q.x}%`, top: `${q.y}%`, touchAction: "none" }}
                  />
                );
              })
            : null}
        </div>
      </div>
    </div>
  );
}
