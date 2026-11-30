import { useState, useSyncExternalStore } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Columns2, Maximize2, Minus, Plus } from "lucide-react";
import { TopProgressBar } from "../../../components/ui/Skeleton";
import { useStudio } from "../store/hooks";
import type { CardKey } from "../store/studioSlice";
import { useStudioActions } from "./actionsContext";
import { useSteps } from "./stepRegistry";
import { useLiveResult } from "./resultContext";
import CardCanvas from "./CardCanvas";
import InfoTip from "../ui/InfoTip";
import { Btn, Seg } from "../ui/controls";
import { STUDIO_STRINGS as T } from "../ui/strings";
import { notify } from "../ui/notify";
import { studioSession, useStudioSession } from "../canvas/session";
import { REFERENCE_STRINGS as R } from "../reference/strings";
import BuiltPanel from "../reference/BuiltPanel";

const TIPS_KEY = "rcstudio.tipsOk";
const DEFAULT_TERMS = [1, 2, 3];
const NO_STUDENTS: never[] = [];

function readTipsOk(): boolean {
  try {
    return localStorage.getItem(TIPS_KEY) === "1";
  } catch {
    return false;
  }
}

function CanvasBar() {
  const actions = useStudioActions();
  const card = useStudio((s) => s.view.card);
  const terms = useStudio((s) => s.sample.data?.terms ?? DEFAULT_TERMS);
  const students = useStudio((s) => s.sample.data?.students ?? NO_STUDENTS);
  const studentId = useStudio((s) => s.view.studentId);
  const problems = useStudio((s) => s.view.problems);
  const sampleBusy = useStudio((s) => s.sample.status === "loading" && !!s.sample.data);
  const classes = useStudio((s) => s.sample.classes);
  const classId = useStudio((s) => s.sample.classGroupId);
  const { problemCount } = useLiveResult();
  const idx = Math.max(0, students.findIndex((x) => String(x.id) === String(studentId)));
  const current = students[idx];
  const cards: CardKey[] = [...terms.map((t) => `t${t}` as CardKey), "year"];

  return (
    <div className="rcs-cbar">
      <div className="rcs-row">
        <Seg
          small
          label={T.canvas.label}
          value={card}
          onChange={(v) => actions.setCard(v)}
          options={cards.map((k) => ({
            value: k,
            title: k === "year" ? T.canvas.yearCard : T.canvas.termCard(Number(k.slice(1))),
            label:
              k === "year" ? (
                T.canvas.year
              ) : (
                <>
                  <span className="rcs-tl-long">{T.canvas.termLong(Number(k.slice(1)))}</span>
                  <span className="rcs-tl-short">{T.canvas.termShort(Number(k.slice(1)))}</span>
                </>
              ),
          }))}
        />
        {students.length ? (
          <div className="rcs-stepper" title={T.canvas.learnerHint}>
            <button type="button" aria-label={T.canvas.prevLearner} onClick={() => actions.stepLearner(-1)}>
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <span aria-live="polite">
              {current?.name || ""} <span className="rcs-hint">{`${idx + 1}/${students.length}`}</span>
            </span>
            <button type="button" aria-label={T.canvas.nextLearner} onClick={() => actions.stepLearner(1)}>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        ) : null}
        {classes.length > 1 ? (
          <select aria-label={T.canvas.chooseAnotherClass} value={classId ?? ""} onChange={(e) => actions.chooseClass(Number(e.target.value))} className="rcs-hide-narrow" style={{ borderRadius: 999 }}>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <div className="rcs-row">
        <button type="button" className={`rcs-chip${problemCount ? "" : ""}`} aria-pressed={problems} title={T.canvas.problemsHint} onClick={actions.toggleProblems}>
          <AlertTriangle size={13} aria-hidden="true" />
          <span className="rcs-pl">{T.canvas.problems}</span>
          {problemCount ? <b>{problemCount}</b> : null}
        </button>
        <InfoTip term="problems" />
      </div>
      <TopProgressBar active={sampleBusy} className="rcs-progress" label={T.canvas.label} />
    </div>
  );
}

/** Show / hide the reference example beside the card (only when the template has one). */
function CompareToggle() {
  const has = useStudioSession((s) => s.reference != null);
  const compare = useStudioSession((s) => s.compare);
  if (!has) return null;
  const label = compare ? R.compareOn : R.compareOff;
  return (
    <>
      <span className="rcs-vsep" />
      <button
        type="button"
        className="rcs-zb"
        style={{ display: "inline-flex", alignItems: "center" }}
        aria-pressed={compare}
        aria-label={label}
        title={label}
        onClick={() => {
          studioSession.setCompare(!compare);
          notify.info(compare ? R.hidden : R.shown, { id: "rcs-ref-compare" });
        }}
      >
        <Columns2 size={14} aria-hidden="true" />
        <span className="rcs-hide-narrow" style={{ marginLeft: 4 }}>
          {R.compare}
        </span>
      </button>
    </>
  );
}

function ViewBar() {
  const actions = useStudioActions();
  const mode = useStudio((s) => s.view.mode);
  const device = useStudio((s) => s.view.device);
  const zoom = useStudio((s) => s.view.zoom);
  const scale = useStudio((s) => s.view.scale);
  const pct = `${zoom === "fit" ? `${T.canvas.fit} ` : ""}${Math.round((scale || 1) * 100)}%`;
  const step = (d: number) => actions.setZoom(Math.round(Math.max(0.25, Math.min(2, (scale || 1) + d)) * 100) / 100);
  return (
    <div className="rcs-vtool" role="toolbar" aria-label={T.canvas.label}>
      <Seg
        small
        label={T.canvas.edit}
        value={mode}
        onChange={(v) => actions.setMode(v)}
        options={[
          { value: "edit", label: T.canvas.edit, title: T.canvas.editHint },
          { value: "preview", label: T.canvas.preview, title: T.canvas.previewHint },
        ]}
      />
      <span className="rcs-vsep" />
      <Seg
        small
        label={T.canvas.print}
        value={device}
        onChange={(v) => actions.setDevice(v)}
        options={[
          { value: "print", label: T.canvas.print },
          { value: "phone", label: T.canvas.phone },
        ]}
      />
      {device === "print" ? (
        // Phones always fit the card to the screen (zoom lives in full screen), so the zoom group stays off the
        // narrow bar and the bar fits on a 390 px screen without scrolling.
        <>
          <span className="rcs-vsep rcs-hide-narrow" />
          <div className="rcs-hide-narrow inline-flex flex-none items-center">
            <button type="button" className="rcs-zb" aria-label={T.canvas.zoomOut} title={T.canvas.zoomOut} onClick={() => step(-0.1)}>
              <Minus size={14} aria-hidden="true" />
            </button>
            <button type="button" className="rcs-zb rcs-zv" title={T.canvas.fitHint} onClick={() => actions.setZoom("fit")}>
              {pct}
            </button>
            <button type="button" className="rcs-zb" aria-label={T.canvas.zoomIn} title={T.canvas.zoomIn} onClick={() => step(0.1)}>
              <Plus size={14} aria-hidden="true" />
            </button>
          </div>
        </>
      ) : null}
      <CompareToggle />
      <span className="rcs-vsep" />
      <button type="button" className="rcs-zb" aria-label={T.canvas.fullScreen} title={T.canvas.fullScreenHint} onClick={() => actions.openFullScreen(false)}>
        <Maximize2 size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function GuideBar() {
  const actions = useStudioActions();
  const steps = useSteps();
  const step = useStudio((s) => s.step);
  const cur = steps[step - 1];
  if (!cur) return null;
  const last = step >= steps.length;
  return (
    <div className="rcs-guidebar">
      <div className="gb-t">
        <span>{T.stepOf(step, steps.length)}</span>
        <b>{cur.title}</b>
      </div>
      <Btn size="sm" onClick={actions.openGuide}>
        {T.openGuide}
      </Btn>
      {last ? (
        <Btn size="sm" variant="pri" onClick={() => (cur.primary ? cur.primary.run(actions) : actions.openPublish())}>
          {cur.primary?.label || T.publishEllipsis}
        </Btn>
      ) : (
        <Btn size="sm" variant="pri" onClick={actions.nextStep}>
          {T.nextShort}
        </Btn>
      )}
    </div>
  );
}

/** The browser's own online state (navigator.onLine + online/offline events). */
function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}
const browserOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

export default function CanvasPane() {
  const mode = useStudio((s) => s.view.mode);
  const fallback = useStudio((s) => s.sample.fallback);
  const readOnly = useStudio((s) => s.readOnly);
  const savesOffline = useStudio((s) => s.save.status === "offline" || s.brandSave.status === "offline");
  // The banner shows as soon as the browser goes offline (edits then wait on this device), not only after the save retries ran out.
  const online = useSyncExternalStore(subscribeOnline, browserOnline, () => true);
  const offline = savesOffline || (!online && !readOnly);
  const [tipsOk, setTipsOk] = useState(readTipsOk);
  return (
    <main className="rcs-pane rcs-canvas" aria-label={T.canvas.label}>
      <CanvasBar />
      <div className="rcs-cscroll rcs-scroll" id="rcs-canvas-scroll">
        {!tipsOk && mode === "edit" ? (
          <div className="rcs-tips">
            <ol>
              {T.welcomeTips.map((t, i) => (
                <li key={t}>
                  <i>{i + 1}</i>
                  {t}
                </li>
              ))}
            </ol>
            <Btn
              size="sm"
              onClick={() => {
                setTipsOk(true);
                try {
                  localStorage.setItem(TIPS_KEY, "1");
                } catch {
                  /* per-viewer convenience only */
                }
              }}
            >
              {T.gotIt}
            </Btn>
          </div>
        ) : null}
        {readOnly ? (
          <div className="rcs-notice warn" role="status">
            {T.readOnlyBanner}
          </div>
        ) : null}
        {offline ? (
          <div className="rcs-notice warn" role="status">
            {T.offlineBanner}
          </div>
        ) : null}
        {fallback ? <div className="rcs-notice">{T.canvas.sampleClass}</div> : null}
        <BuiltPanel />
        <CardCanvas />
      </div>
      <ViewBar />
      <GuideBar />
    </main>
  );
}
