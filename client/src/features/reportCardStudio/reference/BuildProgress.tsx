/**
 * The build stepper: Reading your card -> Trying <provider> -> Building the
 * table -> Saving, with the seconds since it started, the providers that
 * didn't answer, a bar and Cancel. Used by the New card dialog and the
 * Studio's canvas panel.
 */
import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Btn } from "../ui/controls";
import { providerName, type BuildProgressState } from "./aiBuild";
import { REFERENCE_STRINGS } from "./strings";

const B = REFERENCE_STRINGS.build;
const ORDER = ["reading", "provider", "building", "saving"] as const;

function useElapsed(startedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [startedAt]);
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

export default function BuildProgress({ progress, onCancel, compact = false }: { progress: BuildProgressState; onCancel?: () => void; compact?: boolean }) {
  const secs = useElapsed(progress.startedAt);
  const at = progress.stage === "done" ? ORDER.length : ORDER.indexOf(progress.stage);
  const label = (k: (typeof ORDER)[number]) => (k === "provider" ? B.stages.provider(providerName(progress.provider) || null) : B.stages[k]);
  const pct = Math.round(((at + (progress.stage === "done" ? 0 : 0.5)) / ORDER.length) * 100);
  return (
    <div className={`rcs-aibuild${compact ? " compact" : ""}`} data-testid="ai-build-progress">
      {!compact ? (
        <div className="rcs-aibuild-head">
          <b>{B.title}</b>
          <span className="rcs-hint">{B.usually}</span>
        </div>
      ) : null}
      <ol className="rcs-aibuild-steps" aria-label={B.stepsLabel}>
        {ORDER.map((k, i) => {
          const state = i < at ? "done" : i === at ? "now" : "todo";
          return (
            <li key={k} className={state} aria-current={state === "now" ? "step" : undefined}>
              <i aria-hidden="true">{state === "done" ? <Check size={12} /> : state === "now" ? <Loader2 size={12} className="animate-spin" /> : i + 1}</i>
              <span>{label(k)}</span>
            </li>
          );
        })}
      </ol>
      <div className="rcs-aibuild-bar" role="progressbar" aria-label={B.stepsLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {progress.message || progress.tried.length ? (
        <p className="rcs-hint" role="status" aria-live="polite">
          {[...progress.tried.map((t) => B.notAnswered(providerName(t))), progress.message].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      <div className="rcs-aibuild-foot">
        <span className="rcs-hint" aria-label={`${secs} seconds`}>
          {B.elapsed(secs)}
        </span>
        {onCancel ? (
          <Btn size="sm" variant="ghost" onClick={onCancel}>
            {B.cancel}
          </Btn>
        ) : null}
      </div>
    </div>
  );
}
