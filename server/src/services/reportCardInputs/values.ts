import { Op, QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../config/database";
import { ReportCard } from "../../models/ReportCard.model";
import { ReportCardAttribute, type AttributeRating } from "../../models/ReportCardAttribute.model";
import { ReportCardInput, ReportCardInputOverride, ReportCardSubjectComment, type InputSource } from "../../models/ReportCardTemplate.models";
import { checkRequirementValue, type Requirement } from "../../vendor/report-card-engine";
import { getReportCardScheme } from "../tenantSettings";
import { computeCardGrades } from "../reportCardDocument";
import { gradingOf } from "../reportCardBuilders";
import { getBrand } from "../reportCardTemplates/brand";
import { canonicalJson, sha256 } from "../reportCardTemplates/definition";
import { INPUT_MESSAGES } from "../reportCardTemplates/strings";
import type { CycleContext } from "./context";

/**
 * Requirement values per card, read from where they live (plan §11.4:
 * existing columns stay authoritative, new values in report_card_inputs and
 * report_card_subject_comments), with a completeness state per cell.
 *
 * Cell keys: the requirement key, plus ":<subject id>" for per-subject items
 * (subject_comment:12). Waivers use the same keys.
 */

export type CellState = "complete" | "missing" | "optional" | "waived" | "draft" | "invalid" | "synced" | "external";

export interface Cell {
  key: string;
  requirement: string;
  subject_id: number | null;
  value: unknown;
  state: CellState;
  required: boolean;
  editable: boolean;
  source?: string | null;
  error?: string | null;
  warnings?: string[];
  waiver?: { id: number; reason: string; by: number; at: Date } | null;
  meta?: Record<string, unknown>;
}

export interface CardCells {
  report_card_id: number;
  student_id: number;
  status: string;
  etag: string;
  cells: Record<string, Cell>;
  required: number;
  complete: number;
  missing: number;
}

export const cellKey = (requirement: string, subjectId?: number | null) => (subjectId ? `${requirement}:${subjectId}` : requirement);

export function parseCellKey(key: string): { requirement: string; subject_id: number | null } {
  const m = /^(subject_comment):(\d+)$/.exec(key);
  return m ? { requirement: m[1], subject_id: Number(m[2]) } : { requirement: key, subject_id: null };
}

/** Where an AI draft of a column-stored comment waits for approval. */
export const draftKey = (requirementKey: string) => `draft:${requirementKey}`.slice(0, 48);

/**
 * What a teacher types, in the shape the requirement stores (plan 9.4 / V22):
 * "7,5" is 7.5 for a number, "25/12/2026" (DD/MM/YYYY, also with - or .) is
 * 2026-12-25 for a date, "Yes"/"No" for a yes/no field. Anything else is
 * returned as it came, for checkRequirementValue to judge.
 */
export function normalizeValue(r: Pick<Requirement, "validation">, value: unknown): unknown {
  const type = r.validation?.type;
  if (typeof value !== "string") return value;
  const t = value.trim();
  if (type === "number" && /^[-+]?\d+([.,]\d+)?$/.test(t)) return Number(t.replace(",", "."));
  if (type === "date") {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
    if (m) {
      const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const dt = new Date(`${iso}T00:00:00Z`);
      // A real calendar date only (31/02 stays as typed and is refused).
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === mo && dt.getUTCDate() === d) return iso;
    }
    return t;
  }
  if (type === "boolean") {
    if (/^(yes|y|true|1)$/i.test(t)) return true;
    if (/^(no|n|false|0)$/i.test(t)) return false;
  }
  return value;
}

const empty = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

interface RawStore {
  decisions: Map<number, { decision: string | null }>;
  comments: Map<string, ReportCardSubjectComment>;
  inputs: Map<string, ReportCardInput>;
  attributes: Map<number, Array<{ attribute_name: string; rating: string }>>;
  overrides: Map<string, ReportCardInputOverride>;
}

async function loadStore(cardIds: number[]): Promise<RawStore> {
  const store: RawStore = { decisions: new Map(), comments: new Map(), inputs: new Map(), attributes: new Map(), overrides: new Map() };
  if (!cardIds.length) return store;
  const ids = { [Op.in]: cardIds };
  const [decisions, comments, inputs, attributes, overrides] = await Promise.all([
    sequelize
      .query<{ id: number; decision: string | null }>(`SELECT id, decision FROM report_cards WHERE id IN (:cardIds)`, { replacements: { cardIds }, type: QueryTypes.SELECT })
      .catch(() => [] as Array<{ id: number; decision: string | null }>),
    ReportCardSubjectComment.findAll({ where: { report_card_id: ids } }),
    ReportCardInput.findAll({ where: { report_card_id: ids } }),
    ReportCardAttribute.findAll({ where: { report_card_id: ids }, attributes: ["report_card_id", "attribute_name", "rating"], raw: true }),
    ReportCardInputOverride.findAll({ where: { report_card_id: ids } }),
  ]);
  for (const d of decisions) store.decisions.set(Number(d.id), { decision: d.decision });
  for (const c of comments) store.comments.set(`${c.report_card_id}:${c.subject_id}`, c);
  for (const i of inputs) store.inputs.set(`${i.report_card_id}:${i.input_key}:${i.subject_id}`, i);
  for (const a of attributes as any[]) {
    const list = store.attributes.get(Number(a.report_card_id)) ?? [];
    list.push({ attribute_name: a.attribute_name, rating: a.rating });
    store.attributes.set(Number(a.report_card_id), list);
  }
  for (const o of overrides) store.overrides.set(`${o.report_card_id}:${o.requirement_key}`, o);
  return store;
}

const jsonValue = (v: unknown) => (typeof v === "string" ? safeParse(v) : v);
function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

/** Read every card's cells. `marks` adds the (slower) per-component missing-mark counts. */
export async function readCells(ctx: CycleContext, opts: { marks?: boolean; editableKeys?: (card: ReportCard, r: Requirement, subjectId: number | null) => boolean } = {}): Promise<CardCells[]> {
  const store = await loadStore(ctx.cards.map((c) => c.id!));
  const scheme = await getReportCardScheme();
  const brand = await getBrand();
  const grading = gradingOf(scheme);
  const studentsById = new Map((ctx.directory?.students ?? []).map((s) => [s.mis_user_id, s]));
  const out: CardCells[] = [];
  const duplicates = duplicateComments(store);

  for (const card of ctx.cards) {
    const cells: Record<string, Cell> = {};
    const grades = opts.marks && ctx.requirements.some((r) => r.kind === "marks") ? await computeCardGrades(card, grading).catch(() => null) : null;
    const add = (r: Requirement, value: unknown, base: Partial<Cell> & { subject_id?: number | null } = {}) => {
      const key = cellKey(r.key, base.subject_id ?? null);
      const waiver = store.overrides.get(`${card.id}:${key}`) ?? null;
      let state: CellState = base.state ?? (empty(value) ? (r.required ? "missing" : "optional") : "complete");
      let error: string | null = null;
      if (state === "complete" && WRITABLE_CHECK.has(r.kind)) {
        error = checkRequirementValue(r, value);
        if (error) state = "invalid";
      }
      if ((state === "missing" || state === "invalid" || state === "draft") && waiver) state = "waived";
      cells[key] = {
        key,
        requirement: r.key,
        subject_id: base.subject_id ?? null,
        value,
        state,
        required: r.required,
        editable: opts.editableKeys ? opts.editableKeys(card, r, base.subject_id ?? null) : false,
        source: base.source ?? null,
        error,
        warnings: base.warnings,
        waiver: waiver ? { id: waiver.id, reason: waiver.reason, by: waiver.created_by, at: waiver.created_at } : null,
        meta: base.meta,
      };
    };

    for (const r of ctx.requirements) {
      switch (r.kind) {
        case "marks": {
          const reads = ((r.meta?.reads as string[]) ?? []).map((x) => x.toUpperCase());
          if (!grades) {
            add(r, null, { state: "external" });
            break;
          }
          let missing = 0;
          for (const items of grades.missingItems.values()) missing += items.filter((i) => reads.includes(String(i.category).toUpperCase())).length;
          add(r, missing, { state: missing > 0 ? (r.required ? "missing" : "optional") : "complete", meta: { missing_marks: missing } });
          break;
        }
        case "conduct":
          add(r, card.behaviour_mark ?? null);
          break;
        case "term_comment":
        case "class_teacher_comment":
        case "head_teacher_comment": {
          const stored = r.kind === "head_teacher_comment" ? card.head_teacher_comment : card.class_teacher_comment;
          const draft = empty(stored) ? store.inputs.get(`${card.id}:${draftKey(r.key)}:0`) : undefined;
          if (draft) add(r, jsonValue(draft.value), { state: "draft", source: "ai_draft" });
          else add(r, stored ?? null);
          break;
        }
        case "subject_comment":
          for (const sid of ctx.cardSubjects.get(card.id!) ?? []) {
            const c = store.comments.get(`${card.id}:${sid}`);
            const draft = c && c.source === "ai_draft" && !c.approved_at;
            add(r, c?.comment ?? null, {
              subject_id: sid,
              source: c?.source ?? null,
              state: c ? (draft ? "draft" : undefined) : undefined,
              warnings: c && duplicates.has(`${sid}:${normText(c.comment)}`) ? [INPUT_MESSAGES.duplicateComment] : undefined,
              meta: { subject: ctx.subjectNames[sid] ?? null },
            });
          }
          break;
        case "decision": {
          const proposal = store.inputs.get(`${card.id}:decision:0`);
          const approved = store.decisions.get(card.id!)?.decision ?? null;
          add(r, approved ?? (proposal ? jsonValue(proposal.value) : null), { source: approved ? "approved" : proposal ? "proposed" : null, meta: { proposal: proposal ? jsonValue(proposal.value) : null, approved } });
          break;
        }
        case "attributes": {
          const rated = store.attributes.get(card.id!) ?? [];
          const expected = scheme.attributes;
          const value = Object.fromEntries(rated.map((a) => [a.attribute_name, a.rating]));
          const done = expected.every((name) => !!value[name]);
          add(r, value, { state: done ? "complete" : r.required ? "missing" : "optional", meta: { expected, rated: rated.length } });
          break;
        }
        case "attendance": {
          const days = (card.attendance_present ?? 0) + (card.attendance_absent ?? 0) + (card.attendance_late ?? 0) + (card.attendance_excused ?? 0) + (card.attendance_sick ?? 0);
          add(r, { present: card.attendance_present, absent: card.attendance_absent, late: card.attendance_late, excused: card.attendance_excused, sick: card.attendance_sick, source: card.attendance_source }, {
            state: days > 0 ? "synced" : r.required ? "missing" : "optional",
            warnings: card.attendance_source !== "imported" ? [INPUT_MESSAGES.attendanceNotSynced] : undefined,
          });
          break;
        }
        case "next_term":
          add(r, ctx.cycle.next_term_begins_on ?? null);
          break;
        case "registration": {
          if (!ctx.directory) {
            add(r, null, { state: "external" });
            break;
          }
          add(r, studentsById.get(card.student_id)?.registration_number ?? null);
          break;
        }
        case "preferred_name": {
          const st = studentsById.get(card.student_id);
          add(r, st?.first_name ?? null, { state: "optional", warnings: [INPUT_MESSAGES.preferredNameFallback] });
          break;
        }
        case "signature":
        case "stamp":
        case "logo": {
          const role = r.meta?.role as string | undefined;
          const v = r.kind === "signature" ? brand.theme.signatures?.[role ?? ""] : r.kind === "stamp" ? brand.theme.stamp : brand.theme.logo;
          add(r, v ?? null);
          break;
        }
        case "custom_field": {
          const field = String(r.meta?.field ?? r.key.slice("field:".length));
          const inp = store.inputs.get(`${card.id}:field:${field}:0`);
          add(r, inp ? jsonValue(inp.value) : null, { source: inp?.source ?? null });
          break;
        }
        default:
          // school_details, module_weight: kept in MIS, checked there.
          add(r, null, { state: "external" });
      }
    }

    const counted = Object.values(cells).filter((c) => c.required && c.state !== "external" && LEARNER_KINDS.has(kindOf(ctx, c.requirement)));
    const complete = counted.filter((c) => c.state === "complete" || c.state === "synced" || c.state === "waived").length;
    // The etag covers every writable value whoever reads it: it used to include the cells the
    // reader could edit, so an approver's etag (with attributes) never matched the one the
    // write path computes and every save of a card with an attributes block was a 409.
    const values = Object.fromEntries(Object.values(cells).filter((c) => ETAG_KINDS.has(kindOf(ctx, c.requirement))).map((c) => [c.key, c.value]));
    out.push({
      report_card_id: card.id!,
      student_id: card.student_id,
      status: card.status,
      etag: sha256(canonicalJson({ v: values, s: card.status })).slice(0, 32),
      cells,
      required: counted.length,
      complete,
      missing: counted.length - complete,
    });
  }
  return out;
}

/** Kinds whose stored values are checked against V22 when read back. */
const WRITABLE_CHECK = new Set(["conduct", "subject_comment", "term_comment", "class_teacher_comment", "head_teacher_comment", "decision", "custom_field"]);
/** Kinds whose values make up a card's etag (everything PATCH /inputs can write). */
const ETAG_KINDS = new Set([...WRITABLE_CHECK, "attributes"]);
/** Kinds that count towards a learner's completeness (school-level items are reported, never counted per learner). */
// Attendance is synced from Tendo and, as in the workflow's readiness check, only warns (V25).
const LEARNER_KINDS = new Set(["marks", "conduct", "subject_comment", "term_comment", "class_teacher_comment", "head_teacher_comment", "decision", "attributes", "registration", "custom_field"]);

const kindOf = (ctx: CycleContext, requirementKey: string) => ctx.requirements.find((r) => r.key === requirementKey)?.kind ?? "";

const normText = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** V24: the same comment text for two learners in one subject ("subject:text" keys). */
function duplicateComments(store: RawStore): Set<string> {
  const seen = new Map<string, number>();
  for (const c of store.comments.values()) {
    if (!c.comment?.trim()) continue;
    const k = `${c.subject_id}:${normText(c.comment)}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return new Set([...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k));
}

/** Missing required items of a card (waived ones excluded), for the V23 gate. */
export function missingItems(cc: CardCells): Array<{ key: string; requirement: string; subject_id: number | null; state: CellState; label?: string }> {
  return Object.values(cc.cells)
    .filter((c) => c.required && (c.state === "missing" || c.state === "invalid" || c.state === "draft"))
    .map((c) => ({ key: c.key, requirement: c.requirement, subject_id: c.subject_id, state: c.state }));
}

// ─── writes ──────────────────────────────────────────────────────────────────

export interface WriteOptions {
  userId: number;
  source: InputSource;
  /** The writer may approve (decision, AI drafts). */
  approver: boolean;
  /** Approve an AI-drafted comment as it stands. */
  approve?: boolean;
  t: Transaction;
}

/** Write one cell. `value` null/"" clears it. The caller has checked permission and V22. */
export async function writeCell(card: ReportCard, r: Requirement, subjectId: number | null, value: unknown, o: WriteOptions): Promise<void> {
  const clear = empty(value);
  const t = o.t;
  switch (r.kind) {
    case "conduct":
      await card.update({ behaviour_mark: clear ? null : Number(value) }, { transaction: t });
      return;
    case "term_comment":
    case "class_teacher_comment":
    case "head_teacher_comment": {
      // The column holds only approved text; an AI draft waits in report_card_inputs until a teacher saves it.
      if (o.source === "ai_draft") {
        await upsertInput(card.id!, draftKey(r.key), 0, clear ? null : String(value).trim(), o);
        return;
      }
      const text = clear ? null : String(value).trim();
      await card.update(r.kind === "head_teacher_comment" ? { head_teacher_comment: text } : { class_teacher_comment: text }, { transaction: t });
      await upsertInput(card.id!, draftKey(r.key), 0, null, o);
      return;
    }
    case "subject_comment": {
      if (!subjectId) throw new Error("subject_id is required for a subject comment");
      const existing = await ReportCardSubjectComment.findOne({ where: { report_card_id: card.id, subject_id: subjectId }, transaction: t, lock: t.LOCK.UPDATE });
      if (clear) {
        if (existing) await existing.destroy({ transaction: t });
        return;
      }
      const ai = o.source === "ai_draft";
      const fields = {
        comment: String(value).trim(),
        source: ai ? "ai_draft" : "teacher",
        author_id: o.userId,
        approved_by: ai ? null : o.userId,
        approved_at: ai ? null : new Date(),
      };
      if (existing) {
        const sameText = existing.comment === fields.comment;
        // Saving an AI draft unchanged without "approve" keeps it a draft.
        if (existing.source === "ai_draft" && sameText && !o.approve && !ai) return;
        await existing.update(fields, { transaction: t });
      } else await ReportCardSubjectComment.create({ report_card_id: card.id, subject_id: subjectId, ...fields } as any, { transaction: t });
      return;
    }
    case "decision": {
      await upsertInput(card.id!, "decision", 0, clear ? null : String(value), o);
      if (o.approver) {
        await sequelize.query(`UPDATE report_cards SET decision = :d, decision_by = :by, decision_at = :at WHERE id = :id`, {
          replacements: { d: clear ? null : String(value), by: clear ? null : o.userId, at: clear ? null : new Date(), id: card.id },
          transaction: t,
        });
      }
      return;
    }
    case "attributes": {
      const ratings = (value ?? {}) as Record<string, string>;
      for (const [name, raw] of Object.entries(ratings)) {
        const rating = raw as AttributeRating;
        const row = await ReportCardAttribute.findOne({ where: { report_card_id: card.id, attribute_name: name }, transaction: t });
        if (empty(rating)) {
          if (row) await row.destroy({ transaction: t });
        } else if (row) await row.update({ rating }, { transaction: t });
        else await ReportCardAttribute.create({ report_card_id: card.id, attribute_name: name, rating } as any, { transaction: t });
      }
      return;
    }
    case "custom_field": {
      const field = String(r.meta?.field ?? r.key.slice("field:".length));
      await upsertInput(card.id!, `field:${field}`, 0, clear ? null : value, o);
      return;
    }
    default:
      throw new Error(`"${r.key}" can't be written here`);
  }
}

async function upsertInput(cardId: number, key: string, subjectId: number, value: unknown, o: WriteOptions) {
  const existing = await ReportCardInput.findOne({ where: { report_card_id: cardId, input_key: key, subject_id: subjectId }, transaction: o.t, lock: o.t.LOCK.UPDATE });
  if (value == null) {
    if (existing) await existing.destroy({ transaction: o.t });
    return;
  }
  const fields = { value, source: o.source, entered_by: o.userId, approved_by: o.approver ? o.userId : null };
  if (existing) await existing.update(fields, { transaction: o.t });
  else await ReportCardInput.create({ report_card_id: cardId, input_key: key, subject_id: subjectId, ...fields } as any, { transaction: o.t });
}

/** After approval: an approved card keeps the class teacher's proposed decision when the reviewer set none. */
export async function settleDecisions(cardIds: number[], approverId: number | null): Promise<void> {
  if (!cardIds.length) return;
  const proposals = await ReportCardInput.findAll({ where: { report_card_id: { [Op.in]: cardIds }, input_key: "decision", subject_id: 0 } });
  for (const p of proposals) {
    await sequelize.query(`UPDATE report_cards SET decision = :d, decision_by = :by, decision_at = :at WHERE id = :id AND decision IS NULL`, {
      replacements: { d: String(jsonValue(p.value) ?? ""), by: approverId, at: new Date(), id: p.report_card_id },
    });
  }
}

