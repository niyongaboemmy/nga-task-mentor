/**
 * The school's current card (the template's reference example) beside the
 * new one. Wide screens: a marker inside the canvas scroller makes the
 * canvas leave room on the left (the card's Fit zoom follows) and the
 * example is drawn in that room as a fixed panel, so it stays put while the
 * card scrolls. Narrow screens: the example takes the card's place (swap)
 * until "Show the card". Images can be faded; PDFs show in the browser's
 * own viewer (<object>) with a link as fallback. Rendered by the overlay
 * root (overlayRoot.tsx), so it uses the html.dark class, not ThemeContext.
 */
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { notify } from "../ui/notify";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { REFERENCE_STRINGS as R } from "../reference/strings";
import { isPdfReference, studioSession, useStudioSession } from "./session";

const SCROLLER_ID = "rcs-canvas-scroll";

export default function ReferenceOverlay() {
  const reference = useStudioSession((s) => s.reference);
  const opacity = useStudioSession((s) => s.opacity);
  const narrow = useMediaQuery("(max-width: 860px)");
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  // Look the scroller up again when an example arrives: the canvas may have remounted since.
  useEffect(() => {
    setScroller(document.getElementById(SCROLLER_ID));
  }, [reference]);

  useLayoutEffect(() => {
    if (!scroller) return;
    const place = () => {
      const r = scroller.getBoundingClientRect();
      // Stop above the floating view bar (Edit / Print / zoom / Compare) when it sits under the panel.
      const bar = scroller.parentElement?.querySelector(".rcs-vtool")?.getBoundingClientRect();
      const bottomOf = (left: number, width: number, fallback: number) =>
        bar && bar.height > 0 && bar.left < left + width && bar.right > left && bar.top > r.top ? Math.min(fallback, bar.top - 8) : fallback;
      if (narrow) {
        const left = r.left + 8;
        const width = Math.max(120, r.width - 16);
        return setBox({ left, top: r.top + 8, width, height: Math.max(160, bottomOf(left, width, r.bottom - 8) - (r.top + 8)) });
      }
      const pad = parseFloat(getComputedStyle(scroller).paddingLeft) || 0;
      if (pad < 80) return setBox(null);
      const left = r.left + 12;
      const width = pad - 20;
      setBox({ left, top: r.top + 12, width, height: Math.max(120, bottomOf(left, width, r.bottom - 12) - (r.top + 12)) });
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
  }, [scroller, narrow]);

  if (!reference || !scroller) return null;
  const pdf = isPdfReference(reference);
  const hide = () => {
    studioSession.setCompare(false);
    notify.info(R.hidden);
  };
  return (
    <>
      {narrow ? null : createPortal(<span className="rcs6-refspace" aria-hidden="true" />, scroller)}
      {box ? (
        <div className="rcs-root rcs-portal">
          <aside className={`rcs6-ref${narrow ? " narrow" : ""}`} style={box} aria-label={R.panelLabel}>
            <header>
              <span title={reference.name}>{reference.name || R.panelLabel}</span>
              {!pdf ? <input type="range" min={0.2} max={1} step={0.05} value={opacity} aria-label={R.opacity} onChange={(e) => studioSession.setOpacity(Number(e.target.value))} /> : null}
              {narrow ? (
                <button type="button" className="swap" onClick={() => studioSession.setCompare(false)}>
                  {R.narrowShowCard}
                </button>
              ) : (
                <button type="button" className="rcs-ico" style={{ width: 28, height: 28 }} aria-label={R.hide} title={R.hide} onClick={hide}>
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </header>
            <div className="img">
              {pdf ? (
                <object data={reference.url} type="application/pdf" aria-label={R.imageAlt}>
                  <div className="fallback">
                    <span>{R.pdfFallback}</span>
                    <a href={reference.url} target="_blank" rel="noopener noreferrer">
                      {R.openPdf}
                    </a>
                  </div>
                </object>
              ) : (
                <img src={reference.url} alt={R.imageAlt} style={{ opacity }} />
              )}
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
