import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ChevronDown, Lock, Send, Settings2 } from "lucide-react";
import type { WorkbenchData, WorkbenchStudent, WorkbenchSubject } from "../../../services/reportCardWorkflowApi";
import { CARD, DotStrip, MissingBar, MUTED, PILL_PRIMARY, PILL_QUIET, Ring, TEXT } from "./parts";
import { plural, type MyShare } from "./model";

/**
 * The class page as a subject teacher needs it: how far their own marks
 * are, where to start, each of their subjects with the assessments still
 * missing marks (and for whom), and where the class stands.
 */
export interface TeacherViewProps {
  data: WorkbenchData;
  share: MyShare;
  onOpenSubject: (s: WorkbenchSubject) => void;
  onPreview: (s: WorkbenchStudent) => void;
}

const START =
  "group flex min-h-[64px] min-w-0 flex-[1_1_240px] items-center gap-3.5 rounded-[22px] bg-blue-600/10 py-2.5 pl-4 pr-2.5 text-left transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-blue-600/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 motion-reduce:transition-none motion-reduce:hover:translate-y-0";

export default function TeacherView({ data, share, onOpenSubject, onPreview }: TeacherViewProps) {
  const [open, setOpen] = useState<number | null>(share.rows.find((r) => r.state === "missing")?.subject.subject_id ?? null);
  const [gap, setGap] = useState<string | null>(null);
  const [allOwing, setAllOwing] = useState(false);
  const everyone = useMemo(() => data.students.map((s) => ({ student_id: s.student_id, name: s.name })), [data.students]);
  const total = data.students.length;
  const published = data.counts.published;
  const topOwing = Math.max(1, ...share.owing.map((o) => o.missing));
  const owing = allOwing ? share.owing : share.owing.slice(0, 6);

  const headline = share.missing
    ? `Enter ${plural(share.missing, "mark")}`
    : share.toSubmit.length
      ? `Submit ${plural(share.toSubmit.length, "subject")}`
      : share.unmapped.length
        ? `Set up ${plural(share.unmapped.length, "subject")}`
        : "Your marks are in";
  const startInner = (label: string, title: string) => (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-blue-700 dark:text-blue-300">{label}</span>
        <span className={`line-clamp-2 break-words text-sm font-semibold leading-snug ${TEXT}`} title={title}>
          {title}
        </span>
      </span>
      <span aria-hidden="true" className="grid h-11 w-11 flex-none place-items-center rounded-full bg-blue-600 text-white transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none">
        <ArrowRight className="h-5 w-5" />
      </span>
    </>
  );

  return (
    <div className="space-y-4" data-testid="teacher-view">
      {/* Next step */}
      <section aria-label="Your next step" data-testid="teacher-next" className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-3xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-500/30 dark:bg-blue-500/10 sm:p-6">
        <Ring pct={share.pct} size={104} stroke={8} tone={share.missing ? "blue" : "green"} label={`${share.pct}% of your marks are in`}>
          <span className="block text-center leading-tight">
            <span className={`block text-2xl font-bold tabular-nums ${TEXT}`}>{share.pct}%</span>
            <span className={`block text-[11px] ${MUTED}`}>entered</span>
          </span>
        </Ring>
        <div className="min-w-0 flex-[3_1_240px] space-y-1.5">
          <p className="text-xs font-bold text-blue-700 dark:text-blue-300">Your next step</p>
          <p className={`text-2xl font-bold tracking-tight ${TEXT}`}>{headline}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {[
              plural(share.rows.length, "subject"),
              share.missing ? plural(share.rows.reduce((a, r) => a + (r.state === "missing" ? r.gaps.length : 0), 0), "assessment") : null,
              share.unmapped.length ? `${plural(share.unmapped.length, "subject")} to set up` : null,
            ]
              .filter(Boolean)
              .map((c) => (
                <span key={c} className={`rounded-full border border-blue-200 bg-white px-3 py-1 text-[13px] font-semibold dark:border-blue-500/30 dark:bg-transparent ${TEXT}`}>
                  {c}
                </span>
              ))}
          </div>
        </div>
        {share.first ? (
          share.first.gap.href ? (
            <Link to={share.first.gap.href} className={START} data-testid="teacher-start" aria-label={`Enter marks for ${share.first.gap.title}`}>
              {startInner(`Start here · ${plural(share.first.gap.missing.length, "mark")}`, share.first.gap.title)}
            </Link>
          ) : (
            <button type="button" onClick={() => onOpenSubject(share.first!.row.subject)} className={START} data-testid="teacher-start" aria-label={`Enter marks for ${share.first.gap.title}`}>
              {startInner(`Start here · ${plural(share.first.gap.missing.length, "mark")}`, share.first.gap.title)}
            </button>
          )
        ) : share.toSubmit.length ? (
          <button type="button" onClick={() => onOpenSubject(share.toSubmit[0].subject)} className={START} data-testid="teacher-start">
            {startInner("Every mark is in", `Submit ${share.toSubmit[0].subject.name}`)}
          </button>
        ) : share.unmapped.length ? (
          <Link to={`/grades/subjects/${share.unmapped[0].subject.subject_id}`} className={START} data-testid="teacher-start">
            {startInner("Not on the report card yet", `Set up ${share.unmapped[0].subject.name}`)}
          </Link>
        ) : null}
      </section>

      {/* My subjects */}
      <section className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2" aria-label="Your subjects">
        {share.rows.map((r) => {
          const s = r.subject;
          const isOpen = open === s.subject_id;
          if (r.state === "unmapped") {
            return (
              <div key={s.subject_id} data-testid={`my-subject-${s.subject_id}`} className="flex min-w-0 flex-wrap items-center gap-3 rounded-3xl border border-dashed border-gray-300 p-4 dark:border-white/20">
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm font-semibold ${TEXT}`}>{s.name}</span>
                  <span className={`block text-xs ${MUTED}`}>Not set up: no assessment is on the report card yet</span>
                </span>
                <Link to={`/grades/subjects/${s.subject_id}`} className={`${PILL_QUIET} min-h-[36px] px-3 text-[13px]`}>
                  <Settings2 className="h-4 w-4" /> Set up
                </Link>
              </div>
            );
          }
          return (
            <div key={s.subject_id} data-testid={`my-subject-${s.subject_id}`} className={`${CARD} min-w-0`}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : s.subject_id)}
                className="flex min-h-[64px] w-full items-center gap-3 rounded-3xl px-4 py-3 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-panel-raised"
              >
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm font-semibold ${TEXT}`}>{s.name}</span>
                  <span
                    className={`block truncate text-xs ${
                      r.state === "submitted" ? "text-emerald-700 dark:text-emerald-300" : r.state === "missing" ? "text-amber-700 dark:text-amber-300" : "text-blue-700 dark:text-blue-300"
                    }`}
                  >
                    {r.status}
                  </span>
                </span>
                {r.state === "submitted" ? (
                  <Check className="h-5 w-5 flex-none text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : r.state === "missing" ? (
                  <span className={`flex-none text-lg font-bold tabular-nums ${TEXT}`}>{r.missing}</span>
                ) : null}
                <ChevronDown className={`h-4 w-4 flex-none transition-transform ${MUTED} ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
              {isOpen ? (
                <div className="space-y-3 px-4 pb-4">
                  {r.gaps.map((g) => {
                    const gKey = `${s.subject_id}:${g.key}`;
                    const gOpen = gap === gKey;
                    return (
                      <div key={g.key}>
                        <button
                          type="button"
                          aria-expanded={gOpen}
                          onClick={() => setGap(gOpen ? null : gKey)}
                          title={`${g.title}: ${everyone.length - g.missing.length} of ${everyone.length} entered. Show who is missing.`}
                          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl px-2 py-1.5 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-panel-raised"
                        >
                          <span className={`line-clamp-2 min-w-0 flex-[1_1_170px] break-words text-sm font-semibold leading-snug ${TEXT}`}>{g.title}</span>
                          <span className="flex-[2_1_180px]">
                            <DotStrip students={everyone} missing={g.missing} />
                          </span>
                          <span className="flex-none text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">{g.missing.length} missing</span>
                        </button>
                        {gOpen ? (
                          <div className="flex flex-wrap items-center gap-1.5 px-2 pt-1.5" data-testid={`gap-names-${g.key}`}>
                            {g.missing.map((m) => (
                              <span key={m.student_id} className={`rounded-full border border-gray-200 px-2.5 py-0.5 text-xs dark:border-panel-line ${TEXT}`}>
                                {m.name}
                              </span>
                            ))}
                            {g.href ? (
                              <Link to={g.href} className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10">
                                Enter marks →
                              </Link>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {s.signoff.returned_reason ? <p className="text-xs text-amber-700 dark:text-amber-300">Returned: {s.signoff.returned_reason}</p> : null}
                  <button
                    type="button"
                    onClick={() => onOpenSubject(s)}
                    className={`${r.state === "ready" ? PILL_PRIMARY : PILL_QUIET} min-h-[36px] px-3 text-[13px]`}
                    data-testid={`my-open-${s.subject_id}`}
                  >
                    <Send className="h-4 w-4" /> {r.state === "submitted" ? "Open sign-off" : r.state === "ready" ? "Submit marks" : "Review and submit"}
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </section>

      {/* Students who still owe marks */}
      {share.owing.length ? (
        <section className={`${CARD} space-y-2 p-4`} aria-label="Students with marks missing" data-testid="teacher-owing">
          <h2 className={`text-base font-semibold ${TEXT}`}>Students with marks missing</h2>
          <ul className="grid gap-x-6 gap-y-0.5 md:grid-cols-2">
            {owing.map((o) => (
              <li key={o.student.student_id}>
                <button
                  type="button"
                  onClick={() => onPreview(o.student)}
                  title={`${o.student.name}: ${plural(o.missing, "mark")} missing. Preview this report card`}
                  className="flex min-h-[40px] w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-panel-raised"
                >
                  <span className={`w-36 flex-none truncate text-[13px] ${TEXT}`}>{o.student.name}</span>
                  <MissingBar value={o.missing} max={topOwing} label={`${plural(o.missing, "mark")} missing`} />
                  <span className={`w-6 flex-none text-right text-sm font-bold tabular-nums ${TEXT}`}>{o.missing}</span>
                </button>
              </li>
            ))}
          </ul>
          {share.owing.length > 6 ? (
            <button type="button" onClick={() => setAllOwing((v) => !v)} className={`${PILL_QUIET} min-h-[36px] px-3 text-[13px] text-blue-700 dark:text-blue-300`}>
              {allOwing ? "Show fewer" : `Show all ${share.owing.length} students`}
            </button>
          ) : null}
        </section>
      ) : null}

      {/* Where the class stands */}
      <section className={`${CARD} flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3`} aria-label="Class progress" data-testid="teacher-class-strip">
        <span className={`text-sm font-semibold ${TEXT}`}>Class progress</span>
        <span className={`text-[13px] ${MUTED}`}>
          <b className={`tabular-nums ${TEXT}`}>
            {data.subjects.filter((x) => x.signoff.status === "submitted").length}/{data.subjects.length}
          </b>{" "}
          subjects submitted
        </span>
        <span className={`text-[13px] ${MUTED}`}>
          <b className={`tabular-nums ${TEXT}`}>
            {published}/{total}
          </b>{" "}
          cards published
        </span>
        {published < total ? (
          <span className={`ml-auto inline-flex items-center gap-1.5 text-xs ${MUTED}`}>
            <Lock className="h-3.5 w-3.5" /> Official PDFs open after publishing
          </span>
        ) : null}
      </section>
    </div>
  );
}
