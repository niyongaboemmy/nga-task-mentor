import { useLayoutEffect, useRef, useState } from "react";
import StudioPortal from "./StudioPortal";

/** "How was 79 worked out?": a bubble at a screen point, kept inside the viewport (above the point when there is room). */
export default function ExplainBubble({ x, y, title, text }: { x: number; y: number; title: string; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)), top: y - h - 14 > 8 ? y - h - 14 : y + 18 });
  }, [x, y, title, text]);
  return (
    <StudioPortal>
      <div ref={ref} className="rcs-bubble" role="dialog" aria-label={title} style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }} onPointerDown={(e) => e.stopPropagation()}>
        <b>{title}</b>
        <div className="mono">{text}</div>
      </div>
    </StudioPortal>
  );
}
