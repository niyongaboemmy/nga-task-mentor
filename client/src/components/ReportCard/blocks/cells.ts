/**
 * Column headings and cell values of the results table (prototype render.js
 * headerFor / cellValue / subjectComment), shared by the printed card and the
 * phone card. Values come from the ResultSet; formats from layout.table.formats.
 */
import { METRICS, fillTokens, fmt } from "../../../vendor/report-card-engine";
import type {
  AnnualCell,
  CohortSubject,
  PeriodKey,
  ResultSet,
  StudentResult,
  TemplateDefinition,
  TermCell,
} from "../../../vendor/report-card-engine";
import type { CardExtras } from "./types";
import { CARD_STRINGS as S } from "./strings";

export function componentLabel(def: TemplateDefinition, code: string): string {
  return def.structure.components.find((c) => c.code === code)?.label || code;
}

export interface HeaderText {
  label: string;
  sub: string;
}

export function headerFor(def: TemplateDefinition, key: string): HeaderText {
  const L = def.layout.labels;
  if (key.startsWith("comp:")) {
    const code = key.slice(5);
    const c = def.structure.components.find((k) => k.code === code);
    const sub = def.calculation.term_total.op === "sum_scaled" ? "/W" : c ? `/${c.weight}` : "";
    return { label: code, sub };
  }
  if (key === "total") {
    return { label: L.total || "Total", sub: def.calculation.term_total.op === "weighted_mean" ? `/${def.calculation.term_total.scale_to || 100}` : "" };
  }
  if (key === "grade") return { label: def.calculation.grade.type === "competence" ? L.grade || "C/NYC" : L.grade || "Grade", sub: "" };
  return { label: L[key] || METRICS[key]?.name || key, sub: "" };
}

export function cellOf(s: StudentResult, code: string, period: PeriodKey): TermCell | AnnualCell | undefined {
  return period === "annual" ? s.annualCells[code] : s.cells[code]?.[period];
}

export interface CellText {
  text: string;
  /** How the value was worked out (data-x). */
  x?: string;
  muted?: boolean;
  /** Not competent: printed in red. */
  bad?: boolean;
}

export function cellValue(def: TemplateDefinition, R: ResultSet, s: StudentResult, subj: CohortSubject, period: PeriodKey, key: string): CellText {
  const f = def.layout.table.formats || {};
  const cell = cellOf(s, subj.code, period);
  if (key === "class_avg") {
    const ca = R.classAvg[subj.code]?.[period];
    return ca ? { text: fmt(ca.value, f.class_avg || "fixed2"), x: S.explain.classAvg(ca.explain, fmt(ca.value, "fixed2")) } : { text: "" };
  }
  if (!cell || cell.status !== "ok") return { text: cell?.status === "not_assessed" ? "–" : "", muted: true };
  if (key.startsWith("comp:")) {
    if (!("parts" in cell)) return { text: "–", muted: true };
    const p = cell.parts[key.slice(5)];
    return p
      ? { text: fmt(p.mark, f.comp || "auto2"), x: S.explain.part(componentLabel(def, key.slice(5)), fmt(p.pct, "auto2"), p.max, fmt(p.mark, "auto2")) }
      : { text: "–", muted: true };
  }
  if (key === "total") return { text: fmt(cell.total, f.total || "auto1"), x: S.explain.total(subj.name, period === "annual" ? S.year.toLowerCase() : S.term(period), cell.explain) };
  if (key === "max") return { text: fmt(cell.max, "auto2") };
  if (key === "pct") return { text: fmt(cell.pct, f.pct || "fixed2"), x: S.explain.pct(fmt(cell.total, "auto2"), cell.max) };
  if (key === "grade")
    return {
      text: cell.grade?.label || "",
      x: cell.grade?.explain,
      bad: !!cell.grade && !cell.grade.ok && def.calculation.grade.type === "competence",
    };
  return { text: "" };
}

/** First word of a name: the fallback when a learner has no preferred name. */
export function firstName(name: string | null | undefined): string {
  return String(name || "").trim().split(/\s+/)[0] || "";
}

/** The name comments address the learner by: preferred name, else first name. */
export function addressName(st: StudentResult["st"]): string {
  return (st.preferred_name && st.preferred_name.trim()) || firstName(st.name);
}

/** The learner's comment for a subject, or a comment-bank draft from the headline %. */
export function subjectComment(R: ResultSet, s: StudentResult, subj: CohortSubject): { text: string; drafted: boolean } {
  const own = s.st.comments?.[subj.code];
  const cell = cellOf(s, subj.code, R.annual ? "annual" : R.periods[0]);
  let text = own || "";
  if (!text && cell?.status === "ok" && R.data.comment_bank) {
    const p = cell.score_pct;
    const bank = R.data.comment_bank;
    text = bank[p >= 85 ? "top" : p >= 70 ? "good" : p >= 55 ? "fair" : "low"] || "";
  }
  if (!text) return { text: "", drafted: !own };
  return {
    text: fillTokens(text, {
      student: { preferred_name: addressName(s.st), name: s.st.name, first_name: firstName(s.st.name), registration: s.st.registration },
      subject: { name: subj.name, code: subj.code },
      class: { name: R.data.class_name },
      year: { name: R.data.year },
    }),
    drafted: !own,
  };
}

/** The final class teacher comment: the entered one, else a draft from the overall %. */
export function classTeacherComment(R: ResultSet, s: StudentResult, extras: CardExtras): string {
  const own = extras.classTeacherComments?.[String(s.st.id)];
  if (own) return own;
  const p = s.summary[R.annual ? "annual" : R.periods[0]]?.pct ?? 0;
  const name = addressName(s.st);
  return p >= 80 ? S.commentExcellent(name, R.annual) : p >= 60 ? S.commentGood(name) : S.commentSupport(name);
}

/** Learners whose subjects are all "not enrolled" in term t (collapsed column group). */
export function notEnrolledIn(R: ResultSet, s: StudentResult, t: number): boolean {
  return R.data.subjects.every((subj) => s.cells[subj.code]?.[t]?.status === "not_enrolled");
}
