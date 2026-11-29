/**
 * One page of the class pack, rendered only while it is near the viewport
 * (virtualised): a paper skeleton of the same size holds its place before
 * and after, so the scroll position never jumps. Its height is measured
 * once rendered, because a long card can be taller than A4.
 */
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CardSkeleton } from "../ui/skeletons";

export interface PageBox {
  /** Nominal card size in CSS px (A4 at 96 dpi). */
  w: number;
  h: number;
  scale: number;
  landscape: boolean;
}

function LazyCardPage({ root, box, eager, label, caption, children }: { root: HTMLElement | null; box: PageBox; eager?: boolean; label: string; caption?: ReactNode; children: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(!!eager);
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    if (eager || !ref.current || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver((entries) => setNear(entries.some((e) => e.isIntersecting)), { root, rootMargin: "1200px 0px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [root, eager]);

  useLayoutEffect(() => {
    const el = cardRef.current?.querySelector<HTMLElement>(".rc-card");
    if (!near || !el) return;
    const measure = () => setHeight(el.offsetHeight || null);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [near, box.w]);

  const h = height ?? box.h;
  return (
    <div className="rcs-fs-item" ref={ref}>
      <div className="rcs-fs-page" style={{ width: box.w * box.scale, height: h * box.scale }} aria-busy={!near} aria-label={near ? undefined : label}>
        {near ? (
          <div className="rcs-scaler" ref={cardRef} style={{ transform: `scale(${box.scale})` }}>
            {children()}
          </div>
        ) : (
          <CardSkeleton scale={box.scale} landscape={box.landscape} />
        )}
      </div>
      {caption ? <div className="rcs-fs-cap">{caption}</div> : null}
    </div>
  );
}

export default memo(LazyCardPage);
