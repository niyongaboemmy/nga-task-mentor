import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpen, ChevronRight, ClipboardList, FileText, GraduationCap, PencilLine, Plus, Search, X } from "lucide-react";
import type { MarksCoverage } from "../../services/instructorOverviewApi";
import type { AssessmentType } from "../../services/manualAssessmentApi";

export interface LauncherRow {
  key: string;
  kind: "quiz" | "assignment" | "manual";
  id: number;
  title: string;
  date: string | null;
  recorded: number | null;
}

export interface LauncherSubject {
  courseId: number;
  title: string;
  rows: LauncherRow[];
}

const KIND_ICON = { quiz: GraduationCap, assignment: FileText, manual: ClipboardList } as const;
const KIND_TEXT = { quiz: "Quiz", assignment: "Assignment", manual: "Recorded marks" } as const;

/**
 * "Record marks": the shortest way from anywhere on Grades to the marks entry
 * of the right assessment -- pick a subject (the ones with empty report card
 * categories first), then an assessment (the ones still missing marks first),
 * or start a new one; the end-of-term exam is one click. Opens with the
 * "Record marks" button or the R key.
 */
export default function RecordMarksLauncher({
  open,
  onClose,
  subjects,
  enrolled,
  coverage,
  period,
  canCreate,
  onOpenRow,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  subjects: LauncherSubject[];
  enrolled: Map<number, number>;
  coverage?: MarksCoverage;
  period: string;
  canCreate: boolean;
  onOpenRow: (row: LauncherRow) => void;
  onCreate: (courseId: number, type?: AssessmentType) => void;
}) {
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setSubjectId(subjects.length === 1 ? subjects[0].courseId : null);
    setQuery("");
    const t = setTimeout(() => searchRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, subjects, onClose]);

  const coverageBy = useMemo(() => new Map((coverage?.subjects ?? []).map((s) => [s.subject_id, s])), [coverage]);
  const shortOf = useMemo(() => new Map((coverage?.categories ?? []).map((c) => [c.key, c.short])), [coverage]);
  const examCategory = coverage?.builder === "tvet" ? "CA" : "EOT";

  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return subjects
      .filter((s) => !q || s.title.toLowerCase().includes(q) || (coverageBy.get(s.courseId)?.code ?? "").toLowerCase().includes(q))
      .sort((a, b) => (coverageBy.get(b.courseId)?.gaps ?? 0) - (coverageBy.get(a.courseId)?.gaps ?? 0) || a.title.localeCompare(b.title));
  }, [subjects, query, coverageBy]);

  if (!open) return null;
  const subject = subjects.find((s) => s.courseId === subjectId) ?? null;
  const students = subject ? (enrolled.get(subject.courseId) ?? null) : null;
  const rowsLeft = (r: LauncherRow) => (students != null && r.recorded != null ? Math.max(0, students - r.recorded) : null);
  const rows = subject
    ? [...subject.rows].sort((a, b) => (rowsLeft(b) ?? 0) - (rowsLeft(a) ?? 0) || (b.date ?? "").localeCompare(a.date ?? ""))
    : [];
  const cov = subject ? coverageBy.get(subject.courseId) : undefined;
  const examMissing = cov?.categories.some((c) => c.category === examCategory && c.status === "none");

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[10vh]">
      <div className="absolute inset-0 bg-black/40 dark:bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-marks-title"
        data-testid="record-marks-launcher"
        className="relative flex max-h-[75vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-white/10 dark:bg-gray-900"
      >
        <header className="flex items-center gap-2 border-b border-gray-100 px-4 py-3 dark:border-white/10">
          {subject && subjects.length > 1 && (
            <button type="button" onClick={() => setSubjectId(null)} aria-label="Back to subjects" className="rounded-full p-1.5 text-text-secondary-light hover:bg-surface-light dark:text-text-secondary-dark dark:hover:bg-white/5">
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h2 id="record-marks-title" className="truncate text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
              {subject ? subject.title : "Record marks"}
            </h2>
            <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
              {subject ? `Pick an assessment${students != null ? ` · ${students} students` : ""}` : `Pick a subject${period ? ` · ${period}` : ""}`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-text-secondary-light hover:bg-surface-light dark:text-text-secondary-dark dark:hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        </header>

        {!subject ? (
          <>
            <div className="border-b border-gray-100 px-4 py-2.5 dark:border-white/10">
              <label className="relative block">
                <span className="sr-only">Search subjects</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && listed[0]) setSubjectId(listed[0].courseId);
                  }}
                  placeholder="Search your subjects"
                  className="w-full rounded-full border border-gray-200 bg-white py-2 pl-9 pr-4 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-white/10 dark:bg-gray-800"
                />
              </label>
            </div>
            <ul className="flex-1 overflow-y-auto p-2" aria-label="Subjects">
              {listed.length === 0 && <li className="px-3 py-6 text-center text-sm text-text-secondary-light dark:text-text-secondary-dark">No subject matches.</li>}
              {listed.map((s) => {
                const c = coverageBy.get(s.courseId);
                const empty = (c?.categories ?? []).filter((x) => x.status === "none").map((x) => shortOf.get(x.category) ?? x.category);
                return (
                  <li key={s.courseId}>
                    <button
                      type="button"
                      onClick={() => setSubjectId(s.courseId)}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none dark:hover:bg-blue-500/10 dark:focus:bg-blue-500/10"
                    >
                      <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
                        <BookOpen className="h-4 w-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-text-primary-light dark:text-text-primary-dark">{s.title}</span>
                        <span className="block text-xs text-text-secondary-light dark:text-text-secondary-dark">
                          {s.rows.length} assessment{s.rows.length === 1 ? "" : "s"}
                          {empty.length > 0 && <span className="text-orange-700 dark:text-orange-300"> · no {empty.join(", ")} yet</span>}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto p-2">
            {canCreate && (
              <div className="flex flex-wrap gap-2 px-2 pb-2 pt-1">
                <button
                  type="button"
                  onClick={() => onCreate(subject.courseId, "ca_end_of_term")}
                  data-testid="launcher-new-exam"
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    examMissing ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-500/40 dark:text-blue-300 dark:hover:bg-blue-500/10"
                  }`}
                >
                  <PencilLine className="h-3.5 w-3.5" aria-hidden /> End-of-term exam ({examCategory})
                </button>
                <button
                  type="button"
                  onClick={() => onCreate(subject.courseId)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 px-3.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-500/40 dark:text-blue-300 dark:hover:bg-blue-500/10"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden /> Other assessment
                </button>
              </div>
            )}
            {rows.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-text-secondary-light dark:text-text-secondary-dark">No assessment in this subject yet this term.</p>
            ) : (
              <ul aria-label="Assessments">
                {rows.map((r) => {
                  const Icon = KIND_ICON[r.kind];
                  const left = rowsLeft(r);
                  return (
                    <li key={r.key}>
                      <button
                        type="button"
                        onClick={() => onOpenRow(r)}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none dark:hover:bg-blue-500/10 dark:focus:bg-blue-500/10"
                      >
                        <Icon className="h-4 w-4 flex-shrink-0 text-blue-600 dark:text-blue-300" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-text-primary-light dark:text-text-primary-dark">{r.title}</span>
                          <span className="block text-xs text-text-secondary-light dark:text-text-secondary-dark">
                            {KIND_TEXT[r.kind]}
                            {r.date ? ` · ${new Date(r.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}
                          </span>
                        </span>
                        {r.recorded != null && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                              left ? "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300" : "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                            }`}
                          >
                            {r.recorded}
                            {students != null ? `/${students}` : ""}
                          </span>
                        )}
                        <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        <footer className="border-t border-gray-100 px-4 py-2 text-[11px] text-text-secondary-light dark:border-white/10 dark:text-text-secondary-dark">
          Press <kbd className="rounded border border-gray-200 px-1 dark:border-white/10">R</kbd> on Grades to open this · <kbd className="rounded border border-gray-200 px-1 dark:border-white/10">Esc</kbd> to close
        </footer>
      </div>
    </div>
  );
}
