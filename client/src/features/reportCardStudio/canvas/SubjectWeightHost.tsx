/* eslint-disable react-refresh/only-export-components -- the editor, its strings and its two small helpers belong together */
/**
 * The weight editor on the Studio canvas: click a subject's weight on the
 * card (its name, when the card has no weight column) and change it there.
 * The card recalculates while a weight is being tried. Saving writes the
 * school's real weight (TVET: the module's weight in Amashuri; otherwise the
 * subject's weight in the overall average), the same as on the sample cards.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { compute } from "../../../vendor/report-card-engine";
import type { CohortData, TemplateDefinition } from "../../../vendor/report-card-engine";
import { ReportCardControlsApi, controlsError, type SubjectWeights, type WeightSubject } from "../../../services/reportCardControlsApi";
import { WeightPopover } from "../../../components/ReportCard/templates/SubjectWeightEditor";
import { parseWeight, showWeight, weightProblem } from "../../../components/ReportCard/templates/subjectWeights";
import { studioActions as A } from "../store/studioSlice";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { cardKeyToView } from "../store/selectors";
import { withSubjectWeights } from "../hooks/useStudioResult";
import { notify } from "../ui/notify";
import { subjectWeightUi, useOpenSubjectWeight, weightCellOf } from "./subjectWeightUi";

export const WEIGHT_STRINGS = {
  pickClass: "Pick a preview class to change a weight. This sample is made up.",
  unknown: "This subject is not in your school's subject list, so its weight can't be changed here.",
  loadFailed: "Couldn't load the subjects and their weights.",
  noRight: "You don't have permission to change weights.",
  saveFailed: "Couldn't save the weight. Nothing was changed.",
  saved: (label: string, w: number, tvet: boolean) => `${label}: weight ${showWeight(w)} saved${tvet ? " in Amashuri" : ""}.`,
  reset: (label: string, w: number) => `${label}: back to the default weight (${showWeight(w)}).`,
  back: (label: string, w: number) => `${label}: weight back to ${showWeight(w)}.`,
};
const S = WEIGHT_STRINGS;

/** A cursor and a hover ring on the cells that open the editor (edit mode only; never printed). */
const AFFORDANCE_CSS = `
@media screen {
  .rcs-stage [data-weight], .rcs-stage table:not(:has([data-weight])) [data-subject] { cursor: pointer; }
  .rcs-stage [data-weight]:hover, .rcs-stage [data-weight].wt-open { outline: 2px solid #2563eb; outline-offset: -2px; border-radius: 4px; }
  .rcs-stage table:not(:has([data-weight])) [data-subject]:hover, .rcs-stage [data-subject].wt-open { text-decoration: underline dotted #2563eb; text-underline-offset: 3px; }
}`;

const statusOf = (e: unknown) => (e as { response?: { status?: number } })?.response?.status;

/** The matching school subject of a card subject: by its code, or the "S<id>" key the server gives a subject without a unique code. */
export function matchSubject(weights: SubjectWeights, code: string): WeightSubject | null {
  return weights.subjects.find((s) => `S${s.subject_id}` === code) ?? weights.subjects.find((s) => s.code != null && s.code === code) ?? null;
}

/** The current learner's overall percentage on this card, with the cohort's weights as given. */
export function overallOf(def: TemplateDefinition, data: CohortData, view: ReturnType<typeof cardKeyToView>, studentId: unknown): number | null {
  try {
    const R = compute(withSubjectWeights(def, data), data, view);
    const me = R.students.find((x) => String(x.st.id) === String(studentId)) || R.students[0];
    const key = R.annual ? "annual" : R.periods[R.periods.length - 1];
    const pct = me?.summary[key]?.pct;
    return typeof pct === "number" && Number.isFinite(pct) ? Math.round(pct * 100) / 100 : null;
  } catch {
    return null;
  }
}

export default function SubjectWeightHost() {
  const dispatch = useStudioDispatch();
  const code = useOpenSubjectWeight();
  const editingMode = useStudio((s) => s.view.mode === "edit" && !s.readOnly);
  const device = useStudio((s) => s.view.device);
  const sample = useStudio((s) => s.sample);
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const card = useStudio((s) => s.view.card);
  const studentId = useStudio((s) => s.view.studentId);

  const [weights, setWeights] = useState<{ classGroupId: number; data: SubjectWeights } | null>(null);
  /** What is typed, and for which subject: a value typed for one subject is never tried on another. */
  const [draftText, setDraftText] = useState<{ code: string | null; text: string }>({ code: null, text: "" });
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  /** The weight the card had when the editor opened (put back on cancel). */
  const before = useRef<{ code: string; weight: number | null } | null>(null);
  const weightsRef = useRef(weights);
  weightsRef.current = weights;

  const classGroupId = sample.fallback ? null : sample.classGroupId;
  const data = weights && weights.classGroupId === classGroupId ? weights.data : null;
  const subject = code && data ? matchSubject(data, code) : null;
  const tvet = data?.builder === "tvet";
  const seeded = !!code && draftText.code === code;
  const text = seeded ? draftText.text : "";
  const setText = useCallback((next: string) => setDraftText((d) => ({ ...d, text: next })), []);

  // Opening: needs a real class; load its subjects and weights once per class.
  useEffect(() => {
    if (!code) return;
    if (classGroupId == null) {
      notify.info(S.pickClass, { id: "rcs-weight-pick" });
      subjectWeightUi.close();
      return;
    }
    if (weightsRef.current?.classGroupId === classGroupId) return;
    let live = true;
    ReportCardControlsApi.subjectWeights(classGroupId)
      .then((d) => live && setWeights({ classGroupId, data: d }))
      .catch((e) => {
        if (!live) return;
        notify.error(controlsError(e, S.loadFailed));
        subjectWeightUi.close();
      });
    return () => {
      live = false;
    };
  }, [code, classGroupId]);

  // Opened on a subject the school's list doesn't have: say so and close.
  useEffect(() => {
    if (code && data && !subject) {
      notify.info(S.unknown, { id: "rcs-weight-unknown" });
      subjectWeightUi.close();
    }
  }, [code, data, subject]);

  // Start from the weight the school's card uses.
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!code || !subject) {
      openedFor.current = null;
      return;
    }
    if (openedFor.current === code) return;
    openedFor.current = code;
    const shown = sample.data?.subjects.find((x) => x.code === code)?.weight ?? null;
    before.current = { code, weight: shown };
    setDraftText({ code, text: showWeight(subject.weight) });
  }, [code, subject, sample.data]);

  // Leaving edit mode or the print view closes the editor.
  useEffect(() => {
    if (code && (!editingMode || device !== "print")) subjectWeightUi.close();
  }, [code, editingMode, device]);

  const limits = data?.limits ?? { min: 1, max: 1000, step: 1 };
  const typed = subject ? parseWeight(text, limits, !!tvet) : null;
  const problem = subject ? weightProblem(text, limits, !!tvet) : null;

  // The card shows what the typed weight would do.
  useEffect(() => {
    if (!code || !subject || typed == null) return;
    dispatch(A.sampleSubjectWeight({ code, weight: typed }));
  }, [code, subject, typed, dispatch]);

  // The card re-renders as weights change and may replace the cell. The editor
  // is anchored to a marker of our own that follows the live cell, so it keeps
  // its place and the cursor stays in the field.
  const marker = useRef<HTMLSpanElement>(null);
  const active = !!code && !!subject;
  useLayoutEffect(() => {
    if (!active || !code) {
      setAnchor(null);
      return;
    }
    const follow = () => {
      const el = weightCellOf(code);
      const m = marker.current;
      document.querySelectorAll(".rcs-stage .wt-open").forEach((x) => x !== el && x.classList.remove("wt-open"));
      if (!el || !m) return;
      el.classList.add("wt-open");
      const r = el.getBoundingClientRect();
      Object.assign(m.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
    };
    follow();
    setAnchor(marker.current);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
      document.querySelectorAll(".rcs-stage .wt-open").forEach((x) => x.classList.remove("wt-open"));
    };
  }, [active, code, sample.data]);

  const putBack = useCallback(() => {
    const b = before.current;
    if (b) dispatch(A.sampleSubjectWeight(b));
    before.current = null;
  }, [dispatch]);

  const cancel = useCallback(() => {
    putBack();
    subjectWeightUi.close();
  }, [putBack]);

  const patchLocal = (id: number, next: Partial<WeightSubject>) =>
    setWeights((w) => (w ? { ...w, data: { ...w.data, subjects: w.data.subjects.map((s) => (s.subject_id === id ? { ...s, ...next } : s)) } } : w));

  /** Save a weight (null = back to the default); the card keeps the new value, or gets the old one back if refused. */
  const save = useCallback(
    async (subjectCode: string, was: WeightSubject, cardWas: number | null, weight: number | null, isUndo = false) => {
      const d = weightsRef.current?.data;
      if (!d) return;
      const isTvet = d.builder === "tvet";
      const label = was.code ?? was.name;
      before.current = null;
      subjectWeightUi.close();
      dispatch(A.sampleSubjectWeight({ code: subjectCode, weight: weight ?? d.default_weight }));
      try {
        let after: WeightSubject;
        if (isTvet) {
          const r = await ReportCardControlsApi.saveModuleWeight(was.subject_id, weight);
          after = { ...was, weight: r.weight, source: r.source, mis_weight: weight, override: null };
        } else {
          const r = await ReportCardControlsApi.saveSubjectWeight(was.subject_id, weight);
          after = { ...was, weight: r.weight, source: weight != null ? "school" : "default", override: weight };
        }
        patchLocal(was.subject_id, after);
        dispatch(A.sampleSubjectWeight({ code: subjectCode, weight: after.weight }));
        if (isUndo) notify.success(S.back(label, after.weight));
        else {
          const back = was.source === "default" ? null : was.weight;
          notify.success(weight == null ? S.reset(label, after.weight) : S.saved(label, after.weight, isTvet), { undo: () => void save(subjectCode, after, after.weight, back, true) });
        }
      } catch (e) {
        dispatch(A.sampleSubjectWeight({ code: subjectCode, weight: cardWas }));
        notify.error(controlsError(e, statusOf(e) === 403 ? S.noRight : S.saveFailed));
      }
    },
    [dispatch],
  );

  const preview = useMemo(() => {
    if (!code || !subject || typed == null || !draft || !sample.data || !data) return null;
    const view = cardKeyToView(card);
    const withWeight = (w: number): CohortData => ({ ...sample.data!, subjects: sample.data!.subjects.map((x) => (x.code === code ? { ...x, weight: w } : x)) });
    return { now: overallOf(draft, withWeight(typed), view, studentId), was: overallOf(draft, withWeight(subject.weight), view, studentId) };
  }, [code, subject, typed, draft, sample.data, data, card, studentId]);

  if (!editingMode || device !== "print") return null;
  const unchanged = !!subject && typed === subject.weight && (!tvet || subject.source === "mis");
  return (
    <>
      <style>{AFFORDANCE_CSS}</style>
      <span ref={marker} tabIndex={-1} aria-hidden="true" data-testid="rcs-weight-anchor" style={{ position: "fixed", pointerEvents: "none", outline: "none" }} />
      {code && subject && data && anchor && seeded ? (
        <WeightPopover
          anchor={anchor}
          subject={subject}
          builder={data.builder}
          limits={limits}
          defaultWeight={data.default_weight}
          text={text}
          onText={setText}
          problem={problem}
          canSave={typed != null && !unchanged}
          canReset={subject.source !== "default"}
          preview={preview}
          onSave={() => typed != null && void save(code, subject, before.current?.weight ?? null, typed)}
          onReset={() => void save(code, subject, before.current?.weight ?? null, null)}
          onCancel={cancel}
        />
      ) : null}
    </>
  );
}
