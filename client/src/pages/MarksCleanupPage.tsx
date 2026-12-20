import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { BookOpen, CalendarClock, Check, ClipboardList, Eraser, ExternalLink, FileText, Inbox, Lock, PencilLine, RefreshCw, RotateCcw, Search, Sparkles, Undo2, UserRound } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import EmptyState from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/Skeleton";
import { Select } from "../components/ui/Select";
import { toastWithUndo } from "../components/ui/UndoToast";
import { Ring, Segmented } from "../components/ReportCard/workbench/parts";
import { useCountUp } from "../components/ReportCard/cycles/useCountUp";
import { apiMessage } from "../services/reportCardWorkflowApi";
import { MarksCleanupApi, type CleanupKind, type CleanupList, type CleanupOutcome, type CleanupPick, type EmptyAssessment } from "../services/marksCleanupApi";

/**
 * Empty assessments (super admins): quizzes, assignments and recorded-marks
 * assessments of the selected term that no student has a mark on. Each still
 * asks every student for a mark, so it lowers completion and shows as
 * "marks missing". Pick them and remove them from every count; a removed one
 * can be put back from the Removed tab.
 */

const TEXT = "text-text-primary-light dark:text-text-primary-dark";
const MUTED = "text-text-secondary-light dark:text-text-secondary-dark";
const CARD = "rounded-3xl border border-gray-200 bg-white dark:border-panel-line dark:bg-panel-dark";

const KIND: Record<CleanupKind, { label: string; plural: string; icon: typeof FileText }> = {
  quiz: { label: "Quiz", plural: "Quizzes", icon: ClipboardList },
  assignment: { label: "Assignment", plural: "Assignments", icon: FileText },
  manual: { label: "Recorded marks", plural: "Recorded marks", icon: PencilLine },
};
const KINDS: CleanupKind[] = ["quiz", "assignment", "manual"];

const keyOf = (x: CleanupPick) => `${x.kind}:${x.id}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null);

type Tab = "empty" | "removed";
type KindFilter = "all" | CleanupKind;

function Figure({ icon, value, label, testId }: { icon: ReactNode; value: number; label: string; testId: string }) {
  const shown = useCountUp(value);
  return (
    <div data-testid={testId} className="min-w-0 rounded-2xl border border-gray-200 px-3 py-2.5 dark:border-panel-line">
      <span className="flex items-center gap-2">
        <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">{icon}</span>
        <span className={`min-w-0 truncate text-[11px] ${MUTED}`}>{label}</span>
      </span>
      <span className={`mt-1.5 block text-xl font-semibold tabular-nums leading-tight ${TEXT}`}>{shown.toLocaleString()}</span>
    </div>
  );
}

function Tag({ tone, icon, children }: { tone: "blue" | "warn" | "gray"; icon?: ReactNode; children: ReactNode }) {
  const cls =
    tone === "warn"
      ? "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300"
      : tone === "blue"
        ? "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
        : `bg-gray-100 dark:bg-white/[0.06] ${MUTED}`;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>
      {icon}
      {children}
    </span>
  );
}

export default function MarksCleanupPage() {
  const [data, setData] = useState<CleanupList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("empty");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");
  const [subject, setSubject] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState<Set<string>>(new Set());

  const load = useCallback(async (manual = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await MarksCleanupApi.list();
      setData(res);
      // A pick that is no longer in the list is dropped.
      setPicked((p) => new Set([...p].filter((k) => res.items.some((i) => keyOf(i) === k && !i.locked))));
      if (manual) toast.success("The list is up to date.");
    } catch (e) {
      const msg = apiMessage(e, "Couldn't load the empty assessments.");
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const subjects = useMemo(() => [...new Map(items.map((i) => [i.subject_id, i.subject_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [items]);
  const searched = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(
      (i) =>
        (!subject || String(i.subject_id) === subject) &&
        (!needle || `${i.title} ${i.subject_name} ${i.subject_code ?? ""} ${i.created_by ?? ""} ${i.teachers.join(" ")}`.toLowerCase().includes(needle)),
    );
  }, [items, q, subject]);
  const shown = useMemo(() => (kind === "all" ? searched : searched.filter((i) => i.kind === kind)), [searched, kind]);
  // "Select all" takes the finished ones only: one that is not due yet may simply not have been sat.
  const selectable = shown.filter((i) => !i.locked && i.closed);
  const allPicked = selectable.length > 0 && selectable.every((i) => picked.has(keyOf(i)));
  const pickedItems = items.filter((i) => picked.has(keyOf(i)));
  const pickedMarks = pickedItems.reduce((n, i) => n + (i.expected ?? 0), 0);
  const pickedWork = pickedItems.filter((i) => i.submissions > 0).length;
  const maxExpected = Math.max(1, ...items.map((i) => i.expected ?? 0));

  const toggle = (i: EmptyAssessment) =>
    setPicked((p) => {
      const n = new Set(p);
      const k = keyOf(i);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const toggleAll = () =>
    setPicked((p) => {
      const n = new Set(p);
      for (const i of selectable) {
        if (allPicked) n.delete(keyOf(i));
        else n.add(keyOf(i));
      }
      return n;
    });

  const report = (out: CleanupOutcome, doneText: (n: number) => string, undo?: () => void) => {
    if (out.done.length) {
      if (undo) toastWithUndo(doneText(out.done.length), undo);
      else toast.success(doneText(out.done.length));
    }
    if (out.refused.length) {
      const first = out.refused[0];
      toast.warning(`${plural(out.refused.length, "assessment")} left as ${out.refused.length === 1 ? "it is" : "they are"}${first.title ? ` (${first.title})` : ""}: ${first.reason}`);
    }
  };

  const restore = async (picks: CleanupPick[], quiet = false) => {
    setRestoring((r) => new Set([...r, ...picks.map(keyOf)]));
    try {
      const out = await MarksCleanupApi.restore(picks);
      report(out, (n) => (quiet ? `${plural(n, "assessment")} put back.` : `${plural(n, "assessment")} put back: ${n === 1 ? "it counts" : "they count"} again.`));
      await load();
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't put the assessment back. Nothing was changed."));
    } finally {
      setRestoring((r) => {
        const n = new Set(r);
        for (const p of picks) n.delete(keyOf(p));
        return n;
      });
    }
  };

  const remove = async () => {
    const picks: CleanupPick[] = pickedItems.map((i) => ({ kind: i.kind, id: i.id }));
    setConfirm(false);
    setBusy(true);
    try {
      const out = await MarksCleanupApi.remove(picks);
      const done = out.done.map((d) => ({ kind: d.kind, id: d.id }));
      report(out, (n) => `${plural(n, "assessment")} removed from every count.`, done.length ? () => void restore(done, true) : undefined);
      setPicked(new Set());
      await load();
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't remove the assessments. Nothing was changed."));
    } finally {
      setBusy(false);
    }
  };

  const total = data?.totals.empty ?? 0;
  const removedCount = data?.removed.length ?? 0;
  const cleanPct = total + removedCount ? Math.round((removedCount / (total + removedCount)) * 100) : 100;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHeader
        back={{ to: "/report-cards", label: "Back to report cards" }}
        breadcrumb={[{ label: "Report cards", to: "/report-cards" }, { label: "Empty assessments" }]}
        title="Empty assessments"
        icon={<Eraser className="h-6 w-6 text-blue-600" aria-hidden="true" />}
        description="No student has a mark on these. Remove them so they stop counting."
        meta={
          data?.term ? (
            <Tag tone="blue" icon={<CalendarClock className="h-3 w-3" aria-hidden="true" />}>
              {data.term} · {data.academic_year}
            </Tag>
          ) : undefined
        }
        actions={
          <Button variant="secondary" size="sm" onClick={() => void load(true)} loading={loading} aria-label="Refresh" className="rounded-full">
            <RefreshCw className="h-4 w-4" />
          </Button>
        }
      />

      {error && !data ? (
        <EmptyState
          title="Couldn't load the empty assessments"
          description={error}
          action={
            <Button size="sm" className="rounded-full" onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      ) : !data ? (
        <div className="space-y-4" aria-busy="true" data-testid="cleanup-loading">
          <Skeleton className="h-32 w-full rounded-3xl" />
          <Skeleton className="h-12 w-full rounded-full" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-3xl" />
          ))}
        </div>
      ) : (
        <>
          {/* What the empty ones cost */}
          <section className={`${CARD} flex flex-wrap items-center gap-4 p-4 sm:p-5`} data-testid="cleanup-summary">
            <Ring pct={cleanPct} size={84} stroke={7} label={`${cleanPct}% cleaned up`}>
              {total === 0 ? <Check className="h-7 w-7 text-blue-600 dark:text-blue-400" aria-hidden="true" /> : <span className={`text-lg font-bold tabular-nums ${TEXT}`}>{total}</span>}
            </Ring>
            <div className="grid min-w-0 flex-1 basis-72 grid-cols-2 gap-2 sm:grid-cols-4">
              <Figure testId="figure-empty" icon={<Inbox className="h-3.5 w-3.5" aria-hidden="true" />} value={total} label="Empty" />
              <Figure testId="figure-marks" icon={<PencilLine className="h-3.5 w-3.5" aria-hidden="true" />} value={data.totals.marks_expected} label="Marks they ask for" />
              <Figure testId="figure-subjects" icon={<BookOpen className="h-3.5 w-3.5" aria-hidden="true" />} value={data.totals.subjects} label="Subjects" />
              <Figure testId="figure-removed" icon={<Eraser className="h-3.5 w-3.5" aria-hidden="true" />} value={removedCount} label="Removed" />
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented<Tab>
              label="Which list"
              testId="cleanup-tab"
              value={tab}
              onChange={setTab}
              options={[
                ["empty", `Empty ${total}`],
                ["removed", `Removed ${removedCount}`],
              ]}
            />
            {tab === "empty" && total > 0 && (
              <label className="relative min-w-0 flex-1 basis-56 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary-light" aria-hidden="true" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Find an assessment, subject or teacher"
                  aria-label="Find an assessment, subject or teacher"
                  className="w-full rounded-full border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-panel-line dark:bg-panel-dark"
                />
              </label>
            )}
          </div>

          {tab === "empty" ? (
            total === 0 ? (
              <div className={`${CARD} p-2`}>
                <EmptyState title="Nothing to clean up" description="Every assessment of this term has at least one mark." icon={<Sparkles className="h-6 w-6 text-blue-600" aria-hidden="true" />} />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of assessment">
                    {(["all", ...KINDS] as KindFilter[]).map((k) => {
                      const n = k === "all" ? searched.length : searched.filter((i) => i.kind === k).length;
                      const Icon = k === "all" ? Inbox : KIND[k].icon;
                      return (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={kind === k}
                          onClick={() => setKind(k)}
                          data-testid={`kind-${k}`}
                          className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-2.5 pr-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                            kind === k
                              ? "border-blue-600 bg-blue-600 text-white"
                              : "border-gray-200 text-text-secondary-light hover:border-blue-400 hover:text-blue-700 dark:border-panel-line dark:text-text-secondary-dark dark:hover:border-blue-400/60 dark:hover:text-blue-300"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          {k === "all" ? "All" : KIND[k].plural}
                          <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold tabular-nums ${kind === k ? "bg-white/20" : "bg-gray-100 dark:bg-white/10"}`}>{n}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="ml-auto w-full min-w-0 overflow-hidden rounded-full sm:w-64">
                    <Select value={subject} onValueChange={setSubject} size="sm" aria-label="Subject" className="w-full">
                      <option value="">All subjects</option>
                      {subjects.map(([id, name]) => (
                        <option key={id} value={String(id)}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {shown.length === 0 ? (
                  <EmptyState
                    title="No assessment matches"
                    description="Change the search or the filters."
                    action={
                      <Button
                        size="sm"
                        variant="secondary"
                        className="rounded-full"
                        onClick={() => {
                          setQ("");
                          setKind("all");
                          setSubject("");
                        }}
                      >
                        Show all
                      </Button>
                    }
                  />
                ) : (
                  <section className={`${CARD} overflow-hidden`} data-testid="cleanup-list">
                    <label className={`flex cursor-pointer items-center gap-3 border-b border-gray-200 px-4 py-3 text-sm font-medium dark:border-panel-line ${TEXT}`}>
                      <input type="checkbox" checked={allPicked} onChange={toggleAll} disabled={!selectable.length} data-testid="pick-all" className="h-4 w-4 rounded accent-blue-600" />
                      Select all {selectable.length}
                      {shown.length - selectable.length > 0 && <span className={`text-xs font-normal ${MUTED}`}>· {shown.length - selectable.length} locked or not due yet</span>}
                    </label>
                    <ul>
                      {shown.map((i, index) => {
                        const k = keyOf(i);
                        const on = picked.has(k);
                        const Icon = KIND[i.kind].icon;
                        const expected = i.expected ?? 0;
                        return (
                          <li
                            key={k}
                            data-testid={`row-${i.kind}-${i.id}`}
                            style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}
                            className={`rc-rise flex flex-wrap items-start gap-x-3 gap-y-2 border-b border-gray-100 px-4 py-3 last:border-b-0 dark:border-white/5 ${on ? "bg-blue-50/70 dark:bg-blue-500/10" : ""}`}
                          >
                            <input
                              type="checkbox"
                              checked={on}
                              disabled={i.locked}
                              onChange={() => toggle(i)}
                              aria-label={`Select ${i.title}`}
                              className="mt-1 h-4 w-4 flex-none rounded accent-blue-600 disabled:opacity-40"
                            />
                            <span className="mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300" title={KIND[i.kind].label}>
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1 basis-40">
                              <p className={`break-words text-sm font-semibold ${TEXT}`}>{i.title}</p>
                              <p className={`break-words text-xs ${MUTED}`}>
                                {[i.subject_code, i.subject_name, i.class_groups.join(", ")].filter(Boolean).join(" · ")}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <Tag tone="gray">{KIND[i.kind].label}</Tag>
                                {i.state === "draft" && <Tag tone="warn">Draft, still on cards</Tag>}
                                {i.state === "removed" && <Tag tone="warn">Removed, still on cards</Tag>}
                                {i.category && <Tag tone="blue">{i.category}</Tag>}
                                {(i.created_by || i.teachers.length > 0) && (
                                  <Tag tone="gray" icon={<UserRound className="h-3 w-3" aria-hidden="true" />}>
                                    {i.created_by ?? i.teachers.join(", ")}
                                  </Tag>
                                )}
                                {day(i.at ?? i.created_at) && (
                                  <Tag tone="gray" icon={<CalendarClock className="h-3 w-3" aria-hidden="true" />}>
                                    {day(i.at ?? i.created_at)}
                                  </Tag>
                                )}
                                {!i.closed && <Tag tone="gray">Not due yet</Tag>}
                                {i.submissions > 0 && (
                                  <Tag tone="warn" icon={<Inbox className="h-3 w-3" aria-hidden="true" />}>
                                    {i.submissions} handed in, not marked
                                  </Tag>
                                )}
                                {i.locked && (
                                  <Tag tone="warn" icon={<Lock className="h-3 w-3" aria-hidden="true" />}>
                                    On an approved card
                                  </Tag>
                                )}
                              </div>
                            </div>
                            <div className="flex basis-full flex-row items-center justify-between gap-3 pl-[4.25rem] sm:basis-auto sm:flex-none sm:flex-col sm:items-end sm:gap-1.5 sm:pl-0">
                              <span className={`text-sm font-semibold tabular-nums ${expected ? "text-orange-600 dark:text-orange-300" : MUTED}`} title="Marks this assessment asks for">
                                {expected ? `${expected} missing` : "—"}
                              </span>
                              <span className="block h-1.5 w-20 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10" aria-hidden="true">
                                <span className="block h-full rounded-full bg-orange-400 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(expected / maxExpected) * 100}%` }} />
                              </span>
                              <Link to={i.url} className="inline-flex items-center gap-1 rounded-full px-1 text-[11px] font-medium text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-300">
                                Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </Link>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
              </>
            )
          ) : removedCount === 0 ? (
            <div className={`${CARD} p-2`}>
              <EmptyState title="Nothing removed this term" description="Assessments you remove are listed here, and can be put back." />
            </div>
          ) : (
            <section className={`${CARD} overflow-hidden`} data-testid="removed-list">
              <ul>
                {data.removed.map((r) => {
                  const k = keyOf(r);
                  const Icon = KIND[r.kind].icon;
                  return (
                    <li key={k} data-testid={`removed-${r.kind}-${r.id}`} className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3 last:border-b-0 dark:border-white/5">
                      <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-400" title={KIND[r.kind].label}>
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1 basis-48">
                        <p className={`break-words text-sm font-semibold ${TEXT}`}>{r.title}</p>
                        <p className={`break-words text-xs ${MUTED}`}>
                          {[r.subject_name, r.removed_by_name ? `removed by ${r.removed_by_name}` : null, day(r.removed_at)].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <Button size="sm" variant="secondary" className="rounded-full" loading={restoring.has(k)} onClick={() => void restore([{ kind: r.kind, id: r.id }])} data-testid={`restore-${r.kind}-${r.id}`}>
                        <Undo2 className="h-4 w-4" /> Put back
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {/* The action, once something is picked */}
      {picked.size > 0 && (
        <div className="rc-rise sticky bottom-3 z-30 rounded-3xl border border-blue-500 bg-white px-4 py-3 dark:border-blue-400/70 dark:bg-panel-dark" data-testid="cleanup-bar">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={`text-sm ${TEXT}`}>
              <b className="tabular-nums">{picked.size}</b> selected
              <span className={`ml-2 ${MUTED}`}>· {pickedMarks.toLocaleString()} missing marks cleared</span>
            </p>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setPicked(new Set())} disabled={busy}>
                <RotateCcw className="h-4 w-4" /> Clear
              </Button>
              <Button size="sm" className="rounded-full" onClick={() => setConfirm(true)} loading={busy} data-testid="cleanup-remove">
                <Eraser className="h-4 w-4" /> Remove from counting
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm}
        title={`Remove ${plural(picked.size, "assessment")}?`}
        description={`${picked.size === 1 ? "It stops" : "They stop"} counting on dashboards, reminders and report cards, and students no longer see ${picked.size === 1 ? "it" : "them"}.${
          pickedWork ? ` ${plural(pickedWork, "assessment")} ${pickedWork === 1 ? "has" : "have"} work handed in that was never marked.` : ""
        } You can put ${picked.size === 1 ? "it" : "them"} back from the Removed tab.`}
        confirmLabel="Remove"
        danger
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
