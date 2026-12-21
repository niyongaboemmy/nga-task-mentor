import http from "http";
import request from "supertest";
import axios from "axios";
import * as XLSX from "xlsx";
import crypto from "crypto";
import { Op, QueryTypes } from "sequelize";
import { buildTestApp, ensureModelsRegistered } from "./testApp";
import { sequelize } from "../config/database";
import {
  ManualAssessment,
  ManualAssessmentScore,
  ReportCard,
  ReportCardAssessment,
  ReportCardAttribute,
  ReportCardSnapshot,
  ReportCardTransition,
  ReportCycle,
  ReportCycleSubjectSignoff,
  SubjectAssessmentMapping,
} from "../models";
import {
  ReportCardInput,
  ReportCardInputOverride,
  ReportCardNotification,
  ReportCardSubjectComment,
  ReportCardTemplate,
  ReportCardTemplateAudit,
  ReportCardTemplateBinding,
  ReportCardTemplateVersion,
  ReportCycleResponsibility,
} from "../models/ReportCardTemplate.models";
import { AppSetting } from "../models/AiSettings.model";
import { clearStudioFlagCache, setStudioEnabled, STUDIO_FLAG_KEY } from "../services/reportCardTemplates/flags";
import { clearResolutionCaches } from "../services/reportCardTemplates/resolve";
import { clearSchoolDirectoryCache } from "../services/schoolDirectory";
import { clearSubjectNameCache } from "../services/reportCardDocument";
import { resetAiPolicyCache, setAiPolicyForTests } from "../services/aiPolicy";
import { AI_POLICY_DEFAULT, type AiPolicy } from "../vendor/nga-access";
import { generateVerificationCode, presetDefinition } from "../vendor/report-card-engine";
import { MIS_HEADER, RUN, cleanupUsers, misGet, mkUser, type MisWorld, type StudioUser } from "./reportCardStudioFixtures";

/**
 * Report Card Studio data entry + public verification (api.md "Data entry",
 * "Public verification") against the isolated test DB, MIS mocked:
 * requirement matrix, batch writes with per-card etags and per-cell errors
 * (V22), completeness, waivers, the V23 submit / approve gate, Excel export
 * and import, AI drafts under the AI usage policy, sample + dry run on a
 * real class, and /api/report-card-verify. Run with --runInBand.
 */

jest.setTimeout(60_000);

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn() } };
});
jest.mock("../utils/fileServer", () => ({
  __esModule: true,
  default: {
    uploadFile: jest.fn(async () => undefined),
    downloadToBuffer: jest.fn(async () => Buffer.alloc(0)),
    fileExists: jest.fn(async () => false),
    deleteFile: jest.fn(async () => undefined),
  },
}));
const mockDraft = jest.fn();
jest.mock("../services/ai/reportCommentDrafter", () => {
  const actual = jest.requireActual("../services/ai/reportCommentDrafter");
  return { __esModule: true, ...actual, draftComment: (...args: unknown[]) => mockDraft(...args) };
});

const ON: AiPolicy = { ...AI_POLICY_DEFAULT, v: 11, enabled: true };
const OFF: AiPolicy = { ...AI_POLICY_DEFAULT, v: 12, enabled: false };

const TERM = `Term 1`;
const YEAR = `RCS In ${RUN}`;
const CG = 950_000 + Math.floor(Math.random() * 9_000);
const S1 = 993_000 + Math.floor(Math.random() * 400);
const S2 = S1 + 1;
const ST = [7_810_001, 7_810_002, 7_810_003].map((n) => n + Math.floor(Math.random() * 1000) * 10);

let app: ReturnType<typeof buildTestApp>;
let srv: http.Server;
let manager: StudioUser;
let reviewer: StudioUser;
let classT: StudioUser;
let classAi: StudioUser;
let subjT: StudioUser;
let subjT2: StudioUser;
let nobody: StudioUser;
let flagBefore: string | null = null;
let templateId: number;
let cycleId: number;
const cards: number[] = [];
const assessments: number[] = [];

const world: MisWorld = {
  yearName: YEAR,
  termName: TERM,
  groups: [{ class_group_id: CG, name: `Hillside Year 2 A ${RUN}`, grade_id: 63_001, grade_name: "Year 2", program_id: 64_001, program_name: "Cambridge" }],
  students: {},
  assignments: [],
  subjects: [
    { id: S1, name: `Mathematics ${RUN}`, code: `MATH${RUN}` },
    { id: S2, name: `English ${RUN}`, code: `ENG${RUN}` },
  ],
};

const as = (u: StudioUser | null, r: request.Test) => (u ? r.set("Authorization", `Bearer ${u.token}`) : r).set(MIS_HEADER);
const tpl = (method: "get" | "post" | "patch" | "put", path: string, body?: unknown, u: StudioUser = manager) => {
  const r = as(u, (request(srv) as any)[method](`/api/report-card-templates${path}`));
  return body === undefined ? r : r.send(body as any);
};
const matrix = (u: StudioUser = reviewer) => as(u, request(srv).get(`/api/report-cycles/${cycleId}/requirements`));
const patchInputs = (card: number, changes: unknown[], etag: string | null, u: StudioUser = reviewer) => {
  const r = as(u, request(srv).patch(`/api/report-cards/${card}/inputs`));
  if (etag) r.set("If-Match", `"${etag}"`);
  return r.send({ changes });
};
const cellsOf = async (card: number, u: StudioUser = reviewer) => {
  const m = await matrix(u);
  expect(m.status).toBe(200);
  return m.body.learners.find((l: any) => l.report_card_id === card);
};
/** report_cards.decision (the ReportCard model does not declare the Studio columns). */
const decisionOf = async (id: number) =>
  ((await sequelize.query<{ decision: string | null }>("SELECT decision FROM report_cards WHERE id = :id", { replacements: { id }, type: QueryTypes.SELECT }))[0]?.decision ?? null);
const SUBJ_COMMENT = "Works carefully and explains each step clearly.";

/** Cambridge preset + a decision each term, class + head teacher comments and two school fields. */
function studioDefinition() {
  const def: any = presetDefinition("cambridge");
  def.calculation.decision = { ...def.calculation.decision, mode: "manual", on: "term" };
  def.structure.fields = [
    { key: "house", label: "House", type: "select", options: ["Red", "Blue"], required: true, level: "learner", period: "term", enteredBy: "class_teacher" },
    { key: "height", label: "Height", type: "number", min: 0, max: 3, step: 0.5, required: false, level: "learner", period: "term", enteredBy: "class_teacher" },
    { key: "trip", label: "Trip date", type: "date", required: false, level: "class", period: "term", enteredBy: "class_teacher" },
  ];
  def.layout.blocks.push({ id: "bx1", type: "custom_fields" }, { id: "bx2", type: "comments", who: ["class_teacher", "head_teacher"] }, { id: "bx3", type: "attributes" });
  return def;
}

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  // Listen on 127.0.0.1 ourselves: supertest's own listen(0) binds every interface and then
  // dials 127.0.0.1, which reached other local servers on a shared port (foreign 401/404s).
  srv = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  flagBefore = (await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value ?? null;

  manager = await mkUser("Teta", "Ineza", ["REPORT_CARD_TEMPLATES_MANAGE", "REPORT_CARDS_APPROVE"]);
  reviewer = await mkUser("Gisa", "Mugabo", ["REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_PUBLISH"]);
  classT = await mkUser("Mutesi", "Ganza", ["REPORT_CARDS_COMMENT"]);
  classAi = await mkUser("Keza", "Ineza", ["REPORT_CARDS_COMMENT", "AI_USE"]);
  subjT = await mkUser("Kalisa", "Uwera", ["REPORT_CARDS_EDIT", "AI_USE"]);
  subjT2 = await mkUser("Ishimwe", "Byiza", ["REPORT_CARDS_EDIT"]);
  nobody = await mkUser("Nshuti", "Rukundo", []);

  world.students[CG] = [
    { user_id: ST[0], first_name: "Amani", last_name: "Keza", registration_number: `HA-${RUN}-001` },
    { user_id: ST[1], first_name: "Teta", last_name: "Ineza", registration_number: `HA-${RUN}-002` },
    { user_id: ST[2], first_name: "Ganza", last_name: "Mugisha", registration_number: `HA-${RUN}-003` },
  ];
  world.assignments = [
    { subject_id: S1, class_group_id: CG, user_id: subjT.misId, teacher_name: "Kalisa Uwera" },
    { subject_id: S2, class_group_id: CG, user_id: subjT2.misId, teacher_name: "Ishimwe Byiza" },
  ];
  (axios.get as jest.Mock).mockImplementation(misGet(world));
  await setStudioEnabled(true, manager.user.id);
  clearResolutionCaches();

  // Marks: one end-of-term exam per subject, mapped, everyone scored.
  for (const [i, sid] of [S1, S2].entries()) {
    const a = await ManualAssessment.create({ course_id: sid, title: `RCS exam ${i} ${RUN}`, assessment_type: "end_of_term", max_score: 100, term: TERM, academic_year: YEAR, created_by: manager.user.id } as any);
    assessments.push(a.id!);
    for (const [j, st] of ST.entries()) await ManualAssessmentScore.create({ manual_assessment_id: a.id, student_id: st, score: 55 + 10 * j + i } as any);
    await SubjectAssessmentMapping.create({ subject_id: sid, term: TERM, academic_year: YEAR, assessment_type: "manual", assessment_id: a.id, category: "EOT", created_by: manager.user.id } as any);
  }
  for (const st of ST) {
    const c = await ReportCard.create({ student_id: st, term: TERM, academic_year: YEAR, status: "draft", class_group_id: CG, class_name: world.groups[0].name, attendance_present: 50, attendance_absent: 1, attendance_late: 0 } as any);
    cards.push(c.id!);
    for (const [i, sid] of [S1, S2].entries()) await ReportCardAssessment.create({ report_card_id: c.id, subject_id: sid, assessment_type: "manual", assessment_id: assessments[i], category: "EOT" } as any);
  }
  const cycle = await ReportCycle.create({ class_group_id: CG, class_name: world.groups[0].name, term: TERM, academic_year: YEAR, review_due_at: new Date(Date.now() + 30 * 3600_000) } as any);
  cycleId = cycle.id!;

  // The template: created from the Cambridge preset, edited, bound to the class, published.
  const created = await tpl("post", "/", { from: "preset:cambridge", name: `Hillside Cambridge ${RUN}` });
  expect(created.status).toBe(201);
  templateId = created.body.id;
  const saved = await tpl("patch", `/${templateId}/draft`, { definition: studioDefinition() }).set("If-Match", created.body.etag);
  expect(saved.status).toBe(200);
  expect(saved.body.issues.filter((i: any) => i.severity === "blocker")).toEqual([]);
  expect((await tpl("put", `/${templateId}/bindings`, { bindings: [{ scope: "class_group", scope_id: CG, card_kind: "any" }] })).status).toBe(200);
  const pub = await tpl("post", `/${templateId}/publish`, {});
  expect(pub.status).toBe(200);
});

beforeEach(async () => {
  (axios.get as jest.Mock).mockImplementation(misGet(world));
  clearSchoolDirectoryCache();
  clearSubjectNameCache();
  if ((await AppSetting.findByPk(STUDIO_FLAG_KEY))?.value !== "true") await setStudioEnabled(true, null);
});

afterAll(async () => {
  resetAiPolicyCache();
  const all = (await ReportCard.findAll({ where: { academic_year: YEAR } })).map((c) => c.id!);
  if (all.length) {
    for (const M of [ReportCardTransition, ReportCardSnapshot, ReportCardAttribute, ReportCardAssessment, ReportCardInput, ReportCardInputOverride, ReportCardSubjectComment] as any[]) {
      await M.destroy({ where: { report_card_id: { [Op.in]: all } } });
    }
    await ReportCardTemplateAudit.destroy({ where: { entity: { [Op.in]: ["input", "override"] }, entity_id: { [Op.in]: all } } });
  }
  await ReportCard.destroy({ where: { academic_year: YEAR } });
  const cycles = await ReportCycle.findAll({ where: { academic_year: YEAR } });
  if (cycles.length) {
    await ReportCycleSubjectSignoff.destroy({ where: { cycle_id: cycles.map((c) => c.id) } });
    await ReportCycleResponsibility.destroy({ where: { cycle_id: cycles.map((c) => c.id) } });
  }
  await ReportCycle.destroy({ where: { academic_year: YEAR } });
  await SubjectAssessmentMapping.destroy({ where: { academic_year: YEAR } });
  await ManualAssessmentScore.destroy({ where: { manual_assessment_id: assessments } });
  await ManualAssessment.destroy({ where: { id: assessments } });
  if (templateId) {
    await ReportCardTemplateBinding.destroy({ where: { template_id: templateId } });
    await ReportCardTemplateVersion.destroy({ where: { template_id: templateId } });
    await ReportCardTemplateAudit.destroy({ where: { template_id: templateId } });
    await ReportCardTemplate.destroy({ where: { id: templateId }, force: true });
  }
  const userIds = [manager, reviewer, classT, classAi, subjT, subjT2, nobody].filter(Boolean).map((u) => u.user.id);
  await ReportCardNotification.destroy({ where: { user_id: { [Op.in]: userIds } } });
  await ReportCardTemplateAudit.destroy({ where: { actor_id: { [Op.in]: userIds } } });
  if (flagBefore == null) await AppSetting.destroy({ where: { key: STUDIO_FLAG_KEY } });
  else await AppSetting.upsert({ key: STUDIO_FLAG_KEY, value: flagBefore, updated_at: new Date() } as any);
  clearStudioFlagCache();
  clearResolutionCaches();
  await cleanupUsers();
  await new Promise((r) => srv?.close(r));
  await sequelize.close();
});

// ─── requirement matrix ─────────────────────────────────────────────────────

describe("GET /api/report-cycles/:id/requirements", () => {
  it("returns the cycle, the bound template, the requirements and one row per learner", async () => {
    const res = await matrix();
    expect(res.status).toBe(200);
    expect(res.body.cycle).toMatchObject({ id: cycleId, class_group_id: CG, term: TERM, academic_year: YEAR, severity: "red" });
    expect(res.body.cycle.hours_left).toBeGreaterThan(24);
    expect(res.body.template).toMatchObject({ template_id: templateId, version: 1 });
    expect(res.body.card_kind).toBe("termly");
    const keys = res.body.requirements.map((r: any) => r.key);
    expect(keys).toEqual(expect.arrayContaining(["subject_comment", "decision", "class_teacher_comment", "head_teacher_comment", "field:house", "field:height", "field:trip", "registration"]));
    expect(res.body.subjects.map((s: any) => s.subject_id).sort()).toEqual([S1, S2]);
    expect(res.body.learners).toHaveLength(3);
    const amani = res.body.learners.find((l: any) => l.student_id === ST[0]);
    expect(amani).toMatchObject({ name: "Amani Keza", registration_number: `HA-${RUN}-001`, status: "draft" });
    expect(amani.cells[`subject_comment:${S1}`]).toMatchObject({ state: "missing", required: true, subject_id: S1 });
    expect(amani.cells["field:height"].state).toBe("optional");
    expect(amani.cells.registration.state).toBe("complete");
    expect(amani.missing).toBeGreaterThan(0);
    expect(res.body.totals).toMatchObject({ learners: 3, ready: 0 });
    expect(res.body.totals.required).toBe(res.body.totals.complete + res.body.totals.missing);
    expect(res.body.me).toEqual({ user_id: reviewer.user.id, approver: true });
  });

  it("marks only each person's own items editable", async () => {
    const t1 = await cellsOf(cards[0], subjT);
    expect(t1.cells[`subject_comment:${S1}`].editable).toBe(true);
    expect(t1.cells[`subject_comment:${S2}`].editable).toBe(false);
    // Class-teacher items stay open to REPORT_CARDS_EDIT (legacy rule, permissions.ts); head-teacher items never are.
    expect(t1.cells.head_teacher_comment.editable).toBe(false);
    const ct = await cellsOf(cards[0], classT);
    expect(ct.cells.decision.editable).toBe(true);
    expect(ct.cells["field:house"].editable).toBe(true);
    expect(ct.cells.head_teacher_comment.editable).toBe(false);
    expect(ct.cells[`subject_comment:${S1}`].editable).toBe(false);
  });

  it("needs a report card permission (403 FORBIDDEN), a sign-in (401) and an existing cycle (404)", async () => {
    const no = await matrix(nobody);
    expect(no.status).toBe(403);
    expect(no.body.code).toBe("FORBIDDEN");
    expect((await request(srv).get(`/api/report-cycles/${cycleId}/requirements`)).status).toBe(401);
    const missing = await as(reviewer, request(srv).get(`/api/report-cycles/999999999/requirements`));
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("NOT_FOUND");
    const wrongClass = await as(reviewer, request(srv).get(`/api/report-cycles/${cycleId}/requirements?class_group_id=${CG + 1}`));
    expect(wrongClass.status).toBe(400);
  });
});

// ─── writes ─────────────────────────────────────────────────────────────────

describe("PATCH /api/report-cards/:id/inputs", () => {
  it("saves values with the card etag and returns the new etag and cells", async () => {
    const before = await cellsOf(cards[0]);
    const res = await patchInputs(cards[0], [{ key: "subject_comment", subject_id: S1, value: SUBJ_COMMENT }], before.etag, subjT);
    expect(res.status).toBe(200);
    expect(res.body.errors).toEqual([]);
    expect(res.body.saved).toEqual([{ key: `subject_comment:${S1}`, subject_id: S1, previous: null }]);
    expect(res.body.etag).not.toBe(before.etag);
    expect(res.headers.etag).toBe(`"${res.body.etag}"`);
    expect(res.body.cells[`subject_comment:${S1}`]).toMatchObject({ state: "complete", value: SUBJ_COMMENT, source: "teacher" });
    expect(res.body.complete).toBe(before.complete + 1);
    const row = await ReportCardSubjectComment.findOne({ where: { report_card_id: cards[0], subject_id: S1 } });
    expect(row?.approved_by).toBe(subjT.user.id);
    const auditRow = await ReportCardTemplateAudit.findOne({ where: { entity: "input", entity_id: cards[0], actor_id: subjT.user.id } });
    expect(auditRow?.summary).toContain("subject_comment");
  });

  it("the cell key form (subject_comment:<id>) works too; body.etag is accepted instead of If-Match", async () => {
    const before = await cellsOf(cards[1]);
    const res = await as(subjT, request(srv).patch(`/api/report-cards/${cards[1]}/inputs`)).send({ etag: before.etag, changes: [{ key: `subject_comment:${S1}`, value: "Reads problems twice and checks the answers." }] });
    expect(res.status).toBe(200);
    expect(res.body.saved[0]).toMatchObject({ key: `subject_comment:${S1}`, subject_id: S1 });
  });

  it("the card etag is the same for every viewer, so a matrix etag is accepted for any writable item (attributes too)", async () => {
    const asReviewer = await cellsOf(cards[2]);
    const asTeacher = await cellsOf(cards[2], classT);
    const asSubject = await cellsOf(cards[2], subjT);
    expect(asTeacher.etag).toBe(asReviewer.etag);
    expect(asSubject.etag).toBe(asReviewer.etag);
    const expected: string[] = asTeacher.cells.attributes.meta.expected;
    expect(expected.length).toBeGreaterThan(0);
    const res = await patchInputs(cards[2], [{ key: "attributes", value: { [expected[0]]: "Very good" } }], asTeacher.etag, classT);
    expect(res.status).toBe(200);
    expect(res.body.cells.attributes.value).toMatchObject({ [expected[0]]: "Very good" });
    const bad = await patchInputs(cards[2], [{ key: "attributes", value: { [expected[0]]: "Superb" } }], res.body.etag, classT);
    expect(bad.status).toBe(422);
    expect(bad.body.details.errors[0]).toMatchObject({ key: "attributes", code: "INVALID" });
    // Rate them all: the attributes cell becomes complete.
    const all = await patchInputs(cards[2], [{ key: "attributes", value: Object.fromEntries(expected.map((a) => [a, "Good"])) }], null, classT);
    expect(all.body.cells.attributes.state).toBe("complete");
  });

  it("a stale etag is 409 CONFLICT with the current etag and cells", async () => {
    const res = await patchInputs(cards[0], [{ key: "field:house", value: "Red" }], "0123456789abcdef", classT);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CONFLICT");
    expect(res.body.details.etag).toEqual(expect.any(String));
    expect(res.body.details.cells[`subject_comment:${S1}`].value).toBe(SUBJ_COMMENT);
  });

  it("per-cell errors (V22): partial saves are 200 with errors; NOT_REQUIRED / FORBIDDEN / INVALID", async () => {
    const before = await cellsOf(cards[0]);
    const res = await patchInputs(
      cards[0],
      [
        { key: "field:house", value: "Red" },
        { key: "field:house_colour", value: "Red" },
        { key: "subject_comment", subject_id: S2, value: "Not my subject to comment on." },
        { key: "decision", value: "Graduated" },
        { key: "class_teacher_comment", value: "Short" },
        { key: "field:height", value: 1.3 },
        { key: "subject_comment", subject_id: 1, value: "A subject this learner does not take." },
      ],
      before.etag,
      classT,
    );
    expect(res.status).toBe(200);
    expect(res.body.saved.map((s: any) => s.key)).toEqual(["field:house"]);
    const byKey = Object.fromEntries(res.body.errors.map((e: any) => [`${e.key}|${e.subject_id ?? ""}`, e.code]));
    expect(byKey["field:house_colour|"]).toBe("NOT_REQUIRED");
    expect(byKey[`subject_comment:${S2}|${S2}`]).toBe("FORBIDDEN");
    expect(byKey["decision|"]).toBe("INVALID");
    expect(byKey["class_teacher_comment|"]).toBe("INVALID");
    expect(byKey["field:height|"]).toBe("INVALID");
    expect(byKey["subject_comment:1|1"]).toBe("NOT_REQUIRED");
    expect(res.body.cells["field:house"].state).toBe("complete");
  });

  it("nothing saved is 422 INVALID_VALUES with the errors and the unchanged etag", async () => {
    const before = await cellsOf(cards[0]);
    const res = await patchInputs(cards[0], [{ key: "decision", value: "Graduated" }], before.etag, classT);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("INVALID_VALUES");
    expect(res.body.details.etag).toBe(before.etag);
    expect(res.body.details.errors[0]).toMatchObject({ key: "decision", code: "INVALID" });
  });

  it("numbers with a comma decimal and DD/MM/YYYY dates are accepted (V22) and stored normalised", async () => {
    const res = await patchInputs(cards[0], [{ key: "field:height", value: "1,5" }], null, classT);
    expect(res.status).toBe(200);
    expect(res.body.errors).toEqual([]);
    expect(res.body.cells["field:height"]).toMatchObject({ value: 1.5, state: "complete" });
    const bad = await patchInputs(cards[0], [{ key: "field:trip", value: "31/02/2027" }], null, classT);
    expect(bad.status).toBe(422);
  });

  it("a class-level field fans out to every editable card of the class", async () => {
    const res = await patchInputs(cards[0], [{ key: "field:trip", value: "14/03/2027" }], null, classT);
    expect(res.status).toBe(200);
    expect(res.body.cells["field:trip"].value).toBe("2027-03-14");
    for (const c of cards) expect((await cellsOf(c)).cells["field:trip"].value).toBe("2027-03-14");
  });

  it("an empty value clears a cell", async () => {
    const res = await patchInputs(cards[0], [{ key: "field:height", value: "" }], null, classT);
    expect(res.status).toBe(200);
    expect(res.body.cells["field:height"].state).toBe("optional");
    expect(res.body.saved[0].previous).toBe(1.5);
  });

  it("a proposal by the class teacher stays a proposal; the reviewer's decision is the card's", async () => {
    const res = await patchInputs(cards[0], [{ key: "decision", value: "Promoted" }], null, classT);
    expect(res.status).toBe(200);
    expect(res.body.cells.decision).toMatchObject({ value: "Promoted", source: "proposed" });
    expect(await decisionOf(cards[0])).toBeNull();
    const r = await patchInputs(cards[0], [{ key: "decision", value: "Advised to repeat" }], null, reviewer);
    expect(r.body.cells.decision).toMatchObject({ value: "Advised to repeat", source: "approved" });
    expect(await decisionOf(cards[0])).toBe("Advised to repeat");
  });

  it("validates the body (1-500 changes) and refuses people without a write permission", async () => {
    expect((await patchInputs(cards[0], [], null)).body.code).toBe("VALIDATION");
    const no = await patchInputs(cards[0], [{ key: "field:house", value: "Red" }], null, nobody);
    expect(no.status).toBe(403);
    expect(no.body.code).toBe("FORBIDDEN");
    expect((await patchInputs(999999999, [{ key: "field:house", value: "Red" }], null)).status).toBe(404);
  });

  it("a card past draft is 409 CARD_LOCKED", async () => {
    const locked = await ReportCard.create({ student_id: 7_899_999, term: TERM, academic_year: YEAR, status: "approved", class_group_id: CG, class_name: "x" } as any);
    const res = await patchInputs(locked.id!, [{ key: "field:house", value: "Red" }], null);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CARD_LOCKED");
    await locked.destroy();
  });
});

// ─── completeness ───────────────────────────────────────────────────────────

describe("GET /api/report-cycles/:id/completeness", () => {
  it("leaves out the card kept for a student who is no longer on the class list", async () => {
    const before = (await as(reviewer, request(srv).get(`/api/report-cycles/${cycleId}/completeness`))).body;
    const gone = await ReportCard.create({ student_id: 7_866_001, term: TERM, academic_year: YEAR, status: "draft", class_group_id: CG, class_name: world.groups[0].name } as any);
    try {
      const after = (await as(reviewer, request(srv).get(`/api/report-cycles/${cycleId}/completeness`))).body;
      expect(after.learners).toHaveLength(before.learners.length);
      expect(after.totals).toEqual(before.totals);
      expect((await matrix()).body.totals).toEqual(before.totals);
    } finally {
      await gone.destroy();
    }
  });

  it("counts per learner, per requirement and per person", async () => {
    const res = await as(reviewer, request(srv).get(`/api/report-cycles/${cycleId}/completeness`));
    expect(res.status).toBe(200);
    expect(res.body.template.template_id).toBe(templateId);
    expect(res.body.learners).toHaveLength(3);
    const m = await matrix();
    expect(res.body.totals).toEqual(m.body.totals);
    const sc = res.body.requirements.find((r: any) => r.key === "subject_comment");
    expect(sc).toMatchObject({ required: true, entered_by: "subject_teacher", total: 6, missing: 4 });
    const house = res.body.requirements.find((r: any) => r.key === "field:house");
    expect(house).toMatchObject({ total: 3, missing: 2 });
    // Subject teachers (linked local users) own their missing comments.
    const t2 = res.body.people.find((p: any) => p.user_id === subjT2.user.id);
    expect(t2).toMatchObject({ role: "subject_teacher", missing: 3 });
    const t1 = res.body.people.find((p: any) => p.user_id === subjT.user.id);
    expect(t1.missing).toBe(1);
  });
});

// ─── waivers ────────────────────────────────────────────────────────────────

describe("waivers (overrides)", () => {
  it("need REVIEW/APPROVE and a 3-240 character reason; only missing required items can be waived", async () => {
    const url = `/api/report-cards/${cards[2]}/overrides`;
    expect((await as(classT, request(srv).post(url)).send({ requirement_key: "field:house", reason: "Joined late" })).status).toBe(403);
    expect((await as(reviewer, request(srv).post(url)).send({ requirement_key: "field:house", reason: "no" })).body.code).toBe("VALIDATION");
    const opt = await as(reviewer, request(srv).post(url)).send({ requirement_key: "field:height", reason: "Not measured" });
    expect(opt.status).toBe(422);
    expect(opt.body.code).toBe("NOT_REQUIRED");
    const unknown = await as(reviewer, request(srv).post(url)).send({ requirement_key: "field:nope", reason: "Not measured" });
    expect(unknown.body.code).toBe("NOT_REQUIRED");
    const done = await as(reviewer, request(srv).post(`/api/report-cards/${cards[0]}/overrides`)).send({ requirement_key: "field:house", reason: "Already done" });
    expect(done.status).toBe(422);
  });

  it("a waiver turns the cell waived (counts as complete), is audited, and is removed only through its own card", async () => {
    const before = await cellsOf(cards[2]);
    const res = await as(reviewer, request(srv).post(`/api/report-cards/${cards[2]}/overrides`)).send({ requirement_key: "subject_comment", subject_id: S2, reason: "Joined after the exams" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ report_card_id: cards[2], requirement_key: `subject_comment:${S2}`, reason: "Joined after the exams", created_by: reviewer.user.id });
    const after = await cellsOf(cards[2]);
    expect(after.cells[`subject_comment:${S2}`]).toMatchObject({ state: "waived", waiver: { id: res.body.id, reason: "Joined after the exams" } });
    expect(after.complete).toBe(before.complete + 1);
    expect(await ReportCardTemplateAudit.count({ where: { entity: "override", entity_id: res.body.id, action: "waive" } })).toBe(1);
    const wrongCard = await as(reviewer, request(srv).delete(`/api/report-cards/${cards[1]}/overrides/${res.body.id}`));
    expect(wrongCard.status).toBe(404);
    const del = await as(reviewer, request(srv).delete(`/api/report-cards/${cards[2]}/overrides/${res.body.id}`));
    expect(del.body).toEqual({ id: res.body.id, removed: true });
    expect((await cellsOf(cards[2])).cells[`subject_comment:${S2}`].state).toBe("missing");
  });
});

// ─── V23 gate ───────────────────────────────────────────────────────────────

describe("submit / approve gate (V23)", () => {
  const transition = (ids: number[], action: string, u: StudioUser = reviewer) =>
    as(u, request(srv).post("/api/report-cards/transition")).send({ card_ids: ids, action, reason: action === "reopen" ? "fix" : undefined });

  it("every card failing is 422 MISSING_REQUIRED_DATA with each card's missing items", async () => {
    const res = await transition([cards[1], cards[2]], "review");
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ success: false, code: "MISSING_REQUIRED_DATA" });
    expect(res.body.details.cards.map((c: any) => c.report_card_id).sort()).toEqual([cards[1], cards[2]].sort());
    const keys = res.body.details.cards.find((c: any) => c.report_card_id === cards[2]).missing.map((m: any) => m.key);
    expect(keys).toEqual(expect.arrayContaining([`subject_comment:${S1}`, `subject_comment:${S2}`, "field:house", "decision", "class_teacher_comment"]));
    // Submitting skips what the head teacher enters after review; marks and attendance are not checked here.
    expect(keys).not.toContain("head_teacher_comment");
    expect(keys.some((k: string) => k.startsWith("marks:") || k === "attendance")).toBe(false);
    expect((await ReportCard.findByPk(cards[1]))?.status).toBe("draft");
  });

  it("the legacy status route is gated the same way", async () => {
    const res = await as(reviewer, request(srv).patch(`/api/report-cards/${cards[1]}/status`)).send({ status: "reviewed" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("MISSING_REQUIRED_DATA");
    expect(res.body.details.cards[0].report_card_id).toBe(cards[1]);
  });

  it("complete (or waived) cards pass the gate; failing ones come back per card in a mixed batch", async () => {
    // Complete card 0 for review: comments, house, decision, class comment (head teacher comment comes later).
    await patchInputs(cards[0], [{ key: "subject_comment", subject_id: S2, value: "Writes well organised paragraphs." }], null, subjT2);
    const expected: string[] = (await cellsOf(cards[0])).cells.attributes.meta.expected;
    const r = await patchInputs(
      cards[0],
      [
        { key: "class_teacher_comment", value: "A focused and kind member of the class." },
        { key: "attributes", value: Object.fromEntries(expected.map((a) => [a, "Excellent"])) },
      ],
      null,
      classT,
    );
    expect(r.status).toBe(200);
    const res = await transition([cards[0], cards[2]], "review");
    // The passing card reaches the workflow, whose own readiness rules (marks sign-off) may still
    // stop it: 409 when no card moved. Either way the gate's failures are merged per card.
    expect([200, 409]).toContain(res.status);
    const results = res.body.data.results;
    const failing = results.find((x: any) => x.report_card_id === cards[2]);
    expect(failing).toMatchObject({ ok: false, code: "MISSING_REQUIRED_DATA" });
    expect(failing.missing.length).toBeGreaterThan(0);
    const passing = results.find((x: any) => x.report_card_id === cards[0]);
    expect(passing.code).not.toBe("MISSING_REQUIRED_DATA");
    expect(res.body.data.failed).toBeGreaterThanOrEqual(1);
    expect(res.body.message).toMatch(/1 with required items missing/);
  });

  it("approval also needs the head teacher's comment unless it is waived", async () => {
    const card = await ReportCard.findByPk(cards[0]);
    if (card!.status !== "reviewed") await card!.update({ status: "reviewed" });
    const blocked = await transition([cards[0]], "approve");
    expect(blocked.status).toBe(422);
    expect(blocked.body.details.cards[0].missing.map((m: any) => m.key)).toEqual(["head_teacher_comment"]);
    const w = await as(reviewer, request(srv).post(`/api/report-cards/${cards[0]}/overrides`)).send({ requirement_key: "head_teacher_comment", reason: "Head teacher away this term" });
    expect(w.status).toBe(201);
    // Marks signed off for both subjects, so the workflow's own readiness passes too.
    for (const sid of [S1, S2]) await ReportCycleSubjectSignoff.create({ cycle_id: cycleId, subject_id: sid, status: "submitted", submitted_by: reviewer.user.id, submitted_at: new Date() } as any);
    const res = await transition([cards[0]], "approve");
    const result = res.body?.data?.results?.find((x: any) => x.report_card_id === cards[0]);
    expect(result).toMatchObject({ ok: true });
    expect((await ReportCard.findByPk(cards[0]))?.status).toBe("approved");
  });

  it("approval gives the snapshot the template version and a verification code that verifies publicly", async () => {
    const [snap] = await sequelize.query<{ template_version_id: number | null; verification_code: string | null; version: number }>(
      "SELECT template_version_id, verification_code, version FROM report_card_snapshots WHERE report_card_id = :id AND superseded_at IS NULL ORDER BY version DESC LIMIT 1",
      { replacements: { id: cards[0] }, type: QueryTypes.SELECT },
    );
    expect(snap.verification_code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const live = await ReportCardTemplate.findByPk(templateId);
    expect(snap.template_version_id).toBe(live!.current_version_id);
    const v = await request(srv).get(`/api/report-card-verify/${snap.verification_code}?v=${snap.version}`);
    expect(v.body).toMatchObject({ status: "valid", learner_initials: "A. K.", version_matches: true });
    // Publish, then unpublish: the printed code now answers "withdrawn".
    expect((await transition([cards[0]], "publish")).body.data.results[0].ok).toBe(true);
    expect((await request(srv).get(`/api/report-card-verify/${snap.verification_code}`)).body.status).toBe("valid");
    const un = await as(reviewer, request(srv).post("/api/report-cards/transition")).send({ card_ids: [cards[0]], action: "unpublish", reason: "Wrong decision printed" });
    expect(un.body.data.results[0].ok).toBe(true);
    expect((await request(srv).get(`/api/report-card-verify/${snap.verification_code}`)).body.status).toBe("withdrawn");
    // Reopen: the old code is replaced.
    const re = await as(reviewer, request(srv).post("/api/report-cards/transition")).send({ card_ids: [cards[0]], action: "reopen", reason: "Fix the decision" });
    expect(re.body.data.results[0].ok).toBe(true);
    expect((await request(srv).get(`/api/report-card-verify/${snap.verification_code}`)).body.status).toBe("replaced");
  });
});

// ─── Excel ──────────────────────────────────────────────────────────────────

describe("Excel export and import", () => {
  const download = async () => {
    const res = await as(reviewer, request(srv).get(`/api/report-cycles/${cycleId}/inputs/export`))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml");
    return XLSX.read(res.body as Buffer, { type: "buffer" });
  };

  it("export has Data, Lists, Help and a hidden _keys sheet with the requirement columns", async () => {
    const wb = await download();
    expect(wb.SheetNames).toEqual(["Data", "Lists", "Help", "_keys"]);
    expect((wb.Workbook?.Sheets ?? []).find((s: any) => s.name === "_keys")?.Hidden).toBe(1);
    const data = XLSX.utils.sheet_to_json<any[]>(wb.Sheets.Data, { header: 1 });
    const header = data[0];
    expect(header.slice(0, 2)).toEqual(["Registration", "Learner"]);
    expect(header).toEqual(expect.arrayContaining([`Comment: Mathematics ${RUN}`, `Comment: English ${RUN}`, "Decision", "House", "Height", "Trip date"]));
    expect(data).toHaveLength(4);
    const amani = data.find((r) => r[1] === "Amani Keza")!;
    expect(amani[0]).toBe(`HA-${RUN}-001`);
    expect(amani[header.indexOf(`Comment: Mathematics ${RUN}`)]).toBe(SUBJ_COMMENT);
    const keys = XLSX.utils.sheet_to_json<any[]>(wb.Sheets._keys, { header: 1 });
    expect(keys[0]).toEqual(expect.arrayContaining([`subject_comment:${S1}`, "decision", "field:house"]));
    expect(keys[1][0]).toBe(`cycle:${cycleId}`);
    // Validation lists: the decision options and the select field's options.
    const lists = XLSX.utils.sheet_to_json<any[]>(wb.Sheets.Lists, { header: 1 });
    const dec = lists[0].indexOf("Decision");
    expect(lists.slice(1).map((r) => r[dec]).filter(Boolean)).toEqual(["Promoted", "Advised to repeat", "Dismissed"]);
    const house = lists[0].indexOf("House");
    expect(lists.slice(1).map((r) => r[house]).filter(Boolean)).toEqual(["Red", "Blue"]);
    const help = XLSX.utils.sheet_to_json<any[]>(wb.Sheets.Help, { header: 1 });
    expect(help[0]).toEqual(["Column", "Rule", "Required", "Entered by", "Help"]);
  });

  function fileFrom(rows: unknown[][], keys?: unknown[]) {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Data");
    if (keys) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([keys]), "_keys");
    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  }
  const upload = (buf: Buffer, dry: boolean, u: StudioUser = reviewer) =>
    as(u, request(srv).post(`/api/report-cycles/${cycleId}/inputs/import${dry ? "?dry_run=1" : ""}`)).attach("file", buf, "data.xlsx");

  const rows = () => [
    ["Registration", "Learner", "House", "Height", `Comment: English ${RUN}`, "Decision"],
    [`HA-${RUN}-002`, "someone else entirely", "Blue", "2,5", "Listens well and asks thoughtful questions.", "Promoted"],
    ["", "ganza  mugisha", "Green", "", "", "Dismissed"],
    ["NO-SUCH-REG", "Nobody Known", "Red", "", "", ""],
  ];

  it("dry run matches by registration number, then name, reports bad rows and saves nothing", async () => {
    const res = await upload(fileFrom(rows()), true);
    expect(res.status).toBe(200);
    expect(res.body.dry_run).toBe(true);
    const [teta, ganza, unknown] = res.body.rows;
    expect(teta).toMatchObject({ row: 2, report_card_id: cards[1], matched_by: "registration" });
    expect(teta.changes.map((c: any) => [c.key, c.to])).toEqual(
      expect.arrayContaining([["field:house", "Blue"], ["field:height", 2.5], [`subject_comment:${S2}`, "Listens well and asks thoughtful questions."], ["decision", "Promoted"]]),
    );
    expect(ganza).toMatchObject({ report_card_id: cards[2], matched_by: "name" });
    expect(ganza.errors.map((e: any) => e.key)).toEqual(["field:house"]);
    expect(unknown).toMatchObject({ report_card_id: null, matched_by: null });
    expect(unknown.errors[0].message).toMatch(/No learner/);
    expect(res.body.counts).toMatchObject({ rows: 3, matched: 2, changes: 5, errors: 2 });
    expect((await cellsOf(cards[1])).cells["field:house"].value).toBeNull();
  });

  it("commit saves through the grid's write path (permissions, V22) and notifies the uploader", async () => {
    const res = await upload(fileFrom(rows()), false);
    expect(res.status).toBe(200);
    expect(res.body.dry_run).toBe(false);
    expect(res.body.counts.saved).toBe(5);
    expect(res.body.counts.failed).toBe(2);
    const teta = await cellsOf(cards[1]);
    expect(teta.cells["field:house"].value).toBe("Blue");
    expect(teta.cells["field:height"].value).toBe(2.5);
    expect(teta.cells[`subject_comment:${S2}`].value).toBe("Listens well and asks thoughtful questions.");
    expect((await cellsOf(cards[2])).cells.decision.value).toBe("Dismissed");
    const n = await ReportCardNotification.findOne({ where: { user_id: reviewer.user.id, kind: "import_done" } });
    expect(n?.severity).toBe("warning");
    expect(await ReportCardTemplateAudit.count({ where: { entity: "input", action: "import", entity_id: cards[1] } })).toBe(1);
  });

  it("a teacher's import only saves their own items", async () => {
    const res = await upload(
      fileFrom([["Registration", "Learner", `Comment: English ${RUN}`, `Comment: Mathematics ${RUN}`, "Head teacher's comment"], [`HA-${RUN}-003`, "", "Takes great care with spelling and grammar.", "Counts carefully and checks every result.", "An excellent term for this learner."]]),
      false,
      subjT2,
    );
    expect(res.status).toBe(200);
    expect(res.body.counts.saved).toBe(1);
    expect(res.body.rows[0].errors.map((e: any) => e.key).sort()).toEqual(["head_teacher_comment", `subject_comment:${S1}`].sort());
  });

  it("imports are rate limited to 30 an hour per person (429 RATE_LIMITED)", async () => {
    const busy = await mkUser("Uwase", "Mahoro", ["REPORT_CARDS_COMMENT"]);
    for (let i = 0; i < 30; i++) expect((await upload(Buffer.from(`junk ${i}`), true, busy)).status).toBe(400);
    const res = await upload(Buffer.from("junk"), true, busy);
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("RATE_LIMITED");
  });

  it("refuses a file that is not a spreadsheet, a missing file, and people without import rights", async () => {
    const bad = await upload(Buffer.from("not a spreadsheet"), true);
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("VALIDATION");
    const none = await as(reviewer, request(srv).post(`/api/report-cycles/${cycleId}/inputs/import?dry_run=1`));
    expect(none.status).toBe(400);
    expect((await upload(fileFrom(rows()), true, nobody)).status).toBe(403);
  });
});

// ─── AI drafts ──────────────────────────────────────────────────────────────

describe("AI drafts", () => {
  const draft = (card: number, targets: unknown[], u: StudioUser = subjT) => as(u, request(srv).post(`/api/report-cards/${card}/inputs/ai-draft`)).send({ targets });
  let aiCard: number;

  beforeAll(async () => {
    const c = await ReportCard.create({ student_id: ST[2] + 1, term: TERM, academic_year: YEAR, status: "draft", class_group_id: CG, class_name: world.groups[0].name } as any);
    aiCard = c.id!;
    for (const [i, sid] of [S1, S2].entries()) await ReportCardAssessment.create({ report_card_id: aiCard, subject_id: sid, assessment_type: "manual", assessment_id: assessments[i], category: "EOT" } as any);
    await ManualAssessmentScore.create({ manual_assessment_id: assessments[0], student_id: ST[2] + 1, score: 81 } as any);
  });
  afterEach(() => {
    setAiPolicyForTests(undefined);
    mockDraft.mockReset();
  });

  it("the school's AI switch off refuses with 403 AI_DISABLED before any provider call", async () => {
    setAiPolicyForTests(OFF);
    const res = await draft(aiCard, [{ key: "subject_comment", subject_id: S1 }]);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("AI_DISABLED");
    expect(mockDraft).not.toHaveBeenCalled();
  });

  it("without AI_USE the role may not draft", async () => {
    setAiPolicyForTests(ON);
    const res = await draft(aiCard, [{ key: "subject_comment", subject_id: S2 }], subjT2);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("AI_DISABLED");
  });

  it("drafts empty cells only, marks them ai_draft (missing until approved), never names the learner", async () => {
    setAiPolicyForTests(ON);
    mockDraft.mockResolvedValue({ comment: "[NAME] solves problems with growing confidence and care.", provider_used: "mock" });
    const res = await draft(aiCard, [{ key: "subject_comment", subject_id: S1 }, { key: "subject_comment", subject_id: S2 }, { key: "field:house" }]);
    expect(res.status).toBe(200);
    expect(res.body.drafted).toEqual([{ key: `subject_comment:${S1}`, subject_id: S1, text: "{{student.preferred_name}} solves problems with growing confidence and care.", provider: "mock" }]);
    expect(res.body.skipped.map((s: any) => s.key)).toEqual(expect.arrayContaining([`subject_comment:${S2}`, "field:house"]));
    expect(mockDraft).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockDraft.mock.calls[0][0])).not.toMatch(/Ganza|Mugisha/);
    expect(res.body.cells[`subject_comment:${S1}`]).toMatchObject({ state: "draft", source: "ai_draft" });
    // A second request does not overwrite the draft.
    const again = await draft(aiCard, [{ key: "subject_comment", subject_id: S1 }]);
    expect(again.body.skipped[0].reason).toBe("Already written.");
    expect(await ReportCardTemplateAudit.count({ where: { entity: "input", action: "ai_draft", entity_id: aiCard } })).toBe(1);
  });

  it("saving the draft unchanged keeps it a draft; approve: true makes it complete", async () => {
    const text = "{{student.preferred_name}} solves problems with growing confidence and care.";
    const keep = await patchInputs(aiCard, [{ key: "subject_comment", subject_id: S1, value: text }], null, subjT);
    expect(keep.body.cells[`subject_comment:${S1}`].state).toBe("draft");
    const ok = await patchInputs(aiCard, [{ key: "subject_comment", subject_id: S1, value: text, approve: true }], null, subjT);
    expect(ok.body.cells[`subject_comment:${S1}`]).toMatchObject({ state: "complete", source: "teacher" });
  });

  it("a comment on the whole card reads the overall result and position printed on it", async () => {
    setAiPolicyForTests(ON);
    mockDraft.mockResolvedValue({ comment: "[NAME] has excellent results and should now read more.", provider_used: "mock" });
    // Only a learner on the class list has a position: put this card's learner on it.
    const listed = world.students[CG];
    world.students[CG] = [...listed, { user_id: ST[2] + 1, first_name: "Sample", last_name: "Learner", registration_number: `HA-${RUN}-004` }];
    clearSchoolDirectoryCache();
    const res = await draft(aiCard, [{ key: "class_teacher_comment" }], classAi);
    world.students[CG] = listed;
    clearSchoolDirectoryCache();
    expect(res.status).toBe(200);
    expect(res.body.drafted).toHaveLength(1);
    const sent = mockDraft.mock.calls[0][0];
    expect(sent.overall).toEqual(expect.any(Number));
    expect(sent.position).toEqual(expect.any(Number));
    expect(sent.positionOf).toBeGreaterThanOrEqual(sent.position);
  });

  it("a provider failure is reported per cell, not as a request failure", async () => {
    setAiPolicyForTests(ON);
    mockDraft.mockRejectedValue(Object.assign(new Error("down"), { statusCode: 503 }));
    const res = await draft(aiCard, [{ key: "class_teacher_comment" }], reviewer);
    // The reviewer has no AI_USE: refused by the policy.
    expect(res.status).toBe(403);
    await ReportCardSubjectComment.destroy({ where: { report_card_id: aiCard, subject_id: S1 } });
    const t = await draft(aiCard, [{ key: "subject_comment", subject_id: S1 }]);
    expect(t.status).toBe(200);
    expect(t.body.failed).toEqual([expect.objectContaining({ key: `subject_comment:${S1}` })]);
    expect(t.body.drafted).toEqual([]);
  });
});

// ─── sample + dry run on a real class ──────────────────────────────────────

describe("sample and dry run on the class", () => {
  it("GET /:id/sample builds the cohort of the class (term by name or number), with the school block", async () => {
    const byNumber = await tpl("get", `/${templateId}/sample?class_group_id=${CG}&term=1&year=${encodeURIComponent(YEAR)}`);
    expect(byNumber.status).toBe(200);
    const byName = await tpl("get", `/${templateId}/sample?class_group_id=${CG}&term=${encodeURIComponent(TERM)}&year=${encodeURIComponent(YEAR)}`);
    expect(byName.body.term).toBe(byNumber.body.term);
    expect(byNumber.body.class_group).toMatchObject({ id: CG });
    expect(byNumber.body.cohort.students.length).toBeGreaterThanOrEqual(3);
    expect(Object.values(byNumber.body.subject_ids).sort()).toEqual([S1, S2]);
    expect(byNumber.body).toHaveProperty("school");
    expect(byNumber.body.school).toHaveProperty("verify_base");
  });

  it("POST /:id/dry-run compares the draft with the live version per learner", async () => {
    const res = await tpl("post", `/${templateId}/dry-run`, { class_group_id: CG, term: 1, year: YEAR });
    expect(res.status).toBe(200);
    expect(res.body.base).toMatchObject({ template_id: templateId, version: 1 });
    expect(res.body.blockers).toBe(false);
    expect(res.body.totals.learners).toBeGreaterThanOrEqual(3);
    const l = res.body.learners.find((x: any) => x.name === "Amani Keza");
    // (the Cambridge preset does not rank)
    expect(l.draft.total).not.toBeNull();
    expect(l.delta_pct).toBe(0);
    expect(res.body.totals.changed).toBe(0);
    // An unsaved definition with a different weighting moves numbers.
    const def: any = studioDefinition();
    def.structure.components = def.structure.components.map((c: any) => ({ ...c, weight: c.code === "EOT" ? 100 : 0 }));
    const changed = await tpl("post", `/${templateId}/dry-run`, { class_group_id: CG, term: TERM, year: YEAR, definition: def });
    expect(changed.status).toBe(200);
    expect(changed.body.compute_errors).toEqual({ draft: null, live: null });
  });

  it("POST /:id/publish-impact counts the entries a draft adds; publishing notifies each person of their items", async () => {
    const detail = (await tpl("get", `/${templateId}`)).body;
    const def = studioDefinition();
    def.structure.fields.push({ key: "club", label: "Club", type: "text", required: true, level: "learner", period: "term", enteredBy: "class_teacher" });
    const saved = await tpl("patch", `/${templateId}/draft`, { definition: def }).set("If-Match", detail.etag);
    expect(saved.status).toBe(200);
    const res = await tpl("post", `/${templateId}/publish-impact`, {});
    expect(res.status).toBe(200);
    expect(res.body.added).toEqual([expect.objectContaining({ key: "field:club", label: "Club" })]);
    expect(res.body.removed).toEqual([]);
    const cls = res.body.classes.find((c: any) => c.class_group_id === CG);
    expect(cls).toMatchObject({ term: TERM, academic_year: YEAR });
    expect(cls.entries).toBe(cls.learners);
    expect(cls.learners).toBeGreaterThanOrEqual(3);
    // Approvers may look but not publish.
    expect((await tpl("post", `/${templateId}/publish-impact`, {}, reviewer)).status).toBe(200);

    const pub = await tpl("post", `/${templateId}/publish`, { note: "Adds the club" });
    expect(pub.status).toBe(200);
    expect(pub.body.version).toBe(2);
    // The notices go out after the response.
    let notice: ReportCardNotification | null = null;
    for (let i = 0; i < 40 && !notice; i++) {
      notice = await ReportCardNotification.findOne({ where: { user_id: reviewer.user.id, kind: "requirements_added", group_key: { [Op.like]: `requirements_added:cycle:${cycleId}:v2%` } } });
      if (!notice) await new Promise((r) => setTimeout(r, 100));
    }
    expect(notice).not.toBeNull();
    expect(notice!.link).toBe(`/report-cards?cycle=${cycleId}&missing=1`);
    expect(notice!.data).toMatchObject({ cycle_id: cycleId, template_id: templateId, version: 2 });
    // The matrix now asks for the club.
    expect((await matrix()).body.requirements.map((r: any) => r.key)).toContain("field:club");
  });
});

// ─── public verification ────────────────────────────────────────────────────

describe("public verification GET /api/report-card-verify/:code", () => {
  const CODES = { valid: "", replaced: "", withdrawn: "", reopened: "" };
  let vCards: ReportCard[] = [];
  const code = () => generateVerificationCode((n) => crypto.randomBytes(n));
  const snapshot = async (card: ReportCard, version: number, c: string, superseded = false) =>
    sequelize.query(
      `INSERT INTO report_card_snapshots (report_card_id, version, payload, approved_by, approved_at, backfilled, superseded_at, created_at, updated_at, template_version_id, verification_code)
       VALUES (:id, :v, :payload, :by, NOW(), 0, :sup, NOW(), NOW(), NULL, :code)`,
      {
        replacements: {
          id: card.id,
          v: version,
          payload: JSON.stringify({ student: { name: "Amani Keza Uwase", class_name: "Hillside Year 2 A" }, card: { term: TERM, academic_year: YEAR }, school: { name: "Hillside Academy" } }),
          by: reviewer.user.id,
          sup: superseded ? new Date() : null,
          code: c,
        },
      },
    );

  beforeAll(async () => {
    const mk = (status: string) => ReportCard.create({ student_id: 7_870_000 + Math.floor(Math.random() * 9999), term: TERM, academic_year: YEAR, status, class_group_id: CG, class_name: "Hillside Year 2 A", version: 2 } as any);
    const [published, reissued, unpublished, reopened] = await Promise.all([mk("published"), mk("published"), mk("approved"), mk("draft")]);
    vCards = [published, reissued, unpublished, reopened];
    CODES.valid = code();
    await snapshot(published, 2, CODES.valid);
    CODES.replaced = code();
    await snapshot(reissued, 1, CODES.replaced, true);
    await snapshot(reissued, 2, code());
    CODES.withdrawn = code();
    await snapshot(unpublished, 2, CODES.withdrawn);
    await ReportCardTransition.create({ report_card_id: unpublished.id, action: "publish", from_status: "approved", to_status: "published", actor_id: reviewer.user.id } as any);
    await ReportCardTransition.create({ report_card_id: unpublished.id, action: "unpublish", from_status: "published", to_status: "approved", actor_id: reviewer.user.id, reason: "error" } as any);
    CODES.reopened = code();
    await snapshot(reopened, 1, CODES.reopened);
  });

  const verify = (c: string, q = "") => request(srv).get(`/api/report-card-verify/${c}${q}`);

  it("valid: minimal data only (initials, no full names), no-store, noindex, no sign-in", async () => {
    // Typed in lower case without dashes, as people do.
    const res = await verify(CODES.valid.toLowerCase().replace(/-/g, ""), "?v=2");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-robots-tag"]).toBe("noindex");
    expect(res.body).toMatchObject({ status: "valid", code: CODES.valid, learner_initials: "A. K. U.", class_name: "Hillside Year 2 A", term: TERM, academic_year: YEAR, version: 2, version_matches: true, current_version: null });
    expect(Object.keys(res.body).sort()).toEqual(["academic_year", "class_name", "code", "current_version", "issued_at", "learner_initials", "school", "status", "term", "version", "version_matches"].sort());
    expect(JSON.stringify(res.body)).not.toMatch(/Amani|Keza|Uwase/);
    expect((await verify(CODES.valid, "?v=1")).body.version_matches).toBe(false);
  });

  it("replaced after a reopen names the version valid now", async () => {
    const res = await verify(CODES.replaced);
    expect(res.body).toMatchObject({ status: "replaced", version: 1, current_version: 2 });
  });

  it("withdrawn after unpublish, and when the card went back to draft", async () => {
    expect((await verify(CODES.withdrawn)).body.status).toBe("withdrawn");
    expect((await verify(CODES.reopened)).body.status).toBe("withdrawn");
  });

  it("an approved card that was never published stays valid", async () => {
    const card = vCards[2];
    await ReportCardTransition.destroy({ where: { report_card_id: card.id, action: "unpublish" } });
    expect((await verify(CODES.withdrawn)).body.status).toBe("valid");
  });

  it("unknown or malformed codes are 404 NOT_FOUND; another school's database does not know the code", async () => {
    expect((await verify("ZZZZ-ZZZZ-ZZZZ-ZZZZ")).body.code).toBe("NOT_FOUND");
    expect((await verify("not-a-code!")).status).toBe(404);
  });

  it("is rate limited to 60 a minute per IP (429 RATE_LIMITED)", async () => {
    let last: request.Response | null = null;
    for (let i = 0; i < 65; i++) {
      last = await verify(CODES.valid);
      if (last.status === 429) break;
    }
    expect(last!.status).toBe(429);
    expect(last!.body.code).toBe("RATE_LIMITED");
  });
});
