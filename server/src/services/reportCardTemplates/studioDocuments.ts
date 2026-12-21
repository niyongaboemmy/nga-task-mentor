import type { Request } from "express";
import { Op } from "sequelize";
import { AppSetting } from "../../models/AiSettings.model";
import { ReportCardInput, ReportCardSubjectComment } from "../../models/ReportCardTemplate.models";
import { compute, type CohortData, type CohortStudent, type CohortSubject, type TemplateDefinition } from "../../vendor/report-card-engine";
import { engineV2Mode, hasSubjectWeights, normalStored, overlay, schemeGroupLabel, subjectWeightOf, tvetStored, type EngineAdapterContext, type EngineCohortMember } from "../reportCardEngineAdapter";
import { currentTenantOrNull } from "../../vendor/nga-tenancy";
import type { ReportCardDocument } from "../reportCardDocument";
import { qualificationOf } from "../reportCardDocument";
import { sliceResultForStudent } from "../reportCardPdf/document";
import type { SchoolDetails, StudioDocPayload } from "../reportCardPdf/types";
import { getSchoolProfile } from "../schoolProfile";
import { documentLogoUrl } from "../cardLogo";
import { assetUrlMap } from "./assets";
import { getBrand } from "./brand";
import { approvedDecisions, proposedDecisions, waivedKeys, WAIVED_MARK } from "./decisions";
import { CONVERTED_KEY } from "./conversion";
import { studioEnabled } from "./flags";
import { resolveTemplate, type ResolvedTemplate } from "./resolve";
import { cardVerification } from "./verification";

/**
 * Real cards from published templates (plan §5 + §12). While the tenant's
 * Studio is on, every document whose class resolves to a published template
 * gets `studio`: the engine ResultSet for its class (sliced to the learner,
 * so snapshots never carry classmates' marks), the brand kit, the school
 * block and the verification code. The PDF dispatcher then draws it with the
 * Studio renderer; documents without it keep the legacy renderers.
 *
 * The converted "School card" v1 (the school's own settings, calculation
 * compat tm_legacy) is NOT attached: it is the legacy card by construction,
 * so tenants that only turned the Studio on see no change until they publish
 * a template of their own.
 *
 * Year cards (plan §20 default 2): a final-term card resolves the "annual"
 * binding first and, when its template designs a year block, is computed in
 * the annual view with the earlier terms of the year (loaded on demand for
 * Normal / Cambridge classes; TVET already has them).
 *
 * One set of numbers (definitionFor): the document's own fields (subject
 * totals, grades, positions, averages, the TVET decision) are overlaid with
 * the template's ResultSet, so rankings, school reports and the legacy PDF
 * fields agree with the card. ENGINE_V2=off is the kill switch for that
 * overlay; the Studio drawing still uses the template.
 *
 * Decisions: an approved manual decision wins over any rule; a card not yet
 * issued shows the class teacher's proposal. Waived required items print "–".
 *
 * Never throws: on any failure the document is served without `studio`.
 */

type Doc = ReportCardDocument & { studio?: StudioDocPayload };

export async function convertedVersionId(): Promise<number | null> {
  try {
    const row = await AppSetting.findByPk(CONVERTED_KEY);
    const v = row?.value ? JSON.parse(row.value) : null;
    return v && Number.isInteger(v.version_id) ? Number(v.version_id) : null;
  } catch {
    return null;
  }
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** The definition's group key for a document group name (label match, else the first group). */
function groupKey(def: TemplateDefinition, docGroup: string | null, category: string | null | undefined): string {
  const groups = def.structure?.subject_groups ?? [];
  if (!groups.length) return "core";
  return (
    groups.find((g) => g.label === docGroup)?.key ??
    groups.find((g) => norm(g.label) === norm(docGroup))?.key ??
    // A converted School card stores the scheme group name cleaned and cut to 40 characters.
    (docGroup ? groups.find((g) => g.label === schemeGroupLabel(docGroup))?.key : undefined) ??
    (category ? groups.find((g) => g.key === category)?.key : undefined) ??
    groups[0].key
  );
}

/** Every stored category a component may read: raw categories plus the derived FA / CA / IA. */
function storedMarks(grades: EngineCohortMember["grades"]): Record<string, Record<string, number | null>> {
  const out: Record<string, Record<string, number | null>> = {};
  for (const g of grades) {
    const raw = normalStored(g);
    const derived = tvetStored(g);
    const cats: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(derived)) if (v != null) cats[k] = v;
    for (const [k, v] of Object.entries(raw)) if (v != null) cats[k] = v;
    out[String(g.subject_id)] = cats;
  }
  return out;
}

function subjectsOf(def: TemplateDefinition, docs: Doc[], memberSubjectIds: Set<number>): { subjects: CohortSubject[]; codeOf: Map<number, string> } {
  const known = new Map<number, { name: string; group: string | null; category: string | null; teacher: string | null; weight: number | null; code: string | null }>();
  for (const d of docs)
    for (const g of d.groups)
      for (const s of g.subjects)
        if (!known.has(s.subject_id))
          known.set(s.subject_id, { name: s.name, group: g.name, category: s.category ?? null, teacher: s.teacher, weight: (s as any).tvet?.weight ?? (s as any).weight ?? null, code: s.code ?? null });
  const counts = new Map<string, number>();
  for (const s of known.values()) if (s.code) counts.set(s.code, (counts.get(s.code) ?? 0) + 1);
  const codeOf = new Map<number, string>();
  const subjects: CohortSubject[] = [];
  for (const sid of [...known.keys(), ...[...memberSubjectIds].filter((x) => !known.has(x))]) {
    const s = known.get(sid);
    const code = s?.code && counts.get(s.code) === 1 ? s.code : `S${sid}`;
    codeOf.set(sid, code);
    subjects.push({ code, name: s?.name ?? code, group: groupKey(def, s?.group ?? null, s?.category), teacher: s?.teacher ?? undefined, weight: s?.weight ?? undefined });
  }
  return { subjects, codeOf };
}

/**
 * The qualification box of a class (TVET header): the legacy document's own block when it has one
 * (TVET schools; school overrides already applied), else the same rule the legacy builder uses
 * (qualificationOf: grade RQF level, "Year n" or "Level n" in the class name, "Level <n>" title)
 * completed from the school profile. Without it the card printed the editor hint
 * "This class has no qualification details".
 */
async function qualificationFor(doc: Doc, req: Request | null): Promise<CohortData["qualification"]> {
  const legacy = (doc as { qualification?: { rqf_level: string | null; trade: string | null; title: string | null; sector: string | null } }).qualification ?? null;
  let base = legacy;
  type QualProfile = { trade?: string | null; qualification_title?: string | null; sector?: string | null };
  let profile: QualProfile | null = null;
  if (!base || !base.title || !base.trade || !base.sector) {
    try {
      profile = ((await getSchoolProfile(req)).profile as QualProfile | null | undefined) ?? null;
    } catch {
      profile = null;
    }
  }
  if (!base) {
    const subjects = (doc.groups ?? []).flatMap((g) => g.subjects ?? []);
    base = qualificationOf(subjects, profile?.trade || doc.student.program_name || null, doc.student.class_name, doc.student.grade_name, null);
  }
  const q = {
    title: base.title || profile?.qualification_title || undefined,
    trade: base.trade || profile?.trade || undefined,
    rqf: base.rqf_level || undefined,
    sector: base.sector || profile?.sector || undefined,
  };
  return q.title || q.trade || q.rqf || q.sector ? q : undefined;
}

async function schoolDetails(req: Request | null): Promise<SchoolDetails | null> {
  try {
    const p = (await getSchoolProfile(req)).profile;
    if (!p) return null;
    const out: SchoolDetails = { name: p.name ?? "" };
    if (p.contact_phone) out.phone = p.contact_phone;
    if (p.contact_email) out.email = p.contact_email;
    if (p.district) out.district = p.district;
    if (p.head_teacher_name) out.head_name = p.head_teacher_name;
    if (p.address) out.address_line = p.address;
    if (!out.name) delete (out as Partial<SchoolDetails>).name;
    return out;
  } catch {
    return null;
  }
}

const ISSUED = new Set(["approved", "published"]);

/** Signed image URLs for a payload (fresh on every serve; signatures expire). */
function assetUrlsFor(payload: Pick<StudioDocPayload, "brand" | "result">): Record<string, string> {
  try {
    return assetUrlMap(payload.brand ?? null, payload.result?.def?.layout?.theme ?? null);
  } catch {
    return {};
  }
}

/**
 * The document as it is sent to a browser: a Studio card gets fresh signed
 * asset URLs (stored snapshots carry expired ones, or none), and so does the
 * logo of a Normal or TVET card.
 */
export function withStudioAssetUrls<T extends { studio?: StudioDocPayload | unknown; school?: ReportCardDocument["school"] }>(given: T): T {
  const logo = documentLogoUrl(given?.school?.logo_ref);
  const doc = logo ? { ...given, school: { ...given.school!, logo_url: logo } } : given;
  const p = doc?.studio as StudioDocPayload | undefined;
  if (!p || typeof p !== "object" || !p.result) return doc;
  return { ...doc, studio: { ...p, asset_urls: assetUrlsFor(p) } };
}

/** Year view for a final-term card: an annual (or "any") binding whose template prints a year block. */
function wantsAnnual(resolved: ResolvedTemplate): boolean {
  return resolved.binding.card_kind !== "termly" && (resolved.definition.layout?.table?.annual?.length ?? 0) > 0;
}

export async function attachStudioPayloads(req: Request | null, docs: Map<number, ReportCardDocument>, ctx: EngineAdapterContext): Promise<Map<number, ReportCardDocument>> {
  if (!docs.size) return docs;
  try {
    if (!(await studioEnabled())) return docs;
    const skipVersion = await convertedVersionId();
    const resolvedByClass = new Map<string, ResolvedTemplate | null>();
    const resolveFor = async (classGroupId: number | null, kind: "termly" | "annual") => {
      const k = `${classGroupId ?? "-"}:${kind}`;
      if (!resolvedByClass.has(k)) resolvedByClass.set(k, await resolveTemplate({ class_group_id: classGroupId }, { req, cardKind: kind }));
      return resolvedByClass.get(k) ?? null;
    };
    const overlayOn = engineV2Mode() !== "off";
    const tenant = currentTenantOrNull()?.tid ?? null;

    let brand: StudioDocPayload["brand"] | undefined;
    let school: SchoolDetails | null | undefined;
    const out = new Map(docs);

    for (const cohort of ctx.cohorts) {
      const mine = cohort.members.filter((m) => docs.has(m.cardId));
      if (!mine.length) continue;
      const firstDoc = docs.get(mine[0].cardId)! as Doc;
      const classGroupId = firstDoc.student.class_group_id ?? null;
      const final = !!firstDoc.tvet?.final || ctx.isFinal(cohort.members[0].term);
      let resolved = final ? await resolveFor(classGroupId, "annual") : null;
      let annual = !!resolved && wantsAnnual(resolved);
      if (!annual) {
        resolved = await resolveFor(classGroupId, "termly");
        annual = false;
      }
      if (!resolved || resolved.version_id === skipVersion) continue;
      const current = ctx.termIndex(cohort.members[0].term) ?? 1;

      const cardIds = cohort.members.map((m) => m.cardId);
      // Earlier terms of the year: TVET members carry them; others are loaded now.
      const earlierOf = new Map<number, EngineCohortMember["earlier"]>();
      if (annual) {
        for (const m of cohort.members) if (m.earlier.length) earlierOf.set(m.cardId, m.earlier);
        const missing = cohort.members.filter((m) => !m.earlier.length).map((m) => m.cardId);
        if (missing.length && ctx.earlierFor) for (const [id, list] of await ctx.earlierFor(missing)) earlierOf.set(id, list);
      }

      const memberSubjects = new Set<number>();
      for (const m of cohort.members) {
        for (const g of m.grades) memberSubjects.add(g.subject_id);
        for (const e of earlierOf.get(m.cardId) ?? []) for (const g of e.grades) memberSubjects.add(g.subject_id);
      }
      const cohortDocs = cohort.members.map((m) => docs.get(m.cardId) as Doc | undefined).filter((d): d is Doc => !!d);
      const { subjects, codeOf } = subjectsOf(resolved.definition, cohortDocs, memberSubjects);
      // The school's own subject weights (Normal builder) apply to a template that takes the plain mean.
      let def = resolved.definition;
      if (ctx.builder !== "tvet" && hasSubjectWeights(ctx.scheme) && def.calculation?.overall?.weighting === "equal") {
        def = { ...def, calculation: { ...def.calculation, overall: { ...def.calculation.overall, weighting: "by_weight" } } };
        const sidOf = new Map([...codeOf].map(([sid, code]) => [code, sid]));
        for (const sub of subjects) sub.weight = subjectWeightOf(ctx.scheme, sidOf.get(sub.code) ?? -1);
      }
      const recode = (marks: Record<string, Record<string, number | null>>) => {
        const r: Record<string, Record<string, number | null>> = {};
        for (const [sid, cats] of Object.entries(marks)) r[codeOf.get(Number(sid)) ?? `S${sid}`] = cats;
        return r;
      };

      const [comments, inputs, approved, proposed, waived] = await Promise.all([
        ReportCardSubjectComment.findAll({ where: { report_card_id: { [Op.in]: cardIds }, source: "teacher" }, raw: true }),
        ReportCardInput.findAll({ where: { report_card_id: { [Op.in]: cardIds }, input_key: { [Op.like]: "field:%" } }, raw: true }),
        ctx.decisions ? Promise.resolve(ctx.decisions) : approvedDecisions(cardIds),
        proposedDecisions(cardIds),
        waivedKeys(cardIds),
      ]);

      const terms = new Set<number>([current]);
      const students: CohortStudent[] = cohort.members.map((m) => {
        const d = docs.get(m.cardId) as Doc | undefined;
        const marks: NonNullable<CohortStudent["marks"]> = {};
        const behaviour: Record<number, number | null> = {};
        const termComments: Record<number, string> = {};
        for (const e of earlierOf.get(m.cardId) ?? []) {
          const t = ctx.termIndex(e.term);
          if (t != null && t < current && !marks[t]) {
            marks[t] = recode(storedMarks(e.grades));
            behaviour[t] = e.behaviour;
            if (e.comment) termComments[t] = e.comment;
            terms.add(t);
          }
        }
        marks[current] = recode(storedMarks(m.grades));
        behaviour[current] = m.behaviour;
        if (d?.comments.class_teacher) termComments[current] = d.comments.class_teacher;
        const issued = !!d && ISSUED.has(d.card.status);
        const st: CohortStudent = {
          id: m.cardId,
          name: d?.student.name,
          preferred_name: d?.student.preferred_name ?? null,
          registration: d?.student.registration_number ?? undefined,
          enrolled: Object.keys(marks).map(Number).sort((a, b) => a - b),
          marks,
          behaviour,
          comments: {},
          term_comments: termComments,
          fields: {},
          decision: approved.get(m.cardId) ?? (issued ? null : (proposed.get(m.cardId) ?? null)),
          ...(m.counted === false ? { unranked: true } : {}),
        };
        return st;
      });
      const byCard = new Map(students.map((s) => [Number(s.id), s]));
      for (const c of comments as any[]) {
        const st = byCard.get(Number(c.report_card_id));
        const code = codeOf.get(Number(c.subject_id));
        if (st && code) st.comments![code] = c.comment;
      }
      for (const inp of inputs as any[]) {
        const st = byCard.get(Number(inp.report_card_id));
        if (!st) continue;
        let v: unknown = inp.value;
        if (typeof v === "string") {
          try {
            v = JSON.parse(v);
          } catch {
            /* plain text value */
          }
        }
        st.fields![String(inp.input_key).slice("field:".length)] = v;
      }
      // Waived required items print "–" where the value would be.
      for (const [cardId, keys] of waived) {
        const st = byCard.get(cardId);
        if (!st) continue;
        for (const key of keys) {
          if (key.startsWith("subject_comment:")) {
            const code = codeOf.get(Number(key.slice("subject_comment:".length)));
            if (code && !st.comments![code]) st.comments![code] = WAIVED_MARK;
          } else if (key.startsWith("field:")) {
            const f = key.slice("field:".length);
            if (st.fields![f] == null || st.fields![f] === "") st.fields![f] = WAIVED_MARK;
          } else if (key === "term_comment" || key === "class_teacher_comment") {
            if (!st.term_comments![current]) st.term_comments![current] = WAIVED_MARK;
          } else if (key === "decision" && !st.decision) st.decision = WAIVED_MARK;
        }
      }

      const data: CohortData = {
        terms: [...terms].sort((a, b) => a - b),
        subjects,
        students,
        class_name: firstDoc.student.class_name ?? undefined,
        year: firstDoc.card.academic_year,
        program: firstDoc.student.program_name ?? undefined,
        qualification: await qualificationFor(firstDoc, req),
      };
      const R = compute(def, data, annual ? { kind: "annual" } : { kind: "termly", term: current });
      const groupOfCode = new Map(subjects.map((x) => [x.code, x.group]));
      const codes = { codeOf: (sid: number) => codeOf.get(sid) ?? `S${sid}`, groupOf: (sid: number) => groupOfCode.get(codeOf.get(sid) ?? "") ?? "core" };

      if (brand === undefined) brand = (await getBrand()).theme ?? null;
      if (school === undefined) school = await schoolDetails(req);
      let changed = 0;
      for (const m of mine) {
        let doc = docs.get(m.cardId) as Doc;
        if (overlayOn) {
          const o = overlay(doc, { def, R, current, final: annual }, ctx, codes);
          changed += o.changes.length;
          doc = o.doc as Doc;
        }
        const keys = waived.get(m.cardId);
        if (keys?.has("head_teacher_comment") && !doc.comments.head_teacher) doc = { ...doc, comments: { ...doc.comments, head_teacher: WAIVED_MARK } };
        if (keys && (keys.has("class_teacher_comment") || keys.has("term_comment")) && !doc.comments.class_teacher)
          doc = { ...doc, comments: { ...doc.comments, class_teacher: WAIVED_MARK } };
        const issued = ISSUED.has(doc.card.status);
        const v = issued ? await cardVerification(m.cardId) : null;
        const payload: StudioDocPayload = {
          template_version_id: resolved.version_id,
          result: sliceResultForStudent(R, m.cardId),
          student_id: m.cardId,
          brand,
          school: school ?? undefined,
          verification: v ? { code: v.code, version: v.version, url: v.url } : null,
        };
        payload.asset_urls = assetUrlsFor(payload);
        out.set(m.cardId, { ...doc, studio: payload } as Doc);
      }
      if (changed > 0)
        console.info(`[engine-v2] template ${JSON.stringify({ tenant, template_version_id: resolved.version_id, cohort: cohort.key, view: annual ? "annual" : "termly", fields_changed: changed })}`);
    }
    return out;
  } catch (e) {
    console.error(`[report-card-studio] studio payload skipped: ${e instanceof Error ? e.message : String(e)}`);
    return docs;
  }
}
