/**
 * Subjects on the report card, term by term: one switch per subject per term.
 * A subject that is off for a term counts in nothing built from that term's
 * report card marks; its marks stay saved. Each switch saves on its own.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, BarChart3, BookOpen, CircleSlash, FileText, PauseCircle, PieChart, RotateCcw, Search, Sigma, TrendingUp, Trophy } from "lucide-react";
import { toast } from "react-toastify";
import Select from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import { toastWithUndo } from "../../ui/UndoToast";
import { Switch } from "../controls/primitives";
import { useTermYearSelector } from "../../../hooks/useTermYearSelector";
import { ReportCardControlsApi, controlsError, type SubjectTerms, type TermSubject } from "../../../services/reportCardControlsApi";
import { GHOST_BTN, INPUT, PANEL, SMALL_BTN } from "./parts";

type Filter = "all" | "on" | "off";
const GROUPS: Array<{ key: TermSubject["category"]; label: string }> = [
  { key: "specific", label: "Specific" },
  { key: "general", label: "General" },
  { key: "complementary", label: "Complementary" },
  { key: null, label: "Other" },
];

/** What a subject that is off for a term is left out of. */
const LEFT_OUT = [
  { label: "Totals", icon: Sigma },
  { label: "Class average", icon: BarChart3 },
  { label: "Positions", icon: Trophy },
  { label: "Missing marks", icon: CircleSlash },
  { label: "Completion", icon: PieChart },
  { label: "Performance", icon: TrendingUp },
  { label: "Printed card", icon: FileText },
];

const SEGMENT = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

/** How many of the subjects are on: a ring with the number inside. */
function OnRing({ on, total, active }: { on: number; total: number; active: boolean }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  const share = total > 0 ? on / total : 0;
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" className="flex-none" aria-hidden>
      <circle cx="24" cy="24" r={r} fill="none" strokeWidth="5" className="stroke-gray-200 dark:stroke-white/10" />
      <circle
        cx="24"
        cy="24"
        r={r}
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={`${share * c} ${c}`}
        transform="rotate(-90 24 24)"
        className={`transition-all duration-300 motion-reduce:transition-none ${active ? "stroke-blue-600 dark:stroke-blue-400" : "stroke-blue-300 dark:stroke-blue-500/40"}`}
      />
      <text x="24" y="28.5" textAnchor="middle" className="fill-gray-900 text-[13px] font-bold dark:fill-gray-50">
        {on}
      </text>
    </svg>
  );
}

export default function SubjectTermsPanel({ onSummary }: { onSummary?: (s: { on: number; total: number; term: string } | null) => void }) {
  const sel = useTermYearSelector();
  const { academicYear, term } = sel;
  const termNames = useMemo(() => sel.terms.map((t) => t.name), [sel.terms]);
  const termsKey = termNames.join("|");

  const [data, setData] = useState<SubjectTerms | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const latest = useRef(data);
  latest.current = data;

  useEffect(() => {
    if (!academicYear || !termNames.length) return;
    let live = true;
    setLoading(true);
    setError(null);
    ReportCardControlsApi.subjectTerms({ academic_year: academicYear, terms: termNames })
      .then((d) => live && setData(d))
      .catch((e) => {
        if (!live) return;
        const msg = controlsError(e, "Couldn't load the subjects.");
        setData(null);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [academicYear, termsKey, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const subjects = useMemo(() => data?.subjects ?? [], [data]);
  const total = subjects.length;
  const onIn = (t: string) => subjects.filter((s) => !s.off_terms.includes(t)).length;
  const onNow = term ? onIn(term) : total;
  useEffect(() => {
    onSummary?.(data && term ? { on: onNow, total, term } : null);
  }, [data, term, onNow, total]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Show the change at once; put it back if the server refuses. */
  const apply = (ids: number[], t: string, enabled: boolean) =>
    setData((d) =>
      d
        ? {
            ...d,
            subjects: d.subjects.map((s) =>
              ids.includes(s.subject_id) ? { ...s, off_terms: enabled ? s.off_terms.filter((x) => x !== t) : [...new Set([...s.off_terms, t])] } : s,
            ),
          }
        : d,
    );

  const change = async (ids: number[], t: string, enabled: boolean, undoing = false) => {
    const now = latest.current;
    if (!now || !ids.length) return;
    // Only the ones whose state really changes.
    const wanted = ids.filter((id) => {
      const s = now.subjects.find((x) => x.subject_id === id);
      return s ? s.off_terms.includes(t) === enabled : false;
    });
    if (!wanted.length) return;
    const keys = wanted.map((id) => `${id}:${t}`);
    if (keys.some((k) => busy.has(k))) return;
    setBusy((b) => new Set([...b, ...keys]));
    apply(wanted, t, enabled);
    try {
      const res = await ReportCardControlsApi.saveSubjectTerms({ academic_year: now.academic_year, term: t, subject_ids: wanted, enabled });
      if (undoing) toast.success(`Undone. ${res.message}`);
      else toastWithUndo(res.message, () => void change(wanted, t, !enabled, true));
      if (!enabled && res.frozen_cards > 0) {
        toast.warn(`${res.frozen_cards} approved or published ${res.frozen_cards === 1 ? "card" : "cards"} of ${t} keep what they showed. Return and approve them again to apply this.`);
      }
    } catch (e) {
      apply(wanted, t, !enabled);
      toast.error(controlsError(e, "Couldn't save this change."));
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        keys.forEach((k) => n.delete(k));
        return n;
      });
    }
  };

  const needle = search.trim().toLowerCase();
  const shown = subjects.filter((s) => {
    if (needle && !`${s.name} ${s.code ?? ""}`.toLowerCase().includes(needle)) return false;
    if (filter === "all" || !term) return true;
    return (filter === "off") === s.off_terms.includes(term);
  });
  const grouped = data?.builder === "tvet" ? GROUPS.map((g) => ({ ...g, all: subjects.filter((s) => s.category === g.key), list: shown.filter((s) => s.category === g.key) })).filter((g) => g.list.length) : [{ key: null, label: "", all: subjects, list: shown }];

  const cols = { gridTemplateColumns: `minmax(0, 1fr) repeat(${Math.max(1, termNames.length)}, 4rem)` };
  const tint = (t: string) => (t === term ? "bg-blue-50 dark:bg-blue-500/10" : "");

  return (
    <section id="rc-subjects" aria-labelledby="rc-subjects-title" className={`${PANEL} space-y-5 p-4 sm:p-6`} data-testid="subject-terms">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
          <BookOpen className="h-5 w-5" aria-hidden />
        </span>
        <h2 id="rc-subjects-title" className="min-w-0 flex-1 basis-40 text-base font-semibold text-gray-900 dark:text-gray-50">
          Subjects on the card
        </h2>
        <Select variant="outline" className="w-full sm:w-44" value={academicYear} onValueChange={sel.setAcademicYear} disabled={sel.loading || sel.years.length === 0} aria-label="Academic year">
          {sel.years.map((y) => (
            <option key={y.name} value={y.name}>
              {y.name}
            </option>
          ))}
        </Select>
      </div>

      {loading || sel.loading || !termNames.length ? (
        <div className="space-y-4" data-testid="subject-terms-skeleton">
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[4.5rem] rounded-2xl" />
            ))}
          </div>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full rounded-xl" />
          ))}
        </div>
      ) : error || !data ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center" data-testid="subject-terms-error">
          <AlertCircle className="h-7 w-7 text-red-500" aria-hidden />
          <p className="text-sm text-gray-600 dark:text-gray-400">{error ?? "Couldn't load the subjects."}</p>
          <button type="button" onClick={() => setReload((n) => n + 1)} className={GHOST_BTN}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Try again
          </button>
        </div>
      ) : total === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-gray-300 p-8 text-center dark:border-white/15" data-testid="subject-terms-empty">
          <BookOpen className="h-7 w-7 text-gray-400" aria-hidden />
          <p className="text-sm text-gray-600 dark:text-gray-400">No subject is assigned to a class this year yet.</p>
        </div>
      ) : (
        <>
          {/* Pick the term: a ring per term shows how many subjects are on */}
          <div role="group" aria-label="Term" className="grid gap-3 sm:grid-cols-3">
            {termNames.map((t, i) => {
              const active = t === term;
              const on = onIn(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  data-testid={`term-card-${i}`}
                  onClick={() => sel.setTerm(t)}
                  className={`flex min-h-[4.5rem] items-center gap-3 rounded-2xl border px-4 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    active ? "border-blue-500 bg-blue-50 dark:border-blue-400/70 dark:bg-blue-500/10" : "border-gray-200 hover:border-blue-300 dark:border-white/10 dark:hover:border-blue-400/40"
                  }`}
                >
                  <OnRing on={on} total={total} active={active} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-gray-900 dark:text-gray-50">{t}</span>
                    <span className="block text-xs tabular-nums text-gray-600 dark:text-gray-400">
                      {on} of {total} on
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a subject" aria-label="Find a subject" className={`${INPUT} w-full pl-9`} data-testid="subjects-search" />
            </div>
            <div role="group" aria-label="Show" className="flex gap-1 rounded-full border border-gray-200 bg-gray-50 p-1 dark:border-white/10 dark:bg-white/[0.04]">
              {(
                [
                  ["all", "All", total],
                  ["on", "On", onNow],
                  ["off", "Off", total - onNow],
                ] as const
              ).map(([k, label, n]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={filter === k}
                  data-testid={`subjects-filter-${k}`}
                  onClick={() => setFilter(k)}
                  className={`${SEGMENT} ${filter === k ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-blue-50 hover:text-blue-700 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-blue-300"}`}
                >
                  {label}
                  <span className="text-xs tabular-nums opacity-80">{n}</span>
                </button>
              ))}
            </div>
          </div>

          <div data-testid="subject-grid">
            <div className="grid items-stretch" style={cols}>
              <span />
              {termNames.map((t, i) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => sel.setTerm(t)}
                  title={t}
                  className={`min-h-9 truncate rounded-t-2xl px-1 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${tint(t)} ${t === term ? "text-blue-700 dark:text-blue-300" : "text-gray-500 dark:text-gray-400"}`}
                >
                  {/^term\s/i.test(t) ? `T${i + 1}` : t}
                </button>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-gray-300 p-5 text-center text-sm text-gray-600 dark:border-white/15 dark:text-gray-400" data-testid="subjects-no-match">
                No subject matches.
              </p>
            ) : null}
            {grouped.map((g) => {
              const onInGroup = term ? g.all.filter((s) => !s.off_terms.includes(term)).length : g.all.length;
              return (
                <div key={g.label || "all"}>
                  {g.label ? (
                    <div className="grid items-stretch" style={cols}>
                      <div className="flex min-w-0 items-center gap-2 pb-1 pr-2 pt-3">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">{g.label}</span>
                        <span className="rounded-full border border-blue-200 px-2 text-[11px] font-bold tabular-nums text-blue-700 dark:border-blue-500/30 dark:text-blue-300">
                          {onInGroup} / {g.all.length}
                        </span>
                        <span className="h-px min-w-2 flex-1 bg-gray-100 dark:bg-white/10" />
                        {term ? (
                          <button
                            type="button"
                            className={SMALL_BTN}
                            data-testid={`group-toggle-${g.key ?? "other"}`}
                            onClick={() => void change(g.all.map((s) => s.subject_id), term, onInGroup < g.all.length)}
                          >
                            {onInGroup < g.all.length ? "All on" : "All off"}
                          </button>
                        ) : null}
                      </div>
                      {termNames.map((t) => (
                        <span key={t} className={tint(t)} />
                      ))}
                    </div>
                  ) : null}
                  {g.list.map((s) => {
                    const offNow = !!term && s.off_terms.includes(term);
                    const paused = offNow ? (s.mapped[term] ?? 0) : 0;
                    return (
                      <div key={s.subject_id} className="grid items-stretch" style={cols} data-testid={`subject-row-${s.subject_id}`}>
                        <div className="flex min-h-12 min-w-0 items-center gap-2.5 pr-2">
                          <span className={`h-2 w-2 flex-none rounded-full ${offNow ? "bg-gray-300 dark:bg-white/20" : "bg-blue-600 dark:bg-blue-400"}`} aria-hidden />
                          <span className={`min-w-0 truncate text-sm font-semibold ${offNow ? "text-gray-400 dark:text-gray-500" : "text-gray-900 dark:text-gray-100"}`} title={s.code ? `${s.name} (${s.code})` : s.name}>
                            {s.name}
                          </span>
                          {paused > 0 ? (
                            <span
                              data-testid={`subject-paused-${s.subject_id}`}
                              title="These assessments and their marks stay saved. They count again when the subject is switched on."
                              className="inline-flex flex-none items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                            >
                              <PauseCircle className="h-3 w-3" aria-hidden />
                              {paused} paused
                            </span>
                          ) : null}
                        </div>
                        {termNames.map((t, i) => (
                          <div key={t} className={`grid place-items-center ${tint(t)}`}>
                            <Switch
                              size="sm"
                              checked={!s.off_terms.includes(t)}
                              busy={busy.has(`${s.subject_id}:${t}`)}
                              label={`${s.name}, ${t}`}
                              testId={`subject-switch-${s.subject_id}-${i}`}
                              onChange={(next) => void change([s.subject_id], t, next)}
                            />
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <div className="grid" style={cols} aria-hidden>
              <span />
              {termNames.map((t) => (
                <span key={t} className={`h-3 rounded-b-2xl ${tint(t)}`} />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4 dark:border-panel-line" data-testid="subjects-left-out">
            <span className="inline-flex items-center gap-2 pr-1 text-xs font-bold text-gray-700 dark:text-gray-300">
              <span className="inline-flex h-5 w-9 items-center rounded-full bg-gray-300 dark:bg-white/20" aria-hidden>
                <span className="ml-1 h-3.5 w-3.5 rounded-full bg-white" />
              </span>
              Off leaves it out of
            </span>
            {LEFT_OUT.map(({ label, icon: Icon }) => (
              <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 dark:border-white/10 dark:text-gray-300">
                <Icon className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden />
                {label}
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
