import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DATASETS, SCHOOL, compute, presetDefinition } from "../../../vendor/report-card-engine";
import type { PresetKey } from "../../../vendor/report-card-engine";
import { ReportCardView } from "../../../components/ReportCard/blocks";
import { Skeleton } from "../../../components/ui/Skeleton";

const SCHOOL_SAMPLE = { ...SCHOOL };

/**
 * A live thumbnail of a preset: the real renderer on the preset's invented
 * sample class, scaled to the tile. Drawn after the first paint so the
 * guide shows at once; a skeleton holds the space meanwhile.
 */
function PresetThumb({ preset }: { preset: PresetKey }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [scale, setScale] = useState(0.15);
  const def = useMemo(() => presetDefinition(preset), [preset]);
  const result = useMemo(() => {
    if (!ready) return null;
    try {
      return compute(def, DATASETS[def.dataset === "tvet" ? "tvet" : "primary"], { kind: "annual" });
    } catch {
      return null;
    }
  }, [def, ready]);

  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useLayoutEffect(() => {
    if (!box.current) return;
    const w = def.layout.page.orientation === "landscape" ? 1123 : 794;
    setScale(box.current.clientWidth / w);
  }, [def, ready]);

  return (
    <div className="rcs6-thumb" ref={box} aria-hidden="true">
      {result ? (
        <div style={{ transform: `scale(${scale})` }}>
          <ReportCardView def={def} result={result} school={SCHOOL_SAMPLE} watermark={null} />
        </div>
      ) : (
        <Skeleton className="h-full w-full rounded-none !bg-gray-100" />
      )}
    </div>
  );
}

export default memo(PresetThumb);
