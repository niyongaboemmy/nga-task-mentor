/**
 * Live thumbnail of a template: the real card renderer on the invented
 * sample class, scaled into the manager card. When the list row carries no
 * definition the card loads the template's detail once it scrolls into
 * view (cached per template and edit time).
 */
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DATASETS, SCHOOL, compute } from "../../../vendor/report-card-engine";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { ReportCardView } from "../../../components/ReportCard/blocks";
import { Skeleton } from "../../../components/ui/Skeleton";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { managerApi } from "./api";
import { MANAGER_STRINGS as M } from "./strings";
import { ThumbBrandContext } from "./helpers";

const SCHOOL_SAMPLE = { ...SCHOOL };
const cache = new Map<string, Promise<{ def: TemplateDefinition | null; assets: Record<string, string> }>>();

function loadDef(id: number, stamp: string | null) {
  const key = `${id}:${stamp ?? ""}`;
  let p = cache.get(key);
  if (!p) {
    p = managerApi.get(id).then((d) => ({ def: d.draft ?? d.live?.definition ?? null, assets: d.assets }));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

export default function TemplateThumb({ id, def: given, stamp, className = "" }: { id: number; def: TemplateDefinition | null; stamp: string | null; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const brand = useContext(ThumbBrandContext);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState<{ def: TemplateDefinition | null; assets: Record<string, string> } | null>(null);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const def = given ?? loaded?.def ?? null;

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (given || !visible) return;
    let live = true;
    setFailed(false);
    loadDef(id, stamp)
      .then((r) => live && setLoaded(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [given, visible, id, stamp]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const result = useMemo(() => {
    if (!def) return null;
    try {
      return compute(def, DATASETS[def.dataset === "tvet" ? "tvet" : "primary"], { kind: "annual" });
    } catch {
      return null;
    }
  }, [def]);

  const assets = useMemo(() => ({ ...(brand?.assets ?? {}), ...(loaded?.assets ?? {}) }), [brand, loaded]);
  const pageW = def?.layout.page.orientation === "landscape" ? 1123 : 794;
  const scale = width ? width / pageW : 0.3;
  const waiting = !def && !failed;
  const showSkeleton = useDelayedFlag(waiting && visible);

  return (
    <div className={`rcs-thumb ${className}`} ref={box} aria-hidden="true">
      {def && result ? (
        <div style={{ transform: `scale(${scale})`, width: pageW }}>
          <ReportCardView def={def} result={result} school={SCHOOL_SAMPLE} brand={brand?.theme} resolveAsset={(ref) => assets[ref] ?? null} watermark={null} />
        </div>
      ) : failed || (def && !result) ? (
        <span className="absolute inset-0 grid place-items-center text-xs text-slate-400">{M.card.thumbFailed}</span>
      ) : showSkeleton ? (
        <div className="absolute inset-0 grid gap-2 p-4">
          <Skeleton className="h-4 w-1/2 !bg-gray-200" />
          <Skeleton className="h-3 w-1/3 !bg-gray-200" />
          <Skeleton className="h-16 !bg-gray-100" />
        </div>
      ) : null}
    </div>
  );
}
