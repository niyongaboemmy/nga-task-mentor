import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BellRing, Check, ChevronDown, Settings2 } from "lucide-react";
import type { WorkbenchData, WorkbenchStudent, WorkbenchSubject } from "../../../services/reportCardWorkflowApi";
import { DotStrip, MissingBar, MUTED, PILL_QUIET, Segmented, TEXT } from "./parts";
import { NO_TEACHER, initialsOf, plural, studentRows, teacherRows, type SubjectRow } from "./model";

/**
 * "Who still owes marks", three ways: by subject, by teacher and by student.
 * Each row is one line; opening it shows the assessments behind the number
 * and what can be done about it.
 */

type By = "subject" | "teacher" | "student";
const TOP = 5;

export interface MarksPanelProps {
  data: WorkbenchData;
  rows: SubjectRow[];
  /** May this person open the subject's marks / sign-off? */
  canOpen: (s: WorkbenchSubject) => boolean;
  onOpenSubject: (s: WorkbenchSubject) => void;
  canRemind: boolean;
  reminded: Set<number>;
  reminding: boolean;
  onRemind: (subjectIds: number[]) => void;
  onPreview: (s: WorkbenchStudent) => void;
}

const stateChip = (r: SubjectRow) =>
  r.state === "submitted"
    ? "text-emerald-700 dark:text-emerald-300"
    : r.state === "unmapped"
      ? MUTED
      : r.state === "missing" || r.partial
        ? "text-amber-700 dark:text-amber-300"
        : "text-blue-700 dark:text-blue-300";

function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className={`grid h-9 w-9 flex-none place-items-center rounded-full bg-gray-100 text-xs font-bold dark:bg-white/5 ${MUTED}`}>
      {name === NO_TEACHER ? "?" : initialsOf(name)}
    </span>
  );
}

function Gaps({ row, data }: { row: SubjectRow; data: WorkbenchData }) {
  const everyone = useMemo(() => data.students.map((s) => ({ student_id: s.student_id, name: s.name })), [data.students]);
  if (!row.gaps.length) return null;
  return (
    <ul className="space-y-2">
      {row.gaps.map((g) => (
        <li key={g.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className={`line-clamp-2 min-w-0 flex-[1_1_170px] break-words text-[13px] font-medium ${TEXT}`} title={g.title}>
            {g.title}
          </span>
          <span className="flex-[2_1_200px]">
            <DotStrip students={everyone} missing={g.missing} />
          </span>
          <span className="flex-none text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">{g.missing.length} missing</span>
          {g.href ? (
            <Link to={g.href} className="flex-none rounded-full px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10">
              Enter marks
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default function MarksPanel({ data, rows, canOpen, onOpenSubject, canRemind, reminded, reminding, onRemind, onPreview }: MarksPanelProps) {
  const [by, setBy] = useState<By>("subject");
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const teachers = useMemo(() => teacherRows(rows), [rows]);
  const students = useMemo(() => studentRows(data, rows), [data, rows]);
  const top = Math.max(1, ...rows.map((r) => r.missing));
  const topT = Math.max(1, ...teachers.map((t) => t.missing));
  const shown = all ? rows : rows.slice(0, TOP);
  const toggle = (key: string) => setOpen((o) => (o === key ? null : key));

  const remindButton = (ids: number[], who: string) => {
    const sent = ids.length > 0 && ids.every((id) => reminded.has(id));
    return (
      <button type="button" disabled={reminding || sent} onClick={() => onRemind(ids)} aria-label={`Remind ${who}`} className={`${PILL_QUIET} min-h-[36px] px-3 text-[13px]`}>
        {sent ? <Check className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
        {sent ? "Reminded" : "Remind"}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={`text-base font-semibold ${TEXT}`}>Who still owes marks</h2>
        <Segmented<By>
          label="Group the missing marks"
          testId="marks-by"
          value={by}
          onChange={(v) => {
            setBy(v);
            setOpen(null);
          }}
          options={[
            ["subject", "By subject"],
            ["teacher", "By teacher"],
            ["student", "By student"],
          ]}
        />
      </div>

      {rows.length === 0 ? <p className={`text-sm ${MUTED}`}>No subjects are assigned to this class in MIS.</p> : null}

      {by === "subject" && rows.length > 0 ? (
        <div className="space-y-1.5">
          {shown.map((r) => {
            const s = r.subject;
            const key = `s${s.subject_id}`;
            const isOpen = open === key;
            return (
              <div key={s.subject_id} data-testid={`subject-${s.subject_id}`} className={`rounded-2xl border ${isOpen ? "border-gray-200 dark:border-panel-line" : "border-transparent"}`}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggle(key)}
                  title={s.signoff.returned_reason ? `Returned: ${s.signoff.returned_reason}` : s.teachers.join(", ") || undefined}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-panel-raised"
                >
                  <Avatar name={s.teachers[0] ?? NO_TEACHER} />
                  <span className="min-w-0 flex-[1_1_200px]">
                    <span className={`block truncate text-sm font-semibold ${TEXT}`}>{s.name}</span>
                    <span className={`block truncate text-xs ${stateChip(r)}`}>
                      {r.status}
                      <span className={MUTED}>{s.i_teach ? " · you teach" : s.teachers.length ? ` · ${s.teachers[0]}` : ""}</span>
                    </span>
                  </span>
                  {r.state === "missing" ? (
                    <>
                      <span className="hidden flex-[1_1_120px] sm:block">
                        <MissingBar value={r.missing} max={top} label={`${plural(r.missing, "mark")} missing`} />
                      </span>
                      <span className={`w-9 flex-none text-right text-base font-bold tabular-nums ${TEXT}`}>{r.missing}</span>
                    </>
                  ) : r.state === "submitted" ? (
                    <Check className="h-5 w-5 flex-none text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  ) : null}
                  <ChevronDown className={`h-4 w-4 flex-none transition-transform ${MUTED} ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                </button>
                {isOpen ? (
                  <div className="space-y-3 px-3 pb-3 sm:pl-[60px]">
                    <Gaps row={r} data={data} />
                    {s.signoff.returned_reason ? <p className="text-xs text-amber-700 dark:text-amber-300">Returned: {s.signoff.returned_reason}</p> : null}
                    <div className="flex flex-wrap items-center gap-2">
                      {r.state === "unmapped" ? (
                        s.i_teach ? (
                          <Link to={`/grades/subjects/${s.subject_id}`} className={`${PILL_QUIET} min-h-[36px] px-3 text-[13px]`} title="Map this subject's assessments to the report card">
                            <Settings2 className="h-4 w-4" /> Set up
                          </Link>
                        ) : (
                          <span className={`text-xs ${MUTED}`}>Its teacher maps the assessments to the report card first.</span>
                        )
                      ) : canOpen(s) ? (
                        <button type="button" onClick={() => onOpenSubject(s)} className={`${PILL_QUIET} min-h-[36px] px-3 text-[13px]`} data-testid={`open-subject-${s.subject_id}`}>
                          {r.state === "submitted" ? "Open sign-off" : s.i_teach ? "Submit marks" : "Open marks"} <ArrowRight className="h-4 w-4" />
                        </button>
                      ) : null}
                      {canRemind && r.state !== "submitted" && !s.i_teach && s.teachers.length ? remindButton([s.subject_id], s.teachers.join(", ")) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
          {rows.length > TOP ? (
            <div className="pt-1 text-center">
              <button type="button" onClick={() => setAll((v) => !v)} className={`${PILL_QUIET} text-blue-700 dark:text-blue-300`}>
                {all ? `Show top ${TOP}` : `Show all ${rows.length} subjects`}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {by === "teacher" && rows.length > 0 ? (
        <div className="space-y-1.5" data-testid="marks-by-teacher-list">
          {teachers.map((t) => {
            const key = `t${t.name}`;
            const isOpen = open === key;
            const owing = t.subjects.filter((r) => r.state !== "submitted" && !r.subject.i_teach).map((r) => r.subject.subject_id);
            return (
              <div key={t.name} className={`rounded-2xl border ${isOpen ? "border-gray-200 dark:border-panel-line" : "border-transparent"}`}>
                <div className="flex items-center gap-2 pr-2">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggle(key)}
                    className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-panel-raised"
                  >
                    <Avatar name={t.name} />
                    <span className="min-w-0 flex-[1_1_180px]">
                      <span className={`block truncate text-sm font-semibold ${TEXT}`}>{t.name}</span>
                      <span className={`block truncate text-xs ${MUTED}`}>
                        {plural(t.subjects.length, "subject")}
                        {t.unmapped ? ` · ${t.unmapped} not set up` : ""}
                      </span>
                    </span>
                    {t.missing > 0 ? (
                      <>
                        <span className="hidden flex-[1_1_120px] sm:block">
                          <MissingBar value={t.missing} max={topT} label={`${plural(t.missing, "mark")} still to enter`} />
                        </span>
                        <span className={`w-9 flex-none text-right text-base font-bold tabular-nums ${TEXT}`}>{t.missing}</span>
                      </>
                    ) : t.open === 0 ? (
                      <span className="inline-flex flex-none items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        <Check className="h-4 w-4" /> All in
                      </span>
                    ) : (
                      <span className={`flex-none text-xs font-semibold ${MUTED}`}>{t.unmapped === t.open ? "Not set up" : "To submit"}</span>
                    )}
                    <ChevronDown className={`h-4 w-4 flex-none transition-transform ${MUTED} ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                  {canRemind && owing.length && t.name !== NO_TEACHER ? remindButton(owing, t.name) : null}
                </div>
                {isOpen ? (
                  <ul className="space-y-1.5 px-3 pb-3 sm:pl-[60px]">
                    {t.subjects.map((r) => (
                      <li key={r.subject.subject_id} className="flex items-center gap-3">
                        <span className={`min-w-0 flex-1 truncate text-[13px] ${TEXT}`}>{r.subject.name}</span>
                        <span className={`flex-none text-xs font-semibold ${stateChip(r)}`}>{r.status}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {by === "student" && rows.length > 0 ? (
        <div className="space-y-3" data-testid="marks-by-student-grid">
          <div className={`flex flex-wrap gap-x-4 gap-y-1 text-xs ${MUTED}`}>
            {[
              ["border border-gray-200 bg-gray-100 dark:border-panel-line dark:bg-white/5", "Complete"],
              ["bg-amber-300 dark:bg-amber-700", "1 missing"],
              ["bg-amber-500", "2 or more"],
              ["border border-dashed border-gray-300 dark:border-white/20", "Not set up"],
            ].map(([cls, label]) => (
              <span key={label} className="inline-flex items-center gap-1.5">
                <i className={`h-3.5 w-3.5 rounded ${cls}`} />
                {label}
              </span>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] table-fixed border-separate border-spacing-0.5 text-left">
              <colgroup>
                <col className="w-40" />
                {rows.map((r) => (
                  <col key={r.subject.subject_id} />
                ))}
                <col className="w-10" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={`text-[11px] font-semibold ${MUTED}`}>
                    Student
                  </th>
                  {rows.map((r) => (
                    <th key={r.subject.subject_id} scope="col" title={r.subject.name} className={`truncate pb-1 text-center text-[10px] font-semibold ${MUTED}`}>
                      {(r.subject.code ?? initialsOf(r.subject.name)).slice(0, 8)}
                    </th>
                  ))}
                  <th scope="col" className={`text-right text-[11px] font-semibold ${MUTED}`}>
                    Left
                  </th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.student.student_id}>
                    <th scope="row" className="max-w-[160px] font-normal">
                      <button
                        type="button"
                        onClick={() => onPreview(s.student)}
                        title="Preview this report card"
                        className="block max-w-full truncate rounded-full px-2 py-0.5 text-left text-[13px] text-blue-700 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-300 dark:hover:bg-blue-500/10"
                      >
                        {s.student.name}
                      </button>
                    </th>
                    {s.cells.map((n, i) => (
                      <td key={rows[i].subject.subject_id} className="p-0">
                        <span
                          title={`${rows[i].subject.name}: ${n == null ? "not set up" : n === 0 ? "complete" : `${plural(n, "mark")} missing`}`}
                          className={`block h-5 rounded ${
                            n == null
                              ? "border border-dashed border-gray-300 dark:border-white/20"
                              : n === 0
                                ? "border border-gray-200 bg-gray-100 dark:border-panel-line dark:bg-white/5"
                                : n === 1
                                  ? "bg-amber-300 dark:bg-amber-700"
                                  : "bg-amber-500"
                          }`}
                        />
                      </td>
                    ))}
                    <td className={`text-right text-[13px] font-bold tabular-nums ${TEXT}`}>{s.missing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
