/** Who changed which release switch or hold, in plain sentences, newest first. */
import { useEffect, useState } from "react";
import { AlertCircle, History, RotateCcw } from "lucide-react";
import { toast } from "react-toastify";
import Select from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import type { ReleaseField } from "../../../services/reportCardWorkflowApi";
import { RELEASE_COPY, ReportCardControlsApi, controlsError, type ControlEvent, type ReleaseClass, type ReleaseGrade } from "../../../services/reportCardControlsApi";
import { GHOST_BTN, SMALL_BTN } from "./parts";

const STEP = 30;
const MAX = 200; // the server's own ceiling

const HOLD_WORD: Record<string, string> = { view_hold: "view", download_hold: "download", print_hold: "print" };

/** "5 min ago", "3 h ago", "2 days ago", then the date. */
function ago(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  if (d < 7) return `${d} ${d === 1 ? "day" : "days"} ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function sentence(e: ControlEvent, classes: ReleaseClass[], grades: ReleaseGrade[]): string {
  const actor = e.actor_name?.trim() || "Someone";
  const why = e.reason?.trim() ? `: ${e.reason.trim()}` : "";
  if (e.scope === "card") {
    const student = e.student_name?.trim() || "a student";
    const on = e.new_value === "on";
    if (e.field === "on_card") return on ? `${actor} put ${student} back on this term's report cards${why}` : `${actor} left ${student} off this term's report cards${why}`;
    if (e.field === "approval_hold") return on ? `${actor} left ${student} out of the round${why}` : `${actor} put ${student} back in the round${why}`;
    const word = HOLD_WORD[e.field] ?? e.field.replace(/_hold$/, "");
    return on ? `${actor} put ${student}'s card on ${word} hold${why}` : `${actor} lifted the ${word} hold on ${student}'s card${why}`;
  }
  // A subject switched on or off for the term: the reason field carries its name.
  if (e.field === "subject_on_card") return `${actor} switched ${e.reason?.trim() || "a subject"} ${e.new_value === "on" ? "on" : "off"} for this term's report cards`;
  const label = RELEASE_COPY[e.field as ReleaseField]?.label ?? e.field;
  const where =
    e.scope === "school"
      ? "the whole school"
      : e.scope === "year"
        ? "the whole school this year"
        : e.scope === "term"
          ? "the whole school this term"
          : e.scope === "grade"
        ? (grades.find((g) => g.grade_id === e.scope_id)?.name ?? "a grade")
        : (classes.find((c) => c.class_group_id === (e.scope_id ?? e.class_group_id))?.name ?? "a class");
  if (e.new_value === "inherited") return `${actor} reset '${label}' for ${where}, so it follows the level above again${why}`;
  return `${actor} turned ${e.new_value === "on" ? "on" : "off"} '${label}' for ${where}${why}`;
}

export default function ControlHistory({
  term,
  academicYear,
  classes,
  grades,
  refreshKey,
}: {
  term: string;
  academicYear: string;
  classes: ReleaseClass[];
  grades: ReleaseGrade[];
  /** Changes when something was saved: the list is fetched again, quietly. */
  refreshKey: number;
}) {
  const [classId, setClassId] = useState<number | null>(null);
  const [limit, setLimit] = useState(STEP);
  const [events, setEvents] = useState<ControlEvent[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  // A new period or class: start again from a skeleton.
  useEffect(() => {
    setEvents(null);
    setLoading(true);
  }, [term, academicYear, classId]);

  useEffect(() => {
    let live = true;
    setError(null);
    ReportCardControlsApi.events({ term, academic_year: academicYear, class_group_id: classId, limit })
      .then((list) => live && setEvents(list))
      .catch((e) => {
        if (!live) return;
        const msg = controlsError(e, "Couldn't load the change history.");
        setError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (!live) return;
        setLoading(false);
        setMore(false);
      });
    return () => {
      live = false;
    };
  }, [term, academicYear, classId, limit, refreshKey, reload]);

  return (
    <div data-testid="control-history">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select
          variant="outline"
          className="w-full sm:w-72"
          value={classId != null ? String(classId) : ""}
          onValueChange={(v) => {
            setClassId(Number(v) || null);
            setLimit(STEP);
          }}
          aria-label="History of"
        >
          <option value="">Every class and the school</option>
          {classes.map((c) => (
            <option key={c.class_group_id} value={String(c.class_group_id)}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {loading && !events ? (
        <div className="space-y-2" data-testid="history-skeleton">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-2xl" />
          ))}
        </div>
      ) : error && !events ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center" data-testid="history-error">
          <AlertCircle className="h-7 w-7 text-red-500" aria-hidden />
          <p className="text-sm text-gray-600 dark:text-gray-400">{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReload((n) => n + 1);
            }}
            className={GHOST_BTN}
          >
            <RotateCcw className="h-4 w-4" aria-hidden /> Try again
          </button>
        </div>
      ) : !events || events.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-gray-300 p-6 text-center dark:border-white/15" data-testid="history-empty">
          <History className="h-7 w-7 text-gray-400" aria-hidden />
          <p className="text-sm text-gray-600 dark:text-gray-400">{classId ? "Nothing has been changed for this class this term." : "No switch or hold has been changed this term."}</p>
        </div>
      ) : (
        <>
          <ol className="divide-y divide-gray-100 rounded-2xl border border-gray-200 dark:divide-white/5 dark:border-white/10" data-testid="history-list">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-3" data-testid={`history-event-${e.id}`}>
                <p className="min-w-0 flex-1 basis-64 text-sm text-gray-800 dark:text-gray-200">{sentence(e, classes, grades)}</p>
                <time dateTime={e.at} title={new Date(e.at).toLocaleString()} className="flex-none text-xs tabular-nums text-gray-500 dark:text-gray-400">
                  {ago(e.at)}
                </time>
              </li>
            ))}
          </ol>
          {events.length >= limit && limit < MAX ? (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                disabled={more}
                onClick={() => {
                  setMore(true);
                  setLimit((n) => Math.min(MAX, n + STEP));
                }}
                className={SMALL_BTN}
                data-testid="history-more"
              >
                {more ? "Loading…" : "Show more"}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
