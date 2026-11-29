/**
 * Skeletons that mirror the real Studio layout (plan 8.3), so nothing jumps
 * when content arrives. Show them through useDelayedFlag(150, 300).
 */
import { Skeleton } from "../../../components/ui/Skeleton";

export function GuideSkeleton() {
  return (
    <div aria-hidden="true" className="contents">
      <div className="rcs-ph">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-1.5 h-5 w-48" />
        <Skeleton className="mt-1 h-3 w-56" />
      </div>
      <div className="rcs-pb">
        <div className="rcs-tiles">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <div className="grid gap-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-9 rounded-xl" />
          ))}
        </div>
      </div>
      <div className="rcs-pf">
        <Skeleton className="h-8 w-16 rounded-full" />
        <Skeleton className="h-8 w-32 rounded-full" />
      </div>
    </div>
  );
}

/** A card on paper: header bar, title, 2 x 2 identity lines, a 12-row table. Always light. */
export function CardSkeleton({ landscape = false, scale = 1 }: { landscape?: boolean; scale?: number }) {
  const w = (landscape ? 1123 : 794) * scale;
  const h = (landscape ? 794 : 1123) * scale;
  return (
    <div aria-hidden="true" style={{ width: w, height: h, padding: 28 * scale, background: "#fff", colorScheme: "light" }} className="flex flex-none flex-col gap-3 rounded-sm">
      <div className="flex items-center gap-3">
        <span className="block h-14 w-12 rounded-md bg-gray-200" style={{ height: 56 * scale, width: 48 * scale }} />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-1/2 !bg-gray-200" />
          <Skeleton className="h-3 w-1/3 !bg-gray-200" />
        </div>
      </div>
      <Skeleton className="mx-auto h-4 w-1/3 !bg-gray-200" />
      <div className="grid grid-cols-2 gap-x-8 gap-y-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-3 !bg-gray-200" />
        ))}
      </div>
      <div className="mt-1 grid gap-1">
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton key={i} className={`h-5 rounded-sm ${i === 0 ? "!bg-gray-300" : "!bg-gray-100"}`} />
        ))}
      </div>
    </div>
  );
}

export function InspectorSkeleton() {
  return (
    <div aria-hidden="true" className="contents">
      <div className="rcs-ph">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="mt-1.5 h-5 w-36" />
        <Skeleton className="mt-1 h-3 w-52" />
      </div>
      <div className="rcs-pb">
        {[0, 1].map((g) => (
          <div key={g} className="grid gap-2">
            <Skeleton className="h-3.5 w-28" />
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 rounded-xl" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The whole Studio frame while a template opens. */
export function ShellSkeleton({ label = "Loading the template" }: { label?: string }) {
  return (
    <div className="rcs-app" aria-busy="true" aria-label={label}>
      <div className="rcs-top">
        <Skeleton className="h-8 w-8 rounded-xl" />
        <Skeleton className="h-8 w-40 rounded-full" />
        <Skeleton className="h-7 w-52 rounded-lg" />
        <div className="mx-auto flex gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-full" />
          ))}
        </div>
        <Skeleton className="h-8 w-28 rounded-full" />
        <Skeleton className="h-8 w-24 rounded-full" />
      </div>
      <aside className="rcs-pane rcs-rail">
        <GuideSkeleton />
      </aside>
      <main className="rcs-pane rcs-canvas">
        <div className="rcs-cbar">
          <Skeleton className="h-8 w-60 rounded-full" />
          <Skeleton className="h-8 w-28 rounded-full" />
        </div>
        <div className="rcs-cscroll rcs-scroll">
          <div className="rcs-stage">
            <CardSkeleton scale={0.62} />
          </div>
        </div>
      </main>
      <aside className="rcs-pane rcs-insp">
        <InspectorSkeleton />
      </aside>
      <span className="sr-only" role="status" aria-live="polite">
        {label}
      </span>
    </div>
  );
}

/** Four template cards: thumbnail block, three lines, two pills. */
export function ManagerSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="rcs-mgrid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rcs-tcard">
          <Skeleton className="h-[150px] rounded-none" />
          <div className="tb">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
            <div className="flex gap-2">
              <Skeleton className="h-6 w-16 rounded-full" />
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Generic list rows (versions, dry run). */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="grid gap-2" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 rounded-xl" />
      ))}
    </div>
  );
}
