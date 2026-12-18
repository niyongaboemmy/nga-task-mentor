/**
 * Image Studio: a full-screen editor for any picture of the app. Crop, trim,
 * turn, resize, colours, background removal, frame, brush and text, all
 * undoable and none of them touching the original until Save.
 *
 * It knows nothing about where the picture lives. The caller gives a source
 * and gets back a finished file in onSave, with the places the person chose
 * to save it to (`destinations`). An `extraTool` adds the caller's own panel,
 * such as the size of a logo on the report card.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Brush as BrushIcon,
  Check,
  Crop,
  Download,
  Eye,
  Frame as FrameIcon,
  ImagePlus,
  Layers,
  Loader2,
  Maximize,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  Scaling,
  SlidersHorizontal,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { ASPECTS, initialState, isEdited, newHistory, outputSize, push, ratioOf, redo, undo, type AspectOption, type EditState, type History, type Pt } from "./model";
import { colorAt, encode, loadImage, processBase, processKey, renderResult, trimCrop, type Encoded, type LoadedImage, type OutputFormat } from "./render";
import { cornerColor } from "./pixels";
import Stage, { type Backdrop, type StageMode } from "./Stage";
import { AdjustPanel, BackgroundPanel, CropPanel, DrawPanel, FramePanel, ResizePanel, TextPanel, type Brush } from "./panels";
import { IconPill, PILL, Pill, Slider } from "./controls";

export interface ImageStudioDestination {
  id: string;
  label: string;
  hint?: string;
  defaultOn?: boolean;
  /** Destinations of one group exclude each other (radio buttons); without it, a tick box. */
  group?: string;
}

export interface ImageStudioExtraTool {
  id: string;
  label: string;
  icon: ReactNode;
  /** True when the panel's own settings differ from what is saved. */
  changed: boolean;
  /** `preview` is the edited picture as an image address (null while it is drawn). */
  render: (ctx: { preview: string | null; width: number; height: number }) => ReactNode;
}

export interface ImageStudioResult extends Encoded {
  /** False when only the extra tool's settings changed: the picture is the one that was opened. */
  imageChanged: boolean;
  destinations: string[];
}

export interface ImageStudioProps {
  /** What to edit: a file, or an address the browser may read. */
  source: Blob | string;
  /** The picture is not saved anywhere yet (a fresh upload), so it can be saved without a change. */
  isNew?: boolean;
  title: string;
  fileName?: string;
  /** Shown under the title, e.g. where the picture is used. */
  subtitle?: string;
  formats?: OutputFormat[];
  maxPx?: number;
  maxBytes?: number;
  destinations?: ImageStudioDestination[];
  extraTool?: ImageStudioExtraTool;
  /** Open on this tool. */
  initialTool?: ToolId | string;
  saveLabel?: string;
  /** Save the picture. Throw to keep the studio open with the message shown. */
  onSave: (result: ImageStudioResult) => Promise<void>;
  onClose: () => void;
}

export type ToolId = "crop" | "resize" | "adjust" | "background" | "frame" | "draw" | "text";
const TOOLS: Array<{ id: ToolId; label: string; icon: ReactNode }> = [
  { id: "crop", label: "Crop", icon: <Crop size={19} aria-hidden /> },
  { id: "resize", label: "Resize", icon: <Scaling size={19} aria-hidden /> },
  { id: "adjust", label: "Colours", icon: <SlidersHorizontal size={19} aria-hidden /> },
  { id: "background", label: "Background", icon: <Layers size={19} aria-hidden /> },
  { id: "frame", label: "Frame", icon: <FrameIcon size={19} aria-hidden /> },
  { id: "draw", label: "Brush", icon: <BrushIcon size={19} aria-hidden /> },
  { id: "text", label: "Text", icon: <Type size={19} aria-hidden /> },
];
const ALL_FORMATS: OutputFormat[] = ["png", "jpeg", "webp"];
const FORMAT_LABEL: Record<OutputFormat, string> = { png: "PNG", jpeg: "JPG", webp: "WebP" };
const ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml,image/gif";

const bytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function defaultPicks(list: ImageStudioDestination[]): string[] {
  const on = list.filter((d) => d.defaultOn).map((d) => d.id);
  for (const g of new Set(list.map((d) => d.group).filter(Boolean))) {
    const members = list.filter((d) => d.group === g);
    if (!members.some((d) => on.includes(d.id))) on.push(members[0].id);
  }
  return on;
}

export default function ImageStudio({
  source,
  isNew = false,
  title,
  fileName = "image",
  subtitle,
  formats = ALL_FORMATS,
  maxPx = 2400,
  maxBytes = 5 * 1024 * 1024,
  destinations = [],
  extraTool,
  initialTool = "crop",
  saveLabel = "Save",
  onSave,
  onClose,
}: ImageStudioProps) {
  const [current, setCurrent] = useState<{ source: Blob | string; name: string; replaced: boolean }>({ source, name: fileName, replaced: isNew });
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hist, setHist] = useState<History>(() => newHistory());
  const [tool, setTool] = useState<string>(initialTool);
  const [aspect, setAspect] = useState<AspectOption>(ASPECTS[0]);
  const [brush, setBrush] = useState<Brush>({ mode: "erase", color: "#111827", size: 0.03 });
  const [activeText, setActiveText] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [before, setBefore] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [panel, setPanel] = useState<"none" | "save" | "discard">("none");
  const [saving, setSaving] = useState(false);
  const [format, setFormat] = useState<OutputFormat | "auto">("auto");
  const [quality, setQuality] = useState(90);
  const [picks, setPicks] = useState<string[]>(() => defaultPicks(destinations));
  const [estimate, setEstimate] = useState<Encoded | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const idSeq = useRef(1);

  const state = hist.present;
  const imageChanged = current.replaced || isEdited(state);
  const dirty = imageChanged || !!extraTool?.changed;

  // ── Loading ──
  useEffect(() => {
    let live = true;
    setImg(null);
    setLoadError(null);
    loadImage(current.source)
      .then((i) => live && setImg(i))
      .catch((e) => live && setLoadError(messageOf(e, "The image could not be opened.")));
    return () => {
      live = false;
    };
  }, [current.source]);

  const replaceWith = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setNotice({ text: "Choose an image file: PNG, JPG, WebP or SVG.", bad: true });
      return;
    }
    setHist(newHistory());
    setActiveText(null);
    setZoom(1);
    setCurrent({ source: f, name: f.name, replaced: true });
    setNotice({ text: "New image opened. Nothing is saved yet." });
  };

  // ── Editing ──
  const edit = useCallback((next: EditState, key?: string) => setHist((h) => push(h, next, key ?? null)), []);
  const key = processKey(state);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is everything processBase reads
  const pic = useMemo(() => (img ? processBase(img.preview, state) : null), [img, key]);
  const hasPlainBackground = useMemo(() => {
    if (!img) return false;
    const c = img.preview;
    return !!cornerColor(c.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height));
  }, [img]);

  const trim = () => {
    if (!img || !pic) return;
    const r = trimCrop(pic, img.size, state);
    if (!r) {
      setNotice({ text: "There are no empty edges to trim." });
      return;
    }
    const cut = Math.round((1 - r.w * r.h) * 100);
    setAspect(ASPECTS[0]);
    edit({ ...state, crop: r });
    setNotice({ text: `Empty edges cut: ${cut}% of the picture was blank.` });
  };

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.bad ? 8000 : 3500);
    return () => clearTimeout(t);
  }, [notice]);

  // A small copy of the result for the caller's panel.
  const extraOpen = !!extraTool && tool === extraTool.id;
  useEffect(() => {
    if (!extraOpen || !img || !pic) return;
    const t = setTimeout(() => setPreview(renderResult(pic, img.size, state, outputSize(img.size, state, 700)).toDataURL("image/png")), 60);
    return () => clearTimeout(t);
  }, [extraOpen, img, pic, state]);

  // ── Output ──
  const encodeNow = useCallback(
    () => encode(img!, state, current.name, { format, allowed: formats, quality: quality / 100, maxPx, maxBytes }),
    [img, state, current.name, format, formats, quality, maxPx, maxBytes],
  );
  useEffect(() => {
    if (panel !== "save" || !img) return;
    let live = true;
    setEstimate(null);
    const t = setTimeout(() => {
      encodeNow()
        .then((r) => live && setEstimate(r))
        .catch((e) => live && setNotice({ text: messageOf(e, "The image could not be prepared."), bad: true }));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [panel, img, encodeNow]);

  const save = async () => {
    if (!img || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const file = await encodeNow();
      await onSave({ ...file, imageChanged, destinations: picks });
    } catch (e) {
      setNotice({ text: messageOf(e, "The image could not be saved."), bad: true });
    } finally {
      setSaving(false);
    }
  };
  const download = async () => {
    if (!img) return;
    try {
      const file = await encodeNow();
      const url = URL.createObjectURL(file.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ text: `${file.name} downloaded.` });
    } catch (e) {
      setNotice({ text: messageOf(e, "The image could not be downloaded."), bad: true });
    }
  };

  const close = () => {
    if (saving) return;
    if (dirty && panel !== "discard") setPanel("discard");
    else onClose();
  };

  // ── Focus and keys ──
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // The page behind has its own shortcuts (undo, delete a block...): none of them may see these keys.
    e.stopPropagation();
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== "range";
    if (e.key === "Escape") {
      if (picking) setPicking(false);
      else if (panel !== "none") setPanel("none");
      else close();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
      e.preventDefault();
      setHist(e.shiftKey ? redo : undo);
      return;
    }
    if (e.key === "Tab" && dialog.current) {
      const f = Array.from(dialog.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]):not([hidden]), textarea, [tabindex='0']")).filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      const here = document.activeElement;
      if (e.shiftKey && (here === first || here === dialog.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && here === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const pickTool = (id: string) => {
    setTool(id);
    setPicking(false);
    setPanel("none");
  };
  const mode: StageMode = before ? "view" : picking ? "pick" : tool === "crop" ? "crop" : tool === "draw" ? "draw" : tool === "text" ? "text" : "view";
  const tools = extraTool ? [...TOOLS, { id: extraTool.id, label: extraTool.label, icon: extraTool.icon }] : TOOLS;
  const out = img ? outputSize(img.size, state, maxPx) : null;
  const props = img ? { src: img.size, state, edit } : null;

  const toolPanel = !props ? null : tool === "crop" ? (
    <CropPanel {...props} aspect={aspect} setAspect={setAspect} onTrim={trim} />
  ) : tool === "resize" ? (
    <ResizePanel {...props} maxPx={maxPx} />
  ) : tool === "adjust" ? (
    <AdjustPanel {...props} />
  ) : tool === "background" ? (
    <BackgroundPanel {...props} picking={picking} setPicking={setPicking} found={hasPlainBackground} />
  ) : tool === "frame" ? (
    <FramePanel {...props} />
  ) : tool === "draw" ? (
    <DrawPanel {...props} brush={brush} setBrush={setBrush} />
  ) : tool === "text" ? (
    <TextPanel {...props} active={activeText} setActive={setActiveText} nextId={() => idSeq.current++} />
  ) : (
    extraTool?.render({ preview, width: out!.w, height: out!.h })
  );

  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onDragOver={(e) => {
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        replaceWith(e.dataTransfer.files?.[0]);
      }}
      data-testid="image-studio"
      className="fixed inset-0 z-[9000] flex flex-col bg-white text-gray-900 focus:outline-none dark:bg-panel-dark dark:text-gray-100"
    >
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT}
        hidden
        aria-label="Choose another image"
        onChange={(e) => {
          replaceWith(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {/* Top bar */}
      <header className="flex flex-none items-center gap-2 border-b border-gray-200 px-3 py-2.5 dark:border-panel-line sm:px-4">
        <IconPill label="Close" onClick={close}>
          <X size={17} aria-hidden />
        </IconPill>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold">{title}</h2>
          <p className="truncate text-xs text-gray-500 dark:text-gray-400">
            {out ? `${out.w} × ${out.h} px` : "Opening…"}
            {subtitle ? <span className="hidden sm:inline"> · {subtitle}</span> : null}
          </p>
        </div>
        <IconPill label="Undo" disabled={!hist.past.length} onClick={() => setHist(undo)}>
          <Undo2 size={16} aria-hidden />
        </IconPill>
        <IconPill label="Redo" disabled={!hist.future.length} onClick={() => setHist(redo)}>
          <Redo2 size={16} aria-hidden />
        </IconPill>
        <IconPill label="Start over" className="hidden sm:inline-flex" disabled={!isEdited(state)} onClick={() => edit(initialState())}>
          <RotateCcw size={16} aria-hidden />
        </IconPill>
        <Pill className="hidden md:inline-flex" onClick={() => fileInput.current?.click()}>
          <ImagePlus size={16} aria-hidden /> Replace
        </Pill>
        <button
          type="button"
          disabled={!img || !dirty || saving}
          onClick={() => setPanel(panel === "save" ? "none" : "save")}
          aria-expanded={panel === "save"}
          className={`${PILL} border-blue-600 bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700`}
          data-testid="image-studio-save"
        >
          {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} {saving ? "Saving…" : "Save"}
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Tools: a rail on a computer, a row at the bottom on a phone */}
        <nav aria-label="Tools" className="order-3 flex-none border-t border-gray-200 dark:border-panel-line lg:order-1 lg:w-[92px] lg:overflow-y-auto lg:border-r lg:border-t-0">
          <ul className="flex gap-1 overflow-x-auto p-1.5 [scrollbar-width:none] lg:flex-col lg:p-2">
            {tools.map((t) => (
              <li key={t.id} className="flex-none">
                <button
                  type="button"
                  aria-pressed={tool === t.id}
                  onClick={() => pickTool(t.id)}
                  className={`flex w-[74px] flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    tool === t.id
                      ? "bg-blue-600 text-white"
                      : "text-gray-600 hover:bg-blue-50 hover:text-blue-700 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-blue-300"
                  }`}
                >
                  {t.icon}
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* The picture */}
        <div className="relative order-1 min-h-0 min-w-0 flex-1 lg:order-2">
          {loadError ? (
            <div role="alert" className="grid h-full place-items-center p-6 text-center">
              <div className="max-w-sm space-y-3">
                <p className="font-semibold">This image could not be opened</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">It may have been moved, or its server does not allow editing. Choose the file from your computer instead.</p>
                <Pill onClick={() => fileInput.current?.click()}>
                  <ImagePlus size={16} aria-hidden /> Choose an image
                </Pill>
              </div>
            </div>
          ) : !img || !pic ? (
            <div className="grid h-full place-items-center bg-gray-100 dark:bg-black" aria-busy="true">
              <div className="h-1/2 w-2/3 animate-pulse rounded-2xl bg-gray-200 dark:bg-white/10" />
            </div>
          ) : (
            <Stage
              img={img}
              pic={before ? img.preview : pic}
              state={before ? initialState() : state}
              mode={mode}
              backdrop={backdrop}
              zoom={zoom}
              ratio={ratioOf(img.size, state, aspect)}
              brush={brush}
              activeText={activeText}
              onCrop={(crop) => edit({ ...state, crop }, "crop")}
              onStroke={(points: Pt[]) => edit({ ...state, strokes: [...state.strokes, { id: idSeq.current++, ...brush, points }] })}
              onMoveText={(id, q) => edit({ ...state, texts: state.texts.map((t) => (t.id === id ? { ...t, ...q } : t)) }, `move-${id}`)}
              onPickText={setActiveText}
              onPickColor={(q) => {
                const c = colorAt(img, state, q.x, q.y);
                if (c) edit({ ...state, cutout: { ...state.cutout, on: true, color: c } });
                setPicking(false);
              }}
            />
          )}

          {img ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-2">
              <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-gray-200 bg-white p-1 dark:border-white/10 dark:bg-panel-raised">
                <IconPill label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))} className="!border-0 !bg-transparent">
                  <Minus size={15} aria-hidden />
                </IconPill>
                <span className="w-11 text-center text-xs tabular-nums text-gray-500 dark:text-gray-400">{Math.round(zoom * 100)}%</span>
                <IconPill label="Zoom in" disabled={zoom >= 6} onClick={() => setZoom((z) => Math.min(6, z * 1.25))} className="!border-0 !bg-transparent">
                  <Plus size={15} aria-hidden />
                </IconPill>
                <IconPill label="Fit" onClick={() => setZoom(1)} className="!border-0 !bg-transparent">
                  <Maximize size={15} aria-hidden />
                </IconPill>
                <IconPill
                  label="Hold to see the original"
                  aria-pressed={before}
                  onPointerDown={() => setBefore(true)}
                  onPointerUp={() => setBefore(false)}
                  onPointerLeave={() => setBefore(false)}
                  onPointerCancel={() => setBefore(false)}
                  onKeyDown={(e) => (e.key === " " || e.key === "Enter") && setBefore(true)}
                  onKeyUp={() => setBefore(false)}
                  className="!border-0 !bg-transparent"
                >
                  <Eye size={15} aria-hidden />
                </IconPill>
                <button
                  type="button"
                  aria-label={`Backdrop: ${backdrop}. Change`}
                  title="Change the backdrop behind see-through parts"
                  onClick={() => setBackdrop((b) => (b === "checker" ? "white" : b === "white" ? "dark" : "checker"))}
                  className="grid h-9 w-9 place-items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <span
                    className="h-5 w-5 rounded-full border border-gray-400"
                    style={backdrop === "checker" ? { background: "repeating-conic-gradient(#9ca3af 0% 25%, #fff 0% 50%) 0 0/8px 8px" } : { background: backdrop === "white" ? "#fff" : "#1f2937" }}
                  />
                </button>
              </div>
            </div>
          ) : null}

          {notice ? (
            <div
              role={notice.bad ? "alert" : "status"}
              className={`absolute inset-x-3 top-3 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full border px-4 py-2 text-[13px] ${
                notice.bad
                  ? "border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-[#2a1215] dark:text-red-200"
                  : "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-500/40 dark:bg-[#0f1c33] dark:text-blue-100"
              }`}
            >
              {notice.text}
            </div>
          ) : null}
          {dropping ? <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-2xl border-2 border-dashed border-blue-500 bg-blue-500/10 text-sm font-semibold text-blue-700 dark:text-blue-200">Drop the image to open it</div> : null}
        </div>

        {/* Settings of the chosen tool */}
        <aside
          aria-label={tools.find((t) => t.id === tool)?.label}
          className="order-2 max-h-[40vh] flex-none overflow-y-auto overscroll-contain border-t border-gray-200 p-4 dark:border-panel-line lg:order-3 lg:max-h-none lg:w-[320px] lg:border-l lg:border-t-0"
        >
          {toolPanel}
          <div className="mt-6 flex flex-wrap gap-1.5 border-t border-gray-200 pt-4 dark:border-panel-line">
            <Pill className="md:hidden" onClick={() => fileInput.current?.click()}>
              <ImagePlus size={15} aria-hidden /> Replace
            </Pill>
            <Pill className="sm:hidden" disabled={!isEdited(state)} onClick={() => edit(initialState())}>
              <RotateCcw size={15} aria-hidden /> Start over
            </Pill>
            <Pill disabled={!img} onClick={() => void download()}>
              <Download size={15} aria-hidden /> Download a copy
            </Pill>
          </div>
        </aside>

        {/* Save / discard */}
        {panel !== "none" ? (
          <>
            <div className="absolute inset-0 z-10 bg-black/40" onClick={() => setPanel("none")} aria-hidden />
            <div
              role="group"
              aria-label={panel === "save" ? "Save options" : "Discard changes"}
              className="absolute inset-x-0 bottom-0 z-20 max-h-full space-y-5 overflow-y-auto rounded-t-3xl border border-gray-200 bg-white p-5 dark:border-white/10 dark:bg-panel-raised sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-3 sm:w-[380px] sm:rounded-3xl"
            >
              {panel === "discard" ? (
                <>
                  <div>
                    <h3 className="font-semibold">Leave without saving?</h3>
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Your changes to this image will be lost. The original stays as it is.</p>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Pill onClick={() => setPanel("none")}>Keep editing</Pill>
                    <button type="button" onClick={onClose} className={`${PILL} border-red-600 bg-red-600 text-white hover:bg-red-700`}>
                      Discard
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {destinations.length ? (
                    <fieldset className="space-y-2" disabled={saving}>
                      <legend className="mb-2 font-semibold">Where to save</legend>
                      {destinations.map((d) => {
                        const on = picks.includes(d.id);
                        return (
                          <label
                            key={d.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors ${
                              on ? "border-blue-500 bg-blue-50 dark:border-blue-500/60 dark:bg-blue-500/10" : "border-gray-200 hover:border-blue-300 dark:border-white/10"
                            }`}
                          >
                            <input
                              type={d.group ? "radio" : "checkbox"}
                              name={d.group}
                              checked={on}
                              onChange={() =>
                                setPicks((p) =>
                                  d.group ? [...p.filter((x) => destinations.find((z) => z.id === x)?.group !== d.group), d.id] : on ? p.filter((x) => x !== d.id) : [...p, d.id],
                                )
                              }
                              className="mt-0.5 h-4 w-4 flex-none accent-blue-600"
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium">{d.label}</span>
                              {d.hint ? <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{d.hint}</span> : null}
                            </span>
                          </label>
                        );
                      })}
                    </fieldset>
                  ) : null}
                  {imageChanged ? (
                    <div className="space-y-3">
                      <h3 className="font-semibold">File</h3>
                      <div className="flex flex-wrap gap-1.5">
                        <Pill on={format === "auto"} onClick={() => setFormat("auto")}>
                          Automatic
                        </Pill>
                        {formats.map((f) => (
                          <Pill key={f} on={format === f} onClick={() => setFormat(f)}>
                            {FORMAT_LABEL[f]}
                          </Pill>
                        ))}
                      </div>
                      {format === "jpeg" || format === "webp" ? <Slider label="Quality" value={quality} min={40} max={100} neutral={90} unit="%" onChange={setQuality} /> : null}
                      <p className="text-xs text-gray-500 dark:text-gray-400" role="status">
                        {estimate ? `${FORMAT_LABEL[(estimate.mime.split("/")[1] as OutputFormat) ?? "png"] ?? "PNG"} · ${estimate.width} × ${estimate.height} px · ${bytes(estimate.blob.size)}` : "Measuring the file…"}
                      </p>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void save()}
                    data-testid="image-studio-confirm"
                    className={`${PILL} min-h-11 w-full border-blue-600 bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700`}
                  >
                    {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} {saving ? "Saving…" : saveLabel}
                  </button>
                </>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
