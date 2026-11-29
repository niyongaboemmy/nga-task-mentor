/**
 * "What changes for families" (plan 8.3 dry run): computes a real class with
 * the draft and with the live version on the server and shows how many
 * averages, positions and grades would move. Numbers count up; skeleton of
 * three rows and a meter while waiting; inline error with Retry. Nothing is
 * saved. The server allows 30 runs per hour, so it runs on request (or once
 * when `auto` is set).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Play, RefreshCw } from "lucide-react";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { Skeleton } from "../../../components/ui/Skeleton";
import { toStudioError } from "../api/errors";
import InfoTip from "../ui/InfoTip";
import { Btn } from "../ui/controls";
import { CountUp, FadeIn } from "../ui/motion";
import { notify } from "../ui/notify";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { managerApi } from "../manager/api";
import type { DryRunResult } from "../manager/types";
import { PUBLISH_STRINGS as P } from "./strings";

const pct = (n: number | null | undefined) => (n == null ? "–" : `${n.toFixed(1)}%`);
const signed = (n: number | null | undefined) => (n == null ? "" : `${n > 0 ? "+" : ""}${n.toFixed(1)}`);

export interface DryRunPanelProps {
  templateId: number;
  /** The draft to compare (defaults to the stored draft). */
  definition?: TemplateDefinition | null;
  classGroupId?: number | null;
  view?: "termly" | "annual";
  term?: number | null;
  /** Run once when mounted. */
  auto?: boolean;
  /** Reports the latest result (the publish dialog uses the counts). */
  onResult?: (r: DryRunResult | null) => void;
}

type State = { status: "idle" } | { status: "loading" } | { status: "ready"; data: DryRunResult } | { status: "error"; code: string; message: string };

function Stat({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return (
    <div className="rounded-xl border border-[var(--line)] px-2.5 py-1.5">
      <div className="text-[11px] text-[var(--muted)]">{label}</div>
      <div className="text-base font-semibold tabular-nums" style={{ color: tone && value ? "var(--warn)" : undefined }}>
        <CountUp value={value} />
      </div>
    </div>
  );
}

export default function DryRunPanel({ templateId, definition, classGroupId, view = "annual", term, auto = false, onResult }: DryRunPanelProps) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [all, setAll] = useState(false);
  const showSkeleton = useDelayedFlag(state.status === "loading");
  const ran = useRef(false);
  const reported = useRef(onResult);
  useEffect(() => {
    reported.current = onResult;
  }, [onResult]);

  const run = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const data = await managerApi.dryRun(templateId, { class_group_id: classGroupId ?? undefined, view, term: term ?? undefined, definition: definition ?? undefined });
      setState({ status: "ready", data });
      reported.current?.(data);
    } catch (e) {
      const err = toStudioError(e);
      setState({ status: "error", code: err.code, message: err.message });
      reported.current?.(null);
      if (err.code !== "NO_CLASS_DATA") notify.error(P.dryRun.failed, { detail: err.code === "RATE_LIMITED" ? P.dryRun.rateLimited : err.message, ...(err.code === "RATE_LIMITED" ? {} : { actionLabel: P.retry, onAction: () => void run() }) });
    }
  }, [templateId, classGroupId, view, term, definition]);

  useEffect(() => {
    if (auto && !ran.current) {
      ran.current = true;
      void run();
    }
  }, [auto, run]);

  const body = () => {
    if (state.status === "idle")
      return (
        <Btn size="sm" onClick={() => void run()}>
          <Play size={13} aria-hidden="true" /> {P.dryRun.run}
        </Btn>
      );
    if (state.status === "loading")
      return showSkeleton ? (
        <div className="grid gap-2" aria-hidden="true">
          <Skeleton className="h-1.5 rounded-full" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-8 rounded-xl" />
          ))}
        </div>
      ) : (
        <div style={{ minHeight: 128 }} />
      );
    if (state.status === "error") {
      const msg = state.code === "NO_CLASS_DATA" ? P.dryRun.noClass : state.code === "RATE_LIMITED" ? P.dryRun.rateLimited : state.message;
      return (
        <div className="rcs-item" role={state.code === "NO_CLASS_DATA" ? "status" : "alert"}>
          <span className={`st ${state.code === "NO_CLASS_DATA" ? "info" : "bad"}`}>{state.code === "NO_CLASS_DATA" ? "i" : "!"}</span>
          <div>
            <b>{state.code === "NO_CLASS_DATA" ? P.dryRun.title : P.dryRun.failed}</b>
            <small>{msg}</small>
          </div>
          {state.code === "NO_CLASS_DATA" || state.code === "RATE_LIMITED" ? (
            <span />
          ) : (
            <Btn size="sm" onClick={() => void run()}>
              {P.retry}
            </Btn>
          )}
        </div>
      );
    }
    const d = state.data;
    const t = d.totals;
    const share = t.learners ? Math.min(100, Math.round((t.changed / t.learners) * 100)) : 0;
    const rows = [...d.learners].filter((l) => l.delta_pct != null && Math.abs(l.delta_pct) > 0.004).sort((a, b) => Math.abs(b.delta_pct ?? 0) - Math.abs(a.delta_pct ?? 0));
    const shown = all ? rows : rows.slice(0, 5);
    const errs = [d.compute_errors?.draft ? P.dryRun.computeError(P.dryRun.draft, d.compute_errors.draft) : null, d.compute_errors?.live ? P.dryRun.computeError(P.dryRun.live, d.compute_errors.live) : null].filter(Boolean) as string[];
    return (
      <FadeIn className="grid gap-2">
        <span className="rcs-hint">
          {[d.class_group?.name, d.base ? P.dryRun.against(d.base.label) : null].filter(Boolean).join(" · ")}
        </span>
        <div className="rcs-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} aria-label={P.dryRun.changed}>
          <i style={{ width: `${share}%` }} />
        </div>
        <p className="text-sm">{t.changed ? P.dryRun.moved(t.changed, t.learners) : P.dryRun.noMove}</p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <Stat label={P.dryRun.changed} value={t.changed} tone="warn" />
          <Stat label={P.dryRun.positions} value={t.positions_changed} tone="warn" />
          <Stat label={P.dryRun.grades} value={t.grades_changed} tone="warn" />
          <Stat label={P.dryRun.missing} value={t.missing_marks} tone="warn" />
        </div>
        <dl className="rcs-kv">
          <dt className="inline-flex items-center gap-1">
            {P.dryRun.overall} <InfoTip term="class_average" />
          </dt>
          <dd>
            {pct(t.class_overall.live)} → {pct(t.class_overall.draft)} {t.class_overall.delta ? <span className="rcs-hint">({signed(t.class_overall.delta)})</span> : null}
          </dd>
        </dl>
        {errs.map((e) => (
          <p key={e} className="rcs-hint" style={{ color: "var(--bad)" }}>
            {e}
          </p>
        ))}
        {rows.length ? (
          <div className="grid gap-1">
            <span className="rcs-hint">{P.dryRun.biggest}</span>
            <ul className="grid gap-1 text-[12.5px]">
              {shown.map((l) => (
                <li key={String(l.student_id)} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-lg border border-[var(--line)] px-2 py-1">
                  <span className="truncate">{l.name}</span>
                  <span className="tabular-nums text-[var(--muted)]">
                    {pct(l.live?.pct)} → {pct(l.draft?.pct)}
                  </span>
                  <span className="tabular-nums font-semibold" style={{ color: (l.delta_pct ?? 0) < 0 ? "var(--bad)" : "var(--ok)" }}>
                    {signed(l.delta_pct)}
                  </span>
                </li>
              ))}
            </ul>
            {rows.length > 5 ? (
              <Btn size="sm" variant="ghost" className="justify-self-start" onClick={() => setAll((v) => !v)}>
                {all ? P.dryRun.showLess : P.dryRun.showAll(rows.length)}
              </Btn>
            ) : null}
          </div>
        ) : null}
        <div className="rcs-row justify-between">
          <span className="rcs-hint">{P.dryRun.nothingSaved}</span>
          <Btn size="sm" variant="ghost" onClick={() => void run()}>
            <RefreshCw size={13} aria-hidden="true" /> {P.dryRun.rerun}
          </Btn>
        </div>
      </FadeIn>
    );
  };

  return (
    <section className="rcs-grp" aria-busy={state.status === "loading"}>
      <h3>
        <span className="inline-flex items-center gap-1">
          {P.dryRun.title} <InfoTip term="dry_run" />
        </span>
        {state.status === "loading" ? <Loader2 size={13} className="animate-spin text-[var(--muted)]" aria-hidden="true" /> : null}
      </h3>
      {body()}
      <span className="sr-only" role="status" aria-live="polite">
        {state.status === "loading" ? P.dryRun.running : ""}
      </span>
    </section>
  );
}
