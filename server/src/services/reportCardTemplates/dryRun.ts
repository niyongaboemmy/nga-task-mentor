import type { Request } from "express";
import {
  compute,
  validate,
  type CardView,
  type PeriodKey,
  type ResultSet,
  type StudentResult,
  type TemplateDefinition,
} from "../../vendor/report-card-engine";
import { buildSampleCohort, type SampleQuery } from "./sample";
import { loadTemplate } from "./repository";
import { parseDefinition, validateDefinition } from "./definition";
import { getBrand } from "./brand";
import { StudioError } from "./errors";
import { STUDIO_MESSAGES } from "./strings";
import { placementFor, resolveForPlacement } from "./resolve";
import { ReportCardTemplateVersion } from "../../models/ReportCardTemplate.models";

/**
 * Dry run (plan §6): the draft and the live version computed side by side on
 * a real class, so a publish never surprises anyone. Reports per-learner
 * totals and positions, class averages that move, and missing marks. The
 * comparison base is the template's live version, else whatever the class
 * resolves to today; with neither, only the draft is shown.
 */

const MOVE_EPSILON = 0.005;

export interface DryRunInput extends SampleQuery {
  view?: "termly" | "annual";
  /** A definition to try instead of the stored draft (unsaved edits). */
  definition?: unknown;
}

const round2 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

function summaryOf(rs: ResultSet | null, st: StudentResult | undefined, period: PeriodKey) {
  if (!rs || !st) return null;
  const s = st.summary[period];
  const pos = rs.positions[period];
  return {
    total: round2(s?.total),
    max: round2(s?.max),
    pct: round2(s?.pct),
    grade: s?.band?.letter ?? null,
    position: pos ? (pos.ranks[String(st.st.id)] ?? null) : null,
    position_of: pos?.of ?? null,
    decision: st.decision?.value ?? null,
  };
}

function safeCompute(def: TemplateDefinition, cohort: Parameters<typeof compute>[1], view: CardView): { rs: ResultSet | null; error: string | null } {
  try {
    return { rs: compute(def, cohort, view), error: null };
  } catch (e) {
    return { rs: null, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function dryRun(req: Request, templateId: number, input: DryRunInput, opts: { includeNames: boolean }) {
  const t = await loadTemplate(templateId);
  const draft = input.definition !== undefined ? parseDefinition(input.definition) : t.draft_definition;
  if (!draft) throw new StudioError(422, "VALIDATION", STUDIO_MESSAGES.noDraft);
  const brand = await getBrand();
  const draftValidation = validateDefinition(draft, { brand: brand.theme });

  const sample = await buildSampleCohort(req, input, draft);
  const view: CardView =
    input.view === "annual" ? { kind: "annual" } : { kind: "termly", term: sample.term_number ?? sample.cohort.terms[sample.cohort.terms.length - 1] };
  const period: PeriodKey = view.kind === "annual" ? "annual" : view.term;

  let base: { label: string; definition: TemplateDefinition; version: number | null; template_id: number } | null = null;
  if (t.current_version_id) {
    const live = await ReportCardTemplateVersion.findByPk(t.current_version_id);
    if (live) base = { label: `${t.name} v${live.version} (live)`, definition: live.definition, version: live.version, template_id: t.id };
  }
  if (!base) {
    const resolved = await resolveForPlacement(await placementFor(req, sample.class_group.id), view.kind === "annual" ? "annual" : "termly");
    if (resolved) base = { label: `${resolved.template_name} v${resolved.version} (used by this class)`, definition: resolved.definition, version: resolved.version, template_id: resolved.template_id };
  }

  // A definition with blockers may not compute; the draft's issues are returned either way.
  const draftRun = draftValidation.blockers ? { rs: null, error: null } : safeCompute(draft, sample.cohort, view);
  const baseRun = base && validate(base.definition).every((i) => i.severity !== "blocker") ? safeCompute(base.definition, sample.cohort, view) : { rs: null, error: null };

  const learners = sample.cohort.students.map((st) => {
    const id = String(st.id);
    const d = draftRun.rs?.students.find((s) => String(s.st.id) === id);
    const b = baseRun.rs?.students.find((s) => String(s.st.id) === id);
    const ds = summaryOf(draftRun.rs, d, period);
    const bs = summaryOf(baseRun.rs, b, period);
    const missing: Array<{ subject: string; term: number }> = [];
    for (const [code, terms] of Object.entries(d?.cells ?? {})) {
      for (const [term, cell] of Object.entries(terms)) if (cell.status === "not_assessed") missing.push({ subject: code, term: Number(term) });
    }
    return {
      student_id: st.id,
      ...(opts.includeNames ? { name: st.name ?? null } : {}),
      draft: ds,
      live: bs,
      delta_pct: ds?.pct != null && bs?.pct != null ? round2(ds.pct - bs.pct) : null,
      position_changed: ds?.position != null && bs?.position != null && ds.position !== bs.position,
      grade_changed: !!ds && !!bs && ds.grade !== bs.grade,
      missing_marks: missing,
    };
  });

  const subjectNames = new Map(sample.cohort.subjects.map((s) => [s.code, s.name]));
  const averages = sample.cohort.subjects.map((s) => {
    const d = draftRun.rs?.classAvg[s.code]?.[period]?.value ?? null;
    const b = baseRun.rs?.classAvg[s.code]?.[period]?.value ?? null;
    return { subject: s.code, name: subjectNames.get(s.code) ?? s.code, draft: round2(d), live: round2(b), delta: d != null && b != null ? round2(d - b) : null };
  });
  const moved = averages.filter((a) => a.delta != null && Math.abs(a.delta) > MOVE_EPSILON);
  const overallDraft = draftRun.rs?.classOverall[period]?.value ?? null;
  const overallBase = baseRun.rs?.classOverall[period]?.value ?? null;

  return {
    class_group: sample.class_group,
    year: sample.year,
    term: sample.term,
    view,
    base: base ? { label: base.label, template_id: base.template_id, version: base.version } : null,
    issues: draftValidation.issues,
    blockers: draftValidation.blockers,
    compute_errors: { draft: draftRun.error, live: baseRun.error },
    totals: {
      learners: learners.length,
      changed: learners.filter((l) => l.delta_pct != null && Math.abs(l.delta_pct) > MOVE_EPSILON).length,
      positions_changed: learners.filter((l) => l.position_changed).length,
      grades_changed: learners.filter((l) => l.grade_changed).length,
      missing_marks: learners.reduce((a, l) => a + l.missing_marks.length, 0),
      class_overall: { draft: round2(overallDraft), live: round2(overallBase), delta: overallDraft != null && overallBase != null ? round2(overallDraft - overallBase) : null },
    },
    learners,
    averages,
    moved_averages: moved,
    overflow_hints: draftValidation.issues.filter((i) => i.code === "V13_COLUMNS"),
  };
}
