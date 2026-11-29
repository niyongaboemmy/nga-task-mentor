import type { Request } from "express";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../config/database";
import { ReportCardTemplateBinding, ReportCardTemplateVersion } from "../../models/ReportCardTemplate.models";
import { requirements, type CardKind, type Requirement, type TemplateDefinition } from "../../vendor/report-card-engine";
import { isFinalTerm } from "../reportCardDocument";
import { parseDefinition } from "./definition";
import { StudioError } from "./errors";
import { loadTemplate } from "./repository";
import { placementFor, resolveForPlacement, type CardPlacement } from "./resolve";
import { STUDIO_MESSAGES } from "./strings";

/**
 * Publish impact (plan §11.3): how much extra data entry a publish asks of
 * teachers in the classes that will use it this term, e.g. "adds 117 entries
 * across 3 classes". Only required items entered in the workbench count
 * (marks, brand images and synced values are not "entries").
 *
 * Classes: those with cards not yet published whose class resolves to this
 * template today, plus (before the first publish) those its bindings will
 * cover.
 */

const ENTRY_SOURCES = new Set(["workbench", "cycle"]);
const SCOPE_RANK: Record<string, number> = { class_group: 0, grade: 1, program: 2, tenant: 3 };
const MAX_CLASSES = 60;

export interface ImpactClass {
  class_group_id: number;
  class_name: string | null;
  term: string;
  academic_year: string;
  learners: number;
  subjects: number;
  entries: number;
}

export interface PublishImpact {
  added: Array<{ key: string; label: string; level: string }>;
  removed: Array<{ key: string; label: string }>;
  entries: number;
  classes: ImpactClass[];
  truncated: boolean;
}

function bindingCovers(b: { scope: string; scope_id: number }, p: CardPlacement): boolean {
  if (b.scope === "tenant") return true;
  if (b.scope === "class_group") return b.scope_id === p.class_group_id;
  if (b.scope === "grade") return b.scope_id === p.grade_id;
  if (b.scope === "program") return b.scope_id === p.program_id;
  return false;
}

const entryReqs = (def: TemplateDefinition | null, kind: CardKind): Requirement[] =>
  def ? requirements(def, kind).filter((r) => r.required && ENTRY_SOURCES.has(r.source)) : [];

/** Entries one requirement asks for in a class. */
function entriesFor(r: Requirement, learners: number, subjects: number): number {
  switch (r.level) {
    case "learner_subject":
    case "learner_subject_component":
      return learners * Math.max(subjects, 1);
    case "class_term":
    case "class_year":
      return 1;
    default:
      return r.level.startsWith("learner") ? learners : 1;
  }
}

export async function publishImpact(req: Request, templateId: number, input: { definition?: unknown }): Promise<PublishImpact> {
  const t = await loadTemplate(templateId);
  const draft = input.definition !== undefined ? parseDefinition(input.definition) : t.draft_definition;
  if (!draft) throw new StudioError(422, "VALIDATION", STUDIO_MESSAGES.noDraft);
  const live = t.current_version_id ? ((await ReportCardTemplateVersion.findByPk(t.current_version_id))?.definition ?? null) : null;
  const bindings = (await ReportCardTemplateBinding.findAll({ where: { template_id: templateId }, raw: true })) as unknown as Array<{ scope: string; scope_id: number; card_kind: string }>;

  const rows = await sequelize.query<{ class_group_id: number; class_name: string | null; term: string; academic_year: string; learners: number; subjects: number }>(
    `SELECT rc.class_group_id, MAX(rc.class_name) AS class_name, rc.term, rc.academic_year,
            COUNT(DISTINCT rc.id) AS learners, COUNT(DISTINCT rca.subject_id) AS subjects
       FROM report_cards rc
       LEFT JOIN report_card_assessments rca ON rca.report_card_id = rc.id
      WHERE rc.status IN ('draft','reviewed') AND rc.class_group_id IS NOT NULL
      GROUP BY rc.class_group_id, rc.term, rc.academic_year`,
    { type: QueryTypes.SELECT },
  );

  const classes: ImpactClass[] = [];
  const addedKeys = new Map<string, Requirement>();
  const removedKeys = new Map<string, Requirement>();
  let truncated = false;
  for (const r of rows) {
    if (classes.length >= MAX_CLASSES) {
      truncated = true;
      break;
    }
    const final = isFinalTerm(r.term);
    const p = await placementFor(req, Number(r.class_group_id));
    const kindWanted: CardKind = final ? "annual" : "termly";
    const resolved = await resolveForPlacement(p, kindWanted);
    const ours = bindings.filter((b) => bindingCovers(b, p) && (b.card_kind === "any" || b.card_kind === kindWanted));
    const covered =
      resolved?.template_id === templateId ||
      (ours.length > 0 && (!resolved || Math.min(...ours.map((b) => SCOPE_RANK[b.scope] ?? 9)) < (SCOPE_RANK[resolved.binding.scope] ?? 9)));
    if (!covered) continue;
    const kindOf = (def: TemplateDefinition | null): CardKind => (final && (def?.layout.table.annual?.length ?? 0) > 0 ? "annual" : "termly");
    const before = entryReqs(live ?? (resolved && resolved.template_id !== templateId ? resolved.definition : null), kindOf(live));
    const after = entryReqs(draft, kindOf(draft));
    const beforeKeys = new Set(before.map((x) => x.key));
    const afterKeys = new Set(after.map((x) => x.key));
    const learners = Number(r.learners) || 0;
    const subjects = Number(r.subjects) || 0;
    let entries = 0;
    for (const q of after)
      if (!beforeKeys.has(q.key)) {
        addedKeys.set(q.key, q);
        entries += entriesFor(q, learners, subjects);
      }
    for (const q of before) if (!afterKeys.has(q.key)) removedKeys.set(q.key, q);
    classes.push({ class_group_id: Number(r.class_group_id), class_name: r.class_name, term: r.term, academic_year: r.academic_year, learners, subjects, entries });
  }
  return {
    added: [...addedKeys.values()].map((q) => ({ key: q.key, label: q.label, level: q.level })),
    removed: [...removedKeys.values()].map((q) => ({ key: q.key, label: q.label })),
    entries: classes.reduce((a, c) => a + c.entries, 0),
    classes: classes.filter((c) => c.entries > 0),
    truncated,
  };
}
