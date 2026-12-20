import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Download,
  Eye,
  PencilLine,
  FileClock,
  FileText,
  History,
  UserMinus,
  UserPlus,
  Lock,
  MessageSquareText,
  RefreshCw,
  Send,
  UserCheck,
} from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import EmptyState from "../components/ui/EmptyState";
import Modal from "../components/ui/Modal";
import { Drawer } from "../components/ui/Drawer";
import { Skeleton } from "../components/ui/Skeleton";
import Tooltip from "../components/ui/Tooltip";
import ReportCardPreview from "../components/ReportCard/ReportCardPreview";
import SubmitMarksDialog from "../components/ReportCard/SubmitMarksDialog";
import MarkCell from "../components/ReportCard/MarkCell";
import ClassPdfPreview from "../components/ReportCard/ClassPdfPreview";
import type { FlowAction, FlowStep } from "../components/ReportCard/ApprovalFlow";
import MarksPanel from "../components/ReportCard/workbench/MarksPanel";
import TeacherView from "../components/ReportCard/workbench/TeacherView";
import { CARD, MUTED, PILL_PRIMARY, PILL_QUIET, Ring, Segmented, StepCards, TEXT } from "../components/ReportCard/workbench/parts";
import { myShare, plural as pl, stepDone, subjectRows } from "../components/ReportCard/workbench/model";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import {
  CountedSummary,
  HoldIcons,
  HoldsSummary,
  LeaveOutButton,
  LeaveOutDialog,
  PublishDialog,
  DIALOG_FOOTER,
  ResultLine,
  ROUND_ACTIONS,
  RoundChips,
  holdsOf,
  isLeftOut,
  selectionSummary,
  useLeaveOut,
  type PublishAudience,
} from "../components/ReportCard/controls/WorkbenchControls";
import { HOLD_COPY } from "../services/reportCardControlsApi";
import { CycleDatesModal } from "./ReportCardsPage";
import { statusMeta, ReportCardApiService } from "../services/reportCardApi";
import {
  ACTION_FROM,
  ACTION_LABEL,
  REASON_ACTIONS,
  ReportCardWorkflowApi,
  apiMessage,
  type DiffData,
  type HistoryData,
  type TransitionResult,
  type WorkbenchData,
  type WorkbenchStudent,
  type WorkbenchSubject,
  type WorkflowAction,
} from "../services/reportCardWorkflowApi";
import { useAuth } from "../contexts/AuthContext";
import {
  CompletenessBar,
  CompletenessRing,
  DeadlineText,
  DataEntryTab,
  MissingChip,
  gateFailuresFromError,
  useCompleteness,
  useDataEntryFlag,
  DE_STRINGS,
  type EntryView,
  type FilterRequest,
  type GateFailure,
  type LearnerRow,
  type Totals,
} from "../features/reportCardDataEntry";
import { useDelayedFlag } from "../features/reportCardStudio/hooks/useDelayedFlag";
import { ClassTemplateChip, useClassTemplates } from "../features/reportCardStudio/cycle";

/**
 * One class's report cards for one term (docs/REPORTS_AND_REPORT_CARD_REVIEW.md §6.6).
 *
 * The page leads with one next step, then the five steps as cards; picking
 * a step shows its detail (who still owes marks by subject, teacher or
 * student; comments, ratings and attendance; what waits for review,
 * approval, publishing). A subject teacher gets their own lens: their marks,
 * where to start, and who is missing. The full students x subjects table
 * with its bulk actions (review, return, approve, publish, unpublish,
 * reopen) opens on demand. Every card can be previewed at any time; each
 * card is checked by the server on its own.
 */

/** Blockers the class teacher clears (the rest sit under Review; missing marks are the Marks step itself). */
const COMMENT_BLOCKERS = ["NO_COMMENT", "ATTRIBUTES_INCOMPLETE", "NO_ATTENDANCE"];

const STEP_ICON: Record<string, React.ReactNode> = {
  marks: <PencilLine className="h-5 w-5" />,
  comments: <MessageSquareText className="h-5 w-5" />,
  review: <Eye className="h-5 w-5" />,
  approve: <UserCheck className="h-5 w-5" />,
  publish: <Send className="h-5 w-5" />,
};
const STEP_GOAL: Record<string, string> = {
  marks: "Collect the missing marks",
  comments: "Finish comments and ratings",
  review: "Review the ready cards",
  approve: "Approve the reviewed cards",
  publish: "Publish the approved cards",
};

function StepAction({ action, testId }: { action: FlowAction; testId?: string }) {
  // A long subject name wraps inside the button instead of pushing it off a phone's screen.
  const cls = `${action.primary ? PILL_PRIMARY : PILL_QUIET} max-w-full !whitespace-normal py-2 text-center`;
  return action.to ? (
    <Link to={action.to} className={cls} data-testid={testId}>
      {action.label} <ArrowRight className="h-4 w-4" />
    </Link>
  ) : (
    <button type="button" onClick={action.onClick} disabled={action.busy} className={cls} data-testid={testId}>
      {/^Remind /.test(action.label) ? <BellRing className="h-4 w-4 flex-none" /> : null}
      {action.label}
    </button>
  );
}

type View = "all" | "draft" | "ready" | "blocked" | "reviewed" | "approved" | "published" | "changed" | "left_out";

/** Does this student belong to a filter of the table? */
const inView = (s: WorkbenchStudent, v: View): boolean => {
  switch (v) {
    case "all":
      return true;
    case "ready":
      return s.card.status === "draft" && s.blockers.length === 0 && !isLeftOut(s);
    case "blocked":
      return s.blockers.length > 0;
    case "changed":
      return s.changed_since_approval > 0;
    case "left_out":
      return isLeftOut(s);
    default:
      return s.card.status === v;
  }
};

const VIEWS: Array<[View, string]> = [
  ["all", "All"],
  ["ready", "Ready to review"],
  ["blocked", "Has blockers"],
  ["draft", "Draft"],
  ["reviewed", "Reviewed"],
  ["approved", "Approved"],
  ["published", "Published"],
  ["changed", "Changed since approval"],
  ["left_out", "Left out"],
];

const ACTION_ORDER: WorkflowAction[] = ["review", "approve", "publish", "return", "unpublish", "reopen"];

function StatusPill({ status, scheduled }: { status: string; scheduled?: string | null }) {
  const m = statusMeta(status);
  return (
    <span
      title={m.hint}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${m.bg} ${m.color} ${m.border}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {m.label}
      {scheduled && status === "approved" && <FileClock className="h-3 w-3" aria-label="Scheduled" />}
    </span>
  );
}

export default function ReportCardWorkbenchPage() {
  const { classGroupId: cgParam } = useParams();
  const classGroupId = Number(cgParam);
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const term = params.get("term") || user?.currentAcademicTerm?.name || "";
  const year = params.get("year") || user?.currentAcademicYear?.name || "";
  const view = (params.get("view") as View) || "all";

  const [data, setData] = useState<WorkbenchData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busyAction, setBusyAction] = useState<WorkflowAction | null>(null);
  const [reasonFor, setReasonFor] = useState<WorkflowAction | null>(null);
  const [reason, setReason] = useState("");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [leaveOutFor, setLeaveOutFor] = useState<WorkbenchStudent[] | null>(null);
  const [pdfCards, setPdfCards] = useState<number[] | null>(null);
  const [results, setResults] = useState<{ action: WorkflowAction; items: TransitionResult[] } | null>(null);
  const [signoff, setSignoff] = useState<WorkbenchSubject | null>(null);
  const [drawer, setDrawer] = useState<WorkbenchStudent | null>(null);
  const [preview, setPreview] = useState<WorkbenchStudent | null>(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  // Template-driven data entry (plan 11), only while the school's Studio is on.
  const studio = useDataEntryFlag();
  const classTemplates = useClassTemplates(classGroupId ? [classGroupId] : [], studio.enabled);
  const tab: "cards" | "data" = studio.enabled && params.get("tab") === "data" ? "data" : "cards";
  const entryView = (params.get("entry") as EntryView | null) ?? undefined;
  const [gate, setGate] = useState<GateFailure[] | null>(null);
  const [gateAction, setGateAction] = useState<"review" | "approve">("review");
  const [filterReq, setFilterReq] = useState<FilterRequest | null>(null);
  const [focusCard, setFocusCard] = useState<number | null>(null);
  const [entryTotals, setEntryTotals] = useState<{ totals: Totals; rows: Map<number, LearnerRow> } | null>(null);

  const load = useCallback(async () => {
    if (!classGroupId || !term || !year) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ReportCardWorkflowApi.workbench({ class_group_id: classGroupId, term, academic_year: year });
      setData(res.data);
      setPicked((p) => new Set([...p].filter((id) => res.data.students.some((s) => s.card.id === id))));
    } catch (e) {
      const msg = apiMessage(e, "Couldn't load this class's report cards.");
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [classGroupId, term, year]);

  useEffect(() => {
    void load();
  }, [load]);

  const students = useMemo(() => data?.students ?? [], [data]);
  const completeness = useCompleteness(data?.cycle.id, studio.enabled);
  const learnerDone = useMemo(() => {
    const m = new Map<number, { complete: number; required: number }>();
    for (const l of completeness.data?.learners ?? []) m.set(l.report_card_id, { complete: l.complete, required: l.required });
    for (const [id, r] of entryTotals?.rows ?? []) m.set(id, { complete: r.complete, required: r.required });
    return m;
  }, [completeness.data, entryTotals]);
  const completenessSkeleton = useDelayedFlag(completeness.loading && !completeness.data);
  const dataMissing = entryTotals?.totals.missing ?? completeness.data?.totals.missing ?? null;
  const setTab = (t: "cards" | "data", opts: { view?: EntryView; filter?: FilterRequest | null; card?: number | null } = {}) => {
    const next = new URLSearchParams(params);
    if (t === "data") next.set("tab", "data");
    else next.delete("tab");
    if (opts.view) next.set("entry", opts.view);
    setParams(next, { replace: true });
    if (opts.filter !== undefined) setFilterReq(opts.filter);
    if (opts.card !== undefined) setFocusCard(opts.card);
    if (t === "cards") void completeness.reload();
  };
  // Reminder links (?tab=data&missing=1) open the grid on missing items only; the param is used once.
  useEffect(() => {
    if (tab !== "data" || params.get("missing") !== "1") return;
    setFilterReq({ requirement: null, missingOnly: true, nonce: Date.now() });
    const next = new URLSearchParams(params);
    next.delete("missing");
    setParams(next, { replace: true });
  }, [tab, params, setParams]);
  const onEntryTotals = useCallback((totals: Totals, rows: LearnerRow[]) => setEntryTotals({ totals, rows: new Map(rows.map((r) => [r.report_card_id, r])) }), []);
  const shown = useMemo(() => students.filter((s) => inView(s, view)), [students, view]);
  const selected = students.filter((s) => picked.has(s.card.id));
  const selectedLeftOut = selected.filter(isLeftOut);
  const selectedIn = selected.filter((s) => !isLeftOut(s));
  const completeOnly = !!data?.release?.settings.complete_marks_only;
  const canPdf = data?.can.export_pdf !== false;
  const holds = useLeaveOut(load);

  const setView = (v: View) => {
    const next = new URLSearchParams(params);
    if (v === "all") next.delete("view");
    else next.set("view", v);
    setParams(next, { replace: true });
  };
  /** Filter the students table and bring it into view (a step's "Show students"). */
  const showStudents = (v: View) => {
    const next = new URLSearchParams(params);
    if (v === "all") next.delete("view");
    else next.set("view", v);
    next.set("table", "1");
    setParams(next, { replace: true });
    window.setTimeout(() => studentsRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }), 60);
  };
  const tableOpen = params.get("table") === "1" || view !== "all";
  const toggleTable = () => {
    const next = new URLSearchParams(params);
    if (tableOpen) {
      next.delete("table");
      next.delete("view");
    } else next.set("table", "1");
    setParams(next, { replace: true });
  };
  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allShownPicked = shown.length > 0 && shown.every((s) => picked.has(s.card.id));
  const toggleAll = () =>
    setPicked((p) => {
      const n = new Set(p);
      if (allShownPicked) shown.forEach((s) => n.delete(s.card.id));
      else shown.forEach((s) => n.add(s.card.id));
      return n;
    });

  const allowed = (a: WorkflowAction) => {
    if (!data) return false;
    if (a === "review" || a === "return") return data.can.review || data.can.approve;
    if (a === "approve" || a === "reopen") return data.can.approve;
    return data.can.publish;
  };
  // A left-out student is skipped by review, approve and publish (the server refuses them too).
  const applicable = (a: WorkflowAction) => selected.filter((s) => ACTION_FROM[a].includes(s.card.status) && !(ROUND_ACTIONS.includes(a) && isLeftOut(s)));

  const run = async (
    action: WorkflowAction,
    extra: { reason?: string; publish_at?: string | null; audience?: PublishAudience } = {},
    explicit?: WorkbenchStudent[],
  ) => {
    const cards = explicit ?? applicable(action);
    if (cards.length === 0) return;
    setBusyAction(action);
    try {
      const res = await ReportCardWorkflowApi.transition({ card_ids: cards.map((c) => c.card.id), action, ...extra });
      const failed = res.data.results.filter((r) => !r.ok);
      // Cards the V23 gate refused (required data missing) feed the data-entry banner.
      const refused = failed
        .filter((r) => r.code === "MISSING_REQUIRED_DATA")
        .map((r) => ({ report_card_id: r.report_card_id, student_id: r.student_id ?? 0, missing: ((r as { missing?: GateFailure["missing"] }).missing ?? []) }));
      if (refused.length) {
        setGate(refused);
        setGateAction(action === "approve" ? "approve" : "review");
      }
      if (res.data.ok > 0) toast.success(res.message);
      if (failed.length) {
        if (res.data.ok === 0) toast.error(res.message);
        setResults({ action, items: res.data.results });
      }
      setPicked(new Set());
      await load();
    } catch (e) {
      const body = (e as { response?: { data?: { code?: string; details?: unknown } } })?.response?.data;
      const refused = body?.code === "MISSING_REQUIRED_DATA" ? gateFailuresFromError(body.details) : null;
      if (refused?.length) {
        setGate(refused);
        setGateAction(action === "approve" ? "approve" : "review");
        toast.error(DE_STRINGS.gate.toast(refused.length));
      } else toast.error(apiMessage(e, `Couldn't ${ACTION_LABEL[action].toLowerCase()} the selected cards.`));
    } finally {
      setBusyAction(null);
    }
  };

  const onAction = (a: WorkflowAction) => {
    if (REASON_ACTIONS.includes(a)) {
      setReason("");
      setReasonFor(a);
    } else if (a === "publish") setScheduleOpen(true);
    else void run(a);
  };

  const importAttendance = async () => {
    if (!data) return;
    setImporting(true);
    try {
      const res = await ReportCardWorkflowApi.importAttendance({ class_group_id: classGroupId, term, academic_year: year });
      toast.success(res.message);
      await load();
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't import attendance."));
    } finally {
      setImporting(false);
    }
  };

  const [showAllSubjects, setShowAllSubjects] = useState(false);
  const subjectHasMarks = (sid: number) => students.some((st) => st.subjects[sid]?.total != null || (st.subjects[sid]?.missing ?? 0) > 0);
  const matrixSubjects = useMemo(
    () => (data?.subjects ?? []).filter((sub) => showAllSubjects || subjectHasMarks(sub.subject_id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, showAllSubjects, students],
  );
  const hiddenSubjects = (data?.subjects.length ?? 0) - matrixSubjects.length;
  const nameById = useMemo(() => new Map((data?.subjects ?? []).map((s) => [s.subject_id, s.name])), [data]);
  const total = students.length;

  // ── Approval flow: steps, their progress and one-click next actions ──────
  const navigate = useNavigate();
  const subjectsRef = useRef<HTMLElement>(null);
  const studentsRef = useRef<HTMLDivElement>(null);
  const [flashSubjects, setFlashSubjects] = useState(false);
  const [pickedStep, setPickedStep] = useState<number | null>(null);

  // Subjects as rows (state, missing marks, the assessments behind them) and the signed-in teacher's share.
  const subjectList = useMemo(() => (data ? subjectRows(data) : []), [data]);
  const share = useMemo(() => (data ? myShare(data, subjectList) : null), [data, subjectList]);
  const isManager = !!data && (data.can.review || data.can.approve || data.can.publish);
  const hasMine = !!share?.rows.length;
  const lens: "class" | "mine" = hasMine && (params.get("lens") === "mine" || (!isManager && params.get("lens") !== "class")) ? "mine" : "class";
  const setLens = (l: "class" | "mine") => {
    const next = new URLSearchParams(params);
    next.set("lens", l);
    setParams(next, { replace: true });
  };

  // Reminders to the teachers of open subjects (bell notice, once per teacher per day).
  const canRemind = !!data && (data.can.review || data.can.approve);
  const [reminded, setReminded] = useState<Set<number>>(new Set());
  const [reminding, setReminding] = useState(false);
  const remind = async (subjectIds: number[]) => {
    if (!subjectIds.length) return;
    setReminding(true);
    try {
      const res = await ReportCardWorkflowApi.remindMarks({ class_group_id: classGroupId, term, academic_year: year, subject_ids: subjectIds });
      if (res.data.teachers > 0) {
        toast.success(res.message);
        setReminded((p) => new Set([...p, ...subjectIds]));
      } else toast.info(res.message);
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't send the reminder."));
    } finally {
      setReminding(false);
    }
  };
  const [confirmFlow, setConfirmFlow] = useState<{ action: "review" | "approve"; cards: WorkbenchStudent[] } | null>(null);
  const commentsUrl = `/report-cards/${classGroupId}/comments?term=${encodeURIComponent(term)}&year=${encodeURIComponent(year)}`;
  /** The entry page, already filtered to what is missing or opened on one student. */
  const commentsLink = (show?: "nocomment" | "norating" | "noattendance", studentId?: number) =>
    `${commentsUrl}${show ? `&show=${show}` : ""}${studentId ? `&student=${studentId}` : ""}`;
  const goToSubjects = () => {
    setPickedStep(0);
    subjectsRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    setFlashSubjects(true);
    window.setTimeout(() => setFlashSubjects(false), 1600);
  };
  // Arriving from the report cards list with ?focus=subjects ("Collect marks"):
  // land on the subjects sign-off once the data is in, then drop the param.
  const focusSubjects = params.get("focus") === "subjects";
  useEffect(() => {
    if (!data || !focusSubjects) return;
    // Not cleared on cleanup: dropping the param re-runs this effect.
    window.setTimeout(goToSubjects, 150);
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete("focus");
        return n;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, focusSubjects]);
  const flowSteps = useMemo<FlowStep[]>(() => {
    if (!data) return [];
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const mapped = data.subjects.filter((s) => s.mapped_cards > 0);
    const open = mapped.filter((s) => s.signoff.status !== "submitted");
    const mine = open.filter((s) => s.i_teach);
    const missing = open.reduce((a, s) => a + s.missing_marks, 0);
    // Whom a reviewer can nudge: the teachers of every subject not submitted (unmapped ones too) that isn't their own.
    const toRemind = data.subjects.filter((s) => s.signoff.status !== "submitted" && !s.i_teach && s.teachers.length);
    const remindNames = new Set(toRemind.flatMap((s) => s.teachers));
    const remindIds = toRemind.map((s) => s.subject_id);
    const allReminded = remindIds.length > 0 && remindIds.every((id) => reminded.has(id));
    const attrs = data.scheme.attributes.length;
    const commented = students.filter((s) => s.has_comment && s.attributes_rated >= attrs).length;
    // The step counts what its name says (comments); ratings keep it open until they are in too.
    const written = students.filter((s) => s.has_comment).length;
    const rated = students.filter((s) => s.attributes_rated >= attrs).length;
    const readyCards = students.filter((s) => s.card.status === "draft" && s.blockers.length === 0 && !isLeftOut(s));
    const reviewedCards = students.filter((s) => s.card.status === "reviewed" && !isLeftOut(s));
    const approvedCards = students.filter((s) => s.card.status === "approved" && !s.card.publish_at && !isLeftOut(s));
    const blocked = students.filter((s) => s.card.status === "draft" && s.blockers.length > 0 && !isLeftOut(s)).length;
    const c = data.counts;
    return [
      {
        key: "marks",
        title: "Marks",
        done: mapped.length - open.length,
        total: mapped.length,
        detail: !mapped.length
          ? "No subject has assessments mapped yet."
          : open.length
            ? `${plural(open.length, "subject")} still open${missing ? ` · ${plural(missing, "mark")} missing` : ""}.`
            : "Every subject teacher has submitted.",
        action: mine.length
          ? { label: `Submit ${mine[0].name}${mine.length > 1 ? ` (+${mine.length - 1})` : ""}`, onClick: () => setSignoff(mine[0]), primary: true }
          : canRemind && remindIds.length
            ? {
                label: allReminded ? `${pl(remindNames.size, "teacher")} reminded` : `Remind ${pl(remindNames.size, "teacher")}`,
                onClick: () => void remind(remindIds),
                busy: reminding || allReminded,
                primary: true,
              }
            : null,
      },
      {
        key: "comments",
        title: "Comments",
        done: written,
        total,
        open: commented < total,
        note: total > 0 && written >= total && rated < total ? "Ratings left" : undefined,
        pct: total ? ((written + rated) / (2 * total)) * 100 : 0,
        detail:
          written < total
            ? `${plural(total - written, "card")} still ${total - written === 1 ? "needs" : "need"} a comment.`
            : rated < total
              ? `Every comment is written. ${plural(total - rated, "card")} still ${total - rated === 1 ? "needs" : "need"} behaviour ratings.`
              : "Every card has its comment and ratings.",
        action:
          data.can.comment && commented < total
            ? written < total
              ? { label: "Write comments", to: commentsLink("nocomment"), primary: true }
              : { label: "Rate behaviour", to: commentsLink("norating"), primary: true }
            : null,
      },
      {
        key: "review",
        title: "Review",
        done: total - c.draft,
        total,
        detail: readyCards.length
          ? `${plural(readyCards.length, "card")} ready to review${blocked ? `, ${blocked} still blocked` : ""}.`
          : blocked
            ? `${plural(blocked, "card")} blocked: finish the steps before.`
            : c.draft
              ? "Waiting for cards to be ready."
              : "All cards reviewed.",
        action:
          readyCards.length && (data.can.review || data.can.approve)
            ? { label: `Review ${readyCards.length} ready`, onClick: () => setConfirmFlow({ action: "review", cards: readyCards }), busy: busyAction === "review", primary: true }
            : blocked
              ? { label: "Show blocked cards", onClick: () => showStudents("blocked") }
              : null,
      },
      {
        key: "approve",
        title: "Approve",
        done: c.approved + c.published,
        total,
        detail: reviewedCards.length
          ? `${plural(reviewedCards.length, "card")} waiting for approval${data.can.approve ? "" : " by the head of school"}.`
          : c.approved + c.published === total
            ? "All cards approved and locked."
            : "Approved cards are locked until returned to draft.",
        action:
          reviewedCards.length && data.can.approve
            ? { label: `Approve ${reviewedCards.length}`, onClick: () => setConfirmFlow({ action: "approve", cards: reviewedCards }), busy: busyAction === "approve", primary: true }
            : null,
      },
      {
        key: "publish",
        title: "Publish",
        done: c.published,
        total,
        detail: approvedCards.length
          ? `${plural(approvedCards.length, "card")} approved, not yet visible to students.`
          : c.scheduled
            ? `${plural(c.scheduled, "card")} scheduled to publish.`
            : c.published === total
              ? "Students and parents can see every card."
              : "Students see a card only once it's published.",
        action:
          approvedCards.length && data.can.publish
            ? {
                label: `Publish ${approvedCards.length}`,
                onClick: () => {
                  setPicked(new Set(approvedCards.map((s) => s.card.id)));
                  setScheduleOpen(true);
                },
                busy: busyAction === "publish",
                primary: true,
              }
            : null,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, students, busyAction, total, commentsUrl, reminded, reminding, canRemind]);

  const currentStep = flowSteps.findIndex((s) => !stepDone(s));
  const homeStep = currentStep === -1 ? Math.max(0, flowSteps.length - 1) : currentStep;
  // Follow the flow: when the class moves on to another step, show that one.
  useEffect(() => setPickedStep(null), [homeStep]);
  const selStep = flowSteps[Math.min(pickedStep ?? homeStep, Math.max(0, flowSteps.length - 1))];
  const nextStep = currentStep === -1 ? null : flowSteps[currentStep];

  // Stepping through the class in the card preview.
  const previewAt = preview ? students.findIndex((s) => s.card.id === preview.card.id) : -1;
  const stepPreview = (d: number) => {
    if (!students.length || previewAt < 0) return;
    setPreview(students[(previewAt + d + students.length) % students.length]);
  };

  /** Where each kind of blocker gets fixed. */
  const fixBlocker = (code: string): { label: string; go: () => void } => {
    switch (code) {
      case "SUBJECT_NOT_SUBMITTED":
      case "MISSING_MARKS":
      case "SUBJECT_EMPTY":
        return { label: "Go to subjects", go: goToSubjects };
      case "NO_COMMENT":
        return { label: "Write comments", go: () => navigate(commentsLink("nocomment")) };
      case "ATTRIBUTES_INCOMPLETE":
        return { label: "Rate behaviour", go: () => navigate(commentsLink("norating")) };
      case "NO_ATTENDANCE":
        return { label: "Import attendance", go: () => void importAttendance() };
      default:
        return { label: "Show students", go: () => showStudents("blocked") };
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 pb-28 sm:p-6 sm:pb-28">
      <PageHeader
        back={{ to: "/report-cards", label: "Back to report cards" }}
        breadcrumb={[{ label: "Report cards", to: `/report-cards` }, { label: data?.class_group.name ?? "Class" }]}
        title={data?.class_group.name ?? (loading ? "Loading…" : "Class")}
        icon={<ClipboardCheck className="h-6 w-6 text-blue-600" />}
        description={
          data
            ? `${[data.class_group.grade_name, data.class_group.program_name].filter(Boolean).join(" · ")} — ${term} ${year}`
            : `${term} ${year}`
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => void load()} loading={loading} aria-label="Refresh">
              <RefreshCw className="h-4 w-4" />
            </Button>
            {data?.can.comment ? (
              <Button variant="secondary" size="sm" onClick={() => navigate(commentsUrl)} data-testid="open-comments" title="Comments, behaviour ratings and attendance for this class">
                <MessageSquareText className="h-4 w-4" /> Comments
              </Button>
            ) : null}
            <Button size="sm" onClick={() => setPreview(students[0] ?? null)} disabled={!students.length} data-testid="preview-cards" title="See each student's card as it stands today">
              <Eye className="h-4 w-4" /> Preview report cards
              {students.length ? <span className="rounded-full bg-white/20 px-2 text-[11px] font-bold tabular-nums">{students.length}</span> : null}
            </Button>
            {canPdf && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPdfCards(null);
                  setPdfOpen(true);
                }}
                disabled={!data || !data.students.length}
              >
                <FileText className="h-4 w-4" /> Preview PDF
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={importAttendance} loading={importing} disabled={!data}>
              <Download className="h-4 w-4" /> Import attendance
            </Button>
            {data?.can.edit_settings && (
              <Button variant="secondary" size="sm" onClick={() => setDatesOpen(true)} disabled={!data}>
                <CalendarDays className="h-4 w-4" /> Dates
              </Button>
            )}
          </>
        }
      />

      {studio.enabled && data ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-full border border-gray-200 p-0.5 dark:border-panel-line" role="tablist" aria-label="Workbench view">
            {(["cards", "data"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                data-testid={`workbench-tab-${t}`}
                onClick={() => setTab(t)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  tab === t ? "bg-blue-600 text-white" : "text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5"
                }`}
              >
                {t === "cards" ? DE_STRINGS.tab.cards : DE_STRINGS.tab.data}
                {t === "data" && dataMissing != null ? (
                  <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${tab === t ? "bg-white/20" : dataMissing ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"}`}>
                    {dataMissing ? dataMissing : "✓"}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          <ClassTemplateChip value={classTemplates.map.get(classGroupId)} loading={classTemplates.loading} />
          {completeness.data ? (
            <span className="inline-flex flex-wrap items-center gap-3">
              <CompletenessBar
                pct={entryTotals?.totals.pct ?? completeness.data.totals.pct}
                missing={dataMissing ?? 0}
                severity={completeness.data.cycle.severity}
                className="w-48"
              />
              <DeadlineText deadline={completeness.data.cycle.deadline} hoursLeft={completeness.data.cycle.hours_left} severity={completeness.data.cycle.severity} />
            </span>
          ) : completeness.loading ? (
            <span className="inline-block h-5 w-56" aria-hidden="true">{completenessSkeleton ? <Skeleton className="h-5 w-56 rounded-full" /> : null}</span>
          ) : completeness.failed ? (
            <button type="button" onClick={() => void completeness.reload()} className="rounded-full px-2 py-0.5 text-xs text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5">
              {DE_STRINGS.completeness.retry}
            </button>
          ) : null}
        </div>
      ) : null}

      {studio.enabled && data && gate?.length && tab === "cards" ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-3xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <AlertTriangle className="h-4 w-4 flex-none text-amber-600" />
          <span className="min-w-0 flex-1 font-medium">{DE_STRINGS.gate.toast(gate.length)}</span>
          <button
            type="button"
            onClick={() => setTab("data", { view: "grid", filter: { requirement: null, missingOnly: true, nonce: Date.now() } })}
            className="rounded-full bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
          >
            {DE_STRINGS.gate.show} →
          </button>
          <button type="button" onClick={() => setGate(null)} className="rounded-full px-2 py-1 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-500/10">
            {DE_STRINGS.banner.dismiss}
          </button>
        </div>
      ) : null}

      {studio.enabled && data && tab === "data" ? (
        <DataEntryTab
          cycleId={data.cycle.id}
          classGroupId={classGroupId}
          className={data.class_group.name}
          view={entryView}
          onViewChange={(v) => setTab("data", { view: v })}
          focusCardId={focusCard}
          filterRequest={filterReq}
          serverFailures={gate}
          onDismissServerFailures={() => setGate(null)}
          onTotalsChange={onEntryTotals}
          gateAction={gateAction}
        />
      ) : error && !data ? (
        <EmptyState
          title="Couldn't load this class"
          description={error}
          action={
            <Button size="sm" onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      ) : !data ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-20 w-full rounded-3xl" />
          <Skeleton className="h-16 w-full rounded-3xl" />
          <Skeleton className="h-80 w-full rounded-3xl" />
        </div>
      ) : (
        <>
          {hasMine ? (
            <Segmented<"class" | "mine">
              label="What to show"
              testId="lens"
              value={lens}
              onChange={setLens}
              options={[
                ["class", "Whole class"],
                ["mine", "My subjects"],
              ]}
            />
          ) : null}

          {lens === "mine" && share ? (
            <TeacherView data={data} share={share} onOpenSubject={setSignoff} onPreview={setPreview} />
          ) : (
            <>
              {/* The one next step */}
              <section
                data-testid="next-step"
                aria-label="Next step"
                className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-3xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-500/30 dark:bg-blue-500/10 sm:p-6"
              >
                {(() => {
                  const st = nextStep ?? flowSteps[flowSteps.length - 1];
                  const pct = st?.total ? Math.round((st.done / st.total) * 100) : 0;
                  return (
                    <Ring pct={nextStep ? pct : 100} size={104} stroke={8} tone={nextStep ? "blue" : "green"} label={st ? `${st.title}: ${st.done} of ${st.total}` : undefined}>
                      <span className="block text-center leading-tight">
                        <span className={`block text-2xl font-bold tabular-nums ${TEXT}`}>
                          {st?.done ?? 0}
                          <span className={`text-sm font-semibold ${MUTED}`}>/{st?.total ?? 0}</span>
                        </span>
                        <span className={`block text-[11px] ${MUTED}`}>{st?.title.toLowerCase()}</span>
                      </span>
                    </Ring>
                  );
                })()}
                <div className="min-w-0 flex-[3_1_260px] space-y-1">
                  <p className="text-xs font-bold text-blue-700 dark:text-blue-300">{nextStep ? "Next step" : "All done"}</p>
                  <p className={`text-2xl font-bold tracking-tight ${TEXT}`}>{nextStep ? STEP_GOAL[nextStep.key] : "Every card is published"}</p>
                  <p className={`text-sm ${MUTED}`}>{(nextStep ?? flowSteps[flowSteps.length - 1])?.detail}</p>
                  <p className={`flex flex-wrap gap-x-4 gap-y-0.5 pt-1 text-xs ${MUTED}`}>
                    {data.cycle.marks_due_at && <span>Marks due {new Date(data.cycle.marks_due_at).toLocaleDateString()}</span>}
                    {data.cycle.review_due_at && <span>Review due {new Date(data.cycle.review_due_at).toLocaleDateString()}</span>}
                    {data.cycle.next_term_begins_on && <span>Next term {new Date(data.cycle.next_term_begins_on).toLocaleDateString()}</span>}
                    {!data.roster_complete && <span className="text-amber-700 dark:text-amber-300">Roster may be incomplete (MIS)</span>}
                  </p>
                </div>
                {nextStep?.action ? (
                  <span className="flex min-w-0 max-w-full flex-[0_1_auto] items-center">
                    <StepAction action={nextStep.action} testId="next-step-action" />
                  </span>
                ) : null}
              </section>

              {/* Steps, and the picked step's detail */}
              <section ref={subjectsRef} data-testid="approval-flow" aria-label="Report card approval flow" className="scroll-mt-4 space-y-3">
                <StepCards steps={flowSteps} icons={STEP_ICON} picked={flowSteps.indexOf(selStep)} current={currentStep} onPick={setPickedStep} />
                {selStep ? (
                  <div
                    id={`flow-panel-${selStep.key}`}
                    role="tabpanel"
                    data-testid={`flow-panel-${selStep.key}`}
                    className={`${CARD} space-y-4 p-4 transition-colors duration-500 sm:p-6 ${flashSubjects && selStep.key === "marks" ? "border-blue-500 ring-2 ring-blue-500/30" : ""}`}
                  >
                    {selStep.key === "marks" ? (
                      <div data-testid="subjects-section">
                        <MarksPanel
                          data={data}
                          rows={subjectList}
                          canOpen={(sub) => sub.i_teach || data.can.review || data.can.approve}
                          onOpenSubject={setSignoff}
                          canRemind={canRemind}
                          reminded={reminded}
                          reminding={reminding}
                          onRemind={(ids) => void remind(ids)}
                          onPreview={setPreview}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className={`text-base font-semibold ${TEXT}`}>{STEP_GOAL[selStep.key]}</h2>
                          <p className={`text-sm ${MUTED}`}>{selStep.detail}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {selStep.action ? <StepAction action={selStep.action} /> : null}
                          {selStep.key === "review" || (selStep.key === "approve" && data.counts.reviewed > 0) || (selStep.key === "publish" && data.counts.approved + data.counts.published > 0) ? (
                            <button
                              type="button"
                              className={PILL_QUIET}
                              onClick={() =>
                                showStudents(
                                  selStep.key === "review"
                                    ? data.counts.ready
                                      ? "ready"
                                      : "draft"
                                    : selStep.key === "approve"
                                      ? "reviewed"
                                      : data.counts.approved
                                        ? "approved"
                                        : "published",
                                )
                              }
                            >
                              Show these students
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )}

                    {selStep.key === "comments" ? (
                      <div className="grid gap-3 sm:grid-cols-3" data-testid="class-teacher-rings">
                        {(
                          [
                            ["Comments", students.filter((x) => x.has_comment).length, "written", "nocomment", "Write"],
                            ...(data.scheme.attributes.length
                              ? ([["Behaviour ratings", students.filter((x) => x.attributes_rated >= data.scheme.attributes.length).length, "rated", "norating", "Rate"]] as Array<
                                  [string, number, string, "nocomment" | "norating" | "noattendance", string]
                                >)
                              : []),
                            ["Attendance", students.filter((x) => x.attendance_days > 0).length, "recorded", "noattendance", "Record"],
                          ] as Array<[string, number, string, "nocomment" | "norating" | "noattendance", string]>
                        ).map(([label, n, word, show, verb]) => {
                          const full = n >= total && total > 0;
                          const body = (
                            <>
                              <Ring pct={total ? (n / total) * 100 : 0} size={56} stroke={5} tone={full ? "green" : "blue"}>
                                <span className={`text-xs font-bold tabular-nums ${TEXT}`}>{total ? Math.round((n / total) * 100) : 0}%</span>
                              </Ring>
                              <span className="min-w-0 flex-1">
                                <span className={`block truncate text-sm font-semibold ${TEXT}`}>{label}</span>
                                <span className={`block text-xs tabular-nums ${MUTED}`}>
                                  {n} of {total} {word}
                                </span>
                              </span>
                            </>
                          );
                          return (
                            <div key={label} className="flex items-center gap-2 rounded-2xl border border-gray-200 p-1.5 transition-colors hover:border-blue-500 dark:border-panel-line" data-testid={`ring-${show}`}>
                              {data.can.comment ? (
                                <button
                                  type="button"
                                  onClick={() => navigate(commentsLink(full ? undefined : show))}
                                  aria-label={full ? `${label}: open` : `${verb} ${label.toLowerCase()} for ${total - n} ${total - n === 1 ? "student" : "students"}`}
                                  className="group flex min-w-0 flex-1 items-center gap-3 rounded-full p-1.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                >
                                  {body}
                                  <span
                                    className={`flex flex-none items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold ${
                                      full ? MUTED : "bg-blue-600 text-white"
                                    }`}
                                  >
                                    {full ? "Edit" : `${verb} ${total - n}`}
                                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                                  </span>
                                </button>
                              ) : (
                                <div className="flex min-w-0 flex-1 items-center gap-3 p-1.5">{body}</div>
                              )}
                              {label === "Attendance" && !full ? (
                                <button type="button" onClick={() => void importAttendance()} disabled={importing} className={`${PILL_QUIET} mr-1 min-h-[36px] px-3 text-[13px]`}>
                                  Import
                                </button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}

                    {selStep.key === "publish" ? (
                      <div className={`flex flex-wrap items-center gap-2 text-xs ${MUTED}`} data-testid="publish-audience-summary">
                        <span>Once published, open to:</span>
                        {(
                          [
                            ["Students", data.release?.settings.audience_student],
                            ["Parents", data.release?.settings.audience_parent],
                            ["Teachers", data.release?.settings.audience_teacher],
                          ] as Array<[string, boolean | undefined]>
                        ).map(([who, on]) => (
                          <span
                            key={who}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${
                              on === false ? "border-gray-200 dark:border-panel-line" : "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
                            }`}
                          >
                            {on === false ? <Lock className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                            {who}
                          </span>
                        ))}
                        {data.counts.scheduled ? <span>{data.counts.scheduled} scheduled</span> : null}
                      </div>
                    ) : null}

                    {/* What holds this step back, each with where to fix it */}
                    {(() => {
                      const key = selStep.key;
                      const list = data.blockers.filter((bl) =>
                        key === "marks" ? false : key === "comments" ? COMMENT_BLOCKERS.includes(bl.code) : key === "review" ? !COMMENT_BLOCKERS.includes(bl.code) : false,
                      );
                      const showData = studio.enabled && !!dataMissing && key === "review";
                      if (!list.length && !showData) {
                        return key === "review" && data.blockers.length === 0 ? (
                          <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-4 w-4" /> Nothing is blocking this class.
                          </p>
                        ) : null;
                      }
                      return (
                        <ul className="space-y-1" data-testid="step-blockers">
                          {showData ? (
                            <li>
                              <button
                                type="button"
                                onClick={() => setTab("data", { view: "grid", filter: { requirement: null, missingOnly: true, nonce: Date.now() } })}
                                data-testid="blocker-DATA_TO_COMPLETE"
                                className="group flex w-full items-center gap-2 rounded-2xl px-2 py-1.5 text-left text-sm hover:bg-gray-50 dark:hover:bg-panel-raised"
                              >
                                <AlertTriangle className="h-4 w-4 flex-shrink-0 text-amber-600" />
                                <span className={`min-w-0 ${TEXT}`}>{DE_STRINGS.tab.data}</span>
                                <MissingChip missing={dataMissing ?? 0} severity={completeness.data?.cycle.severity} />
                                <span className="ml-auto flex-shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">{DE_STRINGS.banner.filter} →</span>
                              </button>
                            </li>
                          ) : null}
                          {list.map((bl) => {
                            const fix = fixBlocker(bl.code);
                            return (
                              <li key={bl.code}>
                                <button
                                  type="button"
                                  onClick={fix.go}
                                  data-testid={`blocker-${bl.code}`}
                                  className="group flex w-full items-start gap-2 rounded-2xl px-2 py-1.5 text-left text-sm hover:bg-gray-50 dark:hover:bg-panel-raised"
                                >
                                  <AlertTriangle className={`mt-0.5 h-4 w-4 flex-shrink-0 ${["SUBJECT_EMPTY", "NO_ATTENDANCE", "MISSING_MARKS"].includes(bl.code) ? "text-gray-400" : "text-amber-600"}`} />
                                  <span className={`min-w-0 ${TEXT}`}>
                                    <span className="font-semibold">{pl(bl.students, "student")}</span> — {bl.example}
                                  </span>
                                  <span className="ml-auto flex-shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-blue-700 opacity-70 transition-opacity group-hover:bg-blue-50 group-hover:opacity-100 dark:text-blue-300 dark:group-hover:bg-blue-500/10">
                                    {fix.label} →
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      );
                    })()}
                  </div>
                ) : null}
              </section>
            </>
          )}

          {/* Every student: status, marks and bulk actions, opened on demand */}
          <div ref={studentsRef} className="scroll-mt-4 space-y-3" data-testid="students-section">
            <div className={`${CARD} flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3`}>
              <button
                type="button"
                aria-expanded={tableOpen}
                onClick={toggleTable}
                data-testid="students-toggle"
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-full pr-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${TEXT}`}
              >
                <ChevronDown className={`h-4 w-4 transition-transform ${tableOpen ? "rotate-180" : ""}`} />
                All students
                <span className={`rounded-full bg-gray-100 px-2 text-xs font-bold tabular-nums dark:bg-white/10 ${MUTED}`}>{total}</span>
              </button>
              {(["draft", "reviewed", "approved", "published"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => showStudents(k)}
                  title={`Show the ${statusMeta(k).label.toLowerCase()} cards`}
                  className={`inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-2.5 py-1 text-xs hover:bg-gray-50 dark:border-panel-line dark:hover:bg-panel-raised ${MUTED}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusMeta(k).dot}`} /> {statusMeta(k).label}
                  <b className={`tabular-nums ${TEXT}`}>{data.counts[k]}</b>
                </button>
              ))}
              <CountedSummary data={data} />
              {!tableOpen ? <span className={`ml-auto hidden text-xs sm:inline ${MUTED}`}>Marks, status and bulk actions</span> : null}
            </div>
            <HoldsSummary data={data} classGroupId={classGroupId} />
          </div>

          {tableOpen ? (
            <>
          {/* Views */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter students">
            {VIEWS.map(([v, label]) => {
              const n = students.filter((s) => inView(s, v)).length;
              if (v === "changed" && n === 0) return null;
              // Shown to the people who can leave students out, and to anyone once a student is left out.
              if (v === "left_out" && n === 0 && !data.can.leave_out && view !== v) return null;
              return (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  data-testid={`view-${v}`}
                  onClick={() => setView(v)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    view === v
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-gray-200 text-text-secondary-light hover:bg-gray-50 dark:border-panel-line dark:text-text-secondary-dark dark:hover:bg-panel-raised"
                  }`}
                >
                  {label} <span className="opacity-70">{n}</span>
                </button>
              );
            })}
          </div>

          {/* How to read the marks */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-gray-200 bg-white px-4 py-3 text-xs text-text-secondary-light dark:border-panel-line dark:bg-panel-dark dark:text-text-secondary-dark">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2" data-testid="marks-legend">
              <span>
                <strong className="text-text-primary-light dark:text-text-primary-dark">73%</strong> mark out of 100, over the work assessed so far
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[3px] w-9 overflow-hidden rounded-full bg-gray-200 dark:bg-white/10">
                  <span className="block h-full w-1/2 rounded-full bg-blue-500/80" />
                </span>
                share of the term assessed (
                {data.scheme.builder === "tvet"
                  ? "TVET: FA and CA, each out of the module weight; IA adds on Term 3"
                  : `CW ${data.scheme.category_weights?.CW ?? 15} · HW ${data.scheme.category_weights?.HW ?? 10} · MD ${data.scheme.category_weights?.MD ?? 25} · EOT ${data.scheme.category_weights?.EOT ?? 50}`}
                )
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  1
                </span>
                marks not recorded yet
              </span>
              <span>
                <strong className="text-red-700 dark:text-red-400">48%</strong> not yet competent
                {data.scheme.competence_thresholds
                  ? ` (specific < ${data.scheme.competence_thresholds.specific}%, general/complementary < ${data.scheme.competence_thresholds.general}%)`
                  : ""}
              </span>
              <span>Click a mark for its breakdown.</span>
            </div>
            {hiddenSubjects > 0 || showAllSubjects ? (
              <label className="inline-flex cursor-pointer items-center gap-2 text-text-primary-light dark:text-text-primary-dark">
                <input
                  type="checkbox"
                  checked={showAllSubjects}
                  onChange={(e) => setShowAllSubjects(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600"
                />
                Show modules with no marks{hiddenSubjects > 0 ? ` (${hiddenSubjects})` : ""}
              </label>
            ) : null}
          </div>

          {/* Matrix */}
          {shown.length === 0 ? (
            <EmptyState title="No students in this view" description="Pick another filter above." />
          ) : (
            <div className="overflow-x-auto rounded-3xl border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark">
              <table className="min-w-full text-sm" data-testid="workbench-matrix">
                <thead className="bg-gray-50 text-xs text-text-secondary-light dark:bg-panel-raised dark:text-text-secondary-dark">
                  <tr>
                    <th className="sticky left-0 z-10 bg-gray-50 px-3 py-2 text-left dark:bg-panel-raised">
                      <input
                        type="checkbox"
                        checked={allShownPicked}
                        onChange={toggleAll}
                        aria-label="Select all shown"
                        className="mr-2 h-4 w-4 rounded border-gray-300 text-blue-600 align-middle"
                      />
                      Student
                    </th>
                    <th className="px-2 py-2 text-left">Status</th>
                    {matrixSubjects.map((s) => (
                      <th
                        key={s.subject_id}
                        className="max-w-[104px] px-2 py-2 text-center align-bottom font-medium"
                        title={`${s.name}${s.code ? ` (${s.code})` : ""} — mark in % (out of 100)${s.threshold != null ? `, competent from ${s.threshold}%` : ""}`}
                      >
                        {s.code && <span className="block text-[10px] font-semibold text-blue-700 dark:text-blue-300">{s.code}</span>}
                        <span className="line-clamp-2 leading-tight">{s.name}</span>
                        <span className="mt-0.5 block text-[10px] font-normal opacity-70">%{s.threshold != null ? ` · ≥${s.threshold}` : ""}</span>
                      </th>
                    ))}
                    <th className="px-2 py-2 text-center align-bottom" title="Average of the module marks, in %">
                      Avg
                      <span className="mt-0.5 block text-[10px] font-normal opacity-70">%</span>
                    </th>
                    <th className="px-2 py-2 text-center" title="Class teacher's comment">
                      <MessageSquareText className="mx-auto h-4 w-4" />
                    </th>
                    <th className="px-2 py-2 text-center">Attributes</th>
                    <th className="px-2 py-2 text-center">Days</th>
                    <th className="px-2 py-2 text-left">Issues</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                  {shown.map((s) => (
                    <tr
                      key={s.card.id}
                      className={`group ${picked.has(s.card.id) ? "bg-blue-50 dark:bg-[#0e1626]" : "bg-white hover:bg-gray-50 dark:bg-panel-dark dark:hover:bg-panel-raised"}`}
                    >
                      <td
                        className={`sticky left-0 z-10 px-3 py-2 ${
                          picked.has(s.card.id)
                            ? "bg-blue-50 dark:bg-[#0e1626]"
                            : "bg-white group-hover:bg-gray-50 dark:bg-panel-dark dark:group-hover:bg-panel-raised"
                        }`}
                      >
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={picked.has(s.card.id)}
                            onChange={() => toggle(s.card.id)}
                            aria-label={`Select ${s.name}`}
                            className="h-4 w-4 rounded border-gray-300 text-blue-600"
                          />
                          {studio.enabled && learnerDone.get(s.card.id) ? (
                            <button
                              type="button"
                              onClick={() => setTab("data", { view: "card", card: s.card.id })}
                              aria-label={`${DE_STRINGS.fillIn.title}: ${s.name}`}
                              className="flex-none rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                              <CompletenessRing
                                complete={learnerDone.get(s.card.id)!.complete}
                                required={learnerDone.get(s.card.id)!.required}
                                size={22}
                                label={false}
                                severity={completeness.data?.cycle.severity}
                              />
                            </button>
                          ) : null}
                          <span className="min-w-0">
                            <span className="block max-w-[180px] truncate font-medium text-text-primary-light dark:text-text-primary-dark">{s.name}</span>
                            <span className="block text-[11px] text-text-secondary-light dark:text-text-secondary-dark">{s.registration_number ?? "—"}</span>
                          </span>
                        </label>
                        <RoundChips student={s} completeOnly={completeOnly} />
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-1">
                          <StatusPill status={s.card.status} scheduled={s.card.publish_at} />
                          {!s.card.editable && <Lock className="h-3 w-3 text-text-secondary-light" aria-label="Locked" />}
                          <HoldIcons student={s} />
                        </div>
                      </td>
                      {matrixSubjects.map((sub) => (
                        <td key={sub.subject_id} className="px-1 py-1.5 text-center">
                          <MarkCell
                            cell={s.subjects[sub.subject_id]}
                            studentName={s.name}
                            moduleName={sub.name}
                            moduleCode={sub.code}
                            threshold={sub.threshold}
                            weights={data.scheme.category_weights}
                            categories={data.scheme.structure?.categories}
                          />
                        </td>
                      ))}
                      <td className="px-2 py-2 text-center font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark">
                        {s.average != null ? String(Number(s.average.toFixed(2))) : "—"}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {data.can.comment && s.card.editable ? (
                          <Tooltip label={s.has_comment ? "Edit comment" : "Add comment"}>
                            <button
                              type="button"
                              onClick={() => navigate(commentsLink(undefined, s.student_id))}
                              data-testid={`comment-${s.student_id}`}
                              aria-label={`${s.has_comment ? "Edit" : "Add"} comment for ${s.name}`}
                              className={`mx-auto inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                s.has_comment
                                  ? "text-emerald-600 hover:bg-gray-100 dark:hover:bg-white/10"
                                  : "border border-orange-300 text-orange-700 hover:bg-orange-50 dark:border-orange-400/40 dark:text-orange-300 dark:hover:bg-orange-500/10"
                              }`}
                            >
                              {s.has_comment ? <CheckCircle2 className="h-4 w-4" /> : "Add"}
                            </button>
                          </Tooltip>
                        ) : s.has_comment ? (
                          <CheckCircle2 className="mx-auto h-4 w-4 text-emerald-600" aria-label="Comment written" />
                        ) : (
                          <span className="text-text-secondary-light/60">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-center tabular-nums text-text-secondary-light dark:text-text-secondary-dark">
                        {s.attributes_rated}/{data.scheme.attributes.length}
                      </td>
                      <td className="px-2 py-2 text-center tabular-nums text-text-secondary-light dark:text-text-secondary-dark" title={s.attendance_source === "imported" ? "Imported from attendance" : "Entered by hand"}>
                        {s.attendance_days || "—"}
                      </td>
                      <td className="px-2 py-2">
                        {s.blockers.length > 0 ? (
                          <Tooltip label={s.blockers.map((b) => b.message).join(" · ")}>
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3.5 w-3.5" /> {s.blockers.length}
                            </span>
                          </Tooltip>
                        ) : s.changed_since_approval > 0 ? (
                          <span className="text-xs font-medium text-blue-700 dark:text-blue-300">{s.changed_since_approval} changed</span>
                        ) : s.card.returned_reason && s.card.status === "draft" ? (
                          <Tooltip label={s.card.returned_reason}>
                            <span className="text-xs text-amber-700 dark:text-amber-300">Returned</span>
                          </Tooltip>
                        ) : (
                          <span className="text-text-secondary-light/60">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right">
                        {data.can.leave_out && (
                          <LeaveOutButton student={s} busy={holds.busy} onLeaveOut={() => setLeaveOutFor([s])} onInclude={() => void holds.include([s])} />
                        )}
                        <Tooltip label="Preview card">
                          <button onClick={() => setPreview(s)} className="rounded-xl p-1.5 hover:bg-gray-100 dark:hover:bg-white/10" aria-label={`Preview ${s.name}`}>
                            <Eye className="h-4 w-4" />
                          </button>
                        </Tooltip>
                        <Tooltip label="History">
                          <button onClick={() => setDrawer(s)} className="rounded-xl p-1.5 hover:bg-gray-100 dark:hover:bg-white/10" aria-label={`History of ${s.name}`}>
                            <History className="h-4 w-4" />
                          </button>
                        </Tooltip>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            Comments, attributes and attendance are entered on the{" "}
            <Link to={`/report-cards/${classGroupId}/comments?term=${encodeURIComponent(term)}&year=${encodeURIComponent(year)}`} className="font-medium text-blue-700 underline dark:text-blue-300">
              class teacher page
            </Link>
            . Only draft cards can be changed.
          </p>
            </>
          ) : null}
        </>
      )}

      {/* Bulk bar */}
      {selected.length > 0 && data && tab === "cards" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-panel-line dark:bg-panel-dark">
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-text-primary-light dark:text-text-primary-dark" data-testid="selection-summary">
              {selectionSummary(selected.length, selectedLeftOut.length)}
              <button onClick={() => setPicked(new Set())} className="ml-2 text-xs text-blue-700 underline dark:text-blue-300">
                Clear
              </button>
            </p>
            <div className="flex flex-wrap gap-2" data-testid="bulk-actions">
              {ACTION_ORDER.map((a) => {
                const n = applicable(a).length;
                if (!allowed(a)) return null;
                const allOut = ROUND_ACTIONS.includes(a) && selectedLeftOut.some((s) => ACTION_FROM[a].includes(s.card.status));
                const why =
                  n === 0
                    ? allOut
                      ? "The selected students are left out. Include them again first."
                      : `None of the selected cards is ${ACTION_FROM[a].join(" or ")}`
                    : undefined;
                return (
                  <Tooltip key={a} label={why ?? `${ACTION_LABEL[a]} ${n} card${n === 1 ? "" : "s"}`}>
                    <span>
                      <Button
                        size="sm"
                        variant={a === "approve" || a === "publish" || a === "review" ? "primary" : "secondary"}
                        disabled={n === 0 || busyAction != null}
                        loading={busyAction === a}
                        onClick={() => onAction(a)}
                      >
                        {a === "review" && <UserCheck className="h-4 w-4" />}
                        {ACTION_LABEL[a]} {n > 0 ? `(${n})` : ""}
                      </Button>
                    </span>
                  </Tooltip>
                );
              })}
              {data.can.leave_out && selectedIn.length > 0 && (
                <Button size="sm" variant="secondary" disabled={holds.busy || busyAction != null} onClick={() => setLeaveOutFor(selectedIn)} data-testid="bulk-leave-out">
                  <UserMinus className="h-4 w-4" /> Leave out ({selectedIn.length})
                </Button>
              )}
              {data.can.leave_out && selectedLeftOut.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busyAction != null}
                  loading={holds.busy}
                  onClick={() => void holds.include(selectedLeftOut).then((ok) => ok && setPicked(new Set()))}
                  data-testid="bulk-include"
                >
                  <UserPlus className="h-4 w-4" /> Include again ({selectedLeftOut.length})
                </Button>
              )}
              {canPdf && (
                <Tooltip label="One PDF with the selected students' cards">
                  <span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setPdfCards(selected.map((s) => s.card.id));
                        setPdfOpen(true);
                      }}
                      data-testid="bulk-pdf"
                    >
                      <FileText className="h-4 w-4" /> PDF ({selected.length})
                    </Button>
                  </span>
                </Tooltip>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reason prompt */}
      <Modal
        isOpen={reasonFor != null}
        onClose={() => setReasonFor(null)}
        title={reasonFor ? `${ACTION_LABEL[reasonFor]} — why?` : ""}
        subtitle={<p>Saved in each card's history and shown to the people who fix it.</p>}
        footer={
          <div className={DIALOG_FOOTER}>
            <Button variant="secondary" onClick={() => setReasonFor(null)}>
              Cancel
            </Button>
            <Button
              disabled={!reason.trim()}
              onClick={() => {
                const a = reasonFor!;
                setReasonFor(null);
                void run(a, { reason: reason.trim() });
              }}
            >
              {reasonFor ? ACTION_LABEL[reasonFor] : ""}
            </Button>
          </div>
        }
      >
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={500}
          autoFocus
          placeholder="e.g. Physics EOT marks were entered for the wrong class"
          className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm dark:border-panel-line dark:bg-panel-dark"
        />
        {reasonFor === "reopen" && (
          <p className="mt-2 text-xs text-text-secondary-light dark:text-text-secondary-dark">
            The approved version is kept in the history and its QR code will report it as withdrawn. Re-approving issues a new version.
          </p>
        )}
      </Modal>

      {/* Publish now / schedule, and who can see the cards */}
      <PublishDialog
        open={scheduleOpen}
        count={applicable("publish").length}
        skipped={selectedLeftOut.filter((s) => ACTION_FROM.publish.includes(s.card.status)).length}
        settings={data?.release?.settings}
        canManageRelease={!!data?.can.manage_release}
        onClose={() => setScheduleOpen(false)}
        onPublish={(extra) => {
          setScheduleOpen(false);
          void run("publish", extra);
        }}
      />

      <LeaveOutDialog
        students={leaveOutFor}
        busy={holds.busy}
        onClose={() => setLeaveOutFor(null)}
        onConfirm={(why) => {
          const list = leaveOutFor ?? [];
          void holds.leaveOut(list, why).then((ok) => {
            if (!ok) return;
            setLeaveOutFor(null);
            setPicked(new Set());
          });
        }}
      />

      {/* Per-card results */}
      <Modal
        isOpen={results != null}
        onClose={() => setResults(null)}
        size="lg"
        title={results ? `${ACTION_LABEL[results.action]}: ${results.items.filter((r) => r.ok).length} done, ${results.items.filter((r) => !r.ok).length} not` : ""}
      >
        <ul className="divide-y divide-gray-100 dark:divide-white/5">
          {results?.items
            .filter((r) => !r.ok)
            .map((r) => {
              const s = students.find((x) => x.card.id === r.report_card_id);
              return (
                <li key={r.report_card_id} className="py-2 text-sm">
                  <p className="font-medium text-text-primary-light dark:text-text-primary-dark">{s?.name ?? `Card #${r.report_card_id}`}</p>
                  <ResultLine result={r} />
                  {r.blockers && r.blockers.length > 1 && (
                    <ul className="mt-1 list-disc pl-5 text-xs text-text-secondary-light dark:text-text-secondary-dark">
                      {r.blockers.map((b) => (
                        <li key={b.code}>{b.message}</li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
        </ul>
      </Modal>

      {signoff && data && (
        <SubmitMarksDialog
          open
          onClose={() => setSignoff(null)}
          onChanged={() => void load()}
          classGroupId={classGroupId}
          className={data.class_group.name}
          subjectId={signoff.subject_id}
          subjectName={signoff.name}
          term={term}
          academicYear={year}
          canReopen={data.can.review || data.can.approve || signoff.i_teach}
        />
      )}

      {preview && (
        <ReportCardPreview
          studentId={preview.student_id}
          studentName={preview.name}
          term={term}
          academicYear={year}
          onClose={() => setPreview(null)}
          pager={previewAt >= 0 ? { index: previewAt, total: students.length, onPrev: () => stepPreview(-1), onNext: () => stepPreview(1) } : undefined}
        />
      )}

      <ConfirmDialog
        open={!!confirmFlow}
        title={confirmFlow?.action === "approve" ? `Approve ${confirmFlow.cards.length} report card${confirmFlow.cards.length === 1 ? "" : "s"}?` : `Mark ${confirmFlow?.cards.length ?? 0} card${confirmFlow?.cards.length === 1 ? "" : "s"} as reviewed?`}
        description={
          confirmFlow?.action === "approve"
            ? "Approving locks each card and saves the version students will get: marks, comments and attributes can't change unless the card is returned to draft. Students see it only after it's published."
            : `These cards have no blockers: marks submitted, comment and attributes done. Reviewing sends them for approval. ${(confirmFlow?.cards ?? []).slice(0, 4).map((s) => s.name).join(", ")}${(confirmFlow?.cards.length ?? 0) > 4 ? ` and ${(confirmFlow?.cards.length ?? 0) - 4} more` : ""}.`
        }
        confirmLabel={confirmFlow?.action === "approve" ? "Approve and lock" : "Mark reviewed"}
        onConfirm={() => {
          const f = confirmFlow;
          setConfirmFlow(null);
          if (f) void run(f.action, {}, f.cards);
        }}
        onCancel={() => setConfirmFlow(null)}
      />

      <CardHistoryDrawer student={drawer} canPdf={canPdf} fullAccess={!!data?.can.full_access} onClose={() => setDrawer(null)} subjectName={(id) => nameById.get(id) ?? `Subject #${id}`} />

      {data && (
        <ClassPdfPreview
          isOpen={pdfOpen}
          onClose={() => setPdfOpen(false)}
          classGroupId={classGroupId}
          className={data.class_group.name}
          term={term}
          academicYear={year}
          students={pdfCards?.length ?? data.students.length}
          cardIds={pdfCards ?? undefined}
        />
      )}

      {data && (
        <CycleDatesModal
          open={datesOpen}
          onClose={() => setDatesOpen(false)}
          classIds={[classGroupId]}
          term={term}
          academicYear={year}
          initial={data.cycle}
          onSaved={() => void load()}
        />
      )}
    </div>
  );
}

function CardHistoryDrawer({
  student,
  canPdf,
  fullAccess = false,
  onClose,
}: {
  student: WorkbenchStudent | null;
  canPdf: boolean;
  /** Admin or super admin: a print hold does not stop their PDF. */
  fullAccess?: boolean;
  onClose: () => void;
  subjectName: (id: number) => string;
}) {
  const [history, setHistory] = useState<HistoryData | null>(null);
  const [diff, setDiff] = useState<DiffData | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!student) return;
    setLoading(true);
    setHistory(null);
    setDiff(null);
    Promise.all([ReportCardWorkflowApi.history(student.card.id), ReportCardWorkflowApi.diff(student.card.id)])
      .then(([h, d]) => {
        setHistory(h.data);
        setDiff(d.data);
      })
      .catch((e) => toast.error(apiMessage(e, "Couldn't load this card's history.")))
      .finally(() => setLoading(false));
  }, [student]);

  const download = async () => {
    if (!student) return;
    setDownloading(true);
    try {
      const blob = await ReportCardApiService.generatePdf(student.card.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ReportCard-${student.name.replace(/\s+/g, "_")}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("PDF downloaded.");
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't download the PDF."));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Drawer
      open={student != null}
      onClose={onClose}
      title={student ? `${student.name} — card history` : ""}
      footer={
        !canPdf ? undefined : student && holdsOf(student).print && !fullAccess ? (
          // Nobody can get the PDF of a card on print hold: say why instead of failing.
          <div className="flex flex-wrap items-center gap-2" data-testid="drawer-print-held">
            <Tooltip label={`${HOLD_COPY.print.on}${holdsOf(student).reason ? `: ${holdsOf(student).reason}` : ""}`}>
              <span>
                <Button variant="secondary" size="sm" disabled>
                  <Download className="h-4 w-4" /> Download PDF
                </Button>
              </span>
            </Tooltip>
            <span className="text-xs text-amber-700 dark:text-amber-300">
              {HOLD_COPY.print.on}
              {holdsOf(student).reason ? `: ${holdsOf(student).reason}` : ""}. Only admins can print this card or get its PDF.
            </span>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={download} loading={downloading}>
            <Download className="h-4 w-4" /> Download PDF
          </Button>
        )
      }
    >
      {loading || !history ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-2">
            <StatusPill status={history.status} scheduled={history.publish_at} />
            {history.version > 0 && <span className="text-xs text-text-secondary-light dark:text-text-secondary-dark">version {history.version}</span>}
            {history.publish_at && (
              <span className="text-xs text-blue-700 dark:text-blue-300">publishes {new Date(history.publish_at).toLocaleString()}</span>
            )}
          </div>

          {diff?.frozen && (
            <section>
              <h3 className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Changed since approval</h3>
              {diff.changes.length === 0 ? (
                <p className="mt-1 text-sm text-text-secondary-light dark:text-text-secondary-dark">No mark has changed since version {diff.version} was approved.</p>
              ) : (
                <>
                  <p className="mt-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">
                    The issued card still shows the approved figures. Reopen it to draft to issue the new ones.
                  </p>
                  <ul className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-200 dark:divide-white/5 dark:border-panel-line">
                    {diff.changes.map((c) => (
                      <li key={c.subject_id} className="flex items-center justify-between px-3 py-2 text-sm">
                        <span className="text-text-primary-light dark:text-text-primary-dark">{c.name}</span>
                        <span className="tabular-nums text-text-secondary-light dark:text-text-secondary-dark">
                          {c.approved != null ? String(Number(c.approved.toFixed(2))) : "—"} → <strong>{c.now != null ? String(Number(c.now.toFixed(2))) : "—"}</strong>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          <section>
            <h3 className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">History</h3>
            {history.transitions.length === 0 ? (
              <p className="mt-1 text-sm text-text-secondary-light dark:text-text-secondary-dark">No status changes yet.</p>
            ) : (
              <ol className="mt-2 space-y-2">
                {history.transitions.map((t) => (
                  <li key={t.id} className="rounded-2xl border border-gray-200 px-3 py-2 text-sm dark:border-panel-line">
                    <p className="text-text-primary-light dark:text-text-primary-dark">
                      <strong>{ACTION_LABEL[t.action as WorkflowAction] ?? t.action}</strong>{" "}
                      <span className="text-text-secondary-light dark:text-text-secondary-dark">
                        {statusMeta(t.from_status).label} → {t.to_status.endsWith("@scheduled") ? "scheduled" : statusMeta(t.to_status).label}
                      </span>
                    </p>
                    <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
                      {t.actor_name ?? "Someone"} · {new Date(t.at).toLocaleString()}
                      {t.version ? ` · v${t.version}` : ""}
                    </p>
                    {t.reason && <p className="mt-1 text-xs italic text-text-secondary-light dark:text-text-secondary-dark">“{t.reason}”</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {history.versions.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Issued versions</h3>
              <ul className="mt-2 space-y-1.5">
                {history.versions.map((v) => (
                  <li key={v.version} className="flex items-center justify-between rounded-2xl border border-gray-200 px-3 py-2 text-xs dark:border-panel-line">
                    <span className="text-text-primary-light dark:text-text-primary-dark">
                      v{v.version} · {new Date(v.approved_at).toLocaleDateString()}
                      {v.backfilled ? " · recorded after the fact" : ""}
                    </span>
                    <span className={v.superseded_at ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}>
                      {v.superseded_at ? "withdrawn" : "current"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Drawer>
  );
}
