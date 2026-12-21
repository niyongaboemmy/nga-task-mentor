import type { Request } from "express";
import { sequelize } from "../../config/database";
import { ReportCard } from "../../models/ReportCard.model";
import { draftComment, NAME_TOKEN, type CommentTone } from "../ai/reportCommentDrafter";
import { personalAiFrom } from "../myAiGateway";
import { isAiDisabledError } from "../aiPolicy";
import { isHandoffSignal } from "../aiHandoff";
import { buildCardDocuments, computeCardGrades, loadCohort } from "../reportCardDocument";
import { gradingOf } from "../reportCardBuilders";
import { getReportCardScheme } from "../tenantSettings";
import { isEditable } from "../reportCardWorkflow";
import { audit } from "../reportCardTemplates/audit";
import { StudioError, notFound } from "../reportCardTemplates/errors";
import { INPUT_MESSAGES } from "../reportCardTemplates/strings";
import { cycleOfCard, loadCycleContext } from "./context";
import { mayEdit, profileOf } from "./permissions";
import { cellKey, readCells, writeCell } from "./values";

/**
 * AI drafts for empty comment cells (plan §11.2, decision 4). The route runs
 * requireAi("author") first, so the school's AI usage policy decides; this
 * reuses the class-teacher comment drafter (the AI never sees the learner's
 * name: its [NAME] becomes the {{student.preferred_name}} token). Drafts are
 * saved marked "ai_draft" and count as missing until a teacher approves
 * them. Cells that already hold text are never overwritten.
 */

const MAX_TARGETS = 40;
const CONCURRENCY = 3;
const COMMENT_KINDS = new Set(["subject_comment", "term_comment", "class_teacher_comment", "head_teacher_comment"]);
export const PREFERRED_NAME_TOKEN = "{{student.preferred_name}}";

function fit(text: string, maxChars: number | undefined): string {
  const t = text.split(NAME_TOKEN).join(PREFERRED_NAME_TOKEN);
  if (!maxChars || t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars);
  const end = cut.lastIndexOf(". ");
  return end > maxChars * 0.5 ? cut.slice(0, end + 1) : cut.trimEnd();
}

export interface DraftTarget {
  key: string;
  subject_id?: number | null;
}

export async function draftCommentCells(req: Request, cardId: number, input: { targets: DraftTarget[]; tone?: CommentTone; provider?: string | null }) {
  const card = await ReportCard.findByPk(cardId);
  if (!card) throw notFound(INPUT_MESSAGES.cardNotFound);
  if (!isEditable(card.status)) throw new StudioError(409, "CARD_LOCKED", INPUT_MESSAGES.cardLocked);
  if (!input.targets?.length) throw new StudioError(400, "VALIDATION", INPUT_MESSAGES.aiNothingToDraft);
  const cycle = await cycleOfCard(card);
  const ctx = await loadCycleContext(req, cycle, { cardIds: [card.id!] });
  const profile = profileOf(req);
  const [cells] = await readCells(ctx);
  const scheme = await getReportCardScheme();
  const grades = await computeCardGrades(card, gradingOf(scheme));
  const scoreOf = new Map(grades.grades.map((g) => [g.subject_id, g.total_score]));
  const attributes = grades.attributes.map((a) => ({ attribute_name: a.attribute_name, rating: a.rating }));

  const jobs: Array<{ key: string; subject_id: number | null; maxChars?: number; requirementKey: string }> = [];
  const skipped: Array<{ key: string; reason: string }> = [];
  for (const t of input.targets.slice(0, MAX_TARGETS)) {
    const r = ctx.requirements.find((x) => x.key === t.key);
    const subjectId = r?.level === "learner_subject" ? (t.subject_id ?? null) : null;
    const key = cellKey(t.key, subjectId);
    if (!r || !COMMENT_KINDS.has(r.kind)) {
      skipped.push({ key, reason: INPUT_MESSAGES.notRequired(t.key) });
      continue;
    }
    const cell = cells.cells[key];
    if (!cell) {
      skipped.push({ key, reason: INPUT_MESSAGES.notRequired(key) });
      continue;
    }
    if (cell.value != null && String(cell.value).trim() !== "") {
      skipped.push({ key, reason: "Already written." });
      continue;
    }
    if (!(await mayEdit(req, profile, ctx, card, r, subjectId))) {
      skipped.push({ key, reason: INPUT_MESSAGES.notYourItem });
      continue;
    }
    jobs.push({ key, subject_id: subjectId, maxChars: r.validation.maxChars, requirementKey: r.key });
  }
  if (!jobs.length) return { drafted: [], skipped, failed: [] };

  // A comment on the whole card reads the overall result and position printed on it.
  let summary: { average: number | null; position: number | null; position_of: number | null } | null = null;
  if (jobs.some((j) => j.subject_id == null)) {
    try {
      const docs = await buildCardDocuments(req, [card], { directory: ctx.directory, cohort: await loadCohort(card), studio: false });
      summary = docs.get(card.id!)?.summary ?? null;
    } catch (e: any) {
      console.warn("[report-card-inputs] no position for the AI draft:", e?.message ?? e);
    }
  }

  const drafted: Array<{ key: string; subject_id: number | null; text: string; provider: string }> = [];
  const failed: Array<{ key: string; reason: string }> = [];
  const personal = personalAiFrom(req, "author", "tm.report-comment");
  let next = 0;
  let fatal: unknown = null;
  const worker = async () => {
    while (next < jobs.length && !fatal) {
      const job = jobs[next++];
      const subjects = job.subject_id != null
        ? [{ name: ctx.subjectNames[job.subject_id] ?? "this subject", score: scoreOf.get(job.subject_id) ?? null }]
        : grades.grades.map((g) => ({ name: ctx.subjectNames[g.subject_id] ?? `Subject #${g.subject_id}`, score: g.total_score }));
      try {
        const d = await draftComment({
          term: card.term,
          academicYear: card.academic_year,
          subjects,
          ...(job.subject_id == null && summary ? { overall: summary.average, position: summary.position, positionOf: summary.position_of } : {}),
          attributes: job.subject_id != null ? [] : attributes,
          tone: input.tone,
          provider: input.provider ?? null,
          personal,
        });
        drafted.push({ key: job.key, subject_id: job.subject_id, text: fit(d.comment, job.maxChars), provider: d.provider_used });
      } catch (e: any) {
        if (isAiDisabledError(e) || isHandoffSignal(e)) {
          fatal = e;
          return;
        }
        failed.push({ key: job.key, reason: e?.statusCode === 400 ? e.message : INPUT_MESSAGES.aiUnavailable });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
  if (fatal) throw fatal;

  if (drafted.length) {
    await sequelize.transaction(async (t) => {
      for (const d of drafted) {
        const r = ctx.requirements.find((x) => x.key === jobs.find((j) => j.key === d.key)!.requirementKey)!;
        await writeCell(card, r, d.subject_id, d.text, { userId: profile.userId, source: "ai_draft", approver: false, t });
      }
      await audit(req, { entity: "input", entityId: card.id!, action: "ai_draft", summary: `AI drafted ${drafted.length} comment${drafted.length === 1 ? "" : "s"} on report card #${card.id}`, details: { keys: drafted.map((d) => d.key), providers: [...new Set(drafted.map((d) => d.provider))] } }, t);
    });
  }
  const [after] = await readCells({ ...ctx, cards: [await card.reload()] });
  return { drafted, skipped, failed, etag: after.etag, cells: after.cells };
}
