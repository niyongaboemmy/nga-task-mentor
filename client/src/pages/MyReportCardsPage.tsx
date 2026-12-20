/**
 * A student's own report cards: one pill per term of the year, the chosen
 * term's results on screen (average, position, every subject against the pass
 * mark, attendance, comments), the full card and its PDF.
 *
 * What can be opened is decided by the server for every term on its own
 * (services/reportCardRelease.ts): a card the school has not published, has
 * not released to students for that term or year, or is holding, says so in
 * plain words and shows no mark.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ArrowDownWideNarrow, Award, CalendarCheck, CheckCircle2, Clock3, Download, Eye, FileText, GraduationCap, Loader2, Lock, MessageSquareQuote, RefreshCw, Sparkles, Target, TrendingUp } from "lucide-react";
import { toast } from "react-toastify";
import { useAuth } from "../contexts/AuthContext";
import Select from "../components/ui/Select";
import AccessNotice from "../components/ReportCard/controls/AccessNotice";
import ReportCardPreview from "../components/ReportCard/ReportCardPreview";
import AnnualReportCardPreview from "../components/ReportCard/AnnualReportCardPreview";
import { useCountUp } from "../components/ReportCard/cycles/useCountUp";
import { ReportCardApiService, isReportCardAccessCode, readReportCardError, savePdfBlob, NOT_RANKED_TEXT, type ReportCardAccessCode } from "../services/reportCardApi";
import { MyReportCardsApi, type MyCardEntry, type MyCardsOverview, type MyTermCard } from "../services/myReportCardsApi";
import { figuresOf, firstTerm, ordinal, subjectRows, termBadge, termsOf, yearsOf, type SubjectSort } from "../components/ReportCard/mine/model";

const CARD = "rounded-2xl border border-gray-200 bg-white dark:border-white/10 dark:bg-gray-900";
const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900";
const SOLID = `inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 ${FOCUS}`;
const GHOST = `inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-blue-200 px-4 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-50 dark:border-blue-500/30 dark:text-blue-300 dark:hover:bg-blue-500/10 ${FOCUS}`;
const MUTED = "text-gray-600 dark:text-gray-400";

const nameOf = (p: unknown): string | null => (p && typeof p === "object" && "name" in p && typeof (p as { name: unknown }).name === "string" ? (p as { name: string }).name : null);
const fmtDate = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
};

function Ring({ value, passMark }: { value: number | null; passMark: number }) {
  const shown = useCountUp(value == null ? 0 : Math.round(value));
  const r = 44;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value ?? 0));
  const low = value != null && value < passMark;
  // Drawn from empty on first paint, then follows the value.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="relative h-32 w-32 flex-none" role="img" aria-label={value == null ? "No average yet" : `Average ${Math.round(value)} percent`} data-testid="my-card-ring">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="8" className="stroke-gray-100 dark:stroke-white/10" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={drawn ? c * (1 - v / 100) : c}
          className={`${low ? "stroke-orange-500" : "stroke-blue-600"} transition-[stroke-dashoffset] duration-1000 ease-out motion-reduce:transition-none`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
        <span className="text-3xl font-bold tabular-nums text-gray-900 dark:text-white">{value == null ? "–" : `${shown}%`}</span>
        <span className={`text-[11px] font-medium uppercase tracking-wide ${MUTED}`}>average</span>
      </div>
    </div>
  );
}

function Figure({ icon, label, value, note, testId }: { icon: ReactNode; label: string; value: ReactNode; note?: ReactNode; testId: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-gray-50 px-4 py-3 dark:bg-white/[0.04]" data-testid={testId}>
      <p className={`flex items-center gap-1.5 text-xs font-medium ${MUTED}`}>
        {icon} {label}
      </p>
      <p className="mt-1 truncate text-xl font-bold tabular-nums text-gray-900 dark:text-white">{value}</p>
      {note ? <p className={`truncate text-[11px] ${MUTED}`}>{note}</p> : null}
    </div>
  );
}

const TERM_ICON = { open: CheckCircle2, waiting: Clock3, blocked: Lock } as const;

function TermPills({ terms, picked, onPick }: { terms: MyCardEntry[]; picked: string | null; onPick: (term: string) => void }) {
  return (
    <div role="tablist" aria-label="Term" className="flex flex-wrap gap-2" data-testid="my-card-terms">
      {terms.map((t) => {
        const on = t.term === picked;
        const Icon = TERM_ICON[t.state];
        return (
          <button
            key={t.term}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onPick(t.term)}
            data-testid={`my-card-term-${t.term}`}
            data-state={t.state}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors ${FOCUS} ${
              on
                ? "border-blue-600 bg-blue-600 text-white"
                : t.state === "open"
                  ? "border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-500/30 dark:text-blue-300 dark:hover:bg-blue-500/10"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-white/10 dark:text-gray-400 dark:hover:bg-white/5"
            }`}
          >
            <Icon className="h-4 w-4 flex-none" aria-hidden />
            {t.term}
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? "bg-white/20 text-white" : t.state === "open" ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300" : "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-400"}`}>
              {termBadge(t)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Loading your report cards" data-testid="my-cards-skeleton">
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-11 w-36 rounded-full bg-gray-200 dark:bg-white/10" />
        ))}
      </div>
      <CardSkeleton />
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Loading the report card" data-testid="my-card-skeleton">
      <div className={`${CARD} flex flex-wrap items-center gap-5 p-5`}>
        <div className="h-32 w-32 rounded-full bg-gray-200 dark:bg-white/10" />
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-2xl bg-gray-100 dark:bg-white/5" />
          ))}
        </div>
      </div>
      <div className={`${CARD} space-y-3 p-5`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-9 rounded-full bg-gray-100 dark:bg-white/5" />
        ))}
      </div>
    </div>
  );
}

const SORTS: Array<{ key: SubjectSort; label: string }> = [
  { key: "card", label: "Card order" },
  { key: "high", label: "Highest first" },
  { key: "low", label: "Lowest first" },
];

function Subjects({ card }: { card: MyTermCard }) {
  const [sort, setSort] = useState<SubjectSort>("card");
  const rows = useMemo(() => subjectRows(card, sort), [card, sort]);
  const grouped = sort === "card" && card.groups.length > 1;
  return (
    <section className={`${CARD} overflow-hidden`} aria-label="Subjects" data-testid="my-card-subjects">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
          <GraduationCap className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden /> Subjects
          <span className={`font-normal ${MUTED}`}>pass mark {card.pass_mark}%</span>
        </h2>
        <div role="group" aria-label="Order" className="flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 p-1 dark:border-white/10 dark:bg-white/[0.04]">
          <ArrowDownWideNarrow className={`ml-2 h-3.5 w-3.5 ${MUTED}`} aria-hidden />
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={sort === s.key}
              onClick={() => setSort(s.key)}
              data-testid={`my-card-sort-${s.key}`}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${FOCUS} ${sort === s.key ? "bg-blue-600 text-white" : "text-gray-600 hover:text-blue-700 dark:text-gray-300 dark:hover:text-blue-300"}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className={`px-5 pb-5 text-sm ${MUTED}`}>No subject has a mark on this card.</p>
      ) : (
        <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-white/5 dark:border-white/5">
          {rows.map((s, i) => {
            const low = s.passed === false || (s.passed == null && s.total != null && s.total < card.pass_mark);
            const first = grouped && (i === 0 || rows[i - 1].group !== s.group);
            return (
              <li key={s.subject_id} data-testid={`my-card-subject-${s.subject_id}`} style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }} className="rc-rise">
                {first ? <p className={`bg-gray-50 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide sm:px-5 dark:bg-white/[0.03] ${MUTED}`}>{s.group}</p> : null}
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-2.5 transition-colors hover:bg-gray-50 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:px-5 dark:hover:bg-white/[0.03]">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900 dark:text-white">{s.name}</p>
                    {s.teacher ? <p className={`truncate text-[11px] ${MUTED}`}>{s.teacher}</p> : null}
                  </div>
                  <div className="relative h-2 min-w-0 rounded-full bg-gray-100 max-sm:order-3 max-sm:col-span-2 dark:bg-white/10" aria-hidden>
                    {s.total != null ? (
                      <span className={`block h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${low ? "bg-orange-500" : "bg-blue-600"}`} style={{ width: `${Math.max(2, Math.min(100, s.total))}%` }} />
                    ) : null}
                    {/* The pass mark, as a tick on the bar. */}
                    <span className="absolute -top-1 h-4 w-0.5 rounded-full bg-gray-400 dark:bg-gray-500" style={{ left: `${Math.max(0, Math.min(100, card.pass_mark))}%` }} />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <span className={`w-12 text-right text-sm font-bold tabular-nums ${low ? "text-orange-700 dark:text-orange-300" : "text-gray-900 dark:text-white"}`}>{s.total == null ? "–" : `${Math.round(s.total)}%`}</span>
                    <span
                      title={s.remark ?? undefined}
                      className={`inline-flex h-6 min-w-8 items-center justify-center rounded-full px-2 text-[11px] font-bold ${
                        s.grade == null ? "bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-400" : low ? "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200" : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                      }`}
                    >
                      {s.grade ?? "–"}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function MyReportCardsPage() {
  const { user } = useAuth();
  const currentYear = nameOf(user?.currentAcademicYear);
  const currentTerm = nameOf(user?.currentAcademicTerm);
  const studentName = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();

  const [overview, setOverview] = useState<MyCardsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [year, setYear] = useState<string | null>(null);
  const [term, setTerm] = useState<string | null>(null);

  const [card, setCard] = useState<MyTermCard | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardFailed, setCardFailed] = useState(false);
  // The server closed the card after the list was read (a switch or a hold changed).
  const [closed, setClosed] = useState<ReportCardAccessCode | null>(null);
  const [cardAttempt, setCardAttempt] = useState(0);
  const [downloadBlocked, setDownloadBlocked] = useState<ReportCardAccessCode | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const [showAnnual, setShowAnnual] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    MyReportCardsApi.overview()
      .then((o) => {
        if (!live) return;
        setOverview(o);
      })
      .catch(() => {
        if (!live) return;
        setFailed(true);
        toast.error("We could not load your report cards. Please try again.");
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [attempt]);

  const years = useMemo(() => yearsOf(overview?.cards ?? [], currentYear), [overview, currentYear]);
  const activeYear = year && years.includes(year) ? year : currentYear && years.includes(currentYear) ? currentYear : (years[0] ?? null);
  const terms = useMemo(() => (activeYear ? termsOf(overview?.cards ?? [], activeYear, { term: currentTerm, year: currentYear }) : []), [overview, activeYear, currentTerm, currentYear]);
  const activeTerm = term && terms.some((t) => t.term === term) ? term : firstTerm(terms, activeYear === currentYear ? currentTerm : null);
  const entry = terms.find((t) => t.term === activeTerm) ?? null;
  const open = entry?.state === "open";

  useEffect(() => {
    const mine = ++seq.current;
    setCard(null);
    setClosed(null);
    setCardFailed(false);
    setDownloadBlocked(null);
    if (!open || !activeTerm || !activeYear) {
      setCardLoading(false);
      return;
    }
    setCardLoading(true);
    MyReportCardsApi.termCard({ term: activeTerm, academic_year: activeYear })
      .then((c) => {
        if (mine === seq.current) setCard(c);
      })
      .catch(async (e) => {
        const err = await readReportCardError(e);
        if (mine !== seq.current) return;
        if (isReportCardAccessCode(err.code)) setClosed(err.code);
        else {
          setCardFailed(true);
          toast.error("We could not load this report card. Please try again.");
        }
      })
      .finally(() => {
        if (mine === seq.current) setCardLoading(false);
      });
  }, [open, activeTerm, activeYear, cardAttempt]);

  const blockedDownload = downloadBlocked ?? (card && !card.access.can_download ? (card.access.download_code ?? "DOWNLOAD_OFF") : null);

  const download = useCallback(async () => {
    if (!card) return;
    setDownloading(true);
    try {
      const blob = await ReportCardApiService.generatePdf(card.report_card_id);
      await savePdfBlob(blob, `ReportCard-${studentName.replace(/\s+/g, "_") || "student"}-${card.term.replace(/\s+/g, "_")}.pdf`);
      toast.success("Report card downloaded.");
    } catch (e) {
      const err = await readReportCardError(e);
      toast.error(err.message ?? "Could not create the PDF. Please try again in a moment.");
      if (isReportCardAccessCode(err.code)) {
        if (err.code === "DOWNLOAD_OFF" || err.code === "DOWNLOAD_HELD" || err.code === "PRINT_HELD") setDownloadBlocked(err.code);
        else {
          // The card itself was closed meanwhile: show that, and nothing of the card.
          setCard(null);
          setClosed(err.code);
        }
      }
    } finally {
      setDownloading(false);
    }
  }, [card, studentName]);

  const figures = useMemo(() => (card ? figuresOf(card) : null), [card]);
  const refusal: ReportCardAccessCode | null = closed ?? (entry && entry.state !== "open" ? (entry.code ?? "NOT_PUBLISHED") : null);

  return (
    <div className="space-y-5" data-testid="my-report-cards">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid h-11 w-11 flex-none place-items-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
          <FileText className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold text-gray-900 dark:text-white sm:text-2xl">My report cards</h1>
          <p className={`text-sm ${MUTED}`}>{activeYear ? `School year ${activeYear}` : "Your term results"}</p>
        </div>
        {years.length > 1 ? (
          <Select variant="outline" className="w-full sm:w-48" value={activeYear ?? ""} onValueChange={(v) => (setYear(v), setTerm(null))} aria-label="School year">
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        ) : null}
        {activeYear && terms.some((t) => t.state === "open") ? (
          <button type="button" onClick={() => setShowAnnual(true)} className={GHOST} data-testid="my-card-annual">
            <Sparkles className="h-4 w-4" aria-hidden /> Year summary
          </button>
        ) : null}
      </header>

      {loading ? (
        <PageSkeleton />
      ) : failed || !overview ? (
        <div className={`${CARD} flex flex-col items-center gap-3 p-8 text-center`} role="alert" data-testid="my-cards-error">
          <AlertCircle className="h-8 w-8 text-red-500" aria-hidden />
          <p className={`text-sm ${MUTED}`}>We could not load your report cards.</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={GHOST}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Try again
          </button>
        </div>
      ) : terms.length === 0 ? (
        <div className={`${CARD} flex flex-col items-center gap-2 p-10 text-center`} data-testid="my-cards-empty">
          <Clock3 className="h-8 w-8 text-blue-500" aria-hidden />
          <p className="text-sm font-semibold text-gray-900 dark:text-white">No report card yet</p>
          <p className={`text-sm ${MUTED}`}>Your school will publish it when marks are final.</p>
        </div>
      ) : (
        <>
          <TermPills terms={terms} picked={activeTerm} onPick={setTerm} />

          {refusal ? (
            <div className={`${CARD} p-5 sm:p-8`} data-testid="my-card-closed">
              <AccessNotice code={refusal} audience="student" />
            </div>
          ) : cardLoading ? (
            <CardSkeleton />
          ) : cardFailed || !card || !figures ? (
            <div className={`${CARD} flex flex-col items-center gap-3 p-8 text-center`} role="alert" data-testid="my-card-error">
              <AlertCircle className="h-8 w-8 text-red-500" aria-hidden />
              <p className={`text-sm ${MUTED}`}>We could not load this report card.</p>
              <button type="button" onClick={() => setCardAttempt((n) => n + 1)} className={GHOST}>
                <RefreshCw className="h-4 w-4" aria-hidden /> Try again
              </button>
            </div>
          ) : (
            <div className="space-y-4" data-testid="my-card" key={`${card.academic_year}|${card.term}`}>
              <section className={`${CARD} rc-rise p-4 sm:p-5`} aria-label="Summary">
                <div className="flex flex-wrap items-center gap-5">
                  <Ring value={card.summary.average} passMark={card.pass_mark} />
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-lg font-bold text-gray-900 dark:text-white" data-testid="my-card-headline">
                      {card.term} <span className={`font-normal ${MUTED}`}>· {card.academic_year}</span>
                    </p>
                    <p className={`text-sm ${MUTED}`}>
                      {[card.student.class_name, card.summary.remark].filter(Boolean).join(" · ") || "Published report card"}
                    </p>
                    <p className={`mt-0.5 text-xs ${MUTED}`}>
                      {fmtDate(card.published_at) ? `Published ${fmtDate(card.published_at)}` : "Published"}
                      {card.version > 1 ? ` · version ${card.version}` : ""}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => setShowFull(true)} className={SOLID} data-testid="my-card-view">
                        <Eye className="h-4 w-4" aria-hidden /> View full card
                      </button>
                      {!blockedDownload ? (
                        <button type="button" onClick={download} disabled={downloading} className={GHOST} data-track="tm.report_card.download_pdf" data-testid="my-card-download">
                          {downloading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
                          {downloading ? "Creating…" : "Download PDF"}
                        </button>
                      ) : null}
                    </div>
                    {blockedDownload ? <AccessNotice variant="inline" code={blockedDownload} audience="student" className="mt-2" /> : null}
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Figure
                    testId="my-card-grade"
                    icon={<Award className="h-3.5 w-3.5" aria-hidden />}
                    label="Grade"
                    value={card.summary.grade ?? "–"}
                    note={card.summary.remark}
                  />
                  <Figure
                    testId="my-card-position"
                    icon={<TrendingUp className="h-3.5 w-3.5" aria-hidden />}
                    label="Position"
                    value={card.summary.position != null ? ordinal(card.summary.position) : "–"}
                    note={card.summary.position != null && card.summary.position_of ? `of ${card.summary.position_of} students` : !card.ranked ? NOT_RANKED_TEXT : "Not shown on this card"}
                  />
                  <Figure
                    testId="my-card-passed"
                    icon={<Target className="h-3.5 w-3.5" aria-hidden />}
                    label="Subjects passed"
                    value={`${card.summary.subjects_passed}/${card.summary.subjects_counted}`}
                    note={figures.best ? `Best: ${figures.best.name}` : null}
                  />
                  <Figure
                    testId="my-card-attendance"
                    icon={<CalendarCheck className="h-3.5 w-3.5" aria-hidden />}
                    label="Days present"
                    value={card.attendance.total ? `${card.attendance.present}/${card.attendance.total}` : "–"}
                    note={card.attendance.total ? `${card.attendance.absent} absent · ${card.attendance.late} late` : "No attendance on this card"}
                  />
                </div>
                {figures.toImprove ? (
                  <p className="mt-3 flex items-start gap-1.5 rounded-2xl bg-orange-50 px-3 py-2 text-xs text-orange-800 dark:bg-orange-500/10 dark:text-orange-200" data-testid="my-card-improve">
                    <Target className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
                    {figures.failed === 1 ? `${figures.toImprove.name} is below the pass mark.` : `${figures.failed} subjects are below the pass mark. Start with ${figures.toImprove.name}.`}
                  </p>
                ) : null}
              </section>

              <Subjects card={card} />

              {card.comments.class_teacher || card.comments.head_teacher || card.attributes.length > 0 || card.next_term_begins_on ? (
                <section className={`${CARD} space-y-4 p-4 sm:p-5`} aria-label="Comments" data-testid="my-card-comments">
                  {[
                    { who: "Class teacher", text: card.comments.class_teacher },
                    { who: "Head teacher", text: card.comments.head_teacher },
                  ]
                    .filter((c) => c.text?.trim())
                    .map((c) => (
                      <figure key={c.who} className="flex items-start gap-3">
                        <MessageSquareQuote className="mt-0.5 h-5 w-5 flex-none text-blue-600 dark:text-blue-400" aria-hidden />
                        <div className="min-w-0">
                          <blockquote className="text-sm text-gray-900 dark:text-gray-100">{c.text}</blockquote>
                          <figcaption className={`mt-0.5 text-xs ${MUTED}`}>{c.who}</figcaption>
                        </div>
                      </figure>
                    ))}
                  {card.attributes.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {card.attributes.map((a) => (
                        <span key={a.attribute_name} className="inline-flex items-center gap-1.5 rounded-full bg-gray-50 px-3 py-1 text-xs text-gray-700 dark:bg-white/[0.04] dark:text-gray-300">
                          {a.attribute_name} <strong className="font-semibold text-blue-700 dark:text-blue-300">{a.rating}</strong>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {fmtDate(card.next_term_begins_on) ? (
                    <p className={`flex items-center gap-1.5 text-xs ${MUTED}`}>
                      <CalendarCheck className="h-3.5 w-3.5" aria-hidden /> Next term begins on {fmtDate(card.next_term_begins_on)}
                    </p>
                  ) : null}
                </section>
              ) : null}
            </div>
          )}
        </>
      )}

      {showFull && card && overview ? (
        <ReportCardPreview studentId={overview.student_id} studentName={studentName} term={card.term} academicYear={card.academic_year} audience="student" onClose={() => setShowFull(false)} />
      ) : null}
      {showAnnual && overview && activeYear ? (
        <AnnualReportCardPreview
          isOpen={showAnnual}
          onClose={() => setShowAnnual(false)}
          studentId={overview.student_id}
          studentName={studentName}
          academicYear={activeYear}
          audience="student"
          downloadBlockedCode={blockedDownload}
        />
      ) : null}
    </div>
  );
}
