import { useMemo } from "react";
import { compute, suggestions, validate } from "../../../vendor/report-card-engine";
import type { CohortData, ResultSet, Suggestion, TemplateDefinition, ValidationIssue } from "../../../vendor/report-card-engine";
import { useStudio } from "../store/hooks";
import { cardKeyToView } from "../store/selectors";

/**
 * A school that gave a subject its own weight gets a weighted overall average
 * on a card that takes the plain mean, exactly as the server does when it
 * builds the real cards. Module weights (sum_scaled) are a different thing
 * and are left alone.
 */
export function withSubjectWeights(def: TemplateDefinition, data: CohortData): TemplateDefinition {
  if (def.calculation?.overall?.weighting !== "equal" || def.calculation.term_total?.op === "sum_scaled") return def;
  if (!data.subjects.some((x) => x.weight != null && Number(x.weight) !== 1)) return def;
  return { ...def, calculation: { ...def.calculation, overall: { ...def.calculation.overall, weighting: "by_weight" } } };
}

export interface StudioResult {
  result: ResultSet | null;
  /** compute() threw (an operator the engine does not know): fix the blockers first. */
  error: string | null;
  issues: ValidationIssue[];
  blockers: ValidationIssue[];
  suggestions: Suggestion[];
  /** Results not assessed + subject comments not entered, for the current learner. */
  problemCount: number;
}

/**
 * The live preview: the engine computes the draft on the preview class for
 * the current card, instantly and without a round trip (the server
 * recomputes on save, dry run and publish). Validation and suggestions are
 * derived from the same inputs.
 */
export function useStudioResult(): StudioResult {
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const brand = useStudio((s) => s.doc?.brand ?? null);
  const data = useStudio((s) => s.sample.data);
  const card = useStudio((s) => s.view.card);
  const studentId = useStudio((s) => s.view.studentId);

  const issues = useMemo(() => (draft ? validate(draft, { brand, terms: data?.terms.length }) : []), [draft, brand, data]);
  const blockers = useMemo(() => issues.filter((i) => i.severity === "blocker"), [issues]);

  const computed = useMemo((): { result: ResultSet | null; error: string | null } => {
    if (!draft || !data) return { result: null, error: null };
    try {
      return { result: compute(withSubjectWeights(draft, data), data, cardKeyToView(card)), error: null };
    } catch (e) {
      return { result: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [draft, data, card]);

  const sugg = useMemo(() => {
    if (!draft) return [];
    try {
      return suggestions(draft, { brand, data, result: computed.result, view: cardKeyToView(card) });
    } catch {
      return [];
    }
  }, [draft, brand, data, computed.result, card]);

  const problemCount = useMemo(() => {
    const R = computed.result;
    if (!R || !draft) return 0;
    const me = R.students.find((x) => String(x.st.id) === String(studentId)) || R.students[0];
    if (!me) return 0;
    const notAssessed = R.data.subjects.filter((sub) => {
      const c = R.annual ? me.annualCells[sub.code] : me.cells[sub.code]?.[R.periods[0]];
      return c?.status === "not_assessed";
    }).length;
    const comments = draft.layout.table.trailing.includes("comment") ? R.data.subjects.filter((sub) => !me.st.comments?.[sub.code]).length : 0;
    return notAssessed + comments;
  }, [computed.result, draft, studentId]);

  return { result: computed.result, error: computed.error, issues, blockers, suggestions: sugg, problemCount };
}
