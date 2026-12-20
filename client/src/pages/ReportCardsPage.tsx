import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { CalendarDays, ClipboardCheck, Eraser, LayoutTemplate, MessageSquareText, RefreshCw, Search, Settings2, X } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import EmptyState from "../components/ui/EmptyState";
import Modal from "../components/ui/Modal";
import { Skeleton } from "../components/ui/Skeleton";
import TermYearSelect from "../components/ReportCard/TermYearSelect";
import ClassCard from "../components/ReportCard/cycles/ClassCard";
import SchoolSummary from "../components/ReportCard/cycles/SchoolSummary";
import { cycleIdOf, deadlineOf, stageOf } from "../components/ReportCard/cycles/model";
import { useTermYearSelector } from "../hooks/useTermYearSelector";
import { usePermissions } from "../hooks/usePermissions";
import { ReportCardWorkflowApi, apiMessage, type CallerCan, type CycleRow } from "../services/reportCardWorkflowApi";
import { ClassCompletenessChip, useDataEntryFlag } from "../features/reportCardDataEntry";
import { ClassTemplateChip, useClassTemplates } from "../features/reportCardStudio/cycle";
import { MY_COMMENTS_STRINGS } from "./myCommentsStrings";

/**
 * Report cards, class by class: the school's progress as a ring and a
 * five-stage pipeline, then every class group with how far it is, who is
 * still to submit and its dates. Opening a class goes to its workbench,
 * where the cards are reviewed, approved and published in bulk.
 */

type Filter = "all" | "mine" | "attention" | "done" | `stage-${number}`;

const HEADER_LINK =
  "inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-3.5 py-1.5 text-sm font-medium text-text-primary-light transition-colors hover:border-blue-400 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-panel-line dark:text-text-primary-dark dark:hover:border-blue-400/60 dark:hover:text-blue-300";

/** A class that is waiting on someone: marks still out, cards reviewed but not approved, or a deadline passed. */
const needsAttention = (r: CycleRow) => r.counts.reviewed > 0 || r.subjects_submitted < r.subjects_total || !!deadlineOf(r)?.overdue;
const isDone = (r: CycleRow) => r.counts.published === r.students && r.students > 0;

export default function ReportCardsPage() {
  const sel = useTermYearSelector();
  const navigate = useNavigate();
  const { canAll } = usePermissions();
  // Super admins only (the server checks the same two permissions).
  const canCleanUp = canAll(["ASSIGNMENTS_MANAGE_ANY", "QUIZZES_MANAGE_ANY"]);
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<CycleRow[] | null>(null);
  const [can, setCan] = useState<CallerCan | null>(null);
  const [subjectsOff, setSubjectsOff] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const filter = (params.get("filter") as Filter) || "all";
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Report Card Studio: the template + version each class uses (only while the Studio is on).
  const studioFlag = useDataEntryFlag();
  const classTemplates = useClassTemplates((rows ?? []).map((r) => r.class_group_id), studioFlag.enabled);

  const load = useCallback(
    async (manual = false) => {
      if (!sel.term || !sel.academicYear) return;
      setLoading(true);
      setError(null);
      try {
        const res = await ReportCardWorkflowApi.cycles({ term: sel.term, academic_year: sel.academicYear });
        setRows(res.data.classes);
        setCan(res.data.can);
        setSubjectsOff(res.data.subjects_off ?? 0);
        if (manual) toast.success("Report cards are up to date.");
      } catch (e) {
        const msg = apiMessage(e, "Couldn't load the classes.");
        setError(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    },
    [sel.term, sel.academicYear],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Reminder Hub links: /report-cards?cycle=<id>&missing=1 -> that class's "Data to complete" grid.
  const cycleParam = Number(params.get("cycle")) || null;
  useEffect(() => {
    if (!cycleParam || !rows) return;
    const row = rows.find((r) => cycleIdOf(r) === cycleParam);
    const next = new URLSearchParams(params);
    next.delete("cycle");
    next.delete("missing");
    if (!row) {
      setParams(next, { replace: true });
      toast.info("That report cycle is not in the selected term. Pick its term to open it.");
      return;
    }
    const missing = params.get("missing") === "1" ? "&missing=1" : "";
    navigate(`/report-cards/${row.class_group_id}?term=${encodeURIComponent(sel.term)}&year=${encodeURIComponent(sel.academicYear)}&tab=data&entry=grid${missing}`, { replace: true });
  }, [cycleParam, rows, params, setParams, navigate, sel.term, sel.academicYear]);

  const searched = useMemo(
    () => (rows ?? []).filter((r) => !q.trim() || `${r.name} ${r.grade_name ?? ""} ${r.program_name ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())),
    [rows, q],
  );
  const counts = useMemo(
    () => ({ all: searched.length, mine: searched.filter((r) => r.i_teach).length, attention: searched.filter(needsAttention).length, done: searched.filter(isDone).length }),
    [searched],
  );
  const shown = useMemo(() => {
    const list =
      filter === "mine"
        ? searched.filter((r) => r.i_teach)
        : filter === "attention"
          ? searched.filter(needsAttention)
          : filter === "done"
            ? searched.filter(isDone)
            : filter.startsWith("stage-")
              ? searched.filter((r) => stageOf(r) === Number(filter.slice(6)))
              : searched;
    // Least advanced first: what needs doing comes to the top.
    return [...list].sort((a, b) => stageOf(a) - stageOf(b) || a.name.localeCompare(b.name));
  }, [searched, filter]);

  const setFilter = (f: Filter) => {
    const next = new URLSearchParams(params);
    if (f === "all") next.delete("filter");
    else next.set("filter", f);
    setParams(next, { replace: true });
  };
  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const query = `term=${encodeURIComponent(sel.term)}&year=${encodeURIComponent(sel.academicYear)}`;
  const stageFilter = filter.startsWith("stage-") ? Number(filter.slice(6)) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      <PageHeader
        title="Report cards"
        icon={<ClipboardCheck className="h-6 w-6 text-blue-600" />}
        description="From marks to published, class by class."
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
            <Button variant="secondary" size="sm" onClick={() => void load(true)} loading={loading} aria-label="Refresh" className="rounded-full">
              <RefreshCw className="h-4 w-4" />
            </Button>
            {studioFlag.enabled && rows?.some((r) => r.i_teach) ? (
              <Link to="/report-cards/my-comments" className={HEADER_LINK}>
                <MessageSquareText className="h-4 w-4" aria-hidden="true" /> {MY_COMMENTS_STRINGS.link}
              </Link>
            ) : null}
            {canCleanUp && (
              <Link to="/marks-cleanup" data-testid="cleanup-link" className={HEADER_LINK}>
                <Eraser className="h-4 w-4" aria-hidden="true" /> Empty assessments
              </Link>
            )}
            {can?.approve && (
              <Link to="/report-cards/settings" className={HEADER_LINK}>
                <Settings2 className="h-4 w-4" aria-hidden="true" /> Card settings
              </Link>
            )}
            {can?.approve && (
              <Link to="/report-cards/templates" data-testid="templates-link" className={HEADER_LINK}>
                <LayoutTemplate className="h-4 w-4" aria-hidden="true" /> Templates
              </Link>
            )}
          </>
        }
      />

      {/* The school: cards published, the five stages, and what to do next */}
      <section className="rounded-3xl border border-gray-200 bg-white p-4 sm:p-5 dark:border-panel-line dark:bg-panel-dark" data-testid="school-pipeline" aria-busy={rows == null}>
        {rows == null ? (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Skeleton className="h-[84px] w-[84px] rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-64 max-w-full" />
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="mx-auto h-10 w-10 rounded-full" />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-20 rounded-2xl" />
              ))}
            </div>
          </div>
        ) : (
          <SchoolSummary rows={rows} subjectsOff={subjectsOff} canSettings={!!can?.approve} stageFilter={stageFilter} onStage={(st) => setFilter(st == null ? "all" : `stage-${st}`)} />
        )}
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter classes">
          {(
            [
              ["all", "All classes", counts.all],
              ["mine", "Classes I teach", counts.mine],
              ["attention", "Needs attention", counts.attention],
              ["done", "Fully published", counts.done],
            ] as Array<[Filter, string, number]>
          ).map(([f, label, n]) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              data-testid={`filter-${f}`}
              className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-3 pr-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                filter === f
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-200 text-text-secondary-light hover:border-blue-400 hover:text-blue-700 dark:border-panel-line dark:text-text-secondary-dark dark:hover:border-blue-400/60 dark:hover:text-blue-300"
              }`}
            >
              {label}
              <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold tabular-nums ${filter === f ? "bg-white/20" : "bg-gray-100 dark:bg-white/10"}`}>
                {rows == null ? "·" : n}
              </span>
            </button>
          ))}
          {stageFilter != null && (
            <button
              type="button"
              onClick={() => setFilter("all")}
              data-testid="clear-stage"
              className="inline-flex items-center gap-1 rounded-full border border-blue-600 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"
            >
              Stage {stageFilter + 1} only <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can?.edit_settings && picked.size > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setSettingsOpen(true)} className="rounded-full">
              <CalendarDays className="h-4 w-4" /> Dates for {picked.size} class{picked.size === 1 ? "" : "es"}
            </Button>
          )}
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary-light" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find a class"
              aria-label="Find a class"
              className="w-52 rounded-full border border-gray-200 bg-white py-1.5 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-panel-line dark:bg-panel-dark"
            />
          </label>
        </div>
      </div>

      {/* Classes */}
      {error && rows == null ? (
        <EmptyState
          title="Couldn't load the classes"
          description={error}
          action={
            <Button onClick={() => void load()} size="sm" className="rounded-full">
              Try again
            </Button>
          }
        />
      ) : rows == null ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-64 w-full rounded-3xl" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          title="No classes here"
          description={filter === "all" && !q.trim() ? "No class has students for this term yet." : "No class matches this filter."}
          action={
            filter !== "all" || q.trim() ? (
              <Button
                size="sm"
                variant="secondary"
                className="rounded-full"
                onClick={() => {
                  setQ("");
                  setFilter("all");
                }}
              >
                Show all classes
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((r, i) => (
            <ClassCard
              key={r.class_group_id}
              row={r}
              query={query}
              index={i}
              selectable={!!can?.edit_settings}
              selected={picked.has(r.class_group_id)}
              onToggle={() => toggle(r.class_group_id)}
              canComment={!!can?.comment}
              extras={
                <>
                  <ClassCompletenessChip cycleId={cycleIdOf(r)} onOpen={() => navigate(`/report-cards/${r.class_group_id}?${query}&tab=data`)} className="mt-3" />
                  {studioFlag.enabled ? (
                    <div className="relative z-10 mt-2 flex min-w-0">
                      <ClassTemplateChip value={classTemplates.map.get(r.class_group_id)} loading={classTemplates.loading} />
                    </div>
                  ) : null}
                </>
              }
            />
          ))}
        </div>
      )}

      <CycleDatesModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        classIds={[...picked]}
        term={sel.term}
        academicYear={sel.academicYear}
        onSaved={() => {
          setPicked(new Set());
          void load();
        }}
      />
    </div>
  );
}

/** Deadlines, scheduled release and next-term date for one or more classes. */
export function CycleDatesModal({
  open,
  onClose,
  classIds,
  term,
  academicYear,
  initial,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  classIds: number[];
  term: string;
  academicYear: string;
  initial?: { marks_due_at?: string | null; review_due_at?: string | null; publish_at?: string | null; next_term_begins_on?: string | null };
  onSaved?: () => void;
}) {
  const toLocal = (v?: string | null) => (v ? new Date(v).toISOString().slice(0, 16) : "");
  const [marks, setMarks] = useState("");
  const [review, setReview] = useState("");
  const [nextTerm, setNextTerm] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setMarks(toLocal(initial?.marks_due_at));
    setReview(toLocal(initial?.review_due_at));
    setNextTerm(initial?.next_term_begins_on ?? "");
  }, [open, initial]);
  const save = async () => {
    setBusy(true);
    try {
      const res = await ReportCardWorkflowApi.saveSettings({
        class_group_ids: classIds,
        term,
        academic_year: academicYear,
        marks_due_at: marks ? new Date(marks).toISOString() : null,
        review_due_at: review ? new Date(review).toISOString() : null,
        next_term_begins_on: nextTerm || null,
      });
      toast.success(res.message || "Dates saved.");
      onSaved?.();
      onClose();
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't save the dates."));
    } finally {
      setBusy(false);
    }
  };
  const input = "w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm dark:border-panel-line dark:bg-panel-dark";
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Report card dates"
      subtitle={`${classIds.length} class${classIds.length === 1 ? "" : "es"} · ${term} ${academicYear}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy}>
            Save dates
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-primary-light dark:text-text-primary-dark">Marks due</span>
          <input type="datetime-local" value={marks} onChange={(e) => setMarks(e.target.value)} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-primary-light dark:text-text-primary-dark">Review due</span>
          <input type="datetime-local" value={review} onChange={(e) => setReview(e.target.value)} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-text-primary-light dark:text-text-primary-dark">Next term begins (printed on the card)</span>
          <input type="date" value={nextTerm} onChange={(e) => setNextTerm(e.target.value)} className={input} />
        </label>
      </div>
    </Modal>
  );
}
