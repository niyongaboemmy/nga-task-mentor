/**
 * The school's old card beside the new one (step 1, "Copy your old card").
 * A marker inside the canvas scroller makes the canvas leave room on the
 * left (the card's Fit zoom follows); the photo is drawn in that room as a
 * fixed panel, so it stays put while the card scrolls. Client only: the
 * photo is an object URL and is never uploaded. Rendered by the overlay
 * root (overlayRoot.tsx), so it uses the html.dark class, not ThemeContext.
 */
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { notify } from "../ui/notify";
import { studioSession, useStudioSession } from "./session";
import { CANVAS6_STRINGS as S } from "./strings";

const SCROLLER_ID = "rcs-canvas-scroll";

export default function ReferenceOverlay() {
  const reference = useStudioSession((s) => s.reference);
  const opacity = useStudioSession((s) => s.opacity);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  // Look the scroller up again when a photo arrives: the canvas may have remounted since.
  useEffect(() => {
    setScroller(document.getElementById(SCROLLER_ID));
  }, [reference]);

  useLayoutEffect(() => {
    if (!scroller) return;
    const place = () => {
      const r = scroller.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(scroller).paddingLeft) || 0;
      if (pad < 80) return setBox(null);
      setBox({ left: r.left + 12, top: r.top + 12, width: pad - 20, height: Math.max(120, r.height - 24) });
    };
    // The padding arrives with the marker; measure after it is in the DOM.
    const raf = requestAnimationFrame(place);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(scroller);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [scroller]);

  if (!reference || !scroller) return null;
  return (
    <>
      {createPortal(<span className="rcs6-refspace" aria-hidden="true" />, scroller)}
      {box ? (
        <div className="rcs-root rcs-portal">
          <aside className="rcs6-ref" style={box} aria-label={S.referenceLabel}>
            <header>
              <span title={reference.name}>{S.referenceLabel}</span>
              <input type="range" min={0.2} max={1} step={0.05} value={opacity} aria-label={S.opacity} onChange={(e) => studioSession.setOpacity(Number(e.target.value))} />
              <button
                type="button"
                className="rcs-ico"
                style={{ width: 28, height: 28 }}
                aria-label={S.hidePhoto}
                title={S.hidePhoto}
                onClick={() => {
                  studioSession.setCompare(false);
                  notify.info(S.photoHidden);
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </header>
            <div className="img">
              <img src={reference.url} alt={S.referenceAlt} style={{ opacity }} />
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
