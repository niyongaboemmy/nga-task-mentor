/**
 * "What changes for families": the changed areas and moved averages on the
 * preview class (instant, on this device), then the dry run on a real
 * class (POST /:id/dry-run): the draft and the live version side by side.
 * Skeleton of 3 rows + a meter while it runs, numbers count up, inline
 * error with Retry. Runs once when the step opens for an unseen draft;
 * "Run again" after edits (the server allows 30 runs an hour).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Play } from "lucide-react";
import { fmt } from "../../../vendor/report-card-engine";
import { toStudioError } from "../api/errors";
import { useStudio } from "../store/hooks";
import { useLiveResult } from "../shell/resultContext";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { Skeleton } from "../../../components/ui/Skeleton";
import { Btn } from "../ui/controls";
import { CountUp, FadeIn } from "../ui/motion";
import { notify } from "../ui/notify";
import { GroupTitle } from "./fields";
import { publishApi } from "./publishApi";
import { changedAreaNames, movedLearners, normalizeDryRun, type DryRunView } from "./publishModel";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.publish;
const SHOWN = 5;

/** The last run per template survives step changes (no second run for the same draft). */
const lastRun = new Map<number, { key: string; view: DryRunView }>();

function pct(n: number | null) {
  return n == null ? S.nothing : `${fmt(n, "auto1")}%`;
}
function delta(n: number | null) {
  if (n == null) return S.nothing;
  const v = fmt(Math.abs(n), "auto2");
  return n > 0 ? `+${v}` : n < 0 ? `−${v}` : "0";
}

function Stat({ value, label, warn }: { value: number; label: string; warn?: boolean }) {
  return (
    <div className={`rcs6-stat${warn && value ? " warn" : ""}`}>
      <b>
        <CountUp value={value} />
      </b>
      <span>{label}</span>
    </div>
  );
}

function LocalChanges() {
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const live = useStudio((s) => s.live);
  const data = useStudio((s) => s.sample.data);
  const areas = useMemo(() => changedAreaNames(live?.definition, draft), [live, draft]);
  const moved = useMemo(() => (areas.length ? movedLearners(live?.definition, draft, data) : 0), [areas, live, draft, data]);
  if (!live) return <p className="rcs-hint">{S.changesFirst}</p>;
  if (!areas.length) return <p className="rcs-hint">{S.changesNone(live.version)}</p>;
  return (
    <>
      <div className="rcs6-chips">
        {areas.map((a) => (
          <span key={a} className="rcs6-chip">
            {a}
          </span>
        ))}
      </div>
      <p className="rcs-hint">
        {moved ? S.moved(moved) : S.noMoves} {S.approvedKeep}
      </p>
    </>
  );
}

function Result({ view, stale, onRun }: { view: DryRunView; stale: boolean; onRun: () => void }) {
  const [all, setAll] = useState(false);
  const moving = useMemo(
    () => view.learners.filter((l) => l.delta_pct != null && Math.abs(l.delta_pct) > 0.005).sort((a, b) => Math.abs(b.delta_pct ?? 0) - Math.abs(a.delta_pct ?? 0)),
    [view],
  );
  const rows = all ? moving : moving.slice(0, SHOWN);
  return (
    <FadeIn className="grid gap-2">
      <p className="rcs-hint">{S.dryRunClass(view.className, view.term)}</p>
      <p className="rcs-hint">{view.base ? S.dryRunBase(view.base) : S.dryRunNoBase}</p>
      {stale ? (
        <div className="rcs6-callout" role="status">
          <span>{S.dryRunStale}</span>
          <Btn size="sm" onClick={onRun}>
            {S.dryRunAgain}
          </Btn>
        </div>
      ) : null}
      {view.computeError ? (
        <p className="rcs6-err" role="alert">
          {view.computeError}
        </p>
      ) : null}
      <div className="rcs6-stats">
        <Stat value={view.totals.changed} label={S.statChanged} />
        <Stat value={view.totals.positions} label={S.statPositions} />
        <Stat value={view.totals.grades} label={S.statGrades} />
        <Stat value={view.totals.missing} label={S.statMissing} warn />
      </div>
      <div className="rcs6-rows" role="table" aria-label={S.classOverall}>
        <div className="r h" role="row">
          <span role="columnheader">{S.classOverall}</span>
          <span className="n" role="columnheader">
            {S.newCol}
          </span>
          <span className="n" role="columnheader">
            {S.liveCol}
          </span>
          <span className="n" role="columnheader">
            ±
          </span>
        </div>
        <div className="r" role="row">
          <span role="cell">{S.classOverall}</span>
          <span className="n" role="cell">
            {pct(view.totals.overallDraft)}
          </span>
          <span className="n" role="cell">
            {pct(view.totals.overallLive)}
          </span>
          <span className={`n ${(view.totals.overallDelta ?? 0) > 0 ? "up" : (view.totals.overallDelta ?? 0) < 0 ? "down" : ""}`} role="cell">
            {delta(view.totals.overallDelta)}
          </span>
        </div>
      </div>
      <b className="text-[13px]">{S.learnersMoving}</b>
      {moving.length ? (
        <div className="rcs6-rows" role="table" aria-label={S.learnersMoving}>
          <div className="r h" role="row">
            <span role="columnheader" />
            <span className="n" role="columnheader">
              {S.newCol}
            </span>
            <span className="n" role="columnheader">
              {S.liveCol}
            </span>
            <span className="n" role="columnheader">
              ±
            </span>
          </div>
          {rows.map((l) => (
            <div className="r" role="row" key={l.student_id}>
              <span role="cell" title={l.name}>
                {S.learnerRow(l.name)}
              </span>
              <span className="n" role="cell">
                {pct(l.draft?.pct ?? null)}
              </span>
              <span className="n" role="cell">
                {pct(l.live?.pct ?? null)}
              </span>
              <span className={`n ${(l.delta_pct ?? 0) > 0 ? "up" : "down"}`} role="cell">
                {delta(l.delta_pct)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="rcs-hint">{S.noMoves}</p>
      )}
      {moving.length > SHOWN ? (
        <Btn size="sm" variant="ghost" onClick={() => setAll((a) => !a)}>
          {all ? S.showFewer : S.showAllLearners(moving.length)}
        </Btn>
      ) : null}
      {view.moved.length ? (
        <>
          <b className="text-[13px]">{S.averagesMoving}</b>
          <div className="rcs6-rows" role="table" aria-label={S.averagesMoving}>
            {view.moved.map((a) => (
              <div className="r" role="row" key={a.subject}>
                <span role="cell" title={a.name}>
                  {a.name}
                </span>
                <span className="n" role="cell">
                  {pct(a.draft)}
                </span>
                <span className="n" role="cell">
                  {pct(a.live)}
                </span>
                <span className={`n ${(a.delta ?? 0) > 0 ? "up" : "down"}`} role="cell">
                  {delta(a.delta)}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </FadeIn>
  );
}

export default function DryRunPanel() {
  const templateId = useStudio((s) => s.templateId);
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const classId = useStudio((s) => s.sample.classGroupId);
  const fallback = useStudio((s) => s.sample.fallback);
  const card = useStudio((s) => s.view.card);
  const { blockers } = useLiveResult();
  const kind: "termly" | "annual" = card === "year" ? "annual" : "termly";
  const key = useMemo(() => (draft ? `${classId ?? ""}|${kind}|${JSON.stringify(draft)}` : ""), [draft, classId, kind]);
  const cached = templateId != null ? lastRun.get(templateId) : undefined;
  const [view, setView] = useState<DryRunView | null>(cached?.view ?? null);
  const [ranKey, setRanKey] = useState<string | null>(cached?.key ?? null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const showSkeleton = useDelayedFlag(status === "loading");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const canRun = templateId != null && !!draft && !fallback && blockers.length === 0;

  const run = useCallback(
    async (manual: boolean) => {
      if (!canRun || templateId == null || !draft) return;
      const runKey = key;
      setStatus("loading");
      setError(null);
      try {
        const raw = await publishApi.dryRun(templateId, { definition: draft, class_group_id: classId, view: kind });
        const v = normalizeDryRun(raw);
        lastRun.set(templateId, { key: runKey, view: v });
        if (!alive.current) return;
        setView(v);
        setRanKey(runKey);
        setStatus("idle");
        if (manual) notify.success(S.dryRunDone(v.totals.changed));
      } catch (e) {
        const err = toStudioError(e);
        if (!alive.current) return;
        setStatus("error");
        setError(err.message);
        notify.error(`${S.dryRunFailed} ${err.message}`, { actionLabel: S.retry, onAction: () => void run(true) });
      }
    },
    [canRun, templateId, draft, classId, kind, key],
  );

  // First visit with this draft: run once without being asked.
  useEffect(() => {
    if (canRun && !lastRun.has(templateId!)) void run(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId, canRun]);

  return (
    <div className="rcs-grp" aria-busy={status === "loading"}>
      <GroupTitle term="dry_run">{S.changes}</GroupTitle>
      <LocalChanges />
      <GroupTitle
        aside={
          canRun ? (
            <Btn size="sm" onClick={() => void run(true)} disabled={status === "loading"}>
              <Play size={12} aria-hidden="true" /> {view ? S.dryRunAgain : S.dryRunRun}
            </Btn>
          ) : null
        }
      >
        {S.dryRun}
      </GroupTitle>
      {fallback ? <p className="rcs-hint">{S.dryRunNoClass}</p> : null}
      {!fallback && blockers.length ? <p className="rcs6-warn">{S.dryRunBlockers}</p> : null}
      {status === "loading" && showSkeleton ? (
        <div className="grid gap-2" aria-hidden="true">
          <Skeleton className="h-1.5 w-full rounded-full" />
          <div className="rcs6-stats">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[52px] rounded-xl" />
            ))}
          </div>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-7 rounded-lg" />
          ))}
        </div>
      ) : status === "error" ? (
        <div className="rcs-item" role="alert">
          <span className="st bad">!</span>
          <div>
            <b>{S.dryRunFailed}</b>
            {error ? <small>{error}</small> : null}
          </div>
          <Btn size="sm" onClick={() => void run(true)}>
            {S.retry}
          </Btn>
        </div>
      ) : view ? (
        <Result view={view} stale={status !== "loading" && ranKey !== key} onRun={() => void run(true)} />
      ) : null}
    </div>
  );
}
