import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import { buildTestApp, ensureModelsRegistered, findSeededUserByRole, signTokenFor } from "./testApp";
import { sequelize } from "../config/database";
import { ReportCard, ReportCardAttribute } from "../models";
import { ReportCardTemplateAudit } from "../models/ReportCardTemplate.models";

/**
 * The entry history of a report card: every saved change to the comment, the
 * attendance days, the behaviour mark and the ratings records who made it,
 * the value before and after, and whether it was typed or an AI draft.
 * Invented student id; MIS mocked. Run with --runInBand.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn() } };
});
const mockedGet = axios.get as jest.Mock;

const RUN = crypto.randomBytes(3).toString("hex");
const STUDENT = 84_000_000 + (parseInt(RUN, 16) % 900_000);
const TERM = `EH Term ${RUN}`;
const YEAR = `EH-${RUN}`;
const MIS_HEADER = { "x-mis-token": "test-mis-token" };

let app: ReturnType<typeof buildTestApp>;
let adminToken: string;
let studentToken: string;
let adminName: string;

const body = (over: Record<string, unknown> = {}) => ({
  student_id: STUDENT,
  term: TERM,
  academic_year: YEAR,
  class_teacher_comment: "Works steadily and asks good questions.",
  attendance_present: 50,
  attendance_absent: 2,
  attendance_late: 0,
  attendance_excused: 0,
  attendance_sick: 0,
  attributes: [
    { attribute_name: "Punctuality", rating: "Good" },
    { attribute_name: "Obedience", rating: "Excellent" },
  ],
  ...over,
});
const save = (over: Record<string, unknown> = {}, token = adminToken) =>
  request(app).post("/api/report-cards/attributes/save").set("Authorization", `Bearer ${token}`).set(MIS_HEADER).send(body(over));
const history = (token = adminToken) =>
  request(app)
    .get(`/api/report-cards/student/${STUDENT}/entries?term=${encodeURIComponent(TERM)}&academic_year=${encodeURIComponent(YEAR)}`)
    .set("Authorization", `Bearer ${token}`)
    .set(MIS_HEADER);
const change = (entry: any, key: string) => entry.changes.find((c: any) => c.key === key);

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  const admin = await findSeededUserByRole("admin");
  const student = await findSeededUserByRole("student");
  adminToken = signTokenFor(admin.id);
  studentToken = signTokenFor(student.id);
  adminName = `${admin.first_name ?? ""} ${admin.last_name ?? ""}`.trim();
  mockedGet.mockImplementation(async () => ({ status: 200, data: { success: true, data: [] } }));
});

afterAll(async () => {
  const cards = await ReportCard.findAll({ where: { student_id: STUDENT, academic_year: YEAR } });
  const ids = cards.map((c) => c.id!);
  if (ids.length) {
    await ReportCardTemplateAudit.destroy({ where: { entity: "input", entity_id: ids } });
    await ReportCardAttribute.destroy({ where: { report_card_id: ids } });
    await ReportCard.destroy({ where: { id: ids } });
  }
  await sequelize.close();
});

describe("report card entry history", () => {
  it("is empty before anything is saved", async () => {
    const res = await history();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ report_card_id: null, entries: [] });
  });

  it("records the first save: who, and each value from empty to what was typed", async () => {
    expect((await save()).status).toBe(200);
    const res = await history();
    expect(res.body.data.entries).toHaveLength(1);
    const [e] = res.body.data.entries;
    expect(e.actor_name).toBe(adminName);
    expect(e.source).toBe("teacher");
    expect(change(e, "class_teacher_comment")).toMatchObject({ label: "Class teacher's comment", before: null, after: "Works steadily and asks good questions.", source: "teacher" });
    expect(change(e, "attendance_present")).toMatchObject({ before: 0, after: 50 });
    expect(change(e, "attributes").after).toEqual({ Obedience: "Excellent", Punctuality: "Good" });
    // Untouched fields are not listed.
    expect(change(e, "attendance_late")).toBeUndefined();
    expect(change(e, "behaviour_mark")).toBeUndefined();
  });

  it("writes nothing when a save changes nothing", async () => {
    expect((await save()).status).toBe(200);
    expect((await history()).body.data.entries).toHaveLength(1);
  });

  it("records only what changed, with the old value, and marks a comment that came from an AI draft", async () => {
    const res = await save({
      class_teacher_comment: "A confident term. Keep practising past papers.",
      comment_source: "ai_draft",
      behaviour_mark: 36.5,
      attributes: [
        { attribute_name: "Punctuality", rating: "Very good" },
        { attribute_name: "Obedience", rating: "Excellent" },
      ],
    });
    expect(res.status).toBe(200);
    const entries = (await history()).body.data.entries;
    expect(entries).toHaveLength(2);
    const [latest] = entries; // newest first
    expect(latest.changes.map((c: any) => c.key).sort()).toEqual(["attributes", "behaviour_mark", "class_teacher_comment"]);
    expect(change(latest, "class_teacher_comment")).toMatchObject({ before: "Works steadily and asks good questions.", after: "A confident term. Keep practising past papers.", source: "ai_draft" });
    // The rest of the same save was typed.
    expect(change(latest, "behaviour_mark")).toMatchObject({ before: null, after: 36.5, source: "teacher" });
    expect(change(latest, "attributes").before).toEqual({ Obedience: "Excellent", Punctuality: "Good" });
  });

  it("refuses a bad comment source", async () => {
    expect((await save({ comment_source: "robot" })).status).toBe(400);
  });

  it("shows up in the card's history too, and is closed to students", async () => {
    const cardId = (await history()).body.data.report_card_id;
    const full = await request(app).get(`/api/report-cards/${cardId}/history`).set("Authorization", `Bearer ${adminToken}`).set(MIS_HEADER);
    expect(full.status).toBe(200);
    expect(full.body.data.entries).toHaveLength(2);
    const refused = await history(studentToken);
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).not.toContain("Keep practising");
  });

  it("saves a comment with no ratings: they are optional", async () => {
    const res = await save({ attributes: [], class_teacher_comment: "Has good results and should read more." });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ class_teacher_comment: "Has good results and should read more.", attributes: [] });
  });
});
