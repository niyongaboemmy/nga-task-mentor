/**
 * One class's students with four switches each: gets a card, can view, can
 * download, can be printed. A switch that is ON means "allowed"; the server
 * stores the opposite (a hold), so every hold call sends `hold = !allowed`.
 *
 * "Gets a card" off is stronger than a hold: no report card for the student
 * this term, and they leave every class list, missing-marks count, dashboard
 * and class figure (server: services/reportCardStudentsOff.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, RotateCcw, Search, UserX, Users } from "lucide-react";
import { toast } from "react-toastify";
import Select from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import { toastWithUndo } from "../../ui/UndoToast";
import { Chip, InfoTip, Switch } from "../controls/primitives";
import type { CardStatus } from "../../../services/reportCardWorkflowApi";
import { HOLD_COPY, ON_CARD_COPY, ReportCardControlsApi, controlsError, type AccessStudent, type ClassAccess, type HoldResult, type ReleaseClass } from "../../../services/reportCardControlsApi";
import { GHOST_BTN, HINT, INPUT, LABEL, SMALL_BTN } from "./parts";

type AccessKind = "view" | "download" | "print";
const KINDS: AccessKind[] = ["view", "download", "print"];
const NOUN: Record<AccessKind, string> = { view: "viewing", download: "download", print: "printing" };
const STATUS_LABEL: Record<CardStatus, string> = { draft: "Draft", reviewed: "Reviewed", approved: "Approved", published: "Published" };
const NO_PERMISSION = "Only people who publish report cards can change this";
const COLS = "sm:grid sm:grid-cols-[2rem_minmax(0,1fr)_6.5rem_repeat(4,5rem)] sm:items-center sm:gap-3 lg:grid-cols-[2rem_minmax(0,1fr)_7.5rem_repeat(4,7rem)]";

const NO_CARD_REASON = "No report card this term";
const offCard = (s: AccessStudent) => s.on_card === false;
const held = (s: AccessStudent) => !!s.card && (s.card.holds.view || s.card.holds.download || s.card.holds.print);

export default function StudentAccessGrid({
  term,
  academicYear,
  classes,
  classId,
  onClassChange,
  onChanged,
}: {
  term: string;
  academicYear: string;
  classes: ReleaseClass[];
  classId: number | null;
  onClassChange: (id: number | null) => void;
  /** A hold was saved: counts and the history are stale. */
  onChanged: () => void;
}) {
  const [data, setData] = useState<ClassAccess | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "held" | "off">("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  // The newest list, for an Undo pressed from a toast of an earlier render.
  const latest = useRef(data);
  latest.current = data;

  useEffect(() => {
    setSelected(new Set());
    if (!classId) {
      setData(null);
      setError(null);
      return;
    }
    let live = true;
    setLoading(true);
    setError(null);
    ReportCardControlsApi.classAccess({ class_group_id: classId, term, academic_year: academicYear })
      .then((d) => live && setData(d))
      .catch((e) => {
        if (!live) return;
        const msg = controlsError(e, "Couldn't load this class's students.");
        setData(null);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [classId, term, academicYear, reload]);

  const students = useMemo(() => data?.students ?? [], [data]);
  const canHold = !!data?.can_hold;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => (filter === "all" || (filter === "off" ? offCard(s) : held(s))) && (!q || s.name.toLowerCase().includes(q) || (s.registration_number ?? "").toLowerCase().includes(q)));
  }, [students, search, filter]);
  const heldCount = students.filter(held).length;
  const offCount = students.filter(offCard).length;
  // Students are picked by their MIS id: one with no card yet can still be left off the term's cards.
  const selectable = shown.map((s) => s.student_id);
  const allSelected = selectable.length > 0 && selectable.every((id) => selected.has(id));

  /** Put the server's answer for each card into the list. */
  const applyResults = (results: HoldResult[]) =>
    setData((d) => {
      if (!d) return d;
      const by = new Map(results.filter((r) => r.ok && r.holds).map((r) => [r.report_card_id, r.holds!]));
      return { ...d, students: d.students.map((s) => (s.card && by.has(s.card.id) ? { ...s, card: { ...s.card, holds: { ...s.card.holds, ...by.get(s.card.id)! } } } : s)) };
    });
  const setLocal = (cardIds: Set<number>, kind: AccessKind, hold: boolean) =>
    setData((d) => (d ? { ...d, students: d.students.map((s) => (s.card && cardIds.has(s.card.id) ? { ...s, card: { ...s.card, holds: { ...s.card.holds, [kind]: hold } } } : s)) } : d));

  /**
   * Hold (or allow again) one kind of access over some cards. Shown at once;
   * each card the server refused goes back to what it was.
   */
  const send = async (cardIds: number[], kind: AccessKind, hold: boolean, undoing = false) => {
    const now = latest.current;
    if (!now || !cardIds.length) return;
    const before = new Map(now.students.filter((s) => s.card && cardIds.includes(s.card.id)).map((s) => [s.card!.id, s.card!.holds[kind]]));
    const changing = cardIds.filter((id) => before.has(id) && before.get(id) !== hold);
    if (!changing.length) {
      toast.info(hold ? `Already on hold for ${NOUN[kind]}.` : `Already allowed for ${NOUN[kind]}.`);
      return;
    }
    const keys = changing.map((id) => `${id}:${kind}`);
    setBusy((b) => new Set([...b, ...keys]));
    if (changing.length > 1) setBulkBusy(true);
    setLocal(new Set(changing), kind, hold);
    const note = reason.trim();
    try {
      const res = await ReportCardControlsApi.setHolds({ card_ids: changing, holds: { [kind]: hold }, ...(note ? { reason: note } : {}) });
      const results = res.data?.results ?? [];
      const okIds = results.filter((r) => r.ok).map((r) => r.report_card_id);
      const refused = changing.filter((id) => !okIds.includes(id));
      if (refused.length) setLocal(new Set(refused), kind, !hold);
      applyResults(results);
      if (!okIds.length) {
        toast.error(results.find((r) => !r.ok)?.message ?? res.message ?? "Couldn't change this.");
        return;
      }
      const one = changing.length === 1 ? now.students.find((s) => s.card?.id === changing[0])?.name : null;
      const phrase = hold ? HOLD_COPY[kind].on.toLowerCase() : `${NOUN[kind]} allowed again`;
      const message = `${one ?? `${okIds.length} ${okIds.length === 1 ? "student" : "students"}`}: ${phrase}.`;
      if (refused.length) toast.warning(`${okIds.length} of ${changing.length} changed. ${results.find((r) => !r.ok)?.message ?? ""}`.trim());
      else if (undoing) toast.success(`Undone. ${message}`);
      else toastWithUndo(message, () => void send(okIds, kind, !hold, true));
      onChanged();
    } catch (e) {
      setLocal(new Set(changing), kind, !hold);
      toast.error(controlsError(e, "Couldn't change this."));
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        keys.forEach((k) => n.delete(k));
        return n;
      });
      setBulkBusy(false);
    }
  };

  const setOnCardLocal = (ids: Set<number>, on: boolean) => setData((d) => (d ? { ...d, students: d.students.map((s) => (ids.has(s.student_id) ? { ...s, on_card: on } : s)) } : d));

  /**
   * Leave students off this term's report cards, or put them back. Shown at
   * once; each student the server refused goes back to what they were.
   */
  const sendOnCard = async (studentIds: number[], on: boolean, undoing = false) => {
    const now = latest.current;
    if (!now || !classId || !studentIds.length) return;
    const changing = now.students.filter((s) => studentIds.includes(s.student_id) && !offCard(s) !== on).map((s) => s.student_id);
    if (!changing.length) {
      toast.info(on ? "Already getting a report card." : "Already left off this term's report cards.");
      return;
    }
    const keys = changing.map((id) => `s${id}:card`);
    setBusy((b) => new Set([...b, ...keys]));
    if (changing.length > 1) setBulkBusy(true);
    setOnCardLocal(new Set(changing), on);
    const note = reason.trim();
    try {
      const res = await ReportCardControlsApi.setStudentsOnCard({ term, academic_year: academicYear, class_group_id: classId, student_ids: changing, on_card: on, ...(note ? { reason: note } : {}) });
      const done = res.data?.changed ?? [];
      const refused = changing.filter((id) => !done.includes(id));
      if (refused.length) setOnCardLocal(new Set(refused), !on);
      if (!done.length) {
        toast.error(res.data?.refused?.[0]?.message ?? res.message ?? "Couldn't change this.");
        return;
      }
      const one = changing.length === 1 ? now.students.find((s) => s.student_id === changing[0])?.name : null;
      const who = one ?? `${done.length} ${done.length === 1 ? "student" : "students"}`;
      const message = on ? `${who}: back on this term's report cards.` : `${who}: no report card this term. Not counted anywhere.`;
      if (refused.length) toast.warning(`${done.length} of ${changing.length} changed. ${res.data?.refused?.[0]?.message ?? ""}`.trim());
      else if (undoing) toast.success(`Undone. ${message}`);
      else toastWithUndo(message, () => void sendOnCard(done, !on, true));
      onChanged();
    } catch (e) {
      setOnCardLocal(new Set(changing), !on);
      toast.error(controlsError(e, "Couldn't change this."));
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        keys.forEach((k) => n.delete(k));
        return n;
      });
      setBulkBusy(false);
    }
  };

  const picker = (
    <Select variant="outline" className="w-full sm:w-56" value={classId != null ? String(classId) : ""} onValueChange={(v) => onClassChange(Number(v) || null)} disabled={classes.length === 0} aria-label="Class to manage" placeholder="Pick a class">
      {classes.map((c) => (
        <option key={c.class_group_id} value={String(c.class_group_id)}>
          {c.name}
        </option>
      ))}
    </Select>
  );

  if (!classId) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-300 p-6 text-center dark:border-white/15" data-testid="access-pick">
        <Users className="h-7 w-7 text-gray-400" aria-hidden />
        <p className="text-sm text-gray-600 dark:text-gray-400">{classes.length ? "Pick a class to see its students." : "No class with students this term yet."}</p>
        {classes.length ? picker : null}
      </div>
    );
  }

  const chosen = [...selected].filter((id) => students.some((s) => s.student_id === id));
  /** The cards of the chosen students who get one: what a hold applies to. */
  const chosenCards = students.filter((s) => selected.has(s.student_id) && s.card && !offCard(s)).map((s) => s.card!.id);

  return (
    <div data-testid="access-grid">
      <div className="flex flex-wrap items-center gap-2">
        {picker}
        <div className="relative min-w-0 flex-1 basis-48">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a student" aria-label="Search a student" className={`${INPUT} w-full pl-9`} data-testid="access-search" />
        </div>
        <div role="group" aria-label="Show" className="flex gap-1.5">
          {(
            [
              ["all", `All (${students.length})`],
              ["held", `On hold (${heldCount})`],
              ["off", `No card (${offCount})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              data-testid={`access-filter-${k}`}
              onClick={() => setFilter(k)}
              className={`${SMALL_BTN} min-h-10 ${filter === k ? "!border-blue-600 !bg-blue-600 !text-white" : ""}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2" data-testid="access-skeleton">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-2xl" />
          ))}
        </div>
      ) : error || !data ? (
        <div className="mt-4 flex flex-col items-center gap-3 py-6 text-center" data-testid="access-error">
          <AlertCircle className="h-7 w-7 text-red-500" aria-hidden />
          <p className="text-sm text-gray-600 dark:text-gray-400">{error ?? "Couldn't load this class's students."}</p>
          <button type="button" onClick={() => setReload((n) => n + 1)} className={GHOST_BTN}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Try again
          </button>
        </div>
      ) : students.length === 0 ? (
        <div className="mt-4 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-gray-300 p-6 text-center dark:border-white/15" data-testid="access-empty">
          <Users className="h-7 w-7 text-gray-400" aria-hidden />
          <p className="text-sm text-gray-600 dark:text-gray-400">This class has no students you can see this term.</p>
        </div>
      ) : (
        <>
          {!canHold ? (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300" data-testid="access-readonly">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden /> You can see who is on hold. {NO_PERMISSION}.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5">
                <div className="flex items-center gap-0.5">
                  <label htmlFor="access-reason" className={LABEL}>
                    Reason (optional)
                  </label>
                  <InfoTip text="Saved with the next change you make here and shown under the student's name and in the change history while the hold is on." label="About the reason" />
                </div>
                <input id="access-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. School fees to be cleared" className={`${INPUT} w-full`} data-testid="access-reason" />
              </div>
            </div>
          )}

          {canHold && chosen.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 p-3 dark:border-blue-500/30 dark:bg-blue-500/10" data-testid="access-bulk" role="region" aria-label="Change the selected students">
              <span className="mr-1 text-sm font-semibold text-blue-900 dark:text-blue-100">{chosen.length} selected</span>
              <span className="flex gap-1.5">
                <button type="button" disabled={bulkBusy} onClick={() => void sendOnCard(chosen, false)} className={SMALL_BTN} data-testid="bulk-card-off">
                  <UserX className="h-3.5 w-3.5" aria-hidden /> No report card
                </button>
                <button type="button" disabled={bulkBusy} onClick={() => void sendOnCard(chosen, true)} className={SMALL_BTN} data-testid="bulk-card-on">
                  Give a card
                </button>
              </span>
              {KINDS.map((k) => (
                <span key={k} className="flex gap-1.5">
                  <button type="button" disabled={bulkBusy || chosenCards.length === 0} onClick={() => void send(chosenCards, k, true)} className={SMALL_BTN} data-testid={`bulk-hold-${k}`}>
                    Hold {NOUN[k]}
                  </button>
                  <button type="button" disabled={bulkBusy || chosenCards.length === 0} onClick={() => void send(chosenCards, k, false)} className={SMALL_BTN} data-testid={`bulk-allow-${k}`}>
                    Allow {NOUN[k]}
                  </button>
                </span>
              ))}
              <button type="button" onClick={() => setSelected(new Set())} className={`${SMALL_BTN} ml-auto`}>
                Clear
              </button>
            </div>
          ) : null}

          <div className="mt-4" role="table" aria-label="Student access">
            <div role="row" className={`hidden ${COLS} px-3 pb-2 ${LABEL}`}>
              <span role="columnheader">
                {canHold ? (
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-blue-600"
                    checked={allSelected}
                    disabled={selectable.length === 0}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(selectable))}
                    aria-label="Select every student shown"
                    data-testid="access-select-all"
                  />
                ) : null}
              </span>
              <span role="columnheader">Student</span>
              <span role="columnheader" className="text-center">
                Card
              </span>
              <span role="columnheader" className="flex items-center justify-center gap-0.5 text-center">
                {ON_CARD_COPY.label}
                <InfoTip text={ON_CARD_COPY.tip} label={`About: ${ON_CARD_COPY.label}`} />
              </span>
              {KINDS.map((k) => (
                <span key={k} role="columnheader" className="flex items-center justify-center gap-0.5 text-center">
                  {HOLD_COPY[k].label}
                  <InfoTip text={HOLD_COPY[k].tip} label={`About: ${HOLD_COPY[k].label}`} />
                </span>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-gray-300 p-5 text-center text-sm text-gray-600 dark:border-white/15 dark:text-gray-400" data-testid="access-no-match">
                {search.trim() ? "No student matches." : filter === "held" ? "No student of this class is on hold." : filter === "off" ? "Every student of this class gets a report card." : "No student matches."}
              </p>
            ) : (
              <div role="rowgroup" className="space-y-2">
                {shown.map((s) => {
                  const card = s.card;
                  const off = offCard(s);
                  const onHold = !off && held(s);
                  return (
                    <div
                      key={s.student_id}
                      role="row"
                      data-testid={`access-row-${s.student_id}`}
                      data-on-card={off ? "false" : "true"}
                      className={`rounded-2xl border p-3 transition-colors ${COLS} ${off ? "border-dashed border-gray-300 bg-gray-50 dark:border-white/15 dark:bg-white/[0.03]" : onHold ? "border-amber-200 bg-amber-50/50 dark:border-amber-500/30 dark:bg-amber-500/[0.06]" : "border-gray-200 dark:border-white/10"}`}
                    >
                      <span role="cell" className="max-sm:float-left max-sm:mr-3 max-sm:mt-0.5">
                        {canHold ? (
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-blue-600"
                            checked={selected.has(s.student_id)}
                            onChange={() =>
                              setSelected((cur) => {
                                const n = new Set(cur);
                                if (n.has(s.student_id)) n.delete(s.student_id);
                                else n.add(s.student_id);
                                return n;
                              })
                            }
                            aria-label={`Select ${s.name}`}
                            data-testid={`access-select-${s.student_id}`}
                          />
                        ) : null}
                      </span>
                      <div role="cell" className="min-w-0">
                        <p className={`truncate text-sm font-medium ${off ? "text-gray-500 line-through decoration-gray-400 dark:text-gray-400" : "text-gray-900 dark:text-gray-100"}`}>{s.name}</p>
                        {s.registration_number ? <p className="truncate text-xs text-gray-500 dark:text-gray-400">{s.registration_number}</p> : null}
                        {card && onHold && card.holds.reason ? (
                          <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-300" data-testid={`access-reason-${s.student_id}`}>
                            Reason: {card.holds.reason}
                          </p>
                        ) : null}
                      </div>
                      <div role="cell" className="max-sm:mt-2 sm:text-center">
                        {off ? (
                          <span data-testid={`access-off-${s.student_id}`}>
                            <Chip tone="gray">{ON_CARD_COPY.off}</Chip>
                          </span>
                        ) : card ? (
                          <Chip tone={card.status === "published" ? "blue" : "gray"}>{STATUS_LABEL[card.status] ?? card.status}</Chip>
                        ) : (
                          <Chip tone="gray">No card yet</Chip>
                        )}
                      </div>
                      <div role="cell" className="flex items-center justify-between gap-3 max-sm:mt-2 max-sm:min-h-10 sm:justify-center">
                        <span className="flex items-center gap-0.5 text-sm text-gray-700 dark:text-gray-300 sm:hidden">
                          {ON_CARD_COPY.label}
                          <InfoTip text={ON_CARD_COPY.tip} label={`About: ${ON_CARD_COPY.label}`} />
                        </span>
                        <Switch
                          checked={!off}
                          onChange={(on) => void sendOnCard([s.student_id], on)}
                          label={`${ON_CARD_COPY.label}: ${s.name}`}
                          busy={busy.has(`s${s.student_id}:card`)}
                          disabled={!canHold || (!off && card?.status === "published")}
                          disabledReason={!canHold ? NO_PERMISSION : "Published. Unpublish the card first"}
                          testId={`access-card-${s.student_id}`}
                        />
                      </div>
                      {KINDS.map((k) => (
                        <div key={k} role="cell" className="flex items-center justify-between gap-3 max-sm:mt-2 max-sm:min-h-10 sm:justify-center">
                          <span className="flex items-center gap-0.5 text-sm text-gray-700 dark:text-gray-300 sm:hidden">
                            {HOLD_COPY[k].label}
                            <InfoTip text={HOLD_COPY[k].tip} label={`About: ${HOLD_COPY[k].label}`} />
                          </span>
                          <Switch
                            checked={!off && !!card && !card.holds[k]}
                            onChange={(allowed) => card && void send([card.id], k, !allowed)}
                            label={`${HOLD_COPY[k].label}: ${s.name}`}
                            busy={!!card && busy.has(`${card.id}:${k}`)}
                            disabled={off || !card || !canHold}
                            disabledReason={off ? NO_CARD_REASON : !card ? "No card yet" : NO_PERMISSION}
                            testId={`access-${k}-${s.student_id}`}
                          />
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <p className={`mt-3 ${HINT}`}>
            A student with no card yet gets one when the class is opened in the report card workbench. Switch "{ON_CARD_COPY.label}" off for a student who should not be on this term's report cards: they are then not counted anywhere.
          </p>
        </>
      )}
    </div>
  );
}
