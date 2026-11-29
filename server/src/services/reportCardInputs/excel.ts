import type { Request } from "express";
import * as XLSX from "xlsx";
import { checkRequirementValue, type Requirement } from "../../vendor/report-card-engine";
import { getReportCardScheme } from "../tenantSettings";
import { StudioError } from "../reportCardTemplates/errors";
import { notify } from "../reportCardTemplates/notifications";
import { INPUT_MESSAGES, NOTIFY_MESSAGES } from "../reportCardTemplates/strings";
import { isEditable } from "../reportCardWorkflow";
import { loadCycle, loadCycleContext, type CycleContext } from "./context";
import { cellKey, normalizeValue, readCells } from "./values";
import { patchInputs, type CellChange } from "./service";

/**
 * Excel round trip (plan §11.2 item 5): the download has exactly the class's
 * writable requirement columns; the upload is a dry run (rows matched by
 * registration number, then by name; changes and per-cell errors) followed
 * by a commit through the same write path as the grid (permissions, V22).
 *
 * SheetJS community edition can't write Excel data-validation drop-downs,
 * so the allowed values go to a "Lists" sheet and each header names its
 * rule; the import validates every cell anyway.
 */

const DATA_SHEET = "Data";
const KEYS_SHEET = "_keys";
const LISTS_SHEET = "Lists";
const HELP_SHEET = "Help";
const RATINGS = ["Excellent", "Very good", "Good"];
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

interface Column {
  header: string;
  key: string;
  requirement: Requirement;
  subject_id: number | null;
  attribute?: string;
  options?: string[];
}

const EXPORTABLE = new Set(["conduct", "subject_comment", "term_comment", "class_teacher_comment", "head_teacher_comment", "decision", "attributes", "custom_field"]);

async function columnsFor(ctx: CycleContext): Promise<Column[]> {
  const cols: Column[] = [];
  const subjects = [...new Set([...ctx.cardSubjects.values()].flat())];
  const attributes = (await getReportCardScheme()).attributes;
  for (const r of ctx.requirements) {
    if (!EXPORTABLE.has(r.kind)) continue;
    if (r.kind === "subject_comment") {
      for (const sid of subjects) cols.push({ header: `Comment: ${ctx.subjectNames[sid]}`, key: cellKey(r.key, sid), requirement: r, subject_id: sid });
    } else if (r.kind === "attributes") {
      for (const a of attributes) cols.push({ header: `Attribute: ${a}`, key: `${r.key}#${a}`, requirement: r, subject_id: null, attribute: a, options: RATINGS });
    } else {
      const options = r.validation.type === "select" ? r.validation.options : r.validation.type === "boolean" ? ["Yes", "No"] : undefined;
      cols.push({ header: r.label, key: r.key, requirement: r, subject_id: null, options });
    }
  }
  return cols;
}

function rule(r: Requirement): string {
  const v = r.validation;
  if (v.type === "number") return `number${v.min != null ? ` from ${v.min}` : ""}${v.max != null ? ` to ${v.max}` : ""}${v.step ? `, steps of ${v.step}` : ""}`;
  if (v.type === "text") return `text${v.minChars ? ` ${v.minChars}` : ""}${v.maxChars ? `-${v.maxChars} characters` : ""}`;
  if (v.type === "select") return "one of the Lists values";
  if (v.type === "date") return "date YYYY-MM-DD";
  if (v.type === "boolean") return "Yes or No";
  return v.type;
}

export async function exportInputs(req: Request, cycleId: number): Promise<{ filename: string; buffer: Buffer }> {
  const cycle = await loadCycle(cycleId);
  const ctx = await loadCycleContext(req, cycle);
  const cols = await columnsFor(ctx);
  const cells = await readCells(ctx);
  const students = new Map((ctx.directory?.students ?? []).map((s) => [s.mis_user_id, s]));
  const header = ["Registration", "Learner", ...cols.map((c) => c.header)];
  const rows: unknown[][] = [header];
  for (const cc of cells) {
    const card = ctx.cards.find((c) => c.id === cc.report_card_id)!;
    const st = students.get(card.student_id);
    rows.push([
      st?.registration_number ?? "",
      st?.name ?? `Learner #${card.student_id}`,
      ...cols.map((c) => {
        const cell = cc.cells[c.attribute ? c.requirement.key : c.key];
        if (!cell) return "";
        if (c.attribute) return ((cell.value ?? {}) as Record<string, string>)[c.attribute] ?? "";
        if (typeof cell.value === "boolean") return cell.value ? "Yes" : "No";
        return cell.value ?? "";
      }),
    ]);
  }
  const wb = XLSX.utils.book_new();
  const data = XLSX.utils.aoa_to_sheet(rows);
  data["!cols"] = header.map((h, i) => ({ wch: i < 2 ? 22 : Math.min(48, Math.max(14, String(h).length + 2)) }));
  data["!freeze"] = { xSplit: 2, ySplit: 1 } as any;
  XLSX.utils.book_append_sheet(wb, data, DATA_SHEET);
  const listCols = cols.filter((c) => c.options?.length);
  const lists = XLSX.utils.aoa_to_sheet([listCols.map((c) => c.header), ...transpose(listCols.map((c) => c.options!))]);
  XLSX.utils.book_append_sheet(wb, lists, LISTS_SHEET);
  const help = XLSX.utils.aoa_to_sheet([["Column", "Rule", "Required", "Entered by", "Help"], ...cols.map((c) => [c.header, rule(c.requirement), c.requirement.required ? "Yes" : "No", c.requirement.entered_by.replace("_", " "), c.requirement.help])]);
  XLSX.utils.book_append_sheet(wb, help, HELP_SHEET);
  const keys = XLSX.utils.aoa_to_sheet([["registration", "name", ...cols.map((c) => c.key)], [`cycle:${cycle.id}`]]);
  XLSX.utils.book_append_sheet(wb, keys, KEYS_SHEET);
  wb.Workbook = { Sheets: wb.SheetNames.map((name) => ({ name, Hidden: name === KEYS_SHEET ? 1 : 0 })) } as any;
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const safe = (cycle.class_name ?? `class-${cycle.class_group_id}`).replace(/[^A-Za-z0-9._-]+/g, "-");
  return { filename: `report-card-data-${safe}-${cycle.term.replace(/\s+/g, "-")}.xlsx`, buffer };
}

function transpose(cols: string[][]): string[][] {
  const n = Math.max(0, ...cols.map((c) => c.length));
  return Array.from({ length: n }, (_, i) => cols.map((c) => c[i] ?? ""));
}

const normName = (s: unknown) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

function coerce(c: Column, raw: unknown): unknown {
  if (raw == null || raw === "") return null;
  const t = c.requirement.validation.type;
  if (c.attribute) return String(raw).trim();
  if (t === "number") return typeof raw === "number" ? raw : Number(String(raw).replace(",", "."));
  if (t === "boolean") return /^(yes|y|true|1)$/i.test(String(raw).trim()) ? true : /^(no|n|false|0)$/i.test(String(raw).trim()) ? false : String(raw);
  if (t === "date") {
    if (typeof raw === "number") {
      const d = XLSX.SSF.parse_date_code(raw);
      return d ? `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}` : String(raw);
    }
    return normalizeValue(c.requirement, String(raw).trim());
  }
  return String(raw).trim();
}

export interface ImportRow {
  row: number;
  report_card_id: number | null;
  student_id: number | null;
  name: string | null;
  matched_by: "registration" | "name" | null;
  changes: Array<{ key: string; subject_id: number | null; from: unknown; to: unknown }>;
  errors: Array<{ key: string | null; message: string }>;
}

export async function importInputs(req: Request, cycleId: number, file: Buffer, opts: { dryRun: boolean }) {
  const cycle = await loadCycle(cycleId);
  const ctx = await loadCycleContext(req, cycle);
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(file, { type: "buffer", cellDates: false });
  } catch {
    throw new StudioError(400, "VALIDATION", INPUT_MESSAGES.importBadFile);
  }
  const sheet = wb.Sheets[DATA_SHEET] ?? wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new StudioError(400, "VALIDATION", INPUT_MESSAGES.importBadFile);
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false, defval: "" });
  if (aoa.length < 2) throw new StudioError(400, "VALIDATION", INPUT_MESSAGES.importNoRows);
  const cols = await columnsFor(ctx);
  const keyRow = wb.Sheets[KEYS_SHEET] ? (XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[KEYS_SHEET], { header: 1 })[0] ?? []) : [];
  const header = aoa[0].map((h) => String(h ?? "").trim());
  // Column index -> column, by the hidden key row, else by the header text.
  const byIndex = new Map<number, Column>();
  header.forEach((h, i) => {
    if (i < 2) return;
    const k = String(keyRow[i] ?? "");
    const col = cols.find((c) => c.key === k) ?? cols.find((c) => normName(c.header) === normName(h));
    if (col) byIndex.set(i, col);
  });

  const cells = await readCells(ctx);
  const students = ctx.directory?.students ?? [];
  const byReg = new Map(students.filter((s) => s.registration_number).map((s) => [normName(s.registration_number), s.mis_user_id]));
  const byName = new Map<string, number[]>();
  for (const s of students) byName.set(normName(s.name), [...(byName.get(normName(s.name)) ?? []), s.mis_user_id]);
  const cardOf = new Map(ctx.cards.map((c) => [c.student_id, c]));

  const rows: ImportRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const line = aoa[i];
    const reg = normName(line[0]);
    const name = String(line[1] ?? "").trim();
    let studentId: number | null = null;
    let matchedBy: ImportRow["matched_by"] = null;
    if (reg && byReg.has(reg)) {
      studentId = byReg.get(reg)!;
      matchedBy = "registration";
    } else if (name) {
      const hits = byName.get(normName(name)) ?? [];
      if (hits.length === 1) {
        studentId = hits[0];
        matchedBy = "name";
      }
    }
    const card = studentId != null ? cardOf.get(studentId) : undefined;
    const out: ImportRow = { row: i + 1, report_card_id: card?.id ?? null, student_id: studentId, name: name || null, matched_by: matchedBy, changes: [], errors: [] };
    if (!card) {
      out.errors.push({ key: null, message: studentId == null ? "No learner in this class matches the registration number or name." : "This learner has no report card in this cycle." });
      rows.push(out);
      continue;
    }
    if (!isEditable(card.status)) {
      out.errors.push({ key: null, message: INPUT_MESSAGES.cardLocked });
      rows.push(out);
      continue;
    }
    const current = cells.find((c) => c.report_card_id === card.id)!;
    const attrChanges: Record<string, string> = {};
    for (const [idx, col] of byIndex) {
      const to = coerce(col, line[idx]);
      if (col.attribute) {
        const before = ((current.cells[col.requirement.key]?.value ?? {}) as Record<string, string>)[col.attribute] ?? null;
        if ((to ?? null) === before || to == null) continue;
        if (!RATINGS.includes(String(to))) {
          out.errors.push({ key: col.key, message: `Use ${RATINGS.join(", ")}.` });
          continue;
        }
        attrChanges[col.attribute] = String(to);
        out.changes.push({ key: col.key, subject_id: null, from: before, to });
        continue;
      }
      const from = current.cells[col.key]?.value ?? null;
      if (to == null || JSON.stringify(to) === JSON.stringify(from)) continue;
      const msg = checkRequirementValue({ ...col.requirement, required: false }, to);
      if (msg) out.errors.push({ key: col.key, message: msg });
      else out.changes.push({ key: col.key, subject_id: col.subject_id, from, to });
    }
    if (Object.keys(attrChanges).length) (out as any)._attributes = attrChanges;
    rows.push(out);
  }

  const counts = {
    rows: rows.length,
    matched: rows.filter((r) => r.report_card_id != null).length,
    changes: rows.reduce((a, r) => a + r.changes.length, 0),
    errors: rows.reduce((a, r) => a + r.errors.length, 0),
  };
  if (opts.dryRun) return { dry_run: true, counts, rows: rows.map(strip) };

  let changed = 0;
  let failed = counts.errors;
  for (const r of rows) {
    if (!r.report_card_id || !r.changes.length) continue;
    const changes: CellChange[] = r.changes.filter((c) => !c.key.includes("#")).map((c) => ({ key: c.key, subject_id: c.subject_id, value: c.to }));
    const attrs = (r as any)._attributes as Record<string, string> | undefined;
    const attrReq = ctx.requirements.find((x) => x.kind === "attributes");
    if (attrs && attrReq) changes.push({ key: attrReq.key, value: attrs });
    try {
      const res = await patchInputs(req, r.report_card_id, { changes }, null, "import");
      changed += res.saved.length;
      failed += res.errors.length;
      for (const e of res.errors) r.errors.push({ key: e.key, message: e.message });
    } catch (e: any) {
      failed += changes.length;
      r.errors.push({ key: null, message: e?.message ?? "Not saved" });
    }
  }
  const uploader = (req as any).user?.id;
  if (uploader) await notify([uploader], { kind: "import_done", scope: `cycle:${cycle.id}`, ...NOTIFY_MESSAGES.importDone(changed, failed), link: `/report-cards?cycle=${cycle.id}`, severity: failed ? "warning" : "info" });
  return { dry_run: false, counts: { ...counts, saved: changed, failed }, rows: rows.map(strip) };
}

const strip = (r: ImportRow): ImportRow => {
  const { row, report_card_id, student_id, name, matched_by, changes, errors } = r;
  return { row, report_card_id, student_id, name, matched_by, changes, errors };
};
