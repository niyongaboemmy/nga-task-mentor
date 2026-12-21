import type { Request } from "express";
import { Op } from "sequelize";
import { sequelize } from "../../config/database";
import { ReportCard } from "../../models/ReportCard.model";
import { ReportCardInputOverride, ReportCycleResponsibility } from "../../models/ReportCardTemplate.models";
import type { ReportCycle } from "../../models/ReportCardWorkflow.model";
import { checkRequirementValue, type Requirement } from "../../vendor/report-card-engine";
import { isEditable } from "../reportCardWorkflow";
import { audit } from "../reportCardTemplates/audit";
import { StudioError, notFound } from "../reportCardTemplates/errors";
import { notify } from "../reportCardTemplates/notifications";
import { localIdsForMis, usersWithPermission } from "../reportCardTemplates/people";
import { INPUT_MESSAGES, NOTIFY_MESSAGES } from "../reportCardTemplates/strings";
import { cycleOfCard, LEARNER_LEVELS, loadCycle, loadCycleContext, type CycleContext } from "./context";
import { mayEdit, mayEditSync, profileOf, type EditorProfile } from "./permissions";
import { cellKey, missingItems, normalizeValue, parseCellKey, readCells, writeCell, type CardCells } from "./values";
import type { InputSource } from "../../models/ReportCardTemplate.models";

/**
 * Data entry (plan §11.4): the requirement matrix, batch cell writes with a
 * per-card etag, waivers, completeness and the V23 approval gate.
 */

const DEADLINE_RED_MS = 48 * 3600_000;
const ATTRIBUTE_RATINGS = ["Excellent", "Very good", "Good"];

export interface CellChange {
  key: string;
  subject_id?: number | null;
  value: unknown;
  /** Approve an AI-drafted comment as it stands. */
  approve?: boolean;
}

export interface CellError {
  key: string;
  subject_id: number | null;
  code: "NOT_REQUIRED" | "FORBIDDEN" | "INVALID" | "READ_ONLY";
  message: string;
}

function requirementFor(ctx: CycleContext, change: CellChange): { r: Requirement | null; subjectId: number | null; key: string } {
  const parsed = parseCellKey(change.key);
  const subjectId = change.subject_id ?? parsed.subject_id;
  const r = ctx.requirements.find((x) => x.key === parsed.requirement) ?? null;
  return { r, subjectId: r?.level === "learner_subject" ? subjectId : null, key: cellKey(parsed.requirement, r?.level === "learner_subject" ? subjectId : null) };
}

function deadlineStatus(ctx: CycleContext) {
  if (!ctx.deadline) return { deadline: null, hours_left: null, severity: "none" as const };
  const ms = ctx.deadline.getTime() - Date.now();
  return { deadline: ctx.deadline.toISOString(), hours_left: Math.round(ms / 3600_000), severity: ms <= 0 ? ("overdue" as const) : ms <= DEADLINE_RED_MS ? ("red" as const) : ("amber" as const) };
}

/** Who enters what in a cycle, for reminders (background jobs have no MIS token). */
export async function recordResponsibilities(ctx: CycleContext): Promise<void> {
  if (!ctx.directory) return;
  try {
    const misIds = [...new Set([...ctx.subjectTeachers.values()].flat())];
    const local = await localIdsForMis(misIds);
    const rows: Array<{ user_id: number; role: string; subject_id: number }> = [];
    for (const [sid, teachers] of ctx.subjectTeachers) for (const t of teachers) if (local.has(t)) rows.push({ user_id: local.get(t)!, role: "subject_teacher", subject_id: sid });
    for (const r of rows) {
      await ReportCycleResponsibility.upsert({ cycle_id: ctx.cycle.id, ...r } as any);
    }
  } catch (e: any) {
    console.warn("[report-card-inputs] responsibilities not recorded:", e?.message ?? e);
  }
}

export async function requirementMatrix(req: Request, cycleId: number, classGroupId?: number | null) {
  const cycle = await loadCycle(cycleId);
  if (classGroupId != null && classGroupId !== cycle.class_group_id) throw new StudioError(400, "VALIDATION", "class_group_id does not match this report cycle.");
  const ctx = await loadCycleContext(req, cycle, { rosterOnly: true });
  const profile = profileOf(req);
  const cards = await readCells(ctx, { marks: true, editableKeys: (card, r, subjectId) => isEditable(card.status) && mayEditSync(profile, ctx, r, subjectId) });
  void recordResponsibilities(ctx);
  const names = new Map((ctx.directory?.students ?? []).map((s) => [s.mis_user_id, s]));
  return {
    cycle: { id: cycle.id, class_group_id: cycle.class_group_id, class_name: cycle.class_name, term: cycle.term, academic_year: cycle.academic_year, next_term_begins_on: cycle.next_term_begins_on, ...deadlineStatus(ctx) },
    template: ctx.template,
    card_kind: ctx.cardKind,
    requirements: ctx.requirements,
    subjects: [...new Set([...ctx.cardSubjects.values()].flat())].map((id) => ({ subject_id: id, name: ctx.subjectNames[id], teacher_mis_ids: ctx.subjectTeachers.get(id) ?? [] })),
    learners: cards.map((cc) => {
      const card = ctx.cards.find((c) => c.id === cc.report_card_id)!;
      const st = names.get(card.student_id);
      return { ...cc, name: st?.name ?? null, registration_number: st?.registration_number ?? null };
    }),
    totals: totalsOf(cards),
    me: { user_id: profile.userId, approver: profile.approver },
  };
}

function totalsOf(cards: CardCells[]) {
  const required = cards.reduce((a, c) => a + c.required, 0);
  const complete = cards.reduce((a, c) => a + c.complete, 0);
  return { learners: cards.length, required, complete, missing: required - complete, ready: cards.filter((c) => c.missing === 0).length, pct: required ? Math.round((complete / required) * 100) : 100 };
}

// ─── writes ──────────────────────────────────────────────────────────────────

export async function patchInputs(req: Request, cardId: number, body: { etag?: string | null; changes: CellChange[] }, ifMatch: string | null, source: InputSource = "teacher") {
  const card = Number.isInteger(cardId) && cardId > 0 ? await ReportCard.findByPk(cardId) : null;
  if (!card) throw notFound(INPUT_MESSAGES.cardNotFound);
  if (!isEditable(card.status)) throw new StudioError(409, "CARD_LOCKED", INPUT_MESSAGES.cardLocked, { status: card.status });
  const cycle = await cycleOfCard(card);
  const full = await loadCycleContext(req, cycle);
  const ctx: CycleContext = { ...full, cards: full.cards.filter((c) => c.id === card.id) };
  if (!ctx.cards.length) ctx.cards = [card];
  const profile = profileOf(req);
  const [before] = await readCells(ctx);
  const etag = ifMatch ?? body.etag ?? null;
  if (etag && etag !== before.etag) throw new StudioError(409, "CONFLICT", "This learner's data changed since you loaded it.", { etag: before.etag, cells: before.cells });

  const errors: CellError[] = [];
  const accepted: Array<{ change: CellChange; r: Requirement; subjectId: number | null; key: string }> = [];
  for (let change of body.changes) {
    const { r, subjectId, key } = requirementFor(ctx, change);
    if (!r) {
      errors.push({ key: change.key, subject_id: change.subject_id ?? null, code: "NOT_REQUIRED", message: INPUT_MESSAGES.notRequired(change.key) });
      continue;
    }
    if (r.level === "learner_subject" && (subjectId == null || !(ctx.cardSubjects.get(card.id!) ?? []).includes(subjectId))) {
      errors.push({ key, subject_id: subjectId, code: "NOT_REQUIRED", message: INPUT_MESSAGES.notRequired(key) });
      continue;
    }
    if (!(await mayEdit(req, profile, ctx, card, r, subjectId))) {
      errors.push({ key, subject_id: subjectId, code: "FORBIDDEN", message: INPUT_MESSAGES.notYourItem });
      continue;
    }
    const clearing = change.value == null || (typeof change.value === "string" && change.value.trim() === "");
    // "7,5" -> 7.5, "25/12/2026" -> "2026-12-25" before V22 (and stored that way).
    if (!clearing && r.kind !== "attributes") change = { ...change, value: normalizeValue(r, change.value) };
    if (!clearing && r.kind !== "attributes") {
      const msg = checkRequirementValue({ ...r, required: false }, change.value);
      if (msg) {
        errors.push({ key, subject_id: subjectId, code: "INVALID", message: msg });
        continue;
      }
    }
    if (r.kind === "attributes" && !clearing) {
      const bad =
        typeof change.value !== "object" ||
        Array.isArray(change.value) ||
        Object.values(change.value as Record<string, unknown>).some((v) => v != null && v !== "" && !ATTRIBUTE_RATINGS.includes(String(v)));
      if (bad) {
        errors.push({ key, subject_id: null, code: "INVALID", message: `Rate each attribute ${ATTRIBUTE_RATINGS.join(", ")}.` });
        continue;
      }
    }
    accepted.push({ change, r, subjectId, key });
  }
  if (!accepted.length && errors.length) throw new StudioError(422, "INVALID_VALUES", INPUT_MESSAGES.invalidValues(errors.length), { errors, etag: before.etag });

  const fanout = (r: Requirement) => r.kind === "custom_field" && (r.level === "class_term" || r.level === "class_year");
  await sequelize.transaction(async (t) => {
    for (const a of accepted) {
      const targets = fanout(a.r) ? full.cards.filter((c) => isEditable(c.status)) : [card];
      for (const target of targets) {
        await writeCell(target, a.r, a.subjectId, a.change.value, { userId: profile.userId, source, approver: profile.approver, approve: a.change.approve, t });
      }
    }
    await audit(
      req,
      {
        entity: "input",
        entityId: card.id!,
        action: source === "import" ? "import" : "update",
        summary: `Report card #${card.id}: ${accepted.length} value${accepted.length === 1 ? "" : "s"} saved (${[...new Set(accepted.map((a) => a.r.key))].join(", ")})`.slice(0, 500),
        details: { keys: accepted.map((a) => ({ key: a.key, before: before.cells[a.key]?.value ?? null, after: a.change.value ?? null })), source },
      },
      t,
    );
  });
  await card.reload();
  // marks: true, as the requirement matrix reads it: the counts returned here replace the grid's row counts.
  const [after] = await readCells({ ...ctx, cards: [card] }, { marks: true, editableKeys: (c, r, subjectId) => isEditable(c.status) && mayEditSync(profile, ctx, r, subjectId) });
  void notifyIfReady(req, cycle).catch(() => undefined);
  return {
    report_card_id: card.id!,
    etag: after.etag,
    saved: accepted.map((a) => ({ key: a.key, subject_id: a.subjectId, previous: before.cells[a.key]?.value ?? null })),
    errors,
    cells: after.cells,
    complete: after.complete,
    required: after.required,
    missing: after.missing,
  };
}

/** "Grade 1 A is ready to submit": once per cycle, to whoever completed it and the reviewers. */
async function notifyIfReady(req: Request, cycle: ReportCycle) {
  const ctx = await loadCycleContext(null, cycle);
  const cards = await readCells(ctx);
  if (!cards.length || cards.some((c) => c.missing > 0)) return;
  const to = [...new Set([(req as any).user?.id ?? 0, ...(await usersWithPermission(["REPORT_CARDS_REVIEW"]))])];
  await notify(to, { kind: "class_ready", scope: `cycle:${cycle.id}`, perDay: false, ...NOTIFY_MESSAGES.ready(cycle.class_name ?? `Class ${cycle.class_group_id}`), link: `/report-cards?cycle=${cycle.id}`, severity: "info" });
}

// ─── waivers ─────────────────────────────────────────────────────────────────

export async function createOverride(req: Request, cardId: number, input: { requirement_key: string; subject_id?: number | null; reason: string }) {
  const card = await ReportCard.findByPk(cardId);
  if (!card) throw notFound(INPUT_MESSAGES.cardNotFound);
  const reason = String(input.reason ?? "").replace(/\s+/g, " ").trim();
  if (reason.length < 3 || reason.length > 240) throw new StudioError(400, "VALIDATION", INPUT_MESSAGES.waiverReason, [{ path: "reason", message: INPUT_MESSAGES.waiverReason }]);
  const cycle = await cycleOfCard(card);
  const ctx = await loadCycleContext(req, cycle, { cardIds: [card.id!] });
  const { r, key } = requirementFor(ctx, { key: input.requirement_key, subject_id: input.subject_id ?? null, value: null });
  if (!r) throw new StudioError(422, "NOT_REQUIRED", INPUT_MESSAGES.notRequired(input.requirement_key));
  if (!r.required) throw new StudioError(422, "NOT_REQUIRED", INPUT_MESSAGES.waiverOptional);
  const [cells] = await readCells(ctx);
  const cell = cells?.cells[key];
  if (!cell || !["missing", "invalid", "draft"].includes(cell.state)) throw new StudioError(422, "NOT_REQUIRED", INPUT_MESSAGES.waiverNotMissing);
  const row = await ReportCardInputOverride.create({ report_card_id: card.id, requirement_key: key.slice(0, 64), reason, created_by: (req as any).user?.id ?? 0 } as any);
  await audit(req, { entity: "override", entityId: row.id, action: "waive", summary: `Waived "${key}" on report card #${card.id}: ${reason}`.slice(0, 500), details: { report_card_id: card.id, key, reason } });
  return { id: row.id, report_card_id: card.id, requirement_key: row.requirement_key, reason: row.reason, created_by: row.created_by, created_at: row.created_at };
}

export async function deleteOverride(req: Request, cardId: number, overrideId: number) {
  const row = await ReportCardInputOverride.findOne({ where: { id: overrideId, report_card_id: cardId } });
  if (!row) throw notFound("Waiver");
  await row.destroy();
  await audit(req, { entity: "override", entityId: overrideId, action: "unwaive", summary: `Waiver of "${row.requirement_key}" on report card #${cardId} removed` });
  return { id: overrideId, removed: true };
}

// ─── completeness ────────────────────────────────────────────────────────────

export async function completeness(req: Request, cycleId: number) {
  const cycle = await loadCycle(cycleId);
  const ctx = await loadCycleContext(req, cycle, { rosterOnly: true });
  // Same counting as the requirement matrix (missing marks included), so both meters agree.
  const cards = await readCells(ctx, { marks: true });
  void recordResponsibilities(ctx);
  const responsibilities = await ReportCycleResponsibility.findAll({ where: { cycle_id: cycle.id }, raw: true });
  const byPerson = new Map<number, { user_id: number; role: string; missing: number }>();
  for (const cc of cards) {
    for (const cell of Object.values(cc.cells)) {
      if (!(cell.required && ["missing", "invalid", "draft"].includes(cell.state))) continue;
      const owners = (responsibilities as any[]).filter((r) => r.role === "subject_teacher" && cell.subject_id != null && Number(r.subject_id) === cell.subject_id);
      for (const o of owners) {
        const e = byPerson.get(Number(o.user_id)) ?? { user_id: Number(o.user_id), role: o.role, missing: 0 };
        e.missing++;
        byPerson.set(e.user_id, e);
      }
    }
  }
  const byRequirement = ctx.requirements
    .filter((r) => LEARNER_LEVELS.has(r.level))
    .map((r) => {
      const cells = cards.flatMap((cc) => Object.values(cc.cells).filter((c) => c.requirement === r.key));
      return {
        key: r.key,
        label: r.label,
        required: r.required,
        entered_by: r.entered_by,
        missing: cells.filter((c) => ["missing", "invalid", "draft"].includes(c.state)).length,
        optional_missing: cells.filter((c) => c.state === "optional").length,
        waived: cells.filter((c) => c.state === "waived").length,
        total: cells.length,
      };
    });
  return {
    cycle: { id: cycle.id, class_group_id: cycle.class_group_id, class_name: cycle.class_name, term: cycle.term, academic_year: cycle.academic_year, ...deadlineStatus(ctx) },
    template: ctx.template,
    totals: totalsOf(cards),
    learners: cards.map((c) => ({ report_card_id: c.report_card_id, student_id: c.student_id, status: c.status, required: c.required, complete: c.complete, missing: c.missing })),
    requirements: byRequirement,
    people: [...byPerson.values()],
  };
}

// ─── V23 gate ────────────────────────────────────────────────────────────────

export interface GateFailure {
  report_card_id: number;
  student_id: number;
  missing: ReturnType<typeof missingItems>;
}

/**
 * Cards among `cardIds` with required items missing (and not waived).
 * Submitting for review ("review") skips what the head teacher enters, which
 * comes after review; approval checks everything.
 */
export async function missingRequiredFor(req: Request | null, cardIds: number[], action: "review" | "approve" = "approve"): Promise<GateFailure[]> {
  const cards = await ReportCard.findAll({ where: { id: { [Op.in]: cardIds } } });
  const byCycle = new Map<string, ReportCard[]>();
  for (const c of cards) {
    if (c.class_group_id == null) continue;
    const k = `${c.class_group_id}|${c.term}|${c.academic_year}`;
    byCycle.set(k, [...(byCycle.get(k) ?? []), c]);
  }
  const out: GateFailure[] = [];
  for (const group of byCycle.values()) {
    const cycle = await cycleOfCard(group[0]);
    const ctx = await loadCycleContext(req, cycle, { cardIds: group.map((c) => c.id!) });
    for (const cc of await readCells(ctx)) {
      const missing = missingItems(cc).filter((m) => {
        const r = ctx.requirements.find((x) => x.key === m.requirement);
        // Marks stay governed by the workflow's own readiness check (MISSING_MARKS);
        // attendance only warns there (NO_ATTENDANCE) and here (V25).
        if (!r || r.kind === "marks" || r.kind === "attendance" || !LEARNER_LEVELS.has(r.level)) return false;
        return action === "approve" || r.entered_by !== "head_teacher";
      });
      if (missing.length) out.push({ report_card_id: cc.report_card_id, student_id: cc.student_id, missing });
    }
  }
  return out;
}

export type { EditorProfile };
