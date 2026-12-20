/**
 * "My comments" across classes (plan §11.2 #2): one list per subject a
 * teacher writes for, spanning every class of the term. The left rail
 * lists the teacher's subjects with progress across classes; the main pane
 * shows, for the chosen subject, one section per class (the same
 * MyCommentsView the workbench uses, so saving, drafts and Undo behave the
 * same). Each class loads its own data-entry state.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MessageSquareText, RefreshCw } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import TermYearSelect from "../components/ReportCard/TermYearSelect";
import { useTermYearSelector } from "../hooks/useTermYearSelector";
import { ReportCardWorkflowApi, apiMessage, type CycleRow } from "../services/reportCardWorkflowApi";
import { DataEntryContext, DataEntryToaster, MyCommentsView, canEdit, feedback, useDataEntry, useDataEntryFlag } from "../features/reportCardDataEntry";
import { useDelayedFlag } from "../features/reportCardStudio/hooks/useDelayedFlag";
import { MY_COMMENTS_STRINGS as S } from "./myCommentsStrings";

interface SubjectProgress {
  colId: string;
  name: string;
  done: number;
  total: number;
}

const cycleIdOf = (r: CycleRow): number | null => (r.cycle as { id?: number } | null)?.id ?? null;

/** One class: loads its data entry, reports its subjects, shows the chosen subject's list. */
function ClassSection({
  row,
  subjectColId,
  keyboard,
  onSubjects,
  openClass,
}: {
  row: CycleRow;
  subjectColId: string | null;
  keyboard: boolean;
  onSubjects: (classGroupId: number, subjects: SubjectProgress[] | null) => void;
  openClass: (classGroupId: number) => void;
}) {
  const entry = useDataEntry(cycleIdOf(row), row.class_group_id);
  const subjects = useMemo<SubjectProgress[] | null>(() => {
    if (entry.status !== "ready") return null;
    return entry.columns
      .filter((c) => c.requirement.kind === "subject_comment" && entry.rows.some((r) => canEdit(r, c)))
      .map((c) => {
        const list = entry.rows.filter((r) => r.cells[c.id]);
        const done = list.filter((r) => {
          const cell = r.cells[c.id];
          return !!cell && cell.value != null && String(cell.value).trim() !== "" && cell.state !== "missing" && cell.state !== "draft";
        }).length;
        return { colId: c.id, name: c.short, done, total: list.length };
      });
  }, [entry.status, entry.columns, entry.rows]);
  useEffect(() => {
    onSubjects(row.class_group_id, subjects);
  }, [row.class_group_id, subjects, onSubjects]);
  const slow = useDelayedFlag(entry.status === "loading");

  if (entry.status === "loading") return slow ? <Skeleton className="h-40 w-full rounded-3xl" /> : <div className="h-40" aria-hidden="true" />;
  if (entry.status === "error") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-3xl border border-gray-200 px-4 py-3 text-sm dark:border-panel-line">
        <span className="text-text-secondary-light dark:text-text-secondary-dark">{S.classFailed(row.name)}</span>
        <Button variant="secondary" size="sm" onClick={() => void entry.reload()}>
          {S.retry}
        </Button>
      </div>
    );
  }
  if (!subjectColId || !subjects?.some((s) => s.colId === subjectColId)) return null;
  return (
    <DataEntryContext.Provider value={entry}>
      <div className="h-[min(560px,70vh)]">
        <MyCommentsView
          rows={entry.rows}
          aiAllowed={false}
          subjectColId={subjectColId}
          hideSubjects
          keyboard={keyboard}
          title={row.name}
          onOpenDrawer={() => openClass(row.class_group_id)}
          onAiDraft={() => openClass(row.class_group_id)}
        />
      </div>
    </DataEntryContext.Provider>
  );
}

export default function MyReportCardCommentsPage() {
  const sel = useTermYearSelector();
  const navigate = useNavigate();
  const studio = useDataEntryFlag();
  const [rows, setRows] = useState<CycleRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [byClass, setByClass] = useState<Record<number, SubjectProgress[] | null>>({});
  const [picked, setPicked] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!sel.term || !sel.academicYear) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ReportCardWorkflowApi.cycles({ term: sel.term, academic_year: sel.academicYear });
      setRows(res.data.classes.filter((r) => cycleIdOf(r) != null && r.i_teach));
      setByClass({});
    } catch (e) {
      const msg = apiMessage(e, S.loadFailed);
      setError(msg);
      feedback.error(msg, { actionLabel: S.retry, onAction: () => void load() });
    } finally {
      setLoading(false);
    }
  }, [sel.term, sel.academicYear]);
  useEffect(() => {
    void load();
  }, [load]);

  const onSubjects = useCallback((cg: number, list: SubjectProgress[] | null) => setByClass((m) => (m[cg] === list ? m : { ...m, [cg]: list })), []);
  const subjects = useMemo(() => {
    const merged = new Map<string, SubjectProgress & { classes: number }>();
    for (const list of Object.values(byClass))
      for (const s of list ?? []) {
        const m = merged.get(s.colId);
        if (m) merged.set(s.colId, { ...m, done: m.done + s.done, total: m.total + s.total, classes: m.classes + 1 });
        else merged.set(s.colId, { ...s, classes: 1 });
      }
    return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [byClass]);
  const current = subjects.find((s) => s.colId === picked) ?? subjects[0] ?? null;
  const firstWithSubject = rows?.find((r) => byClass[r.class_group_id]?.some((s) => s.colId === current?.colId))?.class_group_id ?? null;
  const openClass = (cg: number) =>
    navigate(`/report-cards/${cg}?term=${encodeURIComponent(sel.term)}&year=${encodeURIComponent(sel.academicYear)}&tab=data&entry=comments`);
  const pending = rows ? rows.some((r) => byClass[r.class_group_id] === undefined) : true;
  const showRailSkeleton = useDelayedFlag((loading || pending) && !subjects.length);

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-[1400px] flex-col gap-4 p-4 sm:p-6">
      <DataEntryToaster />
      <PageHeader
        back={{ to: "/report-cards", label: "Back to report cards" }}
        breadcrumb={[{ label: S.breadcrumb, to: "/report-cards" }, { label: S.title }]}
        title={S.title}
        icon={<MessageSquareText className="h-6 w-6 text-blue-600" />}
        description={S.description}
        actions={
          <>
            <TermYearSelect
              years={sel.years}
              terms={sel.terms}
              academicYear={sel.academicYear}
              term={sel.term}
              onAcademicYearChange={sel.setAcademicYear}
              onTermChange={sel.setTerm}
              disabled={loading}
            />
            <Button variant="secondary" size="sm" onClick={() => void load()} loading={loading} aria-label={S.refresh}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </>
        }
      />

      {!studio.loading && !studio.enabled ? (
        <p className="rounded-3xl border border-dashed border-gray-300 p-6 text-center text-sm text-text-secondary-light dark:border-white/15 dark:text-text-secondary-dark">
          {S.off} <Link to="/report-cards" className="font-medium text-blue-600 hover:underline dark:text-blue-400">{S.backToCards}</Link>
        </p>
      ) : error ? (
        <p className="rounded-3xl border border-gray-200 p-6 text-center text-sm dark:border-panel-line">{error}</p>
      ) : rows && rows.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-gray-300 p-6 text-center text-sm text-text-secondary-light dark:border-white/15 dark:text-text-secondary-dark">{S.noClasses}</p>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[260px_1fr]">
          <nav aria-label={S.subjects} className="min-h-0 overflow-y-auto overscroll-contain rounded-3xl border border-gray-200 bg-white p-2 dark:border-panel-line dark:bg-panel-dark">
            {showRailSkeleton ? (
              <div className="grid gap-2 p-1">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-8 w-full rounded-full" />
                ))}
              </div>
            ) : (
              <ul className="flex gap-1 overflow-x-auto lg:flex-col">
                {subjects.map((s) => {
                  const on = s.colId === current?.colId;
                  return (
                    <li key={s.colId} className="flex-none">
                      <button
                        type="button"
                        aria-current={on || undefined}
                        onClick={() => setPicked(s.colId)}
                        className={`flex w-full items-center gap-2 rounded-full px-3 py-1.5 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                          on ? "bg-blue-600 text-white" : "text-text-primary-light hover:bg-gray-100 dark:text-text-primary-dark dark:hover:bg-white/5"
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate">{s.name}</span>
                        <span className={`text-[11px] tabular-nums ${on ? "text-white/80" : "text-text-secondary-light dark:text-text-secondary-dark"}`}>
                          {s.done}/{s.total}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {!subjects.length && !pending ? <li className="p-3 text-sm text-text-secondary-light dark:text-text-secondary-dark">{S.noSubjects}</li> : null}
              </ul>
            )}
          </nav>
          <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain pr-1">
            {current ? <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">{S.across(current.name, current.classes)}</p> : null}
            {(rows ?? []).map((r) => (
              <ClassSection
                key={`${r.class_group_id}:${sel.term}:${sel.academicYear}`}
                row={r}
                subjectColId={current?.colId ?? null}
                keyboard={r.class_group_id === firstWithSubject}
                onSubjects={onSubjects}
                openClass={openClass}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
