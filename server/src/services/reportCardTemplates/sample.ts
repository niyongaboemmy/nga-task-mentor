import type { Request } from "express";
import { Op, QueryTypes } from "sequelize";
import { sequelize } from "../../config/database";
import { ReportCard } from "../../models/ReportCard.model";
import { ReportCardInput, ReportCardSubjectComment } from "../../models/ReportCardTemplate.models";
import type { CohortData, CohortStudent, CohortSubject, TemplateDefinition } from "../../vendor/report-card-engine";
import { buildCardDocuments, termIndex, type ReportCardDocument } from "../reportCardDocument";
import { loadSchoolDirectory, type SchoolDirectory } from "../schoolDirectory";
import { resolveAcademicYearId, resolveCurrentAcademicPeriodNames } from "../../utils/misUtils";
import { StudioError } from "./errors";
import { STUDIO_MESSAGES } from "./strings";

/**
 * Cohort data for the Studio preview and the dry run (plan §4.3): a real
 * class of the school, every term of the year it has cards for, built from
 * the same documents the workbench renders (so marks, mappings, absent /
 * exempt and component weights are exactly what the cards use). Names go
 * only to callers allowed to see them (APPROVE / MANAGE); the client
 * anonymises on demand.
 */

export interface SampleQuery {
  class_group_id?: number | null;
  /** Term name ("Term 2"); default: the current term, else the latest the class has. */
  term?: string | null;
  /** Academic year name ("2025-2026"); default: the current year. */
  year?: string | null;
}

export interface SampleResult {
  cohort: CohortData;
  /** Cohort subject code -> MIS subject id. */
  subject_ids: Record<string, number>;
  /** String(student id) -> term number -> report card id. */
  card_ids: Record<string, Record<number, number>>;
  /** Term number -> term name as stored on the cards. */
  term_names: Record<number, string>;
  class_group: { id: number; name: string | null; grade_name: string | null; program_name: string | null };
  term: string | null;
  term_number: number | null;
  year: string;
  classes: Array<{ class_group_id: number; class_name: string | null; cards: number }>;
}

/** Class groups with report cards in a year (the preview's class picker). */
export async function classesWithCards(year: string) {
  const rows = await sequelize.query<{ class_group_id: number; class_name: string | null; cards: number }>(
    `SELECT class_group_id, MAX(class_name) AS class_name, COUNT(*) AS cards
       FROM report_cards WHERE academic_year = :year AND class_group_id IS NOT NULL
      GROUP BY class_group_id ORDER BY class_name`,
    { replacements: { year }, type: QueryTypes.SELECT },
  );
  return rows.map((r) => ({ class_group_id: Number(r.class_group_id), class_name: r.class_name, cards: Number(r.cards) }));
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** The definition's group a document subject belongs in: by label, then RTB category, else the first group. */
function groupKeyFor(def: TemplateDefinition | null, docGroup: string | null, category: string | null | undefined): string {
  const groups = def?.structure?.subject_groups ?? [];
  if (!groups.length) return "core";
  const byLabel = groups.find((g) => norm(g.label) === norm(docGroup));
  if (byLabel) return byLabel.key;
  if (category) {
    const byCat = groups.find((g) => g.key === category || norm(g.label).includes(category));
    if (byCat) return byCat.key;
  }
  return groups[0].key;
}

export async function buildSampleCohort(req: Request, q: SampleQuery, def: TemplateDefinition | null): Promise<SampleResult> {
  const period = await resolveCurrentAcademicPeriodNames(req).catch(() => ({ term: null, academicYear: null }));
  let year = q.year?.trim() || period.academicYear || null;
  if (!year) {
    const latest = await ReportCard.findOne({ order: [["updated_at", "DESC"]], attributes: ["academic_year"] });
    year = latest?.academic_year ?? null;
  }
  if (!year) throw new StudioError(404, "NO_CLASS_DATA", STUDIO_MESSAGES.noClassData);
  const classes = await classesWithCards(year);
  const classGroupId = q.class_group_id ?? classes.slice().sort((a, b) => b.cards - a.cards)[0]?.class_group_id ?? null;
  if (classGroupId == null) throw new StudioError(404, "NO_CLASS_DATA", STUDIO_MESSAGES.noClassData, { year });

  const cards = await ReportCard.findAll({ where: { class_group_id: classGroupId, academic_year: year } });
  if (!cards.length) throw new StudioError(404, "NO_CLASS_DATA", STUDIO_MESSAGES.noClassData, { class_group_id: classGroupId, year });

  let directory: SchoolDirectory | null = null;
  try {
    directory = await loadSchoolDirectory(req, (await resolveAcademicYearId(req)) ?? null);
  } catch (e: any) {
    console.warn("[report-card-studio] sample: directory unavailable:", e?.message ?? e);
  }

  // Term names -> numbers (Term 1..3); unparseable names follow in their own order.
  const termNames = [...new Set(cards.map((c) => c.term))];
  const termNo = new Map<string, number>();
  let extra = 10;
  for (const name of termNames.sort()) termNo.set(name, termIndex(name) ?? extra++);

  const docs = new Map<number, ReportCardDocument>();
  for (const name of termNames) {
    const ofTerm = cards.filter((c) => c.term === name);
    const built = await buildCardDocuments(req, ofTerm, { cohort: ofTerm, directory, studio: false });
    for (const [id, d] of built) docs.set(id, d);
  }

  const cardIds = cards.map((c) => c.id!);
  const [comments, inputs, decisions] = await Promise.all([
    ReportCardSubjectComment.findAll({ where: { report_card_id: { [Op.in]: cardIds } }, raw: true }),
    ReportCardInput.findAll({ where: { report_card_id: { [Op.in]: cardIds }, input_key: { [Op.like]: "field:%" } }, raw: true }),
    sequelize.query<{ id: number; decision: string | null }>(`SELECT id, decision FROM report_cards WHERE id IN (:ids)`, {
      replacements: { ids: cardIds },
      type: QueryTypes.SELECT,
    }).catch(() => [] as Array<{ id: number; decision: string | null }>),
  ]);
  const decisionOf = new Map(decisions.map((d) => [Number(d.id), d.decision]));

  // Subjects: union over every document, in card order.
  const subjects = new Map<number, { name: string; group: string | null; category: string | null; teacher: string | null; weight: number | null; display: string | null }>();
  for (const d of docs.values()) {
    for (const g of d.groups) {
      for (const s of g.subjects) {
        if (subjects.has(s.subject_id)) continue;
        subjects.set(s.subject_id, { name: s.name, group: g.name, category: s.category ?? null, teacher: s.teacher, weight: s.tvet?.weight ?? s.weight ?? null, display: s.code ?? null });
      }
    }
  }
  const displayCounts = new Map<string, number>();
  for (const s of subjects.values()) if (s.display) displayCounts.set(s.display, (displayCounts.get(s.display) ?? 0) + 1);
  const codeOf = new Map<number, string>();
  const subjectIds: Record<string, number> = {};
  const cohortSubjects: CohortSubject[] = [];
  for (const [id, s] of subjects) {
    const code = s.display && displayCounts.get(s.display) === 1 ? s.display : `S${id}`;
    codeOf.set(id, code);
    subjectIds[code] = id;
    cohortSubjects.push({ code, name: s.name, group: groupKeyFor(def, s.group, s.category), teacher: s.teacher, weight: s.weight });
  }

  const students = new Map<string, CohortStudent>();
  const cardMap: Record<string, Record<number, number>> = {};
  for (const c of cards) {
    const d = docs.get(c.id!);
    if (!d) continue;
    const sid = String(c.student_id);
    const term = termNo.get(c.term)!;
    let st = students.get(sid);
    if (!st) {
      st = {
        id: c.student_id,
        name: d.student.name,
        preferred_name: null,
        registration: d.student.registration_number,
        enrolled: [],
        marks: {},
        behaviour: {},
        comments: {},
        term_comments: {},
        fields: {},
        decision: null,
      };
      students.set(sid, st);
    }
    st.enrolled!.push(term);
    const marks: Record<string, Record<string, number | null>> = {};
    for (const g of d.grades) {
      const code = codeOf.get(g.subject_id);
      if (!code) continue;
      const cats: Record<string, number | null> = {};
      for (const [cat, r] of Object.entries(g.categories ?? {})) if (r) cats[cat] = r.avg_percentage;
      marks[code] = cats;
    }
    st.marks![term] = marks;
    st.behaviour![term] = d.behaviour?.mark ?? c.behaviour_mark ?? null;
    if (d.comments.class_teacher) st.term_comments![term] = d.comments.class_teacher;
    const dec = decisionOf.get(c.id!);
    if (dec) st.decision = dec;
    (cardMap[sid] ??= {})[term] = c.id!;
  }
  const studentOfCard = new Map(cards.map((c) => [c.id!, String(c.student_id)]));
  for (const cm of comments as any[]) {
    const st = students.get(studentOfCard.get(Number(cm.report_card_id)) ?? "");
    const code = codeOf.get(Number(cm.subject_id));
    if (st && code) st.comments![code] = cm.comment;
  }
  for (const inp of inputs as any[]) {
    const st = students.get(studentOfCard.get(Number(inp.report_card_id)) ?? "");
    if (st) st.fields![String(inp.input_key).slice("field:".length)] = typeof inp.value === "string" ? safeJson(inp.value) : inp.value;
  }

  const terms = [...new Set([...termNo.values()])].sort((a, b) => a - b);
  for (const st of students.values()) st.enrolled = [...new Set(st.enrolled)].sort((a, b) => a - b);
  const anyDoc = docs.values().next().value as ReportCardDocument | undefined;
  // The Studio may ask for a term by number ("2"); map it to the stored name.
  const asked = q.term?.trim() || null;
  const askedName = asked && /^\d+$/.test(asked) ? ([...termNo].find(([, n]) => n === Number(asked))?.[0] ?? null) : asked;
  const currentTerm = askedName || (period.term && termNo.has(period.term) ? period.term : termNames.sort((a, b) => (termNo.get(b)! - termNo.get(a)!))[0]) || null;

  const cohort: CohortData = {
    key: `class:${classGroupId}:${year}`,
    class_name: anyDoc?.student.class_name ?? cards[0].class_name ?? undefined,
    year,
    program: anyDoc?.student.program_name ?? undefined,
    qualification: anyDoc?.qualification
      ? { title: anyDoc.qualification.title ?? undefined, trade: anyDoc.qualification.trade ?? undefined, rqf: anyDoc.qualification.rqf_level ?? undefined, sector: anyDoc.qualification.sector ?? undefined }
      : undefined,
    terms,
    subjects: cohortSubjects,
    students: [...students.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))),
  };
  const termNamesOut: Record<number, string> = {};
  for (const [name, n] of termNo) termNamesOut[n] = name;
  return {
    cohort,
    subject_ids: subjectIds,
    card_ids: cardMap,
    term_names: termNamesOut,
    class_group: {
      id: classGroupId,
      name: cohort.class_name ?? null,
      grade_name: anyDoc?.student.grade_name ?? null,
      program_name: anyDoc?.student.program_name ?? null,
    },
    term: currentTerm,
    term_number: currentTerm ? (termNo.get(currentTerm) ?? termIndex(currentTerm)) : null,
    year,
    classes,
  };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
