import { RotateCw } from "lucide-react";
import { Skeleton } from "../../../components/ui/Skeleton";
import { useDelayedFlag } from "../../reportCardStudio/hooks/useDelayedFlag";
import { useCompleteness } from "../hooks/useCompleteness";
import { useDataEntryFlag } from "../hooks/useDataEntryFlag";
import { DE_STRINGS as T } from "../strings";
import { CompletenessBar, DeadlineText } from "./Completeness";

/**
 * Class row on the cycle page (plan 11.3): a progress bar and "12 missing"
 * chip coloured by severity. Renders nothing while the Studio is off or
 * the cycle has no id yet; a failed load hides it behind a small retry.
 */
export function ClassCompletenessChip({ cycleId, onOpen, className = "" }: { cycleId: number | null | undefined; onOpen?: () => void; className?: string }) {
  const flag = useDataEntryFlag();
  const { data, loading, failed, reload } = useCompleteness(cycleId, flag.enabled);
  const skeleton = useDelayedFlag(loading && !data);
  if (!flag.enabled || !cycleId) return null;
  if (failed)
    return (
      <button type="button" onClick={() => void reload()} aria-label={T.completeness.retry} title={T.completeness.unavailable} className={`relative z-10 grid h-6 w-6 place-items-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10 ${className}`}>
        <RotateCw className="h-3.5 w-3.5" />
      </button>
    );
  if (!data) return <span className={`block h-[22px] ${className}`}>{skeleton ? <Skeleton className="h-[22px] w-full rounded-full" /> : null}</span>;
  const body = (
    <>
      <span className="mb-0.5 flex items-center justify-between text-[11px] text-text-secondary-light dark:text-text-secondary-dark">
        <span>{T.tab.data}</span>
        <span className="tabular-nums">{data.totals.pct}%</span>
      </span>
      <CompletenessBar pct={data.totals.pct} missing={data.totals.missing} severity={data.cycle.severity} />
    </>
  );
  return onOpen ? (
    <button type="button" onClick={onOpen} className={`relative z-10 block w-full rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${className}`}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** Cycle header (plan 11.3): overall % and the next deadline. */
export function CycleCompletenessSummary({ cycleId, className = "" }: { cycleId: number | null | undefined; className?: string }) {
  const flag = useDataEntryFlag();
  const { data, loading, failed, reload } = useCompleteness(cycleId, flag.enabled);
  const skeleton = useDelayedFlag(loading && !data);
  if (!flag.enabled || !cycleId) return null;
  if (failed)
    return (
      <button type="button" onClick={() => void reload()} aria-label={T.completeness.retry} title={T.completeness.unavailable} className="grid h-6 w-6 place-items-center rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10">
        <RotateCw className="h-3.5 w-3.5" />
      </button>
    );
  if (!data) return <span className={`inline-block h-5 w-56 ${className}`}>{skeleton ? <Skeleton className="h-5 w-56 rounded-full" /> : null}</span>;
  return (
    <span className={`inline-flex flex-wrap items-center gap-3 ${className}`}>
      <span className="text-xs font-semibold text-text-primary-light dark:text-text-primary-dark">
        {T.tab.data}: {data.totals.pct}%
      </span>
      <CompletenessBar pct={data.totals.pct} missing={data.totals.missing} severity={data.cycle.severity} className="w-48" />
      <DeadlineText deadline={data.cycle.deadline} hoursLeft={data.cycle.hours_left} severity={data.cycle.severity} />
    </span>
  );
}
