/* eslint-disable react-refresh/only-export-components -- the workbench's helpers and their small components belong together */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { Download, EyeOff, FileClock, Printer, UserMinus, UserPlus } from "lucide-react";
import Modal from "../../ui/Modal";
import { Button } from "../../ui/Button";
import Tooltip from "../../ui/Tooltip";
import { toastWithUndo } from "../../ui/UndoToast";
import { Chip, InfoTip, Switch } from "./primitives";
import { HOLD_COPY, RELEASE_COPY, ReportCardControlsApi, controlsError } from "../../../services/reportCardControlsApi";
import type { CardHolds, ReleaseSettings, TransitionResult, WorkbenchData, WorkbenchStudent, WorkflowAction } from "../../../services/reportCardWorkflowApi";

/**
 * The class workbench's report card controls: leaving a student out of a
 * round (and including them again), the chips and icons that say why a card
 * is held, and the publish dialog with its audience switches. The rules are
 * the server's (services/reportCardRelease.ts); older servers send no holds,
 * which reads as "nothing held".
 */

const NO_HOLDS: CardHolds = { view: false, download: false, print: false, approval: false, reason: null, approval_reason: null };

export const holdsOf = (s: WorkbenchStudent): CardHolds => s.card.holds ?? NO_HOLDS;
export const isLeftOut = (s: WorkbenchStudent): boolean => holdsOf(s).approval;
/** Actions a left-out card is skipped by. */
export const ROUND_ACTIONS: WorkflowAction[] = ["review", "approve", "publish"];

export const NOT_COUNTED_TIP = "A mark is missing, so this student is left out of the class average and positions";
export const LEAVE_OUT_EXPLAINER = "Review, Approve and Publish will skip these students until you include them again.";
const LEAVE_OUT_EXPLAINER_ONE = "Review, Approve and Publish will skip this student until you include them again.";

/** A dialog's button row: the shared Modal gives its footer no padding of its own. */
export const DIALOG_FOOTER = "flex flex-wrap justify-end gap-2 border-t border-border-light p-4 dark:border-gray-700/30";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where the class's view / download / print holds are managed. */
export const manageAccessUrl = (classGroupId: number) => `/report-cards/settings?class=${classGroupId}#access`;

/** "3 selected, 1 left out will be skipped" */
export const selectionSummary = (selected: number, leftOut: number) => (leftOut > 0 ? `${selected} selected, ${leftOut} left out will be skipped` : `${selected} selected`);

/** "2 cards on print hold and 1 incomplete card were not included", or null when nothing was skipped. */
export function skippedPdfMessage(skipped?: { print_held?: number; incomplete?: number; not_released?: number } | null): string | null {
  if (!skipped) return null;
  const parts: string[] = [];
  if (skipped.print_held) parts.push(`${plural(skipped.print_held, "card")} on print hold`);
  if (skipped.incomplete) parts.push(`${skipped.incomplete} incomplete ${skipped.incomplete === 1 ? "card" : "cards"}`);
  if (skipped.not_released) parts.push(`${plural(skipped.not_released, "card")} not open to teachers`);
  if (!parts.length) return null;
  const total = (skipped.print_held ?? 0) + (skipped.incomplete ?? 0) + (skipped.not_released ?? 0);
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `${list} ${total === 1 ? "was" : "were"} not included`;
}

/** A refused card, in plain words: a short label for its code and the detail under it. */
export function resultWords(r: Pick<TransitionResult, "code" | "message">): { label: string | null; detail: string } {
  switch (r.code) {
    case "LEFT_OUT":
      return { label: "Left out", detail: r.message || "This student is left out of this round. Include them again first." };
    case "NOT_READY":
      return { label: "Not ready", detail: r.message || "This card is not ready yet. Finish what is missing, then try again." };
    case "MISSING_MARKS":
      return { label: "Marks missing", detail: r.message || "Some marks are not recorded yet. Record them, or mark the student absent or exempt." };
    default:
      return { label: null, detail: r.message || "This card was not changed." };
  }
}

/** The chip + detail of one refused card in the results list. */
export function ResultLine({ result }: { result: Pick<TransitionResult, "code" | "message" | "report_card_id"> }) {
  const w = resultWords(result);
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-text-secondary-light dark:text-text-secondary-dark" data-testid={`result-${result.report_card_id}`}>
      {w.label ? <Chip tone="amber">{w.label}</Chip> : null}
      <span>{w.detail}</span>
    </p>
  );
}

// ─── Chips and icons on a student's row ──────────────────────────────────────

/** "Left out" (with its reason) and "Not counted" chips of one student. */
export function RoundChips({ student, completeOnly }: { student: WorkbenchStudent; completeOnly: boolean }) {
  const h = holdsOf(student);
  const notCounted = completeOnly && student.counted === false;
  // Marks still missing: said on the row, never a reason to hold the card back.
  const missing = student.missing_marks ?? 0;
  if (!h.approval && !notCounted && !missing) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      {h.approval ? (
        <Tooltip label={h.approval_reason ? `Left out: ${h.approval_reason}` : HOLD_COPY.approval.tip}>
          <span tabIndex={0} className="inline-flex max-w-[220px] items-center gap-1 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" data-testid={`left-out-${student.card.id}`}>
            <Chip tone="amber">{HOLD_COPY.approval.on}</Chip>
            {h.approval_reason ? <span className="truncate text-[11px] text-text-secondary-light dark:text-text-secondary-dark">{h.approval_reason}</span> : null}
          </span>
        </Tooltip>
      ) : null}
      {missing ? (
        <Tooltip label={`${missing} mark${missing === 1 ? "" : "s"} missing. The card can still be reviewed, published and printed.`}>
          <span tabIndex={0} className="inline-flex rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" data-testid={`marks-missing-${student.card.id}`}>
            <Chip tone="amber">
              {missing} mark{missing === 1 ? "" : "s"} missing
            </Chip>
          </span>
        </Tooltip>
      ) : null}
      {notCounted ? (
        <Tooltip label={NOT_COUNTED_TIP}>
          <span tabIndex={0} className="inline-flex rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" data-testid={`not-counted-${student.card.id}`} aria-label={`No position. ${NOT_COUNTED_TIP}`}>
            <Chip tone="gray">No position</Chip>
          </span>
        </Tooltip>
      ) : null}
    </span>
  );
}

const HOLD_ICONS = [
  ["view", EyeOff],
  ["download", Download],
  ["print", Printer],
] as const;

/** Read-only icons for a card's view / download / print holds. */
export function HoldIcons({ student }: { student: WorkbenchStudent }) {
  const h = holdsOf(student);
  const on = HOLD_ICONS.filter(([k]) => h[k]);
  if (!on.length) return null;
  return (
    <span className="inline-flex items-center gap-0.5" data-testid={`holds-${student.card.id}`}>
      {on.map(([k, Icon]) => {
        const label = `${HOLD_COPY[k].on}${h.reason ? `: ${h.reason}` : ""}. ${HOLD_COPY[k].tip.replace(/^Off: /, "")}`;
        return (
          <Tooltip key={k} label={label}>
            <span
              tabIndex={0}
              role="img"
              aria-label={label}
              data-testid={`hold-${k}-${student.card.id}`}
              className="relative inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-50 text-amber-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-amber-500/10 dark:text-amber-300"
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {k !== "view" ? <span className="absolute h-px w-4 rotate-45 bg-current" aria-hidden /> : null}
            </span>
          </Tooltip>
        );
      })}
    </span>
  );
}

/** The class's holds in one line, with the way to the settings page. */
export function HoldsSummary({ data, classGroupId }: { data: WorkbenchData; classGroupId: number }) {
  const c = data.counts;
  const items: Array<[number | undefined, string]> = [
    [c.view_held, HOLD_COPY.view.on.toLowerCase()],
    [c.download_held, HOLD_COPY.download.on.toLowerCase()],
    [c.print_held, HOLD_COPY.print.on.toLowerCase()],
  ];
  const held = items.filter(([n]) => (n ?? 0) > 0);
  if (!held.length && !data.can.manage_release) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary-light dark:text-text-secondary-dark" data-testid="holds-summary">
      {held.length ? (
        held.map(([n, label]) => (
          <Chip key={label} tone="amber">
            {n} {label}
          </Chip>
        ))
      ) : (
        <span>No card is on hold.</span>
      )}
      {data.can.manage_release ? (
        <Link to={manageAccessUrl(classGroupId)} data-testid="manage-access" className="inline-flex min-h-10 items-center rounded-full px-2 font-semibold text-blue-700 underline hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10">
          Manage access
        </Link>
      ) : held.length ? (
        <span>The people who publish report cards manage these holds.</span>
      ) : null}
    </p>
  );
}

/** "28 of 31 counted", when the class counts complete cards only. */
export function CountedSummary({ data }: { data: WorkbenchData }) {
  if (!data.release?.settings.complete_marks_only) return null;
  const total = data.students.length;
  const counted = data.students.filter((s) => s.counted !== false).length;
  return (
    <span className="inline-flex items-center gap-1" data-testid="counted-summary">
      <Chip tone={counted < total ? "amber" : "blue"}>
        {counted} of {total} counted
      </Chip>
      <InfoTip text={RELEASE_COPY.complete_marks_only.tip} label="What does counted mean?" />
    </span>
  );
}

/** Row button: leave this student out, or include them again. */
export function LeaveOutButton({ student, busy, onLeaveOut, onInclude }: { student: WorkbenchStudent; busy: boolean; onLeaveOut: () => void; onInclude: () => void }) {
  const out = isLeftOut(student);
  const label = out ? `Include ${student.name} again` : `Leave ${student.name} out`;
  return (
    <Tooltip label={out ? "Include again" : "Leave out of this round"}>
      <button
        type="button"
        onClick={out ? onInclude : onLeaveOut}
        disabled={busy}
        aria-label={label}
        data-testid={`${out ? "include" : "leave-out"}-row-${student.card.id}`}
        className="rounded-full p-1.5 hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-white/10"
      >
        {out ? <UserPlus className="h-4 w-4 text-blue-600" /> : <UserMinus className="h-4 w-4" />}
      </button>
    </Tooltip>
  );
}

// ─── Leave out / include again ───────────────────────────────────────────────

/**
 * Leaves cards out of the round or includes them again, with a toast for
 * every outcome and Undo on success. `onChanged` reloads the class.
 */
export function useLeaveOut(onChanged: () => Promise<void> | void) {
  const [busy, setBusy] = useState(false);

  const apply = useCallback(
    async (students: WorkbenchStudent[], leaveOut: boolean, reason: string | null, undoable: boolean): Promise<boolean> => {
      if (!students.length) return false;
      setBusy(true);
      try {
        const res = await ReportCardControlsApi.setHolds({ card_ids: students.map((s) => s.card.id), holds: { approval: leaveOut }, ...(leaveOut ? { reason } : {}) });
        const okIds = new Set(res.data.results.filter((r) => r.ok).map((r) => r.report_card_id));
        const done = students.filter((s) => okIds.has(s.card.id));
        const refused = res.data.results.filter((r) => !r.ok);
        if (done.length) {
          const who = done.length === 1 ? done[0].name : plural(done.length, "student");
          const msg = leaveOut ? `${who} left out of this round` : `${who} included again`;
          if (undoable) {
            toastWithUndo(msg, () => {
              if (leaveOut) void apply(done, false, null, false);
              else {
                // Put each student back with the reason they had.
                const byReason = new Map<string, WorkbenchStudent[]>();
                for (const s of done) {
                  const r = holdsOf(s).approval_reason || "Left out again";
                  byReason.set(r, [...(byReason.get(r) ?? []), s]);
                }
                for (const [r, list] of byReason) void apply(list, true, r, false);
              }
            });
          } else toast.success(msg);
        }
        if (refused.length) toast.error(refused.length === 1 && refused[0].message ? refused[0].message : `${plural(refused.length, "student")} could not be changed. ${refused[0].message ?? ""}`.trim());
        await onChanged();
        return done.length > 0;
      } catch (e) {
        toast.error(controlsError(e, leaveOut ? "Couldn't leave these students out." : "Couldn't include these students again."));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [onChanged],
  );

  return {
    busy,
    leaveOut: (students: WorkbenchStudent[], reason: string) => apply(students, true, reason, true),
    include: (students: WorkbenchStudent[]) => apply(students, false, null, true),
  };
}

/** Asks why the students are left out (a reason is required). */
export function LeaveOutDialog({ students, busy, onClose, onConfirm }: { students: WorkbenchStudent[] | null; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const open = !!students?.length;
  useEffect(() => {
    if (open) setReason("");
  }, [open]);
  const n = students?.length ?? 0;
  const ok = reason.trim().length >= 3;
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={n === 1 ? `Leave ${students![0].name} out?` : `Leave ${n} students out?`}
      // A node, not a string: the Modal cuts a string subtitle to one line.
      subtitle={<p>{n === 1 ? LEAVE_OUT_EXPLAINER_ONE : LEAVE_OUT_EXPLAINER}</p>}
      footer={
        <div className={DIALOG_FOOTER}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button disabled={!ok} loading={busy} onClick={() => onConfirm(reason.trim())} data-testid="leave-out-confirm">
            <UserMinus className="h-4 w-4" /> Leave out
          </Button>
        </div>
      }
    >
      <label className="block text-sm" htmlFor="leave-out-reason">
        <span className="mb-1 block font-medium text-text-primary-light dark:text-text-primary-dark">Reason</span>
      </label>
      <textarea
        id="leave-out-reason"
        data-testid="leave-out-reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={3}
        maxLength={500}
        autoFocus
        aria-describedby="leave-out-help"
        placeholder="e.g. Waiting for a late exam paper"
        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm dark:border-panel-line dark:bg-panel-dark"
      />
      <p id="leave-out-help" className="mt-2 text-xs text-text-secondary-light dark:text-text-secondary-dark">
        {ok ? "Everyone working on this class sees the reason." : "Write a short reason (at least 3 letters). Everyone working on this class sees it."}
      </p>
    </Modal>
  );
}

// ─── Publish ─────────────────────────────────────────────────────────────────

export type PublishAudience = { student: boolean; parent: boolean; teacher: boolean };

const AUDIENCE_ROWS = [
  ["student", "audience_student"],
  ["parent", "audience_parent"],
  ["teacher", "audience_teacher"],
] as const;

export const PUBLISH_EXPLAINER = "Publishing makes the cards official. These switches decide who can open them. A switch you change here is saved for this class only. You can change them later in Report card settings.";

/**
 * Publish now or at a time, and who can see the cards. The switches start
 * from the class's release settings; only the ones changed here are sent (the
 * class keeps following the school for the rest), and only by someone who may
 * manage the release.
 */
export function PublishDialog({
  open,
  count,
  skipped = 0,
  settings,
  canManageRelease,
  onClose,
  onPublish,
}: {
  open: boolean;
  /** Cards that will be published. */
  count: number;
  /** Selected students that are left out, and so skipped. */
  skipped?: number;
  settings?: ReleaseSettings;
  canManageRelease: boolean;
  onClose: () => void;
  onPublish: (extra: { publish_at?: string; audience?: Partial<PublishAudience> }) => void;
}) {
  const [at, setAt] = useState("");
  const [audience, setAudience] = useState<PublishAudience>({ student: true, parent: true, teacher: true });
  useEffect(() => {
    if (!open) return;
    setAt("");
    const start = { student: settings?.audience_student ?? true, parent: settings?.audience_parent ?? true, teacher: settings?.audience_teacher ?? true };
    setAudience(start);
    setShown(start);
    // Only when the dialog opens: a reload behind it must not undo a switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // What the switches showed when the window opened: only a switch moved from there is a choice.
  const [shown, setShown] = useState<PublishAudience>(audience);
  const send = (publish_at?: string) => {
    const changed = Object.fromEntries(AUDIENCE_ROWS.filter(([key]) => audience[key] !== shown[key]).map(([key]) => [key, audience[key]])) as Partial<PublishAudience>;
    onPublish({ ...(publish_at ? { publish_at } : {}), ...(canManageRelease && settings && Object.keys(changed).length ? { audience: changed } : {}) });
  };
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={`Publish ${count} report card${count === 1 ? "" : "s"}`}
      subtitle={skipped > 0 ? <p>{`${plural(skipped, "student")} left out will be skipped.`}</p> : undefined}
      footer={
        <div className={DIALOG_FOOTER}>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="secondary" disabled={!at} onClick={() => send(new Date(at).toISOString())}>
            <FileClock className="h-4 w-4" /> Schedule
          </Button>
          <Button onClick={() => send()} data-testid="publish-now">
            Publish now
          </Button>
        </div>
      }
    >
      {settings ? (
        <div className="mb-4" data-testid="publish-audience">
          <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">{PUBLISH_EXPLAINER}</p>
          <ul className="mt-3 divide-y divide-gray-100 rounded-2xl border border-gray-200 dark:divide-white/5 dark:border-panel-line">
            {AUDIENCE_ROWS.map(([key, field]) => (
              <li key={key} className="flex min-h-12 items-center justify-between gap-3 px-3 py-2">
                <span className="flex min-w-0 items-center gap-1 text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
                  {RELEASE_COPY[field].label}
                  <InfoTip text={RELEASE_COPY[field].tip} label={`About: ${RELEASE_COPY[field].label}`} />
                </span>
                <Switch
                  checked={audience[key]}
                  onChange={(next) => setAudience((a) => ({ ...a, [key]: next }))}
                  label={RELEASE_COPY[field].label}
                  disabled={!canManageRelease}
                  disabledReason="Only people who manage the release of report cards can change this."
                  testId={`publish-audience-${key}`}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mb-4 text-sm text-text-secondary-light dark:text-text-secondary-dark">Students and parents can see a card once it is published.</p>
      )}
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-text-primary-light dark:text-text-primary-dark">Or release at</span>
        <input
          type="datetime-local"
          value={at}
          onChange={(e) => setAt(e.target.value)}
          className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm dark:border-panel-line dark:bg-panel-dark"
        />
      </label>
    </Modal>
  );
}
