import { useState, useEffect, useCallback } from "react";
import {
  Download,
  Loader2,
  Users,
  FileText,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  BookOpen,
  BarChart3,
  Ban,
} from "lucide-react";
import { toast } from "react-toastify";
import { ACCESS_CODE_LABEL, HOLD_COPY } from "../../services/reportCardControlsApi";
import { motion, AnimatePresence } from "framer-motion";
import { CourseApiService } from "../../services/courseApi";
import { ReportCardApiService, STATUS_META } from "../../services/reportCardApi";
import AcademicPeriodPicker, { type SelectedPeriod } from "../Common/AcademicPeriodPicker";
import ReportCardPreview from "./ReportCardPreview";
import Select from "../ui/Select";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Course {
  id: number;
  title: string;
  code: string;
}

interface StudentItem {
  id: number;
  first_name: string;
  last_name: string;
  /** Only set in "period" mode, where listAdminStudents already resolved it —
   *  lets exportSingleStudent skip the extra getStudentReportCard lookup. */
  report_card_id?: number;
}

/** "held": the server refused the PDF on purpose (print hold, not released...), which is not a failure. */
type ExportStatus = "idle" | "pending" | "done" | "error" | "held";

interface ExportRow {
  student: StudentItem;
  status: ExportStatus;
  error?: string;
  /** The server's refusal code (PRINT_HELD, AUDIENCE_OFF...). */
  code?: string;
}

/**
 * Why a PDF call failed. The call asks for a blob, so the server's JSON
 * refusal ({ code, message }) arrives as a blob too: read it back out.
 */
async function pdfFailure(err: unknown): Promise<{ code?: string; message: string }> {
  const data = (err as { response?: { data?: unknown } })?.response?.data;
  let body: { code?: string; message?: string } | null = null;
  if (data instanceof Blob) {
    try {
      body = JSON.parse(await data.text());
    } catch {
      body = null;
    }
  } else if (data && typeof data === "object") body = data as { code?: string; message?: string };
  const code = body?.code;
  const message =
    code === "PRINT_HELD"
      ? `${HOLD_COPY.print.on}. Nobody can print this card or get its PDF until the hold is lifted in Report card settings.`
      : body?.message || (err instanceof Error ? err.message : "Unknown error");
  return { code, message };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement("a");
  a.href     = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// /courses/:id/students (course.controller.ts::getCourseStudents) returns the
// nested { user, profile } shape (same as the MIS /users/ endpoint fixed in
// user.controller.ts::getUsers), not the flat { id, first_name, last_name }
// this component's StudentItem expects — reading student.first_name directly
// crashed the whole panel (TypeError on .charAt of undefined). Flatten here.
type PersonFields = { id?: number; user_id?: number; first_name?: string; last_name?: string };
type CourseStudentRecord = PersonFields & { user?: PersonFields; profile?: PersonFields };

async function fetchCourseStudents(courseId: number): Promise<StudentItem[]> {
  const res = await CourseApiService.getCourseStudents(courseId);
  const flattened: StudentItem[] = ((res.data || []) as CourseStudentRecord[]).map((s) => ({
    id: (s.id ?? s.user?.id ?? s.user?.user_id) as number,
    first_name: s.first_name ?? s.profile?.first_name ?? s.user?.first_name ?? "",
    last_name: s.last_name ?? s.profile?.last_name ?? s.user?.last_name ?? "",
  }));
  // MIS can return one enrollment record per class group, so the same
  // student appears twice for a subject taught across multiple groups.
  // Dedupe by id — exporting/previewing the same student's report card
  // twice serves no purpose here.
  const seen = new Set<number>();
  return flattened.filter((s) => {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    return true;
  });
}

// ─── Status badge ─────────────────────────────────────────────────────────────

function StatusBadge({ status, error, code }: { status: ExportStatus; error?: string; code?: string }) {
  switch (status) {
    case "held":
      return (
        <span
          className="inline-flex items-center justify-end gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
          title={error}
          aria-label={error}
          data-testid="export-held"
        >
          <Ban className="w-3.5 h-3.5" />
          {(code && ACCESS_CODE_LABEL[code]) || "Not available"}
        </span>
      );
    case "pending":
      return (
        <span className="flex items-center gap-1.5 text-xs text-orange-600 dark:text-orange-400 font-semibold">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Generating…
        </span>
      );
    case "done":
      return (
        <span className="flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Downloaded
        </span>
      );
    case "error":
      return (
        <span
          className="flex items-center gap-1.5 text-xs text-orange-500 font-semibold"
          title={error}
        >
          <XCircle className="w-3.5 h-3.5" />
          Failed
        </span>
      );
    default:
      return (
        <span className="flex items-center gap-1.5 text-xs text-gray-400 font-medium">
          <span className="w-1.5 h-1.5 rounded-full bg-gray-300 dark:bg-gray-600" />
          Queued
        </span>
      );
  }
}

// ─── Main component ───────────────────────────────────────────────────────────

type ExportMode = "course" | "period";

export default function BulkExportReportCards() {
  const [mode, setMode]                 = useState<ExportMode>("course");
  const [courses, setCourses]           = useState<Course[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [selectedCourseId, setSelectedCourseId] = useState<number | "">("");
  const [term, setTerm]                 = useState("");
  const [academicYear, setAcademicYear] = useState("");
  const [period, setPeriod]             = useState<SelectedPeriod | null>(null);
  const [students, setStudents]         = useState<StudentItem[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [rows, setRows]                 = useState<ExportRow[]>([]);
  const [isExporting, setIsExporting]   = useState(false);
  const [summary, setSummary]           = useState<import("../../services/reportCardApi").AdminReportCardSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [previewStudent, setPreviewStudent] = useState<StudentItem | null>(null);

  // Load courses on mount (only needed for "course" mode)
  useEffect(() => {
    (async () => {
      try {
        const res = await CourseApiService.getCourses();
        setCourses(res.data as Course[]);
      } catch {
        /* ignore */
      } finally {
        setCoursesLoading(false);
      }
    })();
  }, []);

  // Load students when course changes (course mode)
  useEffect(() => {
    if (mode !== "course" || !selectedCourseId) return;
    setStudentsLoading(true);
    fetchCourseStudents(Number(selectedCourseId))
      .then((list) => {
        setStudents(list);
        setRows(list.map((s) => ({ student: s, status: "idle" })));
      })
      .catch(() => {
        setStudents([]);
        setRows([]);
      })
      .finally(() => setStudentsLoading(false));
  }, [mode, selectedCourseId]);

  // Load students + summary when the selected term/year changes (period mode)
  useEffect(() => {
    if (mode !== "period" || !period) {
      setSummary(null);
      return;
    }
    setStudentsLoading(true);
    setSummaryLoading(true);
    const params = { term: period.termName, academic_year: period.yearName };

    ReportCardApiService.listAdminStudents(params)
      .then((res) => {
        const list: StudentItem[] = res.data.map((s) => {
          const [first_name, ...rest] = s.name.split(" ");
          return {
            id: s.student_id,
            first_name: first_name || s.name,
            last_name: rest.join(" "),
            report_card_id: s.report_card_id,
          };
        });
        setStudents(list);
        setRows(list.map((s) => ({ student: s, status: "idle" })));
      })
      .catch(() => {
        setStudents([]);
        setRows([]);
      })
      .finally(() => setStudentsLoading(false));

    ReportCardApiService.getAdminSummary(params)
      .then((res) => setSummary(res.data))
      .catch(() => setSummary(null))
      .finally(() => setSummaryLoading(false));
  }, [mode, period]);

  const handleModeChange = (next: ExportMode) => {
    setMode(next);
    setStudents([]);
    setRows([]);
    setSummary(null);
  };

  const updateRow = useCallback(
    (studentId: number, patch: Partial<Omit<ExportRow, "student">>) => {
      setRows((prev) =>
        prev.map((r) => (r.student.id === studentId ? { ...r, ...patch } : r)),
      );
    },
    [],
  );

  const exportSingleStudent = async (student: StudentItem): Promise<ExportStatus> => {
    updateRow(student.id, { status: "pending", error: undefined, code: undefined });
    try {
      // Period mode already resolved report_card_id via listAdminStudents —
      // skip the extra lookup and go straight to PDF generation.
      let reportCardId = student.report_card_id;
      let termLabel = period?.termName ?? term;
      let yearLabel = period?.yearName ?? academicYear;

      if (!reportCardId) {
        const res = await ReportCardApiService.getStudentReportCard(student.id, {
          term: term || undefined,
          academic_year: academicYear || undefined,
        });
        if (!res.success) throw new Error("Report card not found");
        reportCardId = res.data.report_card.id;
        termLabel = res.data.report_card.term;
        yearLabel = res.data.report_card.academic_year;
      }

      const blob = await ReportCardApiService.generatePdf(reportCardId);
      const filename = `ReportCard-${student.first_name}_${student.last_name}-${termLabel}-${yearLabel}.pdf`;
      triggerBlobDownload(blob, filename);
      updateRow(student.id, { status: "done" });
      return "done";
    } catch (err) {
      const why = await pdfFailure(err);
      // A hold or a closed audience is the school's choice, not a failed export.
      const status: ExportStatus = why.code && ACCESS_CODE_LABEL[why.code] ? "held" : "error";
      updateRow(student.id, { status, error: why.message, code: why.code });
      return status;
    }
  };

  /** One toast for a finished run: what was downloaded, what was held, what failed. */
  const announce = (outcomes: ExportStatus[]) => {
    const n = (k: ExportStatus) => outcomes.filter((o) => o === k).length;
    const cards = (c: number) => `${c} report card${c === 1 ? "" : "s"}`;
    const done = n("done");
    const held = n("held");
    const failed = n("error");
    const parts = [
      done ? `${cards(done)} downloaded` : "",
      held ? `${cards(held)} on hold or not released ${held === 1 ? "was" : "were"} not included` : "",
      failed ? `${cards(failed)} failed` : "",
    ].filter(Boolean);
    const msg = `${parts.join(". ")}.`;
    if (failed) toast.error(msg);
    else if (held) toast.info(msg);
    else if (done) toast.success(msg);
  };

  const handleDownloadAll = async () => {
    if (!students.length) return;
    setIsExporting(true);
    // Reset all to idle first
    setRows(students.map((s) => ({ student: s, status: "idle" })));

    const outcomes: ExportStatus[] = [];
    for (const student of students) {
      outcomes.push(await exportSingleStudent(student));
      // Small delay to avoid hammering the server and allow browser to process downloads
      await new Promise((r) => setTimeout(r, 600));
    }
    setIsExporting(false);
    announce(outcomes);
  };

  const handleRetryFailed = async () => {
    const failed = rows.filter((r) => r.status === "error").map((r) => r.student);
    if (!failed.length) return;
    setIsExporting(true);
    const outcomes: ExportStatus[] = [];
    for (const student of failed) {
      outcomes.push(await exportSingleStudent(student));
      await new Promise((r) => setTimeout(r, 600));
    }
    setIsExporting(false);
    announce(outcomes);
  };

  const doneCount  = rows.filter((r) => r.status === "done").length;
  const errorCount = rows.filter((r) => r.status === "error").length;
  const heldCount  = rows.filter((r) => r.status === "held").length;
  const progress   = rows.length > 0 ? (doneCount / rows.length) * 100 : 0;

  const selectedCourse = courses.find((c) => c.id === Number(selectedCourseId));
  const hasSelection = mode === "course" ? selectedCourseId !== "" : period !== null;

  return (
    <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-blue-50 dark:bg-blue-900/20">
            <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-text-primary-light dark:text-text-primary-dark">
              Report Cards Center
            </h2>
            <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark/70">
              Preview analytics and download report cards by class, term, or year.
            </p>
          </div>
        </div>

        {/* Mode toggle */}
        <div className="flex items-center gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-xl">
          <button
            onClick={() => handleModeChange("course")}
            disabled={isExporting}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              mode === "course"
                ? "bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400"
                : "text-text-secondary-light dark:text-text-secondary-dark/70"
            }`}
          >
            By Class
          </button>
          <button
            onClick={() => handleModeChange("period")}
            disabled={isExporting}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              mode === "period"
                ? "bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400"
                : "text-text-secondary-light dark:text-text-secondary-dark/70"
            }`}
          >
            By Term / Year
          </button>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {/* ── Filter Controls ── */}
        {mode === "course" ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Course / Class selector */}
          <div>
            <label className="block text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider mb-1.5">
              Class / Course
            </label>
            {coursesLoading ? (
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading…
              </div>
            ) : (
              <Select variant="outline"
                value={selectedCourseId}
                onChange={(e) =>
                  setSelectedCourseId(e.target.value === "" ? "" : Number(e.target.value))
                }
                disabled={isExporting}
                className="w-full"
              >
                <option value="">Select a class…</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </Select>
            )}
          </div>

          {/* Term */}
          <div>
            <label className="block text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider mb-1.5">
              Term <span className="text-gray-400 normal-case font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="e.g. Term 1"
              disabled={isExporting}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700
                bg-white dark:bg-gray-800 text-text-primary-light dark:text-text-primary-dark text-sm
                placeholder-gray-400
                focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent
                disabled:opacity-50"
            />
          </div>

          {/* Academic Year */}
          <div>
            <label className="block text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider mb-1.5">
              Academic Year <span className="text-gray-400 normal-case font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="e.g. 2025-2026"
              disabled={isExporting}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700
                bg-white dark:bg-gray-800 text-text-primary-light dark:text-text-primary-dark text-sm
                placeholder-gray-400
                focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent
                disabled:opacity-50"
            />
          </div>
        </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider mb-1.5">
              Academic Year &amp; Term
            </label>
            <AcademicPeriodPicker onChange={setPeriod} />
            <p className="mt-2 text-xs text-gray-400">
              Downloads every student across all classes who has a report card
              for the selected term (or every term in the selected year if you
              pick a year but leave the term as "Select term…").
            </p>
          </div>
        )}

        {/* ── Term/year analytics summary ── */}
        {mode === "period" && period && (
          <div className="rounded-2xl border border-gray-100 dark:border-gray-800 p-5">
            <div className="flex items-center gap-2 mb-4">
              <BarChart3 className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">
                Summary — {period.termName}, {period.yearName}
              </h3>
            </div>
            {summaryLoading ? (
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading summary…
              </div>
            ) : summary ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Report Cards</p>
                    <p className="text-xl font-bold text-text-primary-light dark:text-text-primary-dark">{summary.total_report_cards}</p>
                  </div>
                  <div className="rounded-xl bg-gray-50 dark:bg-gray-800/50 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Overall Avg</p>
                    <p className="text-xl font-bold text-text-primary-light dark:text-text-primary-dark">
                      {summary.overall_average != null ? `${summary.overall_average}%` : "—"}
                    </p>
                  </div>
                  {(["draft", "reviewed", "approved", "published"] as const).map((s) => (
                    <div key={s} className={`rounded-xl p-3 ${STATUS_META[s].bg}`}>
                      <p className={`text-[10px] uppercase tracking-wider font-semibold ${STATUS_META[s].color}`}>
                        {STATUS_META[s].label}
                      </p>
                      <p className={`text-xl font-bold ${STATUS_META[s].color}`}>{summary.status_counts[s]}</p>
                    </div>
                  ))}
                </div>

                <div>
                  <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold mb-2">
                    Average by Category
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    {(["CW", "HW", "MD", "EOT"] as const).map((cat) => (
                      <div key={cat} className="rounded-lg bg-gray-50 dark:bg-gray-800/50 px-3 py-2 text-center">
                        <p className="text-[10px] text-gray-400 font-semibold">{cat}</p>
                        <p className="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">
                          {summary.category_averages[cat] != null ? summary.category_averages[cat] : "—"}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {summary.subject_averages.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold mb-2">
                      Average by Subject
                    </p>
                    <div className="space-y-1.5">
                      {summary.subject_averages.map((s) => (
                        <div key={s.subject_id} className="flex items-center gap-3">
                          <span className="text-xs text-text-secondary-light dark:text-text-secondary-dark w-40 truncate">{s.subject_name}</span>
                          <div className="flex-1 h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-500 rounded-full"
                              style={{ width: `${Math.min(100, s.average_score)}%` }}
                            />
                          </div>
                          <span className="text-xs font-semibold text-gray-500 w-12 text-right">{s.average_score}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {summary.truncated && (
                  <p className="text-xs text-orange-500 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    Summary is based on the first {summary.total_report_cards} report cards for this period.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-gray-400">No summary available for this period.</p>
            )}
          </div>
        )}

        {/* ── Student count & action buttons ── */}
        {hasSelection && (
          <AnimatePresence mode="wait">
            <motion.div
              key={mode === "course" ? String(selectedCourseId) : `${period?.academicYearId}-${period?.academicTermId}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3">
                {studentsLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                ) : (
                  <Users className="w-4 h-4 text-blue-500" />
                )}
                <span className="text-sm font-semibold text-text-secondary-light dark:text-text-secondary-dark">
                  {studentsLoading
                    ? "Loading students…"
                    : mode === "course"
                      ? `${students.length} student${students.length !== 1 ? "s" : ""} in ${selectedCourse?.code ?? "this class"}`
                      : `${students.length} report card${students.length !== 1 ? "s" : ""} found`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {errorCount > 0 && !isExporting && (
                  <button
                    onClick={handleRetryFailed}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold
                      border border-orange-200 text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/20
                      transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry {errorCount} failed
                  </button>
                )}

                <button
                  onClick={handleDownloadAll}
                  data-track="tm.report_card.bulk_export"
                  disabled={isExporting || studentsLoading || students.length === 0}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm
                    bg-gradient-to-r from-blue-600 to-blue-600 text-white
                    hover:from-blue-500 hover:to-blue-500
                   -blue-500/40
                    disabled:opacity-40 disabled:cursor-not-allowed
                    transition-all duration-200 active:scale-95"
                >
                  {isExporting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {isExporting ? `Exporting (${doneCount}/${rows.length})…` : "Download All PDFs"}
                </button>
              </div>
            </motion.div>
          </AnimatePresence>
        )}

        {/* ── Progress bar ── */}
        {rows.length > 0 && (doneCount > 0 || heldCount > 0 || isExporting) && (
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 mb-1.5">
              <span>
                {doneCount} of {rows.length} exported
              </span>
              <span>{Math.round(progress)}%</span>
            </div>
            <div className="w-full h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
              <motion.div
                className="h-full bg-gradient-to-r from-blue-500 to-blue-500 rounded-full"
                initial={{ width: 0 }}
                animate={{ width: `${progress}%` }}
                transition={{ duration: 0.4 }}
              />
            </div>
            {errorCount > 0 && (
              <p className="mt-1.5 text-xs text-orange-500 flex items-center gap-1">
                <AlertCircle className="w-3 h-3" />
                {errorCount} student{errorCount !== 1 ? "s" : ""} failed — report card may not exist yet.
              </p>
            )}
            {heldCount > 0 && (
              <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1" data-testid="export-held-note">
                <Ban className="w-3 h-3" />
                {heldCount} report card{heldCount !== 1 ? "s are" : " is"} on hold or not released, so {heldCount !== 1 ? "they were" : "it was"} not downloaded.
              </p>
            )}
          </div>
        )}

        {/* ── Student roster skeleton while loading ── */}
        {studentsLoading && selectedCourseId !== "" && (
          <div className="border border-gray-100 dark:border-gray-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 flex gap-4">
              {["w-32", "w-16", "w-20"].map((w) => (
                <div key={w} className={`h-3 ${w} rounded bg-gray-200 dark:bg-gray-700 animate-pulse`} />
              ))}
            </div>
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="px-4 py-3 flex items-center gap-3 border-b border-gray-50 dark:border-gray-800/50"
                style={{ background: i % 2 === 0 ? undefined : "rgba(249,250,251,0.5)" }}
              >
                <div className="w-7 h-7 rounded-full bg-gray-200 dark:bg-gray-700 animate-pulse flex-shrink-0" />
                <div className="h-3 w-40 rounded bg-gray-200 dark:bg-gray-700 animate-pulse" />
                <div className="ml-auto h-3 w-8 rounded bg-gray-200 dark:bg-gray-700 animate-pulse" />
              </div>
            ))}
          </div>
        )}

        {/* ── Student roster table ── */}
        {rows.length > 0 && !studentsLoading && (
          <div className="border border-gray-100 dark:border-gray-800 rounded-2xl overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50">
                  <th className="px-4 py-3 text-left text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider">
                    Student
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider">
                    ID
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark/70 uppercase tracking-wider">
                    {/* Preview action column */}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr
                    key={row.student.id}
                    className={`border-b border-gray-50 dark:border-gray-800/50 transition-colors
                      ${row.status === "done" ? "bg-blue-50/50 dark:bg-blue-900/5" : ""}
                      ${row.status === "error" ? "bg-orange-50/50 dark:bg-orange-900/5" : ""}
                      ${row.status === "held" ? "bg-amber-50/50 dark:bg-amber-900/5" : ""}
                      ${i % 2 === 0 && row.status === "idle" ? "bg-white dark:bg-transparent" : ""}
                    `}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-400 to-blue-500 flex items-center justify-center text-[11px] font-bold text-white flex-shrink-0">
                          {row.student.first_name.charAt(0)}
                        </div>
                        <span className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">
                          {row.student.first_name} {row.student.last_name}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-text-secondary-light dark:text-text-secondary-dark/70">
                      #{row.student.id}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <StatusBadge status={row.status} error={row.error} code={row.code} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setPreviewStudent(row.student)}
                        className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Preview
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {previewStudent && (
          <ReportCardPreview
            studentId={previewStudent.id}
            studentName={`${previewStudent.first_name} ${previewStudent.last_name}`.trim()}
            term={period?.termName || term || undefined}
            academicYear={period?.yearName || academicYear || undefined}
            onClose={() => setPreviewStudent(null)}
          />
        )}

        {/* Empty state */}
        {!hasSelection && (
          <div className="flex flex-col items-center py-12 text-center">
            <BookOpen className="w-10 h-10 text-gray-200 dark:text-gray-700 mb-3" />
            <p className="text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark/60">
              {mode === "course"
                ? "Select a class above to load students and start exporting."
                : "Select an academic year and term above to load report cards and start exporting."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
