/**
 * The live card on the canvas: fitted to the pane (Fit up to 130 %), edited
 * by clicking it (blocks, column headings, lines, texts, images, numbers),
 * block toolbars with drag and drop, the explain bubble, and the phone view.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "react-redux";
import { ArrowDown, ArrowUp, EyeOff, GripVertical, Plus, Settings2 } from "lucide-react";
import { BLOCKS, BLOCK_TYPES, setTextAtPath } from "../../../vendor/report-card-engine";
import type { Block } from "../../../vendor/report-card-engine";
import { useBrandUi } from "../brand/brandUi";
import { PhoneReportCard, ReportCardView } from "../../../components/ReportCard/blocks";
import type { RootState } from "../../../store";
import { useTheme } from "../../../contexts/ThemeContext";
import { studioActions as A } from "../store/studioSlice";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { useStudioActions } from "./actionsContext";
import { useCardInputs } from "./useCardInputs";
import { blockToolbarRegistry, canvasClickRegistry, type CanvasHit } from "./canvasRegistry";
import { dropBlock, hideBlock, insertBlock, isRequiredBlock, moveBlock } from "./blockActions";
import InlineTextEditor, { type InlineEditTarget } from "./InlineTextEditor";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { CardSkeleton } from "../ui/skeletons";
import StudioPortal from "../ui/StudioPortal";
import { notify } from "../ui/notify";
import { Btn } from "../ui/controls";
import { STUDIO_STRINGS as T } from "../ui/strings";

const LINE_LABELS: Record<string, string> = T.lines;

/** Which line is under the pointer: a rule element, or the edge (±4 px) of a table cell or box. */
function lineAt(e: { target: EventTarget | null; clientX: number; clientY: number }, card: HTMLElement): { key: string; el: HTMLElement } | null {
  const t = e.target as HTMLElement | null;
  if (!t || !card.contains(t)) return null;
  const rl = t.closest<HTMLElement>(".rl");
  if (rl?.dataset.line) return { key: rl.dataset.line, el: rl };
  const near = (r: DOMRect) => {
    const tol = Math.min(4, r.width / 5, r.height / 5);
    return Math.min(Math.abs(e.clientX - r.left), Math.abs(e.clientX - r.right), Math.abs(e.clientY - r.top), Math.abs(e.clientY - r.bottom)) <= tol;
  };
  const cell = t.closest<HTMLElement>("td, th");
  if (cell) {
    const tbl = cell.closest<HTMLElement>("[data-lines]");
    if (tbl?.dataset.lines && near(cell.getBoundingClientRect())) return { key: tbl.dataset.lines, el: tbl };
  }
  const box = t.closest<HTMLElement>('[data-lines="box"]');
  if (box && box.tagName !== "TABLE" && near(box.getBoundingClientRect())) return { key: "box", el: box };
  return null;
}

function hitAt(e: React.MouseEvent, card: HTMLElement | null): CanvasHit {
  const t = e.target as HTMLElement;
  if (!card || !card.contains(t)) return { kind: "empty", el: null };
  const blockId = t.closest<HTMLElement>("[data-block]")?.dataset.block;
  const ln = lineAt(e, card);
  if (ln) return { kind: "line", el: ln.el, line: ln.key, blockId };
  const asset = t.closest<HTMLElement>("[data-asset]");
  if (asset) return { kind: "asset", el: asset, asset: asset.dataset.asset, blockId };
  const th = t.closest<HTMLElement>("th[data-col]");
  if (th) return { kind: "column", el: th, column: th.dataset.col, blockId };
  const num = t.closest<HTMLElement>("[data-x]");
  const ed = t.closest<HTMLElement>("[data-edit]");
  if (ed && !num) return { kind: "edit", el: ed, path: ed.dataset.edit, text: ed.textContent || "", blockId };
  if (num) return { kind: "number", el: num, explain: num.dataset.x, text: num.textContent || "", blockId };
  const blk = t.closest<HTMLElement>("[data-block]");
  if (blk) return { kind: "block", el: blk, blockId };
  return { kind: "empty", el: null };
}

export default function CardCanvas() {
  const actions = useStudioActions();
  const dispatch = useStudioDispatch();
  const store = useStore<RootState>();
  const { def, brand, school, studentId, version, resolveAsset, cardSelection, result, error } = useCardInputs();
  const mode = useStudio((s) => s.view.mode);
  const device = useStudio((s) => s.view.device);
  const zoom = useStudio((s) => s.view.zoom);
  const problems = useStudio((s) => s.view.problems);
  const readOnly = useStudio((s) => s.readOnly);
  const sample = useStudio((s) => s.sample);
  const appDark = useTheme().theme === "dark";
  // The brand kit's phone Light / Dark switch wins once the viewer has used it.
  const phoneChoice = useBrandUi((s) => (s.phoneChosen ? s.phone : null));
  const dark = phoneChoice ? phoneChoice === "dark" : appDark;
  const editing = mode === "edit" && !readOnly;

  const stageRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const scalerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const lastScale = useRef(0);
  const dragId = useRef<string | null>(null);
  const hoverRaf = useRef(0);
  const [hoverTag, setHoverTag] = useState<{ text: string; x: number; y: number } | null>(null);
  const [insert, setInsert] = useState<{ x: number; y: number; at: number } | null>(null);
  const [inline, setInline] = useState<InlineEditTarget | null>(null);
  const firstLoad = sample.status === "loading" && !sample.data;
  const showSkeleton = useDelayedFlag(firstLoad);

  // ── fit ──
  const applyFit = useCallback(() => {
    const card = cardRef.current;
    const box = boxRef.current;
    const sc = scalerRef.current;
    const stage = stageRef.current;
    if (!card || !box || !sc || !stage) return;
    const avail = stage.clientWidth - 48;
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    if (!w) return;
    const z = zoom === "fit" ? Math.min(1.3, Math.max(0.25, avail / w)) : Number(zoom);
    sc.style.transform = `scale(${z})`;
    box.style.width = `${w * z}px`;
    box.style.height = `${h * z}px`;
    if (Math.abs(z - lastScale.current) > 0.004) {
      lastScale.current = z;
      dispatch(A.viewChanged({ scale: z }));
    }
  }, [zoom, dispatch]);

  useLayoutEffect(() => {
    applyFit();
  });
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => applyFit());
    if (stageRef.current) ro.observe(stageRef.current);
    if (cardRef.current) ro.observe(cardRef.current);
    return () => ro.disconnect();
  }, [applyFit, device, result]);

  // Clear hover highlights when leaving edit mode.
  useEffect(() => {
    if (!editing) {
      setHoverTag(null);
      cardRef.current?.querySelectorAll(".lnhov").forEach((x) => x.classList.remove("lnhov"));
    }
  }, [editing]);

  const overflowed = useRef(false);
  const onOverflow = useCallback((overflow: boolean) => {
    if (overflow && !overflowed.current) notify.info(T.canvas.overflow, { id: "rcs-overflow" });
    overflowed.current = overflow;
  }, []);

  // ── interactions ──
  const startInline = (el: HTMLElement, path: string) => {
    if (path.startsWith("school.")) {
      notify.info(T.canvas.schoolTextHint);
      return;
    }
    const cs = getComputedStyle(el);
    const scale = store.getState().studio.view.scale || 1;
    setInline({
      path,
      original: el.textContent || "",
      rect: el.getBoundingClientRect(),
      font: { size: parseFloat(cs.fontSize) * scale, weight: cs.fontWeight, family: cs.fontFamily, color: cs.color, align: cs.textAlign },
    });
    actions.select({ type: "text", id: path });
  };

  const onClick = (e: React.MouseEvent) => {
    if (device !== "print") return;
    setInsert(null);
    const hit = hitAt(e, cardRef.current);
    const state = store.getState().studio;
    for (const h of canvasClickRegistry.list()) if (h.handle(hit, { actions, state, event: e })) return;
    if (!editing) {
      if (hit.kind === "number" && hit.explain) actions.showExplain(e.clientX, e.clientY, T.canvas.explainTitle(hit.text || ""), hit.explain);
      return;
    }
    switch (hit.kind) {
      case "line":
        actions.select({ type: "line", id: hit.line! });
        setHoverTag(null);
        actions.openProperties();
        return;
      case "asset":
      case "block":
        if (hit.blockId) actions.select({ type: "block", id: hit.blockId });
        return;
      case "column":
        actions.select({ type: "column", id: hit.column!, meta: { text: (hit.el?.textContent || "").trim() } });
        actions.openProperties();
        return;
      case "edit":
        startInline(hit.el!, hit.path!);
        return;
      case "number":
        actions.select({ type: "cell", id: hit.explain || "", meta: { text: hit.text || "" } });
        actions.showExplain(e.clientX, e.clientY, T.canvas.explainTitle(hit.text || ""), hit.explain || "");
        return;
      default:
        actions.select(null);
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (!editing || device !== "print") return;
    const blk = (e.target as HTMLElement).closest<HTMLElement>("[data-block]");
    if (blk?.dataset.block && !(e.target as HTMLElement).closest("[data-edit], button")) {
      actions.select({ type: "block", id: blk.dataset.block });
      actions.openProperties();
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (hoverRaf.current) return;
    const { clientX, clientY, target } = e;
    hoverRaf.current = requestAnimationFrame(() => {
      hoverRaf.current = 0;
      const card = cardRef.current;
      if (!card) return;
      card.querySelectorAll(".lnhov").forEach((x) => x.classList.remove("lnhov"));
      if (!editing || device !== "print") return setHoverTag(null);
      const ln = lineAt({ target, clientX, clientY }, card);
      card.classList.toggle("lnhover-on", !!ln);
      if (!ln) return setHoverTag(null);
      ln.el.classList.add("lnhov");
      setHoverTag({ text: T.canvas.lineHover(LINE_LABELS[ln.key] || ln.key), x: clientX, y: clientY });
    });
  };
  const onMouseLeave = () => {
    setHoverTag(null);
    cardRef.current?.querySelectorAll(".lnhov").forEach((x) => x.classList.remove("lnhov"));
  };

  // ── drag and drop of blocks ──
  const clearDrop = () => cardRef.current?.querySelectorAll(".drop-before, .drop-after").forEach((b) => b.classList.remove("drop-before", "drop-after"));
  const onDragOver = (e: React.DragEvent) => {
    if (!dragId.current) return;
    const blk = (e.target as HTMLElement).closest<HTMLElement>("[data-block]");
    if (!blk) return;
    e.preventDefault();
    clearDrop();
    const r = blk.getBoundingClientRect();
    blk.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
  };
  const onDrop = (e: React.DragEvent) => {
    const id = dragId.current;
    dragId.current = null;
    const blk = (e.target as HTMLElement).closest<HTMLElement>("[data-block]");
    e.preventDefault();
    const after = !!blk?.classList.contains("drop-after");
    clearDrop();
    if (id && blk?.dataset.block && blk.dataset.block !== id) dropBlock(actions, id, blk.dataset.block, after);
  };

  const renderChrome = (b: Block, index: number): ReactNode => {
    const doc = store.getState().studio.doc;
    const state = store.getState().studio;
    const name = BLOCKS[b.type] || b.type;
    const stop = (fn: () => void) => (e: React.MouseEvent) => {
      e.stopPropagation();
      fn();
    };
    return (
      <>
        <div className="btool" role="toolbar" aria-label={name}>
          <span
            draggable
            data-drag={b.id}
            title={T.canvas.dragToMove}
            onDragStart={(e) => {
              dragId.current = b.id;
              try {
                e.dataTransfer.setData("text/plain", b.id);
                const sec = (e.currentTarget as HTMLElement).closest("[data-block]");
                if (sec) e.dataTransfer.setDragImage(sec, 30, 20);
              } catch {
                /* some browsers refuse a custom drag image */
              }
            }}
            onDragEnd={() => {
              dragId.current = null;
              clearDrop();
            }}
          >
            <GripVertical size={12} aria-hidden="true" />
          </span>
          <em>{name}</em>
          <button type="button" title={T.canvas.moveUp} aria-label={T.canvas.moveUp} onClick={stop(() => moveBlock(actions, doc, b.id, -1))}>
            <ArrowUp size={12} aria-hidden="true" />
          </button>
          <button type="button" title={T.canvas.moveDown} aria-label={T.canvas.moveDown} onClick={stop(() => moveBlock(actions, doc, b.id, 1))}>
            <ArrowDown size={12} aria-hidden="true" />
          </button>
          {isRequiredBlock(b.type) ? null : (
            <button type="button" title={T.canvas.hide} aria-label={T.canvas.hide} onClick={stop(() => hideBlock(actions, doc, b.id))}>
              <EyeOff size={12} aria-hidden="true" />
            </button>
          )}
          {blockToolbarRegistry
            .list()
            .filter((it) => !it.when || it.when(b, state))
            .map((it) => (
              <button key={it.id} type="button" title={it.label} aria-label={it.label} onClick={stop(() => it.run(b, actions))}>
                {it.icon}
              </button>
            ))}
          <button
            type="button"
            title={T.canvas.settings}
            aria-label={T.canvas.settings}
            onClick={stop(() => {
              actions.select({ type: "block", id: b.id });
              actions.openProperties();
            })}
          >
            <Settings2 size={12} aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          className="ins"
          title={T.canvas.addBelow}
          aria-label={T.canvas.addBelow}
          onClick={(e) => {
            e.stopPropagation();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setInsert({ x: r.left + r.width / 2, y: r.top, at: index + 1 });
          }}
        >
          <Plus size={12} aria-hidden="true" className="mx-auto" />
        </button>
      </>
    );
  };

  // ── render ──
  if (showSkeleton || (firstLoad && !sample.data))
    return (
      <div className="rcs-stage" ref={stageRef} aria-busy="true">
        {showSkeleton ? <CardSkeleton scale={0.6} landscape={def?.layout.page.orientation === "landscape"} /> : null}
      </div>
    );

  if (sample.status === "error" && !sample.data)
    return (
      <div className="rcs-stage" ref={stageRef}>
        <div className="rcs-pane max-w-md p-5 text-center" role="alert">
          <h2 className="text-base font-semibold">{T.canvas.loadErrorTitle}</h2>
          <p className="rcs-hint mt-1">{sample.error}</p>
          <div className="rcs-row mt-3 justify-center">
            <Btn variant="pri" onClick={() => actions.retrySample()}>
              {T.canvas.retry}
            </Btn>
          </div>
        </div>
      </div>
    );

  if (!def || error || !result)
    return (
      <div className="rcs-stage" ref={stageRef}>
        <div className="rcs-notice warn" role="status">
          {error ? T.canvas.computeError : T.canvas.noLearners}
        </div>
      </div>
    );

  if (device === "phone")
    return (
      <div className="rcs-stage" ref={stageRef}>
        <div className={`rcs-phone${dark ? " pdark" : ""}`}>
          <div className="notch" />
          <div className="rcs-scroll">
            <PhoneReportCard def={def} result={result} studentId={studentId} school={school} brand={brand} resolveAsset={resolveAsset} version={version} dark={dark} />
          </div>
        </div>
        <div className="rcs-ref rcs-hide-narrow">
          <span>{T.canvas.phoneNote}</span>
        </div>
      </div>
    );

  const missing = def ? BLOCK_TYPES.filter((k) => !def.layout.blocks.some((b) => b.type === k && !b.hidden)) : [];
  return (
    <>
      <div
        className={`rcs-stage${sample.status === "loading" ? " dim" : ""}`}
        ref={stageRef}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onMouseMove={onMouseMove}
        onMouseLeave={onMouseLeave}
        onDragOver={onDragOver}
        onDrop={onDrop}
        role="document"
        aria-label={T.canvas.label}
        aria-busy={sample.status === "loading"}
      >
        <div className="rcs-scalebox" ref={boxRef}>
          <div className="rcs-scaler" ref={scalerRef}>
            <ReportCardView
              ref={cardRef}
              def={def}
              result={result}
              studentId={studentId}
              school={school}
              brand={brand}
              resolveAsset={resolveAsset}
              version={version}
              editing={editing}
              problems={problems}
              selection={editing ? cardSelection : undefined}
              renderBlockChrome={editing ? renderChrome : undefined}
              onOverflow={onOverflow}
            />
          </div>
        </div>
      </div>
      {hoverTag ? (
        <StudioPortal>
          <div className="rcs-hovertag" style={{ left: Math.min(window.innerWidth - 220, hoverTag.x + 14), top: hoverTag.y + 16 }}>
            {hoverTag.text}
          </div>
        </StudioPortal>
      ) : null}
      {insert ? (
        <StudioPortal>
          <div
            className="rcs-bubble"
            role="dialog"
            aria-label={T.canvas.addBlockHere}
            style={{ left: Math.max(8, Math.min(window.innerWidth - 348, insert.x - 170)), top: Math.max(8, insert.y - 14 - Math.min(260, 40 + missing.length * 16)) }}
            onKeyDown={(e) => e.key === "Escape" && setInsert(null)}
          >
            <b>{T.canvas.addBlockHere}</b>
            <div className="ins-grid">
              {missing.length ? (
                missing.map((k, i) => (
                  <button
                    key={k}
                    type="button"
                    autoFocus={i === 0}
                    onClick={() => {
                      insertBlock(actions, k, insert.at);
                      setInsert(null);
                    }}
                  >
                    {BLOCKS[k]}
                  </button>
                ))
              ) : (
                <span>{T.canvas.everyBlockShown}</span>
              )}
            </div>
          </div>
        </StudioPortal>
      ) : null}
      {inline ? (
        <InlineTextEditor
          target={inline}
          onCancel={() => {
            setInline(null);
            actions.select(null);
          }}
          onSave={(text) => {
            const path = inline.path;
            setInline(null);
            actions.select(null);
            actions.edit(T.canvas.textChanged, (d) => {
              setTextAtPath(d.draft, path, text);
            });
          }}
        />
      ) : null}
    </>
  );
}
