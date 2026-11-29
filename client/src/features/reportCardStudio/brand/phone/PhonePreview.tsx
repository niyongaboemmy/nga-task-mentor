/**
 * A small live phone card (learners and parents), with its own Light / Dark
 * switch so the school can check both without changing the app theme. The
 * canvas phone view (Show on the canvas) follows the app theme.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { PhoneReportCard } from "../../../../components/ReportCard/blocks";
import { Skeleton } from "../../../../components/ui/Skeleton";
import { useCardInputs } from "../../shell/useCardInputs";
import { useStudioActions } from "../../shell/actionsContext";
import { useStudio } from "../../store/hooks";
import { useDelayedFlag } from "../../hooks/useDelayedFlag";
import { Seg } from "../../ui/controls";
import { notify } from "../../ui/notify";
import { BRAND_STRINGS as B } from "../strings";
import { brandUi, useBrandUi, type PhoneTheme } from "../brandUi";

const P = B.phone;
const PHONE_W = 390;
const PHONE_H = 760;

export default function PhonePreview() {
  const actions = useStudioActions();
  const { def, result, studentId, school, brand, resolveAsset, version, error } = useCardInputs();
  const loading = useStudio((s) => s.sample.status === "loading" && !s.sample.data);
  const theme = useBrandUi((s) => s.phone);
  const showSkeleton = useDelayedFlag(loading);
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);

  useLayoutEffect(() => {
    const el = boxRef.current?.parentElement;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => setScale(Math.max(0.4, Math.min(0.75, (el.clientWidth - 8) / PHONE_W)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const setTheme = (t: PhoneTheme) => {
    if (t === theme) return;
    brandUi.setPhone(t);
    notify.info(P.themeSet(P.themes[t]), { id: "rcb-phone-theme" });
  };

  const w = PHONE_W * scale;
  const h = PHONE_H * scale;
  return (
    <div className="grid gap-2.5">
      <p className="rcs-hint">{P.hint}</p>
      <div className="rcs-row">
        <span className="grow text-[13px]">{P.theme}</span>
        <Seg small label={P.theme} value={theme} onChange={setTheme} options={(["light", "dark"] as const).map((v) => ({ value: v, label: P.themes[v] }))} />
      </div>
      <div className="rcb-phone-wrap">
        <div ref={boxRef} className="rcb-phone-box" style={{ width: w, height: h }} aria-busy={loading} aria-label={P.title}>
          {showSkeleton || loading ? (
            showSkeleton ? <Skeleton className="h-full w-full rounded-[28px]" /> : null
          ) : !def || !result || error ? (
            <div className="grid h-full place-items-center rounded-[28px] border border-dashed border-[var(--line-2)] p-4 text-center">
              <span className="rcs-hint">{P.nothing}</span>
            </div>
          ) : (
            <div className={`rcs-phone${theme === "dark" ? " pdark" : ""}`} style={{ transform: `scale(${scale})`, width: PHONE_W, height: PHONE_H, maxWidth: "none" }}>
              <div className="notch" />
              <div className="rcs-scroll">
                <PhoneReportCard def={def} result={result} studentId={studentId} school={school} brand={brand} resolveAsset={resolveAsset} version={version} dark={theme === "dark"} />
              </div>
            </div>
          )}
        </div>
        <button type="button" className="rcs-btn sm" onClick={() => actions.setDevice("phone")}>
          {P.open}
        </button>
      </div>
    </div>
  );
}
