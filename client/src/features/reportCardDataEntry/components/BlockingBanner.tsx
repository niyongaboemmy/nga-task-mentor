import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import type { Requirement } from "../../../vendor/report-card-engine";
import type { GateFailure, LearnerRow } from "../api/types";
import { gateFailures, summarize, type GateAction } from "../model/gate";
import { useMotionSafe } from "../../reportCardStudio/ui/motion";
import { DE_STRINGS as T } from "../strings";

/**
 * What blocks submission (plan 11.3): "Grade 1 A can't be submitted: 5 ×
 * Comment per subject, 2 × Conduct mark". Each item is a link that filters
 * the grid. Server refusals (422 MISSING_REQUIRED_DATA) take precedence over
 * the client's own V23 view. Attendance (V25) and duplicate comments (V24)
 * are warnings only.
 */
export default function BlockingBanner({
  className: cls,
  rows,
  requirements,
  action = "review",
  serverFailures,
  attendanceMissing = 0,
  duplicates = 0,
  schoolItems = [],
  onFilter,
  onDismissServer,
  compact,
}: {
  className: string;
  rows: LearnerRow[];
  requirements: Requirement[];
  action?: GateAction;
  serverFailures?: GateFailure[] | null;
  attendanceMissing?: number;
  duplicates?: number;
  schoolItems?: string[];
  onFilter: (requirementKey: string) => void;
  onDismissServer?: () => void;
  compact?: boolean;
}) {
  const m = useMotionSafe();
  const failures = serverFailures?.length ? serverFailures : gateFailures(rows, requirements, action);
  const items = summarize(failures, requirements);
  const blocked = items.length > 0;
  const fromServer = !!serverFailures?.length;

  return (
    <div className="space-y-2" aria-live="polite">
      <AnimatePresence initial={false}>
        <motion.div
          key={blocked ? "blocked" : "ready"}
          initial={{ opacity: 0, y: m.px(-4) }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={m.t(0.16)}
          role={blocked ? "alert" : "status"}
          className={`flex items-start gap-3 rounded-3xl border px-4 py-3 text-sm ${
            blocked
              ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100"
              : "border-blue-200 bg-blue-50 text-blue-950 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100"
          }`}
        >
          {blocked ? <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-amber-600" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-blue-600 dark:text-blue-400" />}
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{blocked ? (action === "approve" ? T.banner.approveTitle(cls) : T.banner.title(cls)) : T.banner.readyTitle(cls)}</p>
            {blocked ? (
              <>
                {fromServer ? <p className="mt-0.5 text-xs opacity-80">{T.banner.refused(failures.length)}</p> : null}
                <ul className={`mt-1.5 flex flex-wrap gap-1.5 ${compact ? "" : ""}`}>
                  {items.map((it) => (
                    <li key={it.requirement}>
                      <button
                        type="button"
                        onClick={() => onFilter(it.requirement)}
                        title={T.banner.filter}
                        className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-xs font-medium text-amber-900 hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-amber-500/40 dark:bg-transparent dark:text-amber-200 dark:hover:bg-amber-500/10"
                      >
                        {T.banner.item(it.count, it.label)} →
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-0.5 text-xs opacity-80">{T.banner.readyText}</p>
            )}
          </div>
          {fromServer && onDismissServer ? (
            <button type="button" onClick={onDismissServer} aria-label={T.banner.dismiss} className="grid h-6 w-6 flex-none place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </motion.div>
      </AnimatePresence>
      {attendanceMissing || duplicates || schoolItems.length ? (
        <ul className="space-y-1 px-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">
          {attendanceMissing ? (
            <li className="flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 flex-none text-blue-600 dark:text-blue-400" /> {T.banner.attendance(attendanceMissing)}
            </li>
          ) : null}
          {duplicates ? (
            <li className="flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 flex-none text-amber-500" /> {T.banner.duplicates(duplicates)}
            </li>
          ) : null}
          {schoolItems.length ? (
            <li className="flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 flex-none text-gray-400" /> {T.banner.schoolItems(schoolItems.join(", "))}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
