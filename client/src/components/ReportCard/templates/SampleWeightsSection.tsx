import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Lock, RotateCcw } from "lucide-react";
import { toast } from "react-toastify";
import { Skeleton } from "../../ui/Skeleton";
import { toastWithUndo } from "../../ui/UndoToast";
import { InfoTip } from "../controls/primitives";
import TemplateCanvas from "./TemplateCanvas";
import SampleClassPicker, { type SamplePick } from "./SampleClassPicker";
import { WEIGHT_CHIP_CSS, WeightChip, WeightPopover } from "./SubjectWeightEditor";
import { sampleNormalDocument, sampleOverall, sampleTvetDocument } from "./sampleDocuments";
import { parseWeight, showWeight, weightProblem, weightShares } from "./subjectWeights";
import { SampleWeightsContext, type SampleWeightSlot } from "./types";
import type { DocumentSubject, ReportCardBuilderKind, ReportCardDocument } from "../../../services/reportCardApi";
import { ReportCardControlsApi, controlsError, type SubjectWeights, type WeightSubject } from "../../../services/reportCardControlsApi";

/**
 * The sample card with its weights editable on it (templates page): pick
 * what the sample lists (example subjects, every subject, or a class's own),
 * then click a subject's weight on the card to change it. The card
 * recalculates while a weight is being tried; saving is optimistic with Undo.
 *
 *   Normal  the subject's weight in the overall average, kept by the school.
 *   TVET    the module's weight, kept in Amashuri (needs the right to manage
 *           modules there: a refusal makes the chips read-only).
 *
 * Marks and the learner are always invented; only the subjects are real.
 */

const NO_RIGHT = "You don't have permission to change weights";
const PICK_FIRST = "Pick a class in “Sample with” to change weights";
const GLANCE_ROWS = 8;
const TIP: Record<ReportCardBuilderKind, string> = {
  normal:
    "A subject's weight says how much it counts in the overall average: a subject with weight 2 counts twice as much as one with weight 1. Click a weight on the sample card to try another one and see what it does before you save.",
  tvet: "A module's weight is its learning hours: FA, CA and IA are each marked out of it, so a heavier module counts more in the totals and the percentage. Click a weight on the sample card to try another one; saving keeps it in Amashuri.",
};

const statusOf = (e: unknown) => (e as { response?: { status?: number } })?.response?.status;

export default function SampleWeightsSection({
  builder,
  decorate,
  canEdit = true,
}: {
  /** The builder the school uses: its card is the one shown. */
  builder: ReportCardBuilderKind;
  /** Dresses the TVET sample with the school's details. */
  decorate?: (doc: ReportCardDocument) => ReportCardDocument;
  /** False when the page already knows the user can't change weights. */
  canEdit?: boolean;
}) {
  const [pick, setPick] = useState<SamplePick>("example");
  const [data, setData] = useState<SubjectWeights | null>(null);
  const [state, setState] = useState<"example" | "loading" | "ready" | "failed">("example");
  const [reload, setReload] = useState(0);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<{ id: number; text: string; anchor: HTMLElement | null } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const dataRef = useRef<SubjectWeights | null>(null);
  dataRef.current = data;

  useEffect(() => {
    setEditing(null);
    if (pick === "example") {
      setData(null);
      setState("example");
      return;
    }
    let live = true;
    setState("loading");
    ReportCardControlsApi.subjectWeights(pick === "all" ? null : Number(pick))
      .then((d) => {
        if (!live) return;
        setData(d);
        setState("ready");
      })
      .catch((e) => {
        if (!live) return;
        setData(null);
        setState("failed");
        toast.error(controlsError(e, "Couldn't load the subjects and their weights."));
      });
    return () => {
      live = false;
    };
  }, [pick, builder, reload]);

  const kind: ReportCardBuilderKind = data?.builder ?? builder;
  const tvet = kind === "tvet";
  const readOnly = !canEdit || refused;
  const limits = data?.limits ?? { min: tvet ? 1 : 0.01, max: 1000, step: tvet ? 1 : 0.5 };

  const build = useCallback(
    (subjects: WeightSubject[] | null, className: string | null) => {
      let d = tvet ? sampleTvetDocument(true, subjects ?? undefined) : sampleNormalDocument(subjects ?? undefined);
      if (tvet && decorate) d = decorate(d);
      // The class is real, the learner never is.
      return className ? { ...d, student: { ...d.student, class_name: className } } : d;
    },
    [tvet, decorate],
  );

  const edited = editing && data ? (data.subjects.find((s) => s.subject_id === editing.id) ?? null) : null;
  const problem = editing ? weightProblem(editing.text, limits, tvet) : null;
  const typed = editing ? parseWeight(editing.text, limits, tvet) : null;
  const trying = edited && typed != null && typed !== edited.weight ? typed : null;

  const savedDoc = useMemo(() => build(data?.subjects ?? null, data?.class_name ?? null), [build, data]);
  // While a weight is being tried, the card shows what it would do.
  const tried = useMemo(
    () => (data && edited && trying != null ? data.subjects.map((s) => (s.subject_id === edited.subject_id ? { ...s, weight: trying } : s)) : null),
    [data, edited, trying],
  );
  const doc = useMemo(() => (tried ? build(tried, data?.class_name ?? null) : savedDoc), [tried, build, data, savedDoc]);
  const preview = edited && typed != null ? { now: sampleOverall(doc), was: sampleOverall(savedDoc) } : null;

  const patch = (id: number, next: Partial<WeightSubject>) => setData((d) => (d ? { ...d, subjects: d.subjects.map((s) => (s.subject_id === id ? { ...s, ...next } : s)) } : d));
  const setBusyOf = (id: number, on: boolean) =>
    setBusy((b) => {
      const n = new Set(b);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  /** Save a weight (null = back to the default): shown at once, rolled back if the server refuses. */
  const save = useCallback(async (before: WeightSubject, weight: number | null, undo = false) => {
    const d = dataRef.current;
    if (!d) return;
    const isTvet = d.builder === "tvet";
    const id = before.subject_id;
    const label = before.code ?? before.name;
    setEditing(null);
    const optimistic: Partial<WeightSubject> = isTvet
      ? { weight: weight ?? d.default_weight, source: weight != null ? "mis" : "default", mis_weight: weight, override: null }
      : { weight: weight ?? d.default_weight, source: weight != null ? "school" : "default", override: weight };
    patch(id, optimistic);
    setBusyOf(id, true);
    try {
      let after: WeightSubject = { ...before, ...optimistic };
      if (isTvet) {
        const r = await ReportCardControlsApi.saveModuleWeight(id, weight);
        after = { ...after, weight: r.weight, source: r.source };
      } else {
        const r = await ReportCardControlsApi.saveSubjectWeight(id, weight);
        after = { ...after, weight: r.weight };
      }
      patch(id, after);
      if (undo) toast.success(`${label}: weight back to ${showWeight(after.weight)}.`);
      else {
        // Undo puts back the weight the card used before (a default stays a default).
        const back = before.source === "default" ? null : before.weight;
        toastWithUndo(
          weight == null ? `${label}: back to the default weight (${showWeight(after.weight)}).` : `${label}: weight ${showWeight(after.weight)} saved${isTvet ? " in Amashuri" : ""}.`,
          () => void save(after, back, true),
        );
      }
    } catch (e) {
      patch(id, before);
      if (statusOf(e) === 403) setRefused(true);
      toast.error(controlsError(e, statusOf(e) === 403 ? `${NO_RIGHT}.` : "Couldn't save the weight. Nothing was changed."));
    } finally {
      setBusyOf(id, false);
    }
  }, []);

  const cancel = useCallback(() => setEditing(null), []);

  const slot = useMemo<SampleWeightSlot>(() => {
    const byId = new Map((data?.subjects ?? []).map((s) => [s.subject_id, s]));
    return {
      cell: (row: DocumentSubject) => {
        const s = byId.get(row.subject_id);
        const open = !!s && editing?.id === s.subject_id;
        const shown = open && trying != null ? trying : (s?.weight ?? row.tvet?.weight ?? 1);
        return (
          <WeightChip
            subjectId={row.subject_id}
            name={row.name}
            weight={shown}
            variant={kind}
            open={open}
            busy={busy.has(row.subject_id)}
            changed={open && trying != null}
            readOnlyReason={!s ? PICK_FIRST : readOnly ? NO_RIGHT : null}
            onOpen={(anchor) => s && setEditing({ id: s.subject_id, text: showWeight(s.weight), anchor })}
          />
        );
      },
    };
  }, [data, editing, trying, kind, busy, readOnly]);

  const shares = useMemo(() => (data ? weightShares(tried ?? data.subjects) : []), [data, tried]);
  const top = shares[0]?.share ?? 0;
  const glance = showAll ? shares : shares.slice(0, GLANCE_ROWS);
  const overall = sampleOverall(doc);
  const unchanged = !!edited && typed === edited.weight && (!tvet || edited.source === "mis");
  const canReset = !!edited && edited.source !== "default";

  return (
    <section aria-labelledby="tpl-sample-weights" data-testid="sample-weights" className="rounded-3xl border border-gray-200 bg-white p-4 dark:border-panel-line dark:bg-panel-dark md:p-5">
      <style>{WEIGHT_CHIP_CSS}</style>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 id="tpl-sample-weights" className="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
              {tvet ? "Module weights on the sample card" : "Subject weights on the sample card"}
            </h2>
            <InfoTip text={TIP[kind]} label="What is a weight?" />
          </div>
          <p className="mt-0.5 text-xs text-text-secondary-light dark:text-text-secondary-dark">
            {state === "example"
              ? "Pick a class to list its real subjects, then click a weight on the card to change it."
              : "Click a weight on the card to change it. The learner and the marks are made up."}
          </p>
        </div>
        <SampleClassPicker value={pick} onChange={setPick} />
      </div>

      {readOnly && state === "ready" && (
        <p data-testid="weights-readonly" className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs text-gray-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-300">
          <Lock className="h-3.5 w-3.5" aria-hidden /> {NO_RIGHT}
          {tvet ? ". Ask someone who manages modules in Amashuri." : "."}
        </p>
      )}

      {state === "loading" ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]" data-testid="sample-weights-skeleton">
          <Skeleton className="h-[26rem] w-full rounded-2xl" />
          <div className="space-y-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        </div>
      ) : state === "failed" ? (
        <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-gray-200 p-8 text-center dark:border-panel-line">
          <AlertCircle className="h-7 w-7 text-blue-600" aria-hidden />
          <p className="text-sm text-text-primary-light dark:text-text-primary-dark">Couldn't load the subjects and their weights.</p>
          <button
            type="button"
            onClick={() => setReload((r) => r + 1)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 transition-colors hover:border-blue-400 hover:text-blue-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden /> Try again
          </button>
        </div>
      ) : state === "ready" && data && data.subjects.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-gray-200 p-8 text-center text-sm text-text-secondary-light dark:border-panel-line dark:text-text-secondary-dark" data-testid="sample-weights-empty">
          {data.class_name ? `${data.class_name} has no subjects yet. Give the class its subjects in Amashuri, or pick another class.` : "The school has no subjects yet."}
        </p>
      ) : (
        <div className={`mt-4 grid gap-4 ${state === "ready" ? "lg:grid-cols-[minmax(0,1fr)_260px]" : ""}`}>
          <div className="min-w-0 overflow-hidden rounded-2xl border border-gray-100 bg-white dark:border-panel-line" data-testid="sample-weights-card">
            <div className="mx-auto" style={{ maxWidth: 900 }}>
              <SampleWeightsContext.Provider value={slot}>
                <TemplateCanvas doc={doc} interactive />
              </SampleWeightsContext.Provider>
            </div>
          </div>

          {state === "ready" && data && (
            <aside aria-label="Weights at a glance" data-testid="weights-glance" className="rc-no-print lg:sticky lg:top-4 lg:self-start">
              <p className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Weights at a glance</p>
              <p className="mt-0.5 text-xs text-text-secondary-light dark:text-text-secondary-dark">
                {tvet ? "Each module's share of the marks." : "Each subject's share of the overall average."}
              </p>
              <p className="mt-2 text-xs text-text-secondary-light dark:text-text-secondary-dark" data-testid="sample-overall">
                Sample {tvet ? "percentage" : "average"}: <strong className="text-text-primary-light dark:text-text-primary-dark">{overall != null ? `${showWeight(overall)}%` : "–"}</strong>
              </p>
              <ul className="mt-3 space-y-2">
                {glance.map((s) => (
                  <li key={s.subject_id} data-testid={`weight-share-${s.subject_id}`}>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate text-text-primary-light dark:text-text-primary-dark" title={s.name}>
                        {s.code ?? s.name}
                      </span>
                      <span className="flex-none tabular-nums text-text-secondary-light dark:text-text-secondary-dark">
                        {tvet ? showWeight(s.weight) : `×${showWeight(s.weight)}`} · <strong className="text-text-primary-light dark:text-text-primary-dark">{s.share}%</strong>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10" aria-hidden>
                      <div className={`h-full rounded-full ${editing?.id === s.subject_id ? "bg-blue-700 dark:bg-blue-400" : "bg-blue-500"}`} style={{ width: `${top > 0 ? Math.max(2, (s.share / top) * 100) : 0}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              {shares.length > GLANCE_ROWS && (
                <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-3 inline-flex min-h-10 items-center rounded-full px-2 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">
                  {showAll ? "Show fewer" : `Show all ${shares.length}`}
                </button>
              )}
            </aside>
          )}
        </div>
      )}

      {editing && edited && data && (
        <WeightPopover
          anchor={editing.anchor}
          subject={edited}
          builder={kind}
          limits={limits}
          defaultWeight={data.default_weight}
          text={editing.text}
          onText={(text) => setEditing((e) => (e ? { ...e, text } : e))}
          problem={problem}
          canSave={typed != null && !unchanged}
          canReset={canReset}
          preview={preview}
          onSave={() => typed != null && !unchanged && void save(edited, typed)}
          onReset={() => void save(edited, null)}
          onCancel={cancel}
        />
      )}
    </section>
  );
}
