/**
 * Pure models of the Publish step: the checklist (prototype checklist()),
 * the changed areas against the live version, how many learners' annual
 * average moves on the preview class, and the dry-run answer normalised
 * from the server (plan section 6).
 */
import { compute } from "../../../vendor/report-card-engine";
import type { CohortData, Fix, ResultSet, TemplateDefinition, ValidationIssue } from "../../../vendor/report-card-engine";
import type { TemplateBinding } from "../api/types";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.publish;

export type CheckLevel = "ok" | "warn" | "bad" | "info";
export type CheckAction = "problems" | "next_learner" | "bindings" | "fix_all";

export interface CheckItem {
  id: string;
  ok: boolean;
  level: CheckLevel;
  text: string;
  detail?: string;
  /** Validation issues behind this item (one-click fixes). */
  issues?: ValidationIssue[];
  action?: { kind: CheckAction; label: string; fixes?: Fix[] };
}

export interface ChecklistInput {
  issues: ValidationIssue[];
  result: ResultSet | null;
  data: CohortData | null;
  seen: string[];
  bindings: TemplateBinding[];
  bindingNames: (b: TemplateBinding) => string;
}

export function buildChecklist(x: ChecklistInput): CheckItem[] {
  const blockers = x.issues.filter((i) => i.severity === "blocker");
  const warnings = x.issues.filter((i) => i.severity !== "blocker");
  const fixes = blockers.filter((i) => i.fix).map((i) => i.fix!);
  const items: CheckItem[] = [];

  items.push({
    id: "valid",
    ok: blockers.length === 0,
    level: blockers.length ? "bad" : "ok",
    text: blockers.length ? S.invalid(blockers.length) : S.valid,
    detail: blockers.length ? undefined : S.validDetail,
    issues: blockers,
    action: fixes.length > 1 ? { kind: "fix_all", label: S.fixAll(fixes.length), fixes } : undefined,
  });
  if (warnings.length) items.push({ id: "warnings", ok: false, level: "warn", text: S.warnings(warnings.length), issues: warnings });

  const R = x.result;
  const data = x.data;
  if (R && data) {
    const notAssessed = R.students.reduce(
      (a, s) => a + data.subjects.filter((sub) => (R.annual ? s.annualCells[sub.code] : s.cells[sub.code]?.[R.periods[0]])?.status === "not_assessed").length,
      0,
    );
    items.push({
      id: "assessed",
      ok: notAssessed === 0,
      level: notAssessed ? "warn" : "ok",
      text: notAssessed ? S.notAssessed(notAssessed) : S.allAssessed,
      detail: notAssessed ? S.notAssessedDetail : undefined,
      action: notAssessed ? { kind: "problems", label: S.showProblems } : undefined,
    });
  }
  if (data) {
    const noTeacher = data.subjects.filter((s) => !s.teacher).length;
    items.push({ id: "teachers", ok: noTeacher === 0, level: noTeacher ? "warn" : "ok", text: noTeacher ? S.noTeacher(noTeacher) : S.allTeachers });
    const n = data.students.length;
    const ids = new Set(data.students.map((s) => String(s.id)));
    const seen = x.seen.filter((id) => ids.has(id)).length;
    const enough = seen >= Math.min(3, n);
    items.push({
      id: "seen",
      ok: enough,
      level: enough ? "ok" : "info",
      text: S.seen(seen, n),
      detail: enough ? undefined : S.seenDetail,
      action: enough ? undefined : { kind: "next_learner", label: S.nextLearner },
    });
  }
  items.push({
    id: "bindings",
    ok: x.bindings.length > 0,
    level: x.bindings.length ? "ok" : "warn",
    text: x.bindings.length ? S.used(x.bindings.map(x.bindingNames).join(", ")) : S.notUsed,
    detail: x.bindings.length ? undefined : S.notUsedDetail,
    action: x.bindings.length ? undefined : { kind: "bindings", label: S.bind },
  });
  return items;
}

const at = (o: unknown, path: string) => path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), o);

/** The areas that differ between the live version and the draft. */
export function changedAreaNames(live: TemplateDefinition | null | undefined, draft: TemplateDefinition | null | undefined): string[] {
  if (!live || !draft) return [];
  return S.areas.filter(([p]) => JSON.stringify(at(live, p) ?? null) !== JSON.stringify(at(draft, p) ?? null)).map(([, name]) => name);
}

/** Learners of the preview class whose annual average differs between live and draft. */
export function movedLearners(live: TemplateDefinition | null | undefined, draft: TemplateDefinition | null | undefined, data: CohortData | null): number | null {
  if (!live || !draft || !data) return null;
  try {
    const a = compute(live, data, { kind: "annual" });
    const b = compute(draft, data, { kind: "annual" });
    let moved = 0;
    for (const s of b.students) {
      const o = a.students.find((z) => String(z.st.id) === String(s.st.id));
      if (Math.abs((o?.summary.annual?.pct ?? 0) - (s.summary.annual?.pct ?? 0)) > 0.005) moved++;
    }
    return moved;
  } catch {
    return null;
  }
}

// ── dry run ─────────────────────────────────────────────────────────────────

export interface DryRunSide {
  total: number | null;
  max: number | null;
  pct: number | null;
  grade: string | null;
  position: number | null;
  position_of: number | null;
  decision: string | null;
}

export interface DryRunLearnerRow {
  student_id: string;
  name: string;
  draft: DryRunSide | null;
  live: DryRunSide | null;
  delta_pct: number | null;
  position_changed: boolean;
  grade_changed: boolean;
  missing: number;
}

export interface DryRunAverage {
  subject: string;
  name: string;
  draft: number | null;
  live: number | null;
  delta: number | null;
}

export interface DryRunView {
  className: string;
  term: string;
  base: string | null;
  blockers: boolean;
  computeError: string | null;
  totals: { learners: number; changed: number; positions: number; grades: number; missing: number; overallDraft: number | null; overallLive: number | null; overallDelta: number | null };
  learners: DryRunLearnerRow[];
  moved: DryRunAverage[];
}

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : v == null ? d : String(v));
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function side(v: unknown): DryRunSide | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Raw;
  return { total: num(o.total), max: num(o.max), pct: num(o.pct), grade: o.grade == null ? null : str(o.grade), position: num(o.position), position_of: num(o.position_of), decision: o.decision == null ? null : str(o.decision) };
}

/**
 * Read the dry-run answer defensively (the server is the authority on its
 * shape; a missing field shows as "–" rather than breaking the panel).
 */
export function normalizeDryRun(raw: unknown): DryRunView {
  const r = obj(raw);
  const totals = obj(r.totals);
  const overall = obj(totals.class_overall);
  const cg = obj(r.class_group);
  const errors = obj(r.compute_errors);
  const learners: DryRunLearnerRow[] = arr(r.learners).map((l) => {
    const o = obj(l);
    return {
      student_id: str(o.student_id),
      name: str(o.name, str(o.student_id)),
      draft: side(o.draft),
      live: side(o.live),
      delta_pct: num(o.delta_pct),
      position_changed: !!o.position_changed,
      grade_changed: !!o.grade_changed,
      missing: arr(o.missing_marks).length,
    };
  });
  const moved: DryRunAverage[] = arr(r.moved_averages).map((a) => {
    const o = obj(a);
    return { subject: str(o.subject), name: str(o.name, str(o.subject)), draft: num(o.draft), live: num(o.live), delta: num(o.delta) };
  });
  return {
    className: str(cg.name, str(r.class_name)),
    term: str(r.term),
    base: r.base ? str(obj(r.base).label) || null : null,
    blockers: !!r.blockers,
    computeError: errors.draft ? str(errors.draft) : null,
    totals: {
      learners: num(totals.learners) ?? learners.length,
      changed: num(totals.changed) ?? learners.filter((l) => l.delta_pct != null && Math.abs(l.delta_pct) > 0.005).length,
      positions: num(totals.positions_changed) ?? learners.filter((l) => l.position_changed).length,
      grades: num(totals.grades_changed) ?? learners.filter((l) => l.grade_changed).length,
      missing: num(totals.missing_marks) ?? learners.reduce((a, l) => a + l.missing, 0),
      overallDraft: num(overall.draft),
      overallLive: num(overall.live),
      overallDelta: num(overall.delta),
    },
    learners,
    moved,
  };
}
