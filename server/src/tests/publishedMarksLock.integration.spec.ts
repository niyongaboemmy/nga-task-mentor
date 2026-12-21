import request from "supertest";
import axios from "axios";
import crypto from "crypto";
import { buildTestApp, ensureModelsRegistered, findSeededUserByRole, signTokenFor } from "./testApp";
import { sequelize } from "../config/database";
import { ManualAssessment, ManualAssessmentScore, QuestionBank, Quiz, QuizQuestion, QuizSubmission, ReportCard, ReportCardAssessment, SubjectAssessmentMapping, Submission, User } from "../models";
import { Assignment } from "../models/Assignment.model";

/**
 * Marks on a published report card can't be changed by any way in: recorded
 * marks, assignments, quizzes, practical grading, the student's own work and
 * the subject's mapping. A student whose card is still a draft stays markable.
 */

jest.mock("axios", () => {
  const actual = jest.requireActual("axios");
  return { __esModule: true, ...actual, default: { ...actual.default, get: jest.fn(), post: jest.fn() } };
});

const RUN = crypto.randomBytes(3).toString("hex");
const TERM = `LK Term ${RUN}`;
const YEAR = `LK Year ${RUN}`;
const SUBJ = 992300 + Math.floor(Math.random() * 99);
const OPEN_MIS = 970000 + Math.floor(Math.random() * 9999);

let app: ReturnType<typeof buildTestApp>;
let admin: User;
let student: User;
let misId: number;
let manualId: number;
let extraId: number;
let assignmentId: number;
let submissionId: number;
let quizId: number;
let questionId: number;
let bankId: number;
let attemptId: number;
let cardId: number;
let draftCardId: number;

const as = (r: request.Test, u: User = admin) => r.set("Authorization", `Bearer ${signTokenFor(u.id)}`).set("x-mis-token", "test-mis-token");
const refused = (res: request.Response) => {
  expect(res.status).toBe(423);
  expect(JSON.stringify(res.body)).toContain("MARKS_APPROVED");
};
const mapping = () => [
  { assessment_type: "manual", assessment_id: manualId, category: "EOT" },
  { assessment_type: "assignment", assessment_id: assignmentId, category: "HW" },
  { assessment_type: "quiz", assessment_id: quizId, category: "CW" },
];
const saveMapping = (assessments: unknown[]) =>
  as(request(app).post("/api/report-cards/subject-mapping/save").send({ subject_id: SUBJ, term: TERM, academic_year: YEAR, assessments }));

beforeAll(async () => {
  process.env.NGA_MIS_BASE_URL = process.env.NGA_MIS_BASE_URL || "http://mis.test/api";
  await ensureModelsRegistered();
  app = buildTestApp();
  admin = await findSeededUserByRole("admin");
  student = await findSeededUserByRole("student");
  misId = Number(student.mis_user_id);
  (axios.get as jest.Mock).mockImplementation(async (url: string) => {
    if (String(url).endsWith("/users/me")) {
      return { data: { success: true, data: { currentAcademicYear: { academic_year_id: 77, name: YEAR }, currentAcademicTerms: [{ academic_term_id: 5, name: TERM, is_current: true }] } } };
    }
    return { data: { success: true, data: [] } };
  });

  const manual = (title: string) =>
    ManualAssessment.create({ course_id: SUBJ, title, assessment_type: "end_of_term", max_score: 100, term: TERM, academic_year: YEAR, created_by: admin.id } as any);
  manualId = (await manual(`LK exam ${RUN}`)).id!;
  extraId = (await manual(`LK new test ${RUN}`)).id!;
  await ManualAssessmentScore.create({ manual_assessment_id: manualId, student_id: misId, score: 70 } as any);
  const a = await Assignment.create({ title: `LK work ${RUN}`, description: "x", due_date: new Date(Date.now() + 86400000), max_score: 20, submission_type: "both", status: "published", course_id: SUBJ, created_by: admin.id } as any);
  assignmentId = Number(a.id);
  submissionId = Number((await Submission.create({ assignment_id: assignmentId, student_id: student.id, status: "graded", grade: "15/20", text_submission: "x", submitted_at: new Date() } as any)).id);
  const quiz = await Quiz.create({ title: `LK quiz ${RUN}`, description: "x", type: "Quiz", status: "published", course_id: SUBJ, created_by: admin.id } as any);
  quizId = Number(quiz.id);
  const bank = await QuestionBank.create({ course_id: SUBJ, question_type: "tmcode_practical", question_text: "Build a page", question_data: { kind: "web", rubric: [] } as any, correct_answer: null as any, created_by: admin.id } as any);
  bankId = Number(bank.id);
  questionId = Number((await QuizQuestion.create({ quiz_id: quizId, question_id: bankId, points: 10, order: 1 } as any)).id);
  attemptId = Number((await QuizSubmission.create({ quiz_id: quizId, student_id: student.id, status: "completed", total_score: 8, max_score: 10, percentage: 80, passed: true, grade_status: "graded", attempt_number: 1, time_taken: 60, started_at: new Date(), completed_at: new Date() } as any)).id);

  const card = (student_id: number, status: string) => ReportCard.create({ student_id, term: TERM, academic_year: YEAR, status } as any);
  cardId = (await card(misId, "published")).id!;
  draftCardId = (await card(OPEN_MIS, "draft")).id!;
  for (const m of mapping()) {
    await SubjectAssessmentMapping.create({ subject_id: SUBJ, term: TERM, academic_year: YEAR, created_by: admin.id, ...m } as any);
    for (const id of [cardId, draftCardId]) await ReportCardAssessment.create({ report_card_id: id, subject_id: SUBJ, ...m } as any);
  }
});

afterAll(async () => {
  await ReportCardAssessment.destroy({ where: { report_card_id: [cardId, draftCardId] } });
  await ReportCard.destroy({ where: { id: [cardId, draftCardId] } });
  await SubjectAssessmentMapping.destroy({ where: { subject_id: SUBJ, term: TERM } });
  await ManualAssessmentScore.destroy({ where: { manual_assessment_id: [manualId, extraId] } });
  await ManualAssessment.destroy({ where: { id: [manualId, extraId] }, force: true } as any);
  await QuizSubmission.destroy({ where: { quiz_id: quizId }, force: true } as any);
  await QuizQuestion.destroy({ where: { id: questionId }, force: true } as any);
  await QuestionBank.destroy({ where: { id: bankId }, force: true } as any);
  await Quiz.destroy({ where: { id: quizId }, force: true } as any);
  await Submission.destroy({ where: { assignment_id: assignmentId } });
  await Assignment.destroy({ where: { id: assignmentId } });
  await sequelize.close();
});

describe("marks on a published report card", () => {
  it("tells the screens which marks are closed, and for whom", async () => {
    const res = await as(request(app).get(`/api/report-cards/marks-lock?items=manual:${manualId},assignment:${assignmentId},quiz:${quizId},manual:${extraId},bad:1`));
    expect(res.status).toBe(200);
    const locks = res.body.data.locks;
    expect(locks.map((l: any) => l.kind).sort()).toEqual(["assignment", "manual", "quiz"]);
    for (const l of locks) {
      expect(l).toMatchObject({ cards: 1, published: 1, periods: [`${TERM} ${YEAR}`], mis_ids: [misId] });
      expect(l.local_ids).toContain(student.id);
      expect(l.mis_ids).not.toContain(OPEN_MIS);
    }
    expect((await as(request(app).get(`/api/report-cards/marks-lock?items=quiz:${quizId}`), student)).status).toBe(403);
  });

  it("recorded marks: refuses the assessment and the student's score, not a student in draft", async () => {
    const edit = await as(request(app).patch(`/api/manual-assessments/${manualId}`).send({ max_score: 50 }));
    refused(edit);
    expect(edit.body.message).toContain("on 1 published report card");
    refused(await as(request(app).delete(`/api/manual-assessments/${manualId}`)));
    refused(await as(request(app).post(`/api/manual-assessments/${manualId}/scores`).send({ scores: [{ student_id: misId, score: 95 }] })));
    const open = await as(request(app).post(`/api/manual-assessments/${manualId}/scores`).send({ scores: [{ student_id: OPEN_MIS, score: 60 }] }));
    expect(open.status).toBeLessThan(300);
    const kept = await ManualAssessmentScore.findOne({ where: { manual_assessment_id: manualId, student_id: misId } });
    expect(Number(kept!.score)).toBe(70);
  });

  it("assignments: refuses the settings, status, TMCode settings and every way to grade", async () => {
    refused(await as(request(app).patch(`/api/assignments/${assignmentId}/status`).send({ status: "completed" })));
    refused(await as(request(app).put(`/api/tmcode/assignments/${assignmentId}/tmcode`).send({ kind: null })));
    refused(await as(request(app).patch(`/api/submissions/${submissionId}/grade`).send({ score: 20, maxScore: 20 })));
    refused(await as(request(app).put(`/api/tmcode/grading/assignment/${assignmentId}/students/${student.id}`).send({ score: 20, feedback: "", rubric_scores: [] })));
    expect((await Submission.findByPk(submissionId))!.grade).toBe("15/20");
  });

  it("quizzes: refuses the settings, grading, resets and the student's own answers", async () => {
    refused(await as(request(app).put(`/api/quizzes/${quizId}`).send({ title: "Changed title" })));
    refused(await as(request(app).post(`/api/quizzes/submissions/${attemptId}/reset`)));
    refused(await as(request(app).delete(`/api/quizzes/submissions/${attemptId}/delete`)));
    refused(await as(request(app).delete(`/api/quizzes/${quizId}/submissions/all`)));
    refused(await as(request(app).put(`/api/tmcode/grading/quiz/${quizId}/students/${student.id}`).send({ question_id: questionId, score: 1, feedback: "", rubric_scores: [] })));
    for (const path of [`/api/quizzes/${quizId}/submit`, `/api/quizzes/${quizId}/start`, `/api/quizzes/attempts/${attemptId}/submit-all`, `/api/quizzes/attempts/${attemptId}/questions/1/answer`]) {
      const res = await as(request(app).post(path).send({ answers: [] }), student);
      refused(res);
      expect(res.body.message).toContain("Your report card");
    }
    expect(Number((await QuizSubmission.findByPk(attemptId))!.total_score)).toBe(8);
  });

  it("mapping: refuses removing or moving what is on the card, allows adding", async () => {
    refused(await saveMapping(mapping().slice(1)));
    const moved = await saveMapping(mapping().map((m) => (m.assessment_type === "manual" ? { ...m, category: "MD" } : m)));
    refused(moved);
    expect(moved.body.message).toContain("One assessment is on 1 published report card");
    expect(await SubjectAssessmentMapping.count({ where: { subject_id: SUBJ, term: TERM } })).toBe(3);

    const added = await saveMapping([...mapping(), { assessment_type: "manual", assessment_id: extraId, category: "CW" }]);
    expect(added.status).toBe(200);
    expect(await ReportCardAssessment.count({ where: { report_card_id: cardId } })).toBe(3);
  });

  it("opens again once the card is back in draft", async () => {
    await ReportCard.update({ status: "draft" }, { where: { id: cardId } });
    const res = await as(request(app).post(`/api/manual-assessments/${manualId}/scores`).send({ scores: [{ student_id: misId, score: 72 }] }));
    expect(res.status).toBeLessThan(300);
    const lock = await as(request(app).get(`/api/report-cards/marks-lock?items=manual:${manualId}`));
    expect(lock.body.data.locks).toEqual([]);
  });
});
