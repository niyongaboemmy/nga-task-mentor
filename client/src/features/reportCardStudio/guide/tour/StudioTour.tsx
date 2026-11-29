/**
 * The guided tour (plan 10.2): a spotlight cut out of a dimmed backdrop
 * over each stop's target, and a card beside it with the step, Back / Next
 * / Skip tour and "3 of 9". Interactive stops wait for the action, with
 * "Do it for me". Missing targets are opened (drawers, steps) or skipped.
 * The position is saved as it moves (resumable); Esc ends the tour.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "react-redux";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import type { RootState } from "../../../../store";
import { useStudioActions } from "../../shell/actionsContext";
import { useStudioBreakpoints } from "../../hooks/useMediaQuery";
import StudioPortal from "../../ui/StudioPortal";
import { Btn } from "../../ui/controls";
import { useMotionSafe } from "../../ui/motion";
import { notify } from "../../ui/notify";
import { guideStore, useGuideUi } from "../guideStore";
import { updateOnboarding } from "../onboarding/useOnboarding";
import { GUIDE_STRINGS as G } from "../strings";
import { TOUR_STOPS, findTarget, type TourContext } from "./stops";

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const FIND_TIMEOUT = 1400;
const CARD_W = 320;
const GAP = 14;

function track(event: string, detail: Record<string, unknown>) {
  // Picked up by the platform's analytics listener when one is installed.
  window.dispatchEvent(new CustomEvent("amashuri:analytics", { detail: { event, ...detail } }));
}

function sameBox(a: Box | null, b: Box | null) {
  return !!a && !!b && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
}

/** Where the tour card goes: below, above, right or left of the hole, kept on screen. */
function placeCard(hole: Box | null, card: { w: number; h: number }): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(card.w, vw - 32);
  if (!hole) return { top: Math.max(16, vh / 2 - card.h / 2), left: Math.max(16, vw / 2 - w / 2) };
  const clampX = (x: number) => Math.max(16, Math.min(vw - w - 16, x));
  const clampY = (y: number) => Math.max(16, Math.min(vh - card.h - 16, y));
  const cx = hole.left + hole.width / 2 - w / 2;
  if (hole.top + hole.height + GAP + card.h <= vh - 16) return { top: hole.top + hole.height + GAP, left: clampX(cx) };
  if (hole.top - GAP - card.h >= 16) return { top: hole.top - GAP - card.h, left: clampX(cx) };
  if (hole.left + hole.width + GAP + w <= vw - 16) return { top: clampY(hole.top), left: hole.left + hole.width + GAP };
  if (hole.left - GAP - w >= 16) return { top: clampY(hole.top), left: hole.left - GAP - w };
  // The target fills the screen (e.g. the card on a phone): float at the bottom.
  return { top: vh - card.h - 16, left: clampX(cx) };
}

export default function StudioTour() {
  const index = useGuideUi((s) => s.tour.index);
  const actions = useStudioActions();
  const store = useStore<RootState>();
  const { medium, narrow } = useStudioBreakpoints();
  const m = useMotionSafe();
  const titleId = useId();
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [hole, setHole] = useState<Box | null>(null);
  const [done, setDone] = useState(false);
  const [cardSize, setCardSize] = useState({ w: CARD_W, h: 200 });
  const [, setViewport] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const dirRef = useRef<1 | -1>(1);
  const stop = TOUR_STOPS[index];
  const total = TOUR_STOPS.length;

  const ctxRef = useRef<TourContext>({ actions, getState: () => store.getState().studio, medium, narrow });
  ctxRef.current = { actions, getState: () => store.getState().studio, medium, narrow };

  const go = useCallback((next: number, dir: 1 | -1) => {
    dirRef.current = dir;
    if (next >= TOUR_STOPS.length) {
      guideStore.endTour();
      updateOnboarding((s) => ({ ...s, welcomed: true, tour: { status: "done", stop: 0, furthest: TOUR_STOPS.length - 1 } }));
      track("studio_tour_finished", { furthest: TOUR_STOPS.length });
      notify.success(G.tour.finished);
      return;
    }
    guideStore.setTourIndex(Math.max(0, next));
  }, []);

  const end = useCallback(() => {
    const i = guideStore.get().tour.index;
    guideStore.endTour();
    updateOnboarding((s) => ({ ...s, welcomed: true, tour: { status: "ended", stop: i, furthest: Math.max(s.tour.furthest, i) } }));
    track("studio_tour_ended", { stop: i + 1 });
    notify.info(G.tour.ended(i + 1, TOUR_STOPS.length), { actionLabel: G.tour.resume, onAction: () => guideStore.startTour(i) });
  }, []);

  // Prepare the screen, then wait (briefly) for the target; skip the stop if it never shows.
  useEffect(() => {
    if (!stop) return;
    let live = true;
    setTarget(null);
    setHole(null);
    setDone(false);
    updateOnboarding((s) => ({ ...s, welcomed: true, tour: { status: "active", stop: index, furthest: Math.max(s.tour.furthest, index) } }));
    track("studio_tour_stop", { stop: index + 1, id: stop.id });
    try {
      stop.prepare?.(ctxRef.current);
    } catch {
      // A preparation that fails (e.g. a step that is not registered) falls through to the target search.
    }
    const started = Date.now();
    let raf = 0;
    const look = () => {
      if (!live) return;
      const el = findTarget(stop);
      if (el) {
        el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: m.reduce ? "auto" : "smooth" });
        setTarget(el);
        return;
      }
      if (Date.now() - started > FIND_TIMEOUT) {
        notify.info(G.tour.skippedStop, { id: "rcg-tour-skip" });
        // Going back past the first stop turns around, so the tour never stalls on a missing target.
        const back = dirRef.current === -1 && index > 0;
        go(back ? index - 1 : index + 1, back ? -1 : 1);
        return;
      }
      raf = requestAnimationFrame(look);
    };
    raf = requestAnimationFrame(look);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per stop
  }, [index]);

  // Follow the target as panes scroll, drawers slide and the card re-fits.
  useEffect(() => {
    if (!target) return;
    let raf = 0;
    let last: Box | null = null;
    const pad = stop?.pad ?? 6;
    const tick = () => {
      if (!target.isConnected) {
        const again = stop ? findTarget(stop) : null;
        if (again && again !== target) {
          setTarget(again);
          return;
        }
      }
      const r = target.getBoundingClientRect();
      const box = { top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
      if (!sameBox(box, last)) {
        last = box;
        setHole(box);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, stop]);

  // Interactive stops: done when the Studio state or a DOM event says so.
  useEffect(() => {
    if (!target || !stop?.wait || done) return;
    const { state: test, event } = stop.wait;
    const check = () => {
      if (test && test(store.getState().studio, target)) setDone(true);
    };
    check();
    const unsub = store.subscribe(check);
    const onEvent = () => setDone(true);
    if (event) target.addEventListener(event, onEvent);
    return () => {
      unsub();
      if (event) target.removeEventListener(event, onEvent);
    };
  }, [target, stop, done, store]);

  // Re-measure on resize; let the explain bubble and line labels sit above the dimmed backdrop.
  useEffect(() => {
    const onResize = () => setViewport((n) => n + 1);
    window.addEventListener("resize", onResize);
    document.body.classList.add("rcg-touring");
    return () => {
      window.removeEventListener("resize", onResize);
      document.body.classList.remove("rcg-touring");
    };
  }, []);

  // Focus the card on each stop (screen readers hear the new stop).
  useEffect(() => {
    if (target) cardRef.current?.focus({ preventScroll: true });
  }, [target]);

  // Measure the card so it can be placed beside the hole without overflowing.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const measure = () => setCardSize((c) => (c.w === el.offsetWidth && c.h === el.offsetHeight ? c : { w: el.offsetWidth, h: el.offsetHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [index]);

  // Esc ends the tour before the shell sees it; ← → move between stops.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        end();
        return;
      }
      if (!cardRef.current?.contains(document.activeElement)) return;
      if (e.key === "ArrowRight") go(index + 1, 1);
      else if (e.key === "ArrowLeft" && index > 0) go(index - 1, -1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [end, go, index]);

  const trapTab = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !cardRef.current) return;
    const f = Array.from(cardRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
    if (!f.length) return;
    const first = f[0];
    const lastEl = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!stop) return null;
  const interactive = !!stop.wait;
  const last = index === total - 1;
  const pos = placeCard(hole, cardSize);
  const vw = typeof window === "undefined" ? 0 : window.innerWidth;
  const vh = typeof window === "undefined" ? 0 : window.innerHeight;
  const h = hole ?? { top: vh / 2, left: vw / 2, width: 0, height: 0 };
  const r = Math.min(14, h.height / 2, h.width / 2);
  // Even-odd path: the whole screen minus a rounded hole.
  const path = `M0 0H${vw}V${vh}H0Z M${h.left + r} ${h.top}H${h.left + h.width - r}A${r} ${r} 0 0 1 ${h.left + h.width} ${h.top + r}V${h.top + h.height - r}A${r} ${r} 0 0 1 ${h.left + h.width - r} ${h.top + h.height}H${h.left + r}A${r} ${r} 0 0 1 ${h.left} ${h.top + h.height - r}V${h.top + r}A${r} ${r} 0 0 1 ${h.left + r} ${h.top}Z`;
  const block = (style: React.CSSProperties, key: string) => <div key={key} className="rcg-block" style={style} aria-hidden="true" />;
  const spring = m.reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 420, damping: 40 };

  return (
    <StudioPortal>
      <div className="rcg-tour" data-tour-stop={stop.id}>
        <svg className="rcg-dim" width={vw} height={vh} aria-hidden="true">
          <path d={path} fillRule="evenodd" />
        </svg>
        {/* Blockers around the hole leave the target clickable; info stops block the hole too. */}
        {block({ top: 0, left: 0, width: "100%", height: Math.max(0, h.top) }, "t")}
        {block({ top: h.top + h.height, left: 0, width: "100%", bottom: 0 }, "b")}
        {block({ top: h.top, left: 0, width: Math.max(0, h.left), height: h.height }, "l")}
        {block({ top: h.top, left: h.left + h.width, right: 0, height: h.height }, "r")}
        {interactive ? null : block({ top: h.top, left: h.left, width: h.width, height: h.height }, "c")}
        {hole ? <motion.div className="rcg-ring" aria-hidden="true" initial={false} animate={{ top: h.top, left: h.left, width: h.width, height: h.height }} transition={spring} /> : null}
        <motion.div
          ref={cardRef}
          className="rcg-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={`${titleId}-text`}
          tabIndex={-1}
          onKeyDown={trapTab}
          initial={{ opacity: 0, y: m.px(6) }}
          animate={{ opacity: hole ? 1 : 0, y: 0, top: pos.top, left: pos.left }}
          transition={m.reduce ? { duration: 0.1 } : { opacity: { duration: 0.16 }, top: spring, left: spring, y: { duration: 0.16 } }}
          style={{ width: Math.min(CARD_W, vw - 32) }}
        >
          <div className="rcg-progress" aria-hidden="true">
            <span style={{ width: `${((index + 1) / total) * 100}%` }} />
          </div>
          <span className="rcg-eyebrow">
            {G.tour.label} · {G.tour.of(index + 1, total)}
          </span>
          <h2 id={titleId}>{stop.title}</h2>
          <p id={`${titleId}-text`}>{stop.text}</p>
          {interactive ? (
            <div className={`rcg-try${done ? " ok" : ""}`} role="status" aria-live="polite">
              {done ? (
                <>
                  <Check size={14} aria-hidden="true" /> {G.tour.done}
                </>
              ) : (
                <>
                  <b>{G.tour.tryIt}:</b> {stop.action} <span className="rcg-wait">{G.tour.waiting}</span>
                </>
              )}
            </div>
          ) : null}
          <div className="rcg-actions">
            <Btn variant="ghost" size="sm" onClick={end}>
              {G.tour.skip}
            </Btn>
            <span className="rcg-spacer" />
            {index > 0 ? (
              <Btn size="sm" onClick={() => go(index - 1, -1)}>
                {G.tour.back}
              </Btn>
            ) : null}
            {interactive && !done ? (
              <>
                <Btn size="sm" variant="ghost" onClick={() => go(index + 1, 1)}>
                  {G.tour.next}
                </Btn>
                <Btn
                  size="sm"
                  variant="pri"
                  disabled={!target}
                  onClick={() => {
                    if (!target || !stop.doIt) return;
                    stop.doIt(ctxRef.current, target);
                    setDone(true);
                  }}
                >
                  {G.tour.doIt}
                </Btn>
              </>
            ) : (
              <Btn size="sm" variant="pri" autoFocus={done} onClick={() => go(index + 1, 1)}>
                {last ? G.tour.finish : G.tour.next}
              </Btn>
            )}
          </div>
        </motion.div>
      </div>
    </StudioPortal>
  );
}
