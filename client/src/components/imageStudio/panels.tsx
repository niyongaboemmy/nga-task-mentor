/** The Image Studio's tool panels. Each gets the state and one way to change it. */
import { useState } from "react";
import {
  Circle,
  Crop as CropIcon,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Link2,
  Pipette,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  Unlink2,
} from "lucide-react";
import {
  FULL,
  NO_ADJUST,
  fitRatio,
  flip,
  insideCrop,
  orientedSize,
  outputSize,
  rotate90,
  scaleFor,
  straighten,
  type Adjust,
  type EditState,
  type Size,
  type Stroke,
  type TextItem,
  ASPECTS,
  ratioOf,
  type AspectOption,
} from "./model";
import { ColorRow, FIELD, Group, IconPill, PILL, PILL_OFF, Pill, Slider, Switch } from "./controls";

export interface PanelProps {
  src: Size;
  state: EditState;
  /** `key` joins a drag into one undo step. */
  edit: (next: EditState, key?: string) => void;
}


export function CropPanel({ src, state, edit, aspect, setAspect, onTrim }: PanelProps & { aspect: AspectOption; setAspect: (a: AspectOption) => void; onTrim: () => void }) {
  return (
    <div className="space-y-6">
      <Group title="Cut empty edges" hint="Finds the empty space around the picture and crops it away, so a logo fills its place.">
        <button type="button" onClick={onTrim} className={`${PILL} w-full border-blue-600 bg-blue-600 text-white hover:bg-blue-700`}>
          <Scissors size={15} aria-hidden /> Trim the edges
        </button>
      </Group>
      <Group title="Shape" hint="Drag the frame or its handles on the picture.">
        <div className="flex flex-wrap gap-1.5">
          {ASPECTS.map((a) => (
            <Pill
              key={a.id}
              on={aspect.id === a.id}
              onClick={() => {
                setAspect(a);
                const r = ratioOf(src, state, a);
                if (r) edit({ ...state, crop: fitRatio(a.value === -1 ? FULL : state.crop, r) });
              }}
            >
              {a.label}
            </Pill>
          ))}
        </div>
      </Group>
      <Group title="Turn and flip">
        <div className="grid grid-cols-2 gap-1.5">
          <Pill onClick={() => edit(rotate90(src, state, -1))}>
            <RotateCcw size={15} aria-hidden /> Left
          </Pill>
          <Pill onClick={() => edit(rotate90(src, state, 1))}>
            <RotateCw size={15} aria-hidden /> Right
          </Pill>
          <Pill onClick={() => edit(flip(src, state, "h"))}>
            <FlipHorizontal2 size={15} aria-hidden /> Mirror
          </Pill>
          <Pill onClick={() => edit(flip(src, state, "v"))}>
            <FlipVertical2 size={15} aria-hidden /> Upside down
          </Pill>
        </div>
        <Slider label="Straighten" value={state.straighten} min={-45} max={45} step={0.5} unit="°" onChange={(v) => edit(straighten(src, state, v), "straighten")} />
        {state.straighten ? (
          <Pill className="w-full" onClick={() => edit({ ...state, crop: insideCrop(src, state) })}>
            <CropIcon size={15} aria-hidden /> Cut the empty corners
          </Pill>
        ) : null}
      </Group>
      {state.crop.w < 1 || state.crop.h < 1 ? (
        <Pill className="w-full" onClick={() => edit({ ...state, crop: { ...FULL } })}>
          <RotateCcw size={15} aria-hidden /> Show the whole picture again
        </Pill>
      ) : null}
    </div>
  );
}

function PxField({ label, value, max, onCommit }: { label: string; value: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const n = Number(draft);
    if (draft !== null && draft.trim() && Number.isFinite(n) && n >= 1 && Math.round(n) !== value) onCommit(n);
    setDraft(null);
  };
  return (
    <label className="block min-w-0 flex-1 text-xs text-gray-500 dark:text-gray-400">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className={`${FIELD} mt-1 tabular-nums`}
      />
    </label>
  );
}

export function ResizePanel({ src, state, edit, maxPx }: PanelProps & { maxPx: number }) {
  const [lock, setLock] = useState(Math.abs(state.scale.x - state.scale.y) < 1e-6);
  const out = outputSize(src, state, maxPx);
  const set = (side: "w" | "h", px: number) => edit({ ...state, scale: scaleFor(src, state, side, px, lock, maxPx) });
  const all = (k: number) => edit({ ...state, scale: { x: k, y: k } });
  return (
    <div className="space-y-6">
      <Group title="Size in pixels" hint={`Up to ${maxPx} px on a side.`}>
        <div className="flex items-end gap-1.5">
          <PxField label="Width" value={out.w} max={maxPx} onCommit={(v) => set("w", v)} />
          <IconPill
            label={lock ? "Proportions kept. Click to change width and height separately" : "Keep the proportions"}
            aria-pressed={lock}
            onClick={() => {
              if (!lock) all(Math.max(state.scale.x, state.scale.y));
              setLock(!lock);
            }}
            className={lock ? "!text-blue-600 dark:!text-blue-300" : ""}
          >
            {lock ? <Link2 size={15} aria-hidden /> : <Unlink2 size={15} aria-hidden />}
          </IconPill>
          <PxField label="Height" value={out.h} max={maxPx} onCommit={(v) => set("h", v)} />
        </div>
      </Group>
      <Group title="Quick sizes">
        <div className="flex flex-wrap gap-1.5">
          {[0.25, 0.5, 1, 1.5, 2].map((k) => (
            <Pill key={k} on={state.scale.x === k && state.scale.y === k} onClick={() => all(k)}>
              {k * 100}%
            </Pill>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">Making a small picture bigger does not add detail. To make a logo look bigger, trim its edges instead.</p>
      </Group>
    </div>
  );
}

const LOOKS: Array<{ id: string; label: string; adjust: Partial<Adjust> }> = [
  { id: "original", label: "Original", adjust: {} },
  { id: "vivid", label: "Vivid", adjust: { contrast: 12, saturation: 35 } },
  { id: "crisp", label: "Crisp", adjust: { contrast: 18, sharpness: 45 } },
  { id: "bw", label: "Black and white", adjust: { saturation: -100 } },
  { id: "ink", label: "Clean ink", adjust: { saturation: -100, contrast: 60, brightness: 18 } },
  { id: "warm", label: "Warm", adjust: { warmth: 35 } },
  { id: "cool", label: "Cool", adjust: { warmth: -35 } },
];

export function AdjustPanel({ state, edit }: PanelProps) {
  const a = state.adjust;
  const set = (patch: Partial<Adjust>, key?: string) => edit({ ...state, adjust: { ...a, ...patch } }, key);
  const looks = (l: (typeof LOOKS)[number]) => JSON.stringify({ ...NO_ADJUST, ...l.adjust }) === JSON.stringify(a);
  return (
    <div className="space-y-6">
      <Group title="Looks">
        <div className="flex flex-wrap gap-1.5">
          {LOOKS.map((l) => (
            <Pill key={l.id} on={looks(l)} onClick={() => edit({ ...state, adjust: { ...NO_ADJUST, ...l.adjust } })}>
              {l.label}
            </Pill>
          ))}
        </div>
      </Group>
      <Group title="Light and colour">
        {(
          [
            ["brightness", "Brightness", -100],
            ["contrast", "Contrast", -100],
            ["saturation", "Colour strength", -100],
            ["warmth", "Warmth", -100],
            ["sharpness", "Sharpness", 0],
          ] as const
        ).map(([k, label, min]) => (
          <Slider key={k} label={label} value={a[k]} min={min} max={100} onChange={(v) => set({ [k]: v }, k)} />
        ))}
        <Slider label="Opacity" value={state.opacity} min={5} max={100} neutral={100} unit="%" onChange={(v) => edit({ ...state, opacity: v }, "opacity")} />
        <Switch label="Invert the colours" checked={a.invert} onChange={(v) => set({ invert: v })} />
      </Group>
      <Group title="One colour" hint="Redraws the dark parts in a single colour. Good for signatures, stamps and plain logos.">
        <ColorRow label="Ink colour" value={a.tint} none="Off" onChange={(c) => set({ tint: c }, "tint")} />
      </Group>
    </div>
  );
}

export function BackgroundPanel({ state, edit, picking, setPicking, found }: PanelProps & { picking: boolean; setPicking: (v: boolean) => void; found: boolean }) {
  const c = state.cutout;
  const f = state.frame;
  const cut = (patch: Partial<typeof c>, key?: string) => edit({ ...state, cutout: { ...c, ...patch } }, key);
  return (
    <div className="space-y-6">
      <Group title="Remove the background" hint="Makes a plain background see-through, for example the white box around a logo or a scanned signature.">
        <Switch label="Remove it" checked={c.on} onChange={(v) => cut({ on: v })} />
        {c.on ? (
          <>
            {!found && !c.color ? (
              <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                No single background colour was found in the corners. Pick the colour on the picture.
              </p>
            ) : null}
            <Slider label="How much" value={c.tolerance} min={1} max={70} neutral={18} onChange={(v) => cut({ tolerance: v }, "tolerance")} />
            <Switch label="Also inside the picture" hint="Removes the colour everywhere, such as inside letters." checked={c.everywhere} onChange={(v) => cut({ everywhere: v })} />
            <div className="flex items-center gap-1.5">
              <Pill on={picking} onClick={() => setPicking(!picking)}>
                <Pipette size={15} aria-hidden /> {picking ? "Click on the picture" : "Pick the colour"}
              </Pill>
              {c.color ? (
                <>
                  <span className="h-6 w-6 rounded-full border border-gray-300 dark:border-white/20" style={{ background: c.color }} aria-label={`Removing ${c.color}`} role="img" />
                  <Pill onClick={() => cut({ color: null })}>Automatic</Pill>
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </Group>
      <Group title="Background colour" hint="Put behind the picture and the space around it.">
        <ColorRow label="Background" value={f.background || null} none="See-through" onChange={(v) => edit({ ...state, frame: { ...f, background: v ?? "" } }, "bg")} />
      </Group>
    </div>
  );
}

export function FramePanel({ src, state, edit }: PanelProps) {
  const f = state.frame;
  const set = (patch: Partial<typeof f>, key?: string) => edit({ ...state, frame: { ...f, ...patch } }, key);
  const round = () => {
    const o = orientedSize(src, state);
    edit({ ...state, crop: fitRatio(state.crop, o.h / o.w), frame: { ...f, radius: 100 } });
  };
  return (
    <div className="space-y-6">
      <Group title="Space and corners">
        <Slider label="Space around" value={f.padding} min={0} max={40} unit="%" onChange={(v) => set({ padding: v }, "padding")} />
        <Slider label="Round corners" value={f.radius} min={0} max={100} unit="%" onChange={(v) => set({ radius: v }, "radius")} />
        <Pill className="w-full" onClick={round}>
          <Circle size={15} aria-hidden /> Make it a circle
        </Pill>
      </Group>
      <Group title="Border">
        <Slider label="Width" value={f.border} min={0} max={12} step={0.5} unit="%" onChange={(v) => set({ border: v }, "border")} />
        {f.border > 0 ? <ColorRow label="Border" value={f.borderColor} onChange={(v) => v && set({ borderColor: v }, "borderColor")} /> : null}
      </Group>
    </div>
  );
}

export interface Brush {
  mode: Stroke["mode"];
  color: string;
  size: number;
}

export function DrawPanel({ state, edit, brush, setBrush }: PanelProps & { brush: Brush; setBrush: (b: Brush) => void }) {
  return (
    <div className="space-y-6">
      <Group title="Brush" hint="Draw on the picture, or rub parts of it out.">
        <div className="grid grid-cols-2 gap-1.5">
          <Pill on={brush.mode === "erase"} onClick={() => setBrush({ ...brush, mode: "erase" })}>
            <Eraser size={15} aria-hidden /> Rub out
          </Pill>
          <Pill on={brush.mode === "pen"} onClick={() => setBrush({ ...brush, mode: "pen" })}>
            Draw
          </Pill>
        </div>
        <Slider label="Brush size" value={Math.round(brush.size * 1000) / 10} min={0.3} max={20} step={0.1} neutral={3} unit="%" onChange={(v) => setBrush({ ...brush, size: v / 100 })} />
        {brush.mode === "pen" ? <ColorRow label="Brush colour" value={brush.color} onChange={(v) => v && setBrush({ ...brush, color: v })} /> : null}
      </Group>
      {state.strokes.length ? (
        <Pill className="w-full" onClick={() => edit({ ...state, strokes: [] })}>
          <Trash2 size={15} aria-hidden /> Remove all brush strokes
        </Pill>
      ) : null}
    </div>
  );
}

export function TextPanel({ state, edit, active, setActive, nextId }: PanelProps & { active: number | null; setActive: (id: number | null) => void; nextId: () => number }) {
  const t = state.texts.find((x) => x.id === active) ?? null;
  const set = (patch: Partial<TextItem>, key?: string) => t && edit({ ...state, texts: state.texts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) }, key);
  const add = () => {
    const id = nextId();
    const c = state.crop;
    edit({ ...state, texts: [...state.texts, { id, text: "Text", x: c.x + c.w / 2, y: c.y + c.h / 2, color: "#111827", size: 0.08, bold: true }] });
    setActive(id);
  };
  return (
    <div className="space-y-6">
      <button type="button" onClick={add} className={`${PILL} ${PILL_OFF} w-full`}>
        <Plus size={15} aria-hidden /> Add text
      </button>
      {state.texts.length > 1 ? (
        <div className="flex flex-wrap gap-1.5">
          {state.texts.map((x) => (
            <Pill key={x.id} on={x.id === active} onClick={() => setActive(x.id)} className="max-w-full">
              <span className="max-w-[10rem] truncate">{x.text || "(empty)"}</span>
            </Pill>
          ))}
        </div>
      ) : null}
      {t ? (
        <Group title="This text" hint="Drag it on the picture to move it.">
          <textarea
            value={t.text}
            rows={2}
            maxLength={200}
            aria-label="Text"
            onChange={(e) => set({ text: e.target.value }, `text-${t.id}`)}
            className={`${FIELD} h-auto resize-y py-2`}
          />
          <Slider label="Text size" value={Math.round(t.size * 1000) / 10} min={1} max={40} step={0.5} neutral={8} unit="%" onChange={(v) => set({ size: v / 100 }, `size-${t.id}`)} />
          <ColorRow label="Text colour" value={t.color} onChange={(v) => v && set({ color: v }, `color-${t.id}`)} />
          <Switch label="Bold" checked={t.bold} onChange={(v) => set({ bold: v })} />
          <Pill
            className="w-full"
            onClick={() => {
              edit({ ...state, texts: state.texts.filter((x) => x.id !== t.id) });
              setActive(null);
            }}
          >
            <Trash2 size={15} aria-hidden /> Remove this text
          </Pill>
        </Group>
      ) : (
        <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">{state.texts.length ? "Pick a text to change it." : "Add a name, a date or a label on top of the picture."}</p>
      )}
    </div>
  );
}
