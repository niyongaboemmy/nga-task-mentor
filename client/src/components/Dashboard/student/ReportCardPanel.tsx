import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle, Clock3, Download, Eye, FileText, GraduationCap, Loader2, RefreshCw } from "lucide-react";
import { toast } from "react-toastify";
import { Link, useInRouterContext } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import ReportCardPreview from "../../ReportCard/ReportCardPreview";
import AnnualReportCardPreview from "../../ReportCard/AnnualReportCardPreview";
import AccessNotice from "../../ReportCard/controls/AccessNotice";
import {
  ReportCardApiService,
  canDownloadCard,
  isNotRanked,
  isReportCardAccessCode,
  readReportCardError,
  savePdfBlob,
  NOT_RANKED_TEXT,
  type ReportCardAccess,
  type ReportCardAccessCode,
  type ReportCardAudience,
} from "../../../services/reportCardApi";

const periodField = (p: unknown, key: string): string | number | undefined =>
  p && typeof p === "object" && key in p ? ((p as Record<string, unknown>)[key] as string | number) : undefined;

/** Codes that close the whole card (the others only close its download). */
const VIEW_CODES: ReportCardAccessCode[] = ["NO_CARD", "NOT_PUBLISHED", "AUDIENCE_OFF", "VIEW_HELD"];

const BADGE: Partial<Record<ReportCardAccessCode, string>> = {
  NO_CARD: "No card this term",
  NOT_PUBLISHED: "Not ready yet",
  AUDIENCE_OFF: "Not released yet",
  VIEW_HELD: "Contact the office",
};

type Availability = "checking" | "yes" | "refused" | "error";

/**
 * The term report card on the dashboard: whether it can be read, view, PDF and
 * the annual summary. Availability is checked up front so the buttons never
 * look clickable and then fail, and a card the school has not released (or is
 * holding) says so in plain words instead of looking broken.
 *
 * `audience` is who is reading (the student's own dashboard by default); the
 * server's answer replaces it once the card loads.
 */
const ReportCardPanel: React.FC<{ audience?: ReportCardAudience }> = ({ audience: viewer = "student" }) => {
  const { user } = useAuth();
  const [showPreview, setShowPreview] = useState(false);
  const [showAnnual, setShowAnnual] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [available, setAvailable] = useState<Availability>("checking");
  const [refusal, setRefusal] = useState<ReportCardAccessCode>("NOT_PUBLISHED");
  const [access, setAccess] = useState<ReportCardAccess | null>(null);
  const [notRanked, setNotRanked] = useState(false);
  const [reportCardId, setReportCardId] = useState<number | null>(null);
  const [issued, setIssued] = useState<{ version: number; published_at: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const term = periodField(user?.currentAcademicTerm, "name") as string | undefined;
  const year = periodField(user?.currentAcademicYear, "name") as string | undefined;
  const studentId = user?.id ? parseInt(String(user.id), 10) : null;
  const studentName = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();
  const audience = access?.audience ?? viewer;

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    setAvailable("checking");
    ReportCardApiService.getStudentReportCard(studentId, { term, academic_year: year })
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data?.report_card) {
          setReportCardId(res.data.report_card.id);
          setIssued({ version: res.data.report_card.version ?? 1, published_at: res.data.report_card.published_at ?? null });
          setAccess(res.data.access ?? null);
          setNotRanked(isNotRanked(res.data.document));
          setAvailable("yes");
        } else {
          setRefusal("NOT_PUBLISHED");
          setAvailable("refused");
        }
      })
      .catch(async (e) => {
        const err = await readReportCardError(e);
        if (cancelled) return;
        if (isReportCardAccessCode(err.code) && VIEW_CODES.includes(err.code)) {
          setRefusal(err.code);
          setAvailable("refused");
        } else if (err.status === 404) {
          // No card for this term at all: to the reader, the same as "not published yet".
          setRefusal("NOT_PUBLISHED");
          setAvailable("refused");
        } else setAvailable("error");
      });
    return () => {
      cancelled = true;
    };
  }, [studentId, term, year, attempt]);

  const download = useCallback(async () => {
    if (!reportCardId) return;
    setDownloading(true);
    try {
      const blob = await ReportCardApiService.generatePdf(reportCardId);
      await savePdfBlob(blob, `ReportCard-${studentName.replace(/\s+/g, "_")}-${term ?? "report"}.pdf`);
      toast.success("Report card downloaded.");
    } catch (e) {
      // The refusal comes back as a blob: show what the server said, save nothing.
      const err = await readReportCardError(e);
      toast.error(err.message ?? "Could not generate the PDF. Please try again in a moment.");
      if (isReportCardAccessCode(err.code)) {
        if (VIEW_CODES.includes(err.code)) {
          setRefusal(err.code);
          setAvailable("refused");
        } else {
          setAccess((a) => ({ audience: a?.audience ?? viewer, can_download: false, download_code: err.code as ReportCardAccessCode, download_message: err.message }));
        }
      }
    } finally {
      setDownloading(false);
    }
  }, [reportCardId, studentName, term, viewer]);

  const mayDownload = canDownloadCard(access);
  const inRouter = useInRouterContext();

  return (
    <div data-testid="report-card-panel">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center shrink-0">
          <FileText className="w-5 h-5 text-blue-600" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Term report card</p>
            {available === "yes" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                <CheckCircle className="w-3 h-3" /> Ready
              </span>
            )}
            {available === "refused" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
                <Clock3 className="w-3 h-3" /> {BADGE[refusal] ?? "Not ready yet"}
              </span>
            )}
          </div>
          <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            {term ?? "—"} · {year ?? "—"}
            {available === "yes" && issued?.published_at && (
              <> · published {new Date(issued.published_at).toLocaleDateString()}{issued.version > 1 ? ` (version ${issued.version})` : ""}</>
            )}
          </p>
          {available === "yes" && notRanked && (
            <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="not-ranked">
              {NOT_RANKED_TEXT}
            </p>
          )}
        </div>
      </div>

      {available === "checking" && (
        <div className="mt-4 grid grid-cols-2 gap-2 animate-pulse" role="status" aria-label="Checking your report card" data-testid="report-card-panel-skeleton">
          <div className="h-9 rounded-full bg-gray-200 dark:bg-gray-700" />
          <div className="h-9 rounded-full bg-gray-200 dark:bg-gray-700" />
        </div>
      )}

      {available === "refused" && <AccessNotice code={refusal} audience={audience} className="mt-3" />}

      {available === "error" && (
        <div className="mt-3 flex flex-wrap items-center gap-2" role="alert" data-testid="report-card-panel-error">
          <p className="flex min-w-0 flex-1 items-start gap-1.5 text-xs leading-relaxed text-text-secondary-light dark:text-text-secondary-dark">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
            We could not check the report card just now.
          </p>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-blue-200 px-4 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-900/20"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Try again
          </button>
        </div>
      )}

      {available === "yes" && (
        <>
          <div className={`mt-4 grid gap-2 ${mayDownload ? "grid-cols-2" : "grid-cols-1"}`}>
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
            >
              <Eye className="w-4 h-4" />
              View
            </button>
            {mayDownload && (
              <button
                type="button"
                onClick={download}
                disabled={downloading}
                data-track="tm.report_card.download_pdf"
                data-testid="report-card-download"
                className="flex items-center justify-center gap-2 px-3 py-2 rounded-full border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {downloading ? "Generating…" : "Download PDF"}
              </button>
            )}
          </div>
          {!mayDownload && <AccessNotice variant="inline" code={access?.download_code ?? "DOWNLOAD_OFF"} audience={audience} className="mt-2" />}
        </>
      )}
      {year && (
        <button
          type="button"
          onClick={() => setShowAnnual(true)}
          className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-full text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-gray-700 text-sm font-medium"
        >
          <GraduationCap className="w-4 h-4" /> Annual summary
        </button>
      )}

      {inRouter && viewer === "student" && (
        <Link
          to="/my-report-cards"
          data-testid="report-card-panel-all"
          className="mt-1 flex w-full items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-gray-700"
        >
          <FileText className="h-4 w-4" /> All my report cards
        </Link>
      )}

      {showPreview && studentId && (
        <ReportCardPreview
          studentId={studentId}
          studentName={studentName}
          term={term}
          academicYear={year}
          audience={audience}
          onClose={() => setShowPreview(false)}
        />
      )}
      {showAnnual && studentId && year && (
        <AnnualReportCardPreview
          isOpen={showAnnual}
          onClose={() => setShowAnnual(false)}
          studentId={studentId}
          studentName={studentName}
          academicYear={year}
          academicYearId={periodField(user?.currentAcademicYear, "academic_year_id") as number | undefined}
          audience={audience}
          downloadBlockedCode={available === "yes" && !mayDownload ? access?.download_code ?? "DOWNLOAD_OFF" : null}
        />
      )}
    </div>
  );
};

export default ReportCardPanel;
