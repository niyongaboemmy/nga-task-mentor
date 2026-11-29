/**
 * Mocks for the workbench "Data to complete" tab (plan 11): the workbench,
 * the requirement matrix of a class using the Normal preset, completeness,
 * cell saves and the V23 approval gate. Learners are the invented sample
 * class of the engine presets (Amani Keza, Teta Ineza, ...).
 */
import type { Page, Route } from "@playwright/test";
import { DATASETS, presetDefinition, requirements, type Requirement } from "../../../src/vendor/report-card-engine";
import { CORS_HEADERS } from "../../helpers/auth";
import { STUDIO_USERS } from "./mockStudio";

export const CYCLE_ID = 7;
export const CLASS_GROUP_ID = 31;
export const CLASS_NAME = "Grade 1 A";

type CellState = "complete" | "missing" | "optional" | "external" | "invalid" | "draft" | "waived";
interface Cell {
  key: string;
  requirement: string;
  subject_id: number | null;
  value: unknown;
  state: CellState;
  required: boolean;
  editable: boolean;
  source?: string | null;
  error?: string | null;
}
interface Row {
  report_card_id: number;
  student_id: number;
  status: string;
  etag: string;
  name: string;
  registration_number: string;
  cells: Record<string, Cell>;
  required: number;
  complete: number;
  missing: number;
}

/** Normal preset requirements plus a conduct mark (number), so the grid has a typed column. */
export function deRequirements(): Requirement[] {
  const reqs = requirements(presetDefinition("normal"), "termly");
  reqs.push({
    key: "conduct",
    kind: "conduct",
    label: "Conduct",
    level: "learner",
    entered_by: "class_teacher",
    source: "input",
    required: true,
    storage: "input:conduct:t{term}",
    validation: { type: "number", min: 0, max: 40 },
    help: "Conduct mark out of 40.",
  } as unknown as Requirement);
  return reqs;
}

const EDITABLE = new Set(["class_teacher_comment", "head_teacher_comment", "conduct"]);
const REQUIRED_KEYS = ["class_teacher_comment", "head_teacher_comment", "conduct", "registration"];

function recount(r: Row) {
  // As the server (services/reportCardInputs/values.ts): synced MIS values ("external") are not counted.
  const cells = Object.values(r.cells).filter((c) => c.required && c.state !== "external");
  r.required = cells.length;
  r.complete = cells.filter((c) => c.state === "complete" || c.state === "waived").length;
  r.missing = r.required - r.complete;
}

export function deRows(): Row[] {
  const students = DATASETS.primary.students;
  return students.map((s, i) => {
    const filled = i % 3 === 0; // every third learner already complete
    const cells: Record<string, Cell> = {};
    for (const key of REQUIRED_KEYS) {
      const editable = EDITABLE.has(key);
      let value: unknown = null;
      if (key === "registration") value = s.registration ?? `DEMO-${100 + i}`;
      else if (filled) value = key === "conduct" ? 36 : `${s.preferred_name || s.name} worked steadily this term.`;
      cells[key] = {
        key,
        requirement: key,
        subject_id: null,
        value,
        state: key === "registration" ? "external" : value == null ? "missing" : "complete",
        required: true,
        editable,
        source: key === "registration" ? "mis" : "input",
      };
    }
    const row: Row = {
      report_card_id: 400 + i,
      student_id: Number(s.id),
      status: "draft",
      etag: `c${400 + i}-1`,
      name: s.name,
      registration_number: String(cells.registration.value),
      cells,
      required: 0,
      complete: 0,
      missing: 0,
    };
    recount(row);
    return row;
  });
}

export interface DataEntryMock {
  rows: Row[];
  patches: Array<{ cardId: number; changes: Array<{ key: string; value: unknown }> }>;
  transitions: unknown[];
}

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: "application/json", headers: { ...CORS_HEADERS, "Access-Control-Expose-Headers": "ETag" }, body: JSON.stringify(body) });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function totals(rows: Row[]) {
  const required = rows.reduce((a, r) => a + r.required, 0);
  const complete = rows.reduce((a, r) => a + r.complete, 0);
  return { learners: rows.length, required, complete, missing: required - complete, ready: rows.filter((r) => r.missing === 0).length, pct: required ? Math.round((complete / required) * 100) : 100 };
}

function cycle() {
  return { id: CYCLE_ID, class_group_id: CLASS_GROUP_ID, class_name: CLASS_NAME, term: "Term 2", academic_year: "2025-2026", next_term_begins_on: null, deadline: "2026-12-04T15:00:00.000Z", hours_left: 120, severity: "none" };
}

function workbench(rows: Row[]) {
  return {
    class_group: { id: CLASS_GROUP_ID, name: CLASS_NAME, grade_name: "Grade 1", program_name: "General" },
    term: "Term 2",
    academic_year: "2025-2026",
    cycle: { id: CYCLE_ID, marks_due_at: null, review_due_at: null, publish_at: null, next_term_begins_on: null },
    scheme: { attributes: [], pass_mark: 50, require_distinct_approver: false, builder: "normal" },
    subjects: [],
    students: rows.map((r) => ({
      student_id: r.student_id,
      name: r.name,
      registration_number: r.registration_number,
      gender: null,
      card: { id: r.report_card_id, uuid: `u${r.report_card_id}`, status: r.status, version: 1, reviewed_at: null, approved_at: null, published_at: null, publish_at: null, returned_reason: null, editable: true },
      subjects: {},
      average: 72.5,
      has_comment: r.cells.class_teacher_comment.state === "complete",
      attributes_rated: 0,
      attendance_days: 60,
      attendance_source: "manual",
      blockers: [],
      warnings: [],
      changed_since_approval: 0,
      actions: ["review"],
    })),
    counts: { draft: rows.length, reviewed: 0, approved: 0, published: 0, scheduled: 0, ready: rows.length },
    blockers: [],
    can: { review: true, approve: true, publish: true, edit_settings: true, comment: true },
    roster_complete: true,
  };
}

/**
 * Signs in as the Studio manager (also a reviewer) and answers the
 * workbench, Studio flag and data-entry endpoints.
 */
export async function mockDataEntry(page: Page, opts: { delay?: number } = {}): Promise<DataEntryMock> {
  const user = STUDIO_USERS.manager;
  const state: DataEntryMock = { rows: deRows(), patches: [], transitions: [] };
  const reqs = deRequirements();

  await page.addInitScript((u) => {
    try {
      localStorage.setItem("tm_auth_token", "fake-e2e-jwt");
      localStorage.setItem("user", JSON.stringify(u));
      sessionStorage.setItem("nga.installDismissedThisSession", "1");
      sessionStorage.setItem("nga.installPillHidden", "1");
    } catch {
      /* storage blocked */
    }
  }, user);

  await page.route(/localhost:500\d\/api\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const path = url.pathname.replace(/^\/api/, "");
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS_HEADERS });

    if (path === "/auth/me")
      return json(route, 200, { success: true, data: { user, roles: user.roles, permissions: user.permissions, currentAcademicYear: { id: 1, name: "2025-2026" }, currentAcademicTerms: [{ id: 2, name: "Term 2", is_current: 1 }] } });
    if (path === "/report-card-templates/flags") return json(route, 200, { studio_enabled: true, engine_v2: "shadow", can_view: true, can_manage: true });
    if (path.startsWith("/report-card-templates/class-templates"))
      return json(route, 200, { classes: [{ class_group_id: CLASS_GROUP_ID, termly: { template_id: 11, template_name: "Hillside termly card", version: 1, version_id: 201, card_kind: "termly", legacy: false }, annual: null }] });
    if (path === "/report-cycles/workbench") return json(route, 200, { success: true, data: workbench(state.rows) });
    if (path === `/report-cycles/${CYCLE_ID}/requirements`) {
      if (opts.delay) await sleep(opts.delay);
      return json(route, 200, {
        cycle: cycle(),
        template: { template_id: 11, version_id: 201, version: 1, name: "Hillside termly card" },
        card_kind: "termly",
        requirements: reqs,
        subjects: [],
        learners: state.rows,
        totals: totals(state.rows),
        me: { user_id: 501, approver: true },
      });
    }
    if (path === `/report-cycles/${CYCLE_ID}/completeness`)
      return json(route, 200, {
        cycle: cycle(),
        template: { template_id: 11, version_id: 201, version: 1, name: "Hillside termly card" },
        totals: totals(state.rows),
        learners: state.rows.map((r) => ({ report_card_id: r.report_card_id, student_id: r.student_id, status: r.status, required: r.required, complete: r.complete, missing: r.missing })),
        requirements: REQUIRED_KEYS.map((k) => ({ key: k, label: reqs.find((r) => r.key === k)?.label ?? k, required: true, entered_by: "class_teacher", missing: state.rows.filter((r) => r.cells[k].state === "missing").length, optional_missing: 0, waived: 0, total: state.rows.length })),
        people: [],
      });
    const doc = path.match(new RegExp(`^/report-cycles/${CYCLE_ID}/cards/(\\d+)/document$`));
    if (doc) return json(route, 404, { code: "NOT_FOUND", message: "No document for this card in the test." });

    const patch = path.match(/^\/report-cards\/(\d+)\/inputs$/);
    if (patch && method === "PATCH") {
      const id = Number(patch[1]);
      const row = state.rows.find((r) => r.report_card_id === id);
      if (!row) return json(route, 404, { code: "NOT_FOUND", message: "No such card." });
      const body = (req.postDataJSON() || {}) as { changes: Array<{ key: string; value: unknown }> };
      state.patches.push({ cardId: id, changes: body.changes });
      const saved: Array<{ key: string; subject_id: null; previous: unknown }> = [];
      for (const ch of body.changes) {
        const c = row.cells[ch.key];
        if (!c) continue;
        saved.push({ key: ch.key, subject_id: null, previous: c.value });
        const empty = ch.value == null || ch.value === "";
        c.value = empty ? null : ch.value;
        c.state = empty ? "missing" : "complete";
      }
      recount(row);
      row.etag = `c${id}-${state.patches.length + 1}`;
      return json(route, 200, { report_card_id: id, etag: row.etag, saved, errors: [], cells: row.cells, complete: row.complete, required: row.required, missing: row.missing });
    }
    if (path === "/report-cards/transition" && method === "POST") {
      const body = req.postDataJSON() as { card_ids: number[]; action: string };
      state.transitions.push(body);
      const failing = state.rows.filter((r) => body.card_ids.includes(r.report_card_id) && r.missing > 0);
      if (failing.length === body.card_ids.length)
        return json(route, 422, {
          success: false,
          code: "MISSING_REQUIRED_DATA",
          message: `${failing.length} cards can't move on: required data is missing.`,
          details: {
            cards: failing.map((r) => ({
              report_card_id: r.report_card_id,
              student_id: r.student_id,
              missing: Object.values(r.cells).filter((c) => c.required && c.state === "missing").map((c) => ({ key: c.key, requirement: c.requirement, subject_id: null, state: c.state })),
            })),
          },
        });
      return json(route, 200, { success: true, message: "Reviewed", data: { ok: body.card_ids.length, results: body.card_ids.map((id) => ({ report_card_id: id, ok: true })) } });
    }
    return json(route, 200, { success: true, data: [] });
  });
  return state;
}
