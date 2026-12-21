import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import { buildTestApp, ensureModelsRegistered, findSeededUserByRole, signTokenFor } from "./testApp";
import { sequelize } from "../config/database";
import { Assignment, Quiz, QuizSubmission, ReportCard, Submission } from "../models";
import { withoutMarks } from "../services/marksHold";

/** "Can view" off closes the student's marks everywhere they read them; work and staff are untouched. */
jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn() } };
});
const SUBJ = 990411;
const RUN = crypto.randomBytes(3).toString("hex");
const MESSAGE = "Access restricted: School requirements not yet met due to outstanding fees. Kindly clear the balance to access your results.";
let app: ReturnType<typeof buildTestApp>;
let student: any, staff: any, assignment: any, submission: any, quiz: any, attempt: any, card: any;

const as = (who: any, url: string) => request(app).get(url).set("Authorization", `Bearer ${signTokenFor(who.id)}`).set({ "x-mis-token": "test-mis-token" });
const hold = (view_hold: boolean) => ReportCard.update({ view_hold }, { where: { id: card.id } });

beforeAll(async () => {
  await ensureModelsRegistered();
  app = buildTestApp();
  (axios.get as jest.Mock).mockImplementation(async (url: string) =>
    String(url).includes("/enrolled-subjects") ? { data: { success: true, data: [{ id: SUBJ, name: "Sample subject", code: "SMP" }] } } : { data: { success: true, data: [] } },
  );
  student = await findSeededUserByRole("student");
  staff = await findSeededUserByRole("instructor");
  assignment = await Assignment.create({ title: `Held ${RUN}`, description: "fixture", due_date: new Date(Date.now() - 86_400_000), max_score: 20, submission_type: "text", course_id: SUBJ, academic_term_id: null, created_by: staff.id, status: "published" } as any);
  submission = await Submission.create({ assignment_id: assignment.id, student_id: student.id, status: "graded", grade: "17/20", text_submission: "x", is_late: false, submitted_at: new Date() } as any);
  quiz = await Quiz.create({ title: `Quiz ${RUN}`, description: "fixture", status: "published", type: "Quiz", course_id: SUBJ, academic_term_id: null, created_by: staff.id, show_results_immediately: true, enable_automatic_grading: true, require_manual_grading: false, is_public: true } as any);
  attempt = await QuizSubmission.create({ quiz_id: quiz.id, student_id: student.id, total_score: 9, max_score: 10, percentage: 90, status: "completed", grade_status: "auto_graded", time_taken: 60, started_at: new Date(), completed_at: new Date(), passed: true, attempt_number: 1 } as any);
  card = await ReportCard.create({ student_id: student.mis_user_id ?? student.id, academic_year: "2998-2999", term: `T-${RUN}`, status: "draft", view_hold: true } as any);
});
afterAll(async () => {
  await ReportCard.destroy({ where: { id: card?.id ?? 0 } });
  await QuizSubmission.destroy({ where: { id: attempt?.id ?? 0 } });
  await Quiz.destroy({ where: { id: quiz?.id ?? 0 }, force: true } as any);
  await Submission.destroy({ where: { id: submission?.id ?? 0 } });
  await Assignment.destroy({ where: { id: assignment?.id ?? 0 } });
  await sequelize.close();
});

it("hides the mark of a handed-in task, on the dashboard and on the submission", async () => {
  await hold(true);
  const dash = await as(student, "/api/dashboard/student/overview");
  expect(dash.status).toBe(200);
  const task = dash.body.data.tasks.find((t: any) => t.title === `Held ${RUN}`);
  expect(task).toMatchObject({ state: "graded", score_pct: null, score_display: null, max_score: 20 });
  expect(dash.body.data.summary.recent_average).toBeNull();
  expect(JSON.stringify(dash.body)).not.toMatch(/17\/20|85%|90%/);
  const sub = await as(student, `/api/submissions/${submission.id}`);
  expect(sub.status).toBe(200);
  expect(JSON.stringify(sub.body)).not.toContain("17/20");
  const list = await as(student, "/api/quizzes/my-results");
  expect(JSON.stringify(list.body)).not.toMatch(/"percentage":"?90/);
});

it("holds quiz results back and closes the marks-only pages with the school's message", async () => {
  await hold(true);
  for (const url of [`/api/quizzes/${quiz.id}/results`, `/api/quizzes/attempts/${attempt.id}/results`]) {
    const r = await as(student, url);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ results_available: false, message: MESSAGE });
    expect(JSON.stringify(r.body)).not.toMatch(/"(percentage|total_score|final_score)":"?\d/);
  }
  for (const url of ["/api/rankings", "/api/courses/grades", `/api/courses/${SUBJ}/grades`]) {
    const r = await as(student, url);
    expect([url, r.status, r.body.message]).toEqual([url, 403, MESSAGE]);
  }
  const mine = await as(student, "/api/report-cards/marks-hold");
  expect(mine.body.data).toEqual({ held: true, message: MESSAGE });
});

it("shows everything again once the hold is lifted, and never hides marks from staff", async () => {
  await hold(true);
  expect(JSON.stringify((await as(staff, `/api/submissions/${submission.id}`)).body)).toContain("17/20");
  await hold(false);
  expect(JSON.stringify((await as(student, `/api/submissions/${submission.id}`)).body)).toContain("17/20");
  expect((await as(student, "/api/report-cards/marks-hold")).body.data.held).toBe(false);
});

it("keeps what is not a mark", () => {
  expect(
    withoutMarks({ max_score: 20, passing_score: 50, score: 3, averageScore: 4, title: "Essay", position: 2, reminders: [{ id: "result-quiz-1", title: "New result: 9/10" }, { id: "due-1" }] }),
  ).toEqual({ max_score: 20, passing_score: 50, score: null, averageScore: null, title: "Essay", position: 2, reminders: [{ id: "due-1" }] });
});
