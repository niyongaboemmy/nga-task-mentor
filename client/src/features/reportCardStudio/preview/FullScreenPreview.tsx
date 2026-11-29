/**
 * Full screen preview (F): one learner or the whole class pack, print or
 * phone, zoom modes (whole page, page width, 100 %, ±). The class pack is
 * virtualised: only pages near the viewport render, the others hold their
 * place with paper skeletons. Native full screen when the browser allows
 * it (leaving it closes the preview). Keys: ← → or [ ] learner / card,
 * Home / End first / last card, + − 0 zoom, P print / phone, Esc closes.
 * Focus stays inside while it is open.
 *
 * Drop-in for the shell's FullScreenPreview (same props).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import { PhoneReportCard, ReportCardView } from "../../../components/ReportCard/blocks";
import { useTheme } from "../../../contexts/ThemeContext";
import { useStudio } from "../store/hooks";
import type { CardKey } from "../store/studioSlice";
import { useStudioActions } from "../shell/actionsContext";
import { useCardInputs } from "../shell/useCardInputs";
import StudioPortal from "../ui/StudioPortal";
import { Kbd, Seg, Toggle } from "../ui/controls";
import Phase6Styles from "../steps/Phase6Styles";
import LazyCardPage, { type PageBox } from "./LazyCardPage";
import { PREVIEW_STRINGS as S } from "./strings";

type FsZoom = "page" | "width" | number;
const DEFAULT_TERMS = [1, 2, 3];
const PAD = 48;
const reduceMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function FullScreenPreview({ all: initialAll, onClose }: { all: boolean; onClose: () => void }) {
  const actions = useStudioActions();
  const { def, brand, school, studentId, version, resolveAsset, result, error } = useCardInputs();
  const { theme } = useTheme();
  const name = useStudio((s) => s.doc?.name ?? "");
  const card = useStudio((s) => s.view.card);
  const device = useStudio((s) => s.view.device);
  const terms = useStudio((s) => s.sample.data?.terms ?? DEFAULT_TERMS);
  const [all, setAll] = useState(initialAll);
  const [zoom, setZoom] = useState<FsZoom>("page");
  const [avail, setAvail] = useState({ w: 800, h: 600 });
  const [atIndex, setAtIndex] = useState(0);
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const native = useRef(false);
  const phone = device === "phone";
  const pack = all && !phone;
  const students = useMemo(() => result?.students ?? [], [result]);
  const idx = Math.max(0, students.findIndex((s) => String(s.st.id) === String(studentId)));
  const cur = students[idx];
  const list = pack ? students : cur ? [cur] : [];

  const landscape = def?.layout.page.orientation === "landscape";
  const nominal = landscape ? { w: 1123, h: 794 } : { w: 794, h: 1123 };
  const scale = Math.max(0.2, Math.min(2.5, zoom === "page" ? Math.min((avail.w - PAD) / nominal.w, (avail.h - PAD) / nominal.h) : zoom === "width" ? (avail.w - PAD) / nominal.w : zoom));
  const box: PageBox = { ...nominal, scale, landscape };

  // Available room in the body (resizes, native full screen).
  useLayoutEffect(() => {
    if (!body) return;
    const measure = () => setAvail({ w: body.clientWidth, h: body.clientHeight });
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(body);
    return () => ro?.disconnect();
  }, [body]);

  // Native full screen when allowed; leaving it closes the preview.
  useEffect(() => {
    closeBtn.current?.focus();
    const el = dialog.current;
    try {
      const p = el?.requestFullscreen?.();
      if (p && typeof p.then === "function")
        p.then(
          () => (native.current = true),
          () => (native.current = false),
        );
    } catch {
      native.current = false;
    }
    const onFs = () => {
      if (!document.fullscreenElement && native.current) onClose();
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Which card of the pack is at the top (for the counter and paging).
  const items = useCallback(() => (body ? Array.from(body.querySelectorAll<HTMLElement>(".rcs-fs-item")) : []), [body]);
  useEffect(() => {
    if (!body || !pack) return;
    const onScroll = () => {
      const top = body.getBoundingClientRect().top;
      const i = items().findIndex((it) => it.getBoundingClientRect().bottom - top > 40);
      setAtIndex(i < 0 ? 0 : i);
    };
    onScroll();
    body.addEventListener("scroll", onScroll, { passive: true });
    return () => body.removeEventListener("scroll", onScroll);
  }, [body, pack, items, list.length]);

  const goTo = (i: number) => {
    const all = items();
    all[Math.max(0, Math.min(all.length - 1, i))]?.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" });
  };
  const zoomBy = (d: number) => setZoom(Math.round(Math.max(0.2, Math.min(2.5, scale + d * 0.1)) * 100) / 100);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "Tab" && dialog.current) {
      const f = Array.from(dialog.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select, [tabindex]:not([tabindex='-1'])"));
      if (f.length) {
        const a = f[0];
        const z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a.focus();
        }
      }
      return;
    }
    if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
    const k = e.key;
    let handled = true;
    if (k === "ArrowRight" || k === "]") {
      if (pack) goTo(atIndex + 1);
      else actions.stepLearner(1);
    } else if (k === "ArrowLeft" || k === "[") {
      if (pack) goTo(atIndex - 1);
      else actions.stepLearner(-1);
    }
    else if (k === "Home" && pack) goTo(0);
    else if (k === "End" && pack) goTo(list.length - 1);
    else if (k === "+" || k === "=") zoomBy(1);
    else if (k === "-" || k === "_") zoomBy(-1);
    else if (k === "0") setZoom("page");
    else if (k.toLowerCase() === "p") actions.setDevice(phone ? "print" : "phone");
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const cards: CardKey[] = [...terms.map((t) => `t${t}` as CardKey), "year"];
  const cardLabel = card === "year" ? S.year : S.term(Number(card.slice(1)));
  const zoomSeg = zoom === "page" || zoom === "width" ? zoom : zoom === 1 ? "1" : "";

  return (
    <StudioPortal>
      <Phase6Styles />
      <section ref={dialog} className="rcs-fs" role="dialog" aria-modal="true" aria-label={S.title} onKeyDown={onKeyDown}>
        <header className="rcs-fs-bar">
          <button ref={closeBtn} type="button" className="rcs-btn sm" aria-label={S.closeAria} onClick={onClose}>
            <X size={14} aria-hidden="true" /> {S.close}
          </button>
          <div className="rcs-fs-title">
            <b>{name}</b>
            <span>
              {pack ? S.allCount(students.length) : cur?.st.name} · {cardLabel} · {phone ? S.phone : S.print}
            </span>
          </div>
          <Seg small label={S.cards} value={card} onChange={(v) => actions.setCard(v)} options={cards.map((k) => ({ value: k, label: k === "year" ? S.year : S.term(Number(k.slice(1))) }))} />
          {pack ? (
            <div className="rcs-stepper">
              <button type="button" aria-label={S.prevCard} onClick={() => goTo(atIndex - 1)} disabled={atIndex <= 0}>
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <span className="rcs6-fs-count" aria-live="polite">
                {S.position(Math.min(list.length, atIndex + 1), list.length)}
              </span>
              <button type="button" aria-label={S.nextCard} onClick={() => goTo(atIndex + 1)} disabled={atIndex >= list.length - 1}>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="rcs-stepper">
              <button type="button" aria-label={S.prevLearner} onClick={() => actions.stepLearner(-1)}>
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <span aria-live="polite">
                {cur?.st.name} <span className="rcs-hint">{S.position(idx + 1, students.length)}</span>
              </span>
              <button type="button" aria-label={S.nextLearner} onClick={() => actions.stepLearner(1)}>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          )}
          <Seg
            small
            label={S.device}
            value={device}
            onChange={(v) => actions.setDevice(v)}
            options={[
              { value: "print", label: S.print },
              { value: "phone", label: S.phone },
            ]}
          />
          {phone ? null : (
            <>
              <Seg
                small
                label={S.zoom}
                value={zoomSeg}
                onChange={(v) => setZoom(v === "1" ? 1 : (v as "page" | "width"))}
                options={[
                  { value: "page", label: S.wholePage },
                  { value: "width", label: S.pageWidth },
                  { value: "1", label: S.actual },
                ]}
              />
              <div className="inline-flex flex-none items-center">
                <button type="button" className="rcs-zb" aria-label={S.zoomOut} title={S.zoomOut} onClick={() => zoomBy(-1)}>
                  <Minus size={14} aria-hidden="true" />
                </button>
                <span className="rcs-zb rcs-zv" aria-live="polite">{`${Math.round(scale * 100)}%`}</span>
                <button type="button" className="rcs-zb" aria-label={S.zoomIn} title={S.zoomIn} onClick={() => zoomBy(1)}>
                  <Plus size={14} aria-hidden="true" />
                </button>
              </div>
              <Toggle id="rcs6-fs-all" label={<span className="rcs-hint">{S.allLearners}</span>} checked={all} onChange={(v) => setAll(v)} />
            </>
          )}
          <span className="rcs-fs-keys rcs-hide-narrow">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd> {pack ? S.keysCard : S.keysLearner} · <Kbd>+</Kbd>
            <Kbd>−</Kbd> {S.keysZoom} · <Kbd>Esc</Kbd> {S.keysClose}
          </span>
        </header>
        <div className="rcs-fs-body" ref={setBody}>
          {!def || error || !result ? (
            <div className="rcs-notice warn" role="status">
              {error ? S.computeError : S.noLearners}
            </div>
          ) : phone ? (
            <div className={`rcs-phone${theme === "dark" ? " pdark" : ""}`} style={{ height: "min(760px, calc(100dvh - 150px))" }}>
              <div className="notch" />
              <div className="rcs-scroll">
                <PhoneReportCard def={def} result={result} studentId={studentId} school={school} brand={brand} resolveAsset={resolveAsset} version={version} dark={theme === "dark"} />
              </div>
            </div>
          ) : list.length ? (
            list.map((s, i) => (
              <LazyCardPage
                key={String(s.st.id)}
                root={body}
                box={box}
                eager={!pack}
                label={S.loadingCard(s.st.name || "")}
                caption={pack ? `${s.st.name} · ${S.position(i + 1, list.length)}` : undefined}
              >
                {() => <ReportCardView def={def} result={result} studentId={s.st.id} school={school} brand={brand} resolveAsset={resolveAsset} version={version} />}
              </LazyCardPage>
            ))
          ) : (
            <div className="rcs-notice" role="status">
              {S.noLearners}
            </div>
          )}
        </div>
      </section>
    </StudioPortal>
  );
}
