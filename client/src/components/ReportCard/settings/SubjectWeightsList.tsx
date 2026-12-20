/**
 * Every subject's own weight on the report card, editable in place.
 *   TVET    the module's weight, kept on the subject in Amashuri: each mark of
 *           the module is out of it, so a heavier module counts for more.
 *   Normal  the subject's weight in the overall average (1 unless set).
 * Type a weight and press Enter (or leave the field) to save it; Reset goes
 * back to the default. A bar shows each weight against the heaviest.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, RotateCcw, Scale, Search } from "lucide-react";
import { toast } from "react-toastify";
import { Skeleton } from "../../ui/Skeleton";
import { toastWithUndo } from "../../ui/UndoToast";
import { ReportCardControlsApi, controlsError, type SubjectWeights, type WeightSubject } from "../../../services/reportCardControlsApi";
import { parseWeight, showWeight, weightProblem } from "../templates/subjectWeights";
import { GHOST_BTN, INPUT, SMALL_BTN } from "./parts";

const SOURCE: Record<WeightSubject["source"], { label: string; tone: string }> = {
  mis: { label: "From Amashuri", tone: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300" },
  school: { label: "Set by your school", tone: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300" },
  default: { label: "Default", tone: "border-gray-200 bg-gray-50 text-gray-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-400" },
};

const SHOWN = 8;

export default function SubjectWeightsList({ onSummary }: { onSummary?: (s: { own: number; total: number } | null) => void }) {
  const [data, setData] = useState<SubjectWeights | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const latest = useRef(data);
  latest.current = data;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    ReportCardControlsApi.subjectWeights(null)
      .then((d) => live && setData(d))
      .catch((e) => {
        if (!live) return;
        setData(null);
        setError(controlsError(e, "Couldn't load the weights."));
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [reload]);

  const subjects = useMemo(() => data?.subjects ?? [], [data]);
  const own = subjects.filter((s) => s.source !== "default").length;
  useEffect(() => {
    onSummary?.(data ? { own, total: subjects.length } : null);
  }, [data, own, subjects.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const tvet = data?.builder === "tvet";
  const limits = data?.limits ?? { min: 1, max: 1000, step: 1 };
  const heaviest = Math.max(1, ...subjects.map((s) => s.weight));

  const patch = (id: number, p: Partial<WeightSubject>) => setData((d) => (d ? { ...d, subjects: d.subjects.map((s) => (s.subject_id === id ? { ...s, ...p } : s)) } : d));

  /** Save one weight (null = back to the default): shown at once, rolled back if refused. */
  const save = async (before: WeightSubject, weight: number | null, undoing = false) => {
    const d = latest.current;
    if (!d || busy.has(before.subject_id)) return;
    const id = before.subject_id;
    const optimistic: Partial<WeightSubject> = tvet
      ? { weight: weight ?? d.default_weight, source: weight != null ? "mis" : "default", mis_weight: weight, override: null }
      : { weight: weight ?? d.default_weight, source: weight != null ? "school" : "default", override: weight };
    patch(id, optimistic);
    setTyped((t) => {
      const n = { ...t };
      delete n[id];
      return n;
    });
    setBusy((b) => new Set(b).add(id));
    try {
      let after: WeightSubject = { ...before, ...optimistic };
      if (tvet) {
        const r = await ReportCardControlsApi.saveModuleWeight(id, weight);
        after = { ...after, weight: r.weight, source: r.source };
      } else {
        const r = await ReportCardControlsApi.saveSubjectWeight(id, weight);
        after = { ...after, weight: r.weight };
      }
      patch(id, after);
      const label = before.name;
      if (undoing) toast.success(`${label}: weight back to ${showWeight(after.weight)}.`);
      else {
        const back = before.source === "default" ? null : before.weight;
        toastWithUndo(weight == null ? `${label}: back to the default weight (${showWeight(after.weight)}).` : `${label}: weight ${showWeight(after.weight)} saved${tvet ? " in Amashuri" : ""}.`, () => void save(after, back, true));
      }
    } catch (e) {
      patch(id, before);
      toast.error(controlsError(e, "Couldn't save the weight. Nothing was changed."));
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(id);
        return n;
      });
    }
  };

  const commit = (s: WeightSubject) => {
    const text = typed[s.subject_id];
    if (text == null) return;
    const problem = weightProblem(text, limits, !!tvet);
    if (problem) return; // stays typed and marked wrong until fixed
    const n = parseWeight(text, limits, !!tvet);
    if (n == null || n === s.weight) {
      setTyped((t) => {
        const next = { ...t };
        delete next[s.subject_id];
        return next;
      });
      return;
    }
    void save(s, n);
  };

  if (loading) {
    return (
      <div className="space-y-2" data-testid="weights-skeleton">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center" data-testid="weights-error">
        <AlertCircle className="h-7 w-7 text-red-500" aria-hidden />
        <p className="text-sm text-gray-600 dark:text-gray-400">{error ?? "Couldn't load the weights."}</p>
        <button type="button" onClick={() => setReload((n) => n + 1)} className={GHOST_BTN}>
          <RotateCcw className="h-4 w-4" aria-hidden /> Try again
        </button>
      </div>
    );
  }
  if (!subjects.length) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-gray-300 p-6 text-center dark:border-white/15" data-testid="weights-empty">
        <Scale className="h-6 w-6 text-gray-400" aria-hidden />
        <p className="text-sm text-gray-600 dark:text-gray-400">No subject to weigh yet.</p>
      </div>
    );
  }

  const needle = search.trim().toLowerCase();
  const matching = subjects.filter((s) => !needle || `${s.name} ${s.code ?? ""}`.toLowerCase().includes(needle));
  const shown = all || needle ? matching : matching.slice(0, SHOWN);

  return (
    <div data-testid="weights-list">
      {subjects.length > SHOWN ? (
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tvet ? "Find a module" : "Find a subject"} aria-label={tvet ? "Find a module" : "Find a subject"} className={`${INPUT} w-full pl-9`} data-testid="weights-search" />
        </div>
      ) : null}
      <ul className="divide-y divide-gray-100 dark:divide-white/5">
        {shown.map((s) => {
          const text = typed[s.subject_id];
          const problem = text != null ? weightProblem(text, limits, !!tvet) : null;
          const src = SOURCE[s.source];
          return (
            <li key={s.subject_id} className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(4rem,9rem)_5.5rem_4.5rem]" data-testid={`weight-row-${s.subject_id}`}>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100" title={s.code ? `${s.name} (${s.code})` : s.name}>
                  {s.name}
                </p>
                <span className={`mt-0.5 inline-flex rounded-full border px-2 text-[11px] font-semibold ${src.tone}`} data-testid={`weight-source-${s.subject_id}`}>
                  {src.label}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10 max-sm:hidden" aria-hidden>
                <div className="h-full rounded-full bg-blue-600 transition-all duration-300 motion-reduce:transition-none dark:bg-blue-500" style={{ width: `${Math.max(4, (s.weight / heaviest) * 100)}%` }} />
              </div>
              <div>
                <input
                  type="number"
                  inputMode="decimal"
                  min={limits.min}
                  max={limits.max}
                  step={limits.step}
                  value={text ?? showWeight(s.weight)}
                  disabled={busy.has(s.subject_id)}
                  aria-label={`Weight of ${s.name}`}
                  aria-invalid={!!problem}
                  title={problem ?? undefined}
                  data-testid={`weight-input-${s.subject_id}`}
                  onChange={(e) => setTyped((t) => ({ ...t, [s.subject_id]: e.target.value }))}
                  onBlur={() => commit(s)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commit(s);
                    if (e.key === "Escape")
                      setTyped((t) => {
                        const n = { ...t };
                        delete n[s.subject_id];
                        return n;
                      });
                  }}
                  className={`${INPUT} w-full text-right font-semibold tabular-nums ${problem ? "border-red-400 focus:border-red-500 focus:ring-red-500/25 dark:border-red-400/60" : ""}`}
                />
              </div>
              <div className="max-sm:col-span-2 max-sm:justify-self-end">
                {s.source !== "default" ? (
                  <button type="button" className={SMALL_BTN} disabled={busy.has(s.subject_id)} onClick={() => void save(s, null)} data-testid={`weight-reset-${s.subject_id}`} title={`Back to the default (${showWeight(data.default_weight)})`}>
                    Reset
                  </button>
                ) : null}
              </div>
              {problem ? (
                <p className="col-span-full text-xs text-red-700 dark:text-red-300" role="alert">
                  {problem}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {!needle && matching.length > SHOWN ? (
        <button type="button" className={`${SMALL_BTN} mt-3`} onClick={() => setAll((v) => !v)} data-testid="weights-more">
          {all ? "Show fewer" : `Show all ${matching.length}`}
        </button>
      ) : null}
      {needle && !matching.length ? <p className="py-4 text-center text-sm text-gray-600 dark:text-gray-400">No match.</p> : null}
    </div>
  );
}
