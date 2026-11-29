import { Skeleton } from "../../../components/ui/Skeleton";

/** Requirement matrix loading (plan 11.5): frozen column with 10 name bars, 6 header pills, cell blocks. */
export default function GridSkeleton() {
  return (
    <div aria-hidden="true" className="h-full overflow-hidden rounded-3xl border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark">
      <div className="flex border-b border-gray-200 bg-gray-50 dark:border-panel-line dark:bg-panel-raised">
        <div className="w-[220px] flex-none border-r border-gray-200 px-3 py-3 dark:border-panel-line">
          <Skeleton className="h-3 w-16" />
        </div>
        <div className="flex gap-3 px-3 py-2.5">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-6 w-28 rounded-full" />
          ))}
        </div>
      </div>
      {Array.from({ length: 10 }, (_, r) => (
        <div key={r} className="flex border-b border-gray-100 dark:border-white/5">
          <div className="flex w-[220px] flex-none items-center gap-2 border-r border-gray-100 px-3 py-2.5 dark:border-white/5">
            <Skeleton className="h-5 w-5 rounded-full" />
            <span className="flex-1 space-y-1">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-2.5 w-20" />
            </span>
          </div>
          <div className="flex gap-3 px-3 py-2.5">
            {Array.from({ length: 6 }, (_, c) => (
              <Skeleton key={c} className={`h-6 ${c === 0 ? "w-52" : "w-28"}`} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
