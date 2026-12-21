import { Router } from "express";
import {
  getQuizzes,
  getQuiz,
  createQuiz,
  updateQuiz,
  deleteQuiz,
  getQuizStats,
  getAvailableQuizzes,
  getPublicQuizzes,
  getGroupedQuizzes,
  submitQuizAttempt,
  getQuizResultsById,
  createQuizSubmission,
  getQuizSubmissions,
  updateQuizSubmission,
  resetQuizSubmission,
  deleteQuizSubmission,
  deleteAllQuizSubmissions,
  getAIHint,
  runCode,
  previewRunCode,
  generateTestCases,
  getCodeLanguages,
} from "../controllers/quiz.controller";

import { requireAi } from "../middleware/requireAi";
import { forQuestion } from "../utils/aiContext";
import {
  getQuizQuestions,
  getQuestion,
  createQuestion,
  updateQuestion,
  deleteQuestion,
  reorderQuestions,
  bulkImportQuestions,
} from "../controllers/question.controller";
import {
  startQuizAttempt,
  submitQuestionAnswer,
  getQuizAttemptStatus,
  getStudentQuizHistory,
  submitAllAnswers,
  getSubmissionResults,
} from "../controllers/attempt.controller";
import {
  getPendingSubmissions,
  getSubmissionForGrading,
  gradeSubmission,
  getQuizAnalytics,
  updateSubmissionFeedback,
  getQuizSubmissions as getInstructorQuizSubmissions,
  initializeManualSubmission,
  getQuizStudents,
} from "../controllers/grading.controller";
import {
  getBloomsTaxonomyLevels,
  getBloomsTaxonomyLevel,
  createBloomsTaxonomyLevel,
  updateBloomsTaxonomyLevel,
  deleteBloomsTaxonomyLevel,
} from "../controllers/bloomsTaxonomy.controller";
import { protect, authorizePermission } from "../middleware/auth";
import { getPaperSheet, savePaperResults } from "../controllers/paperSheets.controller";
import { intOrNull, trackOnSuccess } from "../activity/keyEvents";
import { validateBody } from "../middleware/validation.middleware";
import { codeRunLimiter } from "../middleware/rateLimiter.middleware";
import {
  createQuizSchema,
  updateQuizSchema,
} from "../validations/quiz.validation";
import { guard, byParam, ownWork, quizOfQuestion, quizSubmission, withStudents } from "../services/approvalLock";

const router = Router();

// Apply authentication middleware to all routes
router.use(protect);

// -------------------------------------------------------
// Bloom's Taxonomy Level routes
// -------------------------------------------------------
router.get("/blooms-levels", authorizePermission("QUIZZES_VIEW"), getBloomsTaxonomyLevels);
router.get("/blooms-levels/:id", authorizePermission("QUIZZES_VIEW"), getBloomsTaxonomyLevel);
router.post("/blooms-levels", authorizePermission("QUIZZES_CREATE"), createBloomsTaxonomyLevel);
router.put(
  "/blooms-levels/:id",
  authorizePermission("QUIZZES_EDIT"),
  updateBloomsTaxonomyLevel,
);
router.delete(
  "/blooms-levels/:id",
  authorizePermission("QUIZZES_DELETE"),
  deleteBloomsTaxonomyLevel,
);

// Quiz management routes (for instructors and admins)
router
  .route("/")
  .get(authorizePermission("QUIZZES_VIEW"), getQuizzes)
  .post(
    authorizePermission("QUIZZES_CREATE"),
    validateBody(createQuizSchema),
    createQuiz,
  );

// Quizzes grouped by subject, role-scoped, paginated (redesigned /quizzes page)
router.get("/grouped", authorizePermission("QUIZZES_VIEW"), getGroupedQuizzes);

// Languages a coding question can use (judge runtimes + web preview).
router.get("/code-languages", authorizePermission("QUIZZES_VIEW"), getCodeLanguages);

// Student quiz routes
router.get("/available", authorizePermission("QUIZZES_ATTEMPT"), getAvailableQuizzes);
router.get("/public", authorizePermission("QUIZZES_VIEW"), getPublicQuizzes);
router.get(
  "/my-results",
  authorizePermission("QUIZZES_VIEW_RESULTS_OWN"),
  getStudentQuizHistory,
);
// The student's own submissions (the taking page resumes an in-progress
// attempt through ?quiz_id=&status=in_progress). Must precede "/:id".
router.get(
  "/submissions",
  authorizePermission("QUIZZES_ATTEMPT", "QUIZZES_VIEW_RESULTS_OWN"),
  getQuizSubmissions,
);
router.post(
  "/:id/submit",
  authorizePermission("QUIZZES_ATTEMPT"),
  trackOnSuccess("tm.quiz.submit", (req) => ({ quiz_id: intOrNull(req.params.id) })),
  guard("own", ownWork("quiz", { param: "id" })), submitQuizAttempt,
);
router.get(
  "/:id/results",
  authorizePermission("QUIZZES_VIEW_RESULTS_OWN"),
  getQuizResultsById,
);

// Quiz routes
router
  .route("/:id")
  .get(authorizePermission("QUIZZES_VIEW"), getQuiz)
  .put(
    authorizePermission("QUIZZES_EDIT"),
    validateBody(updateQuizSchema),
    guard("assessment", byParam("quiz", "id")), updateQuiz,
  )
  .delete(authorizePermission("QUIZZES_DELETE"), guard("assessment", byParam("quiz", "id")), deleteQuiz);

// Question routes
router.get("/:quizId/questions", authorizePermission("QUIZZES_VIEW"), getQuizQuestions);
router.get("/questions/:id", authorizePermission("QUIZZES_VIEW"), getQuestion);
router.post(
  "/questions/:questionId/ai-hint",
  // AI usage control: no permission of its own any more (QUIZ_QUESTIONS_USE_AI_HINT
  // is deprecated) -- the school policy, then the quiz's ai_mode for a learner
  // in it, then AI_USE decide.
  authorizePermission("QUIZZES_VIEW"),
  requireAi("hint", (req) => forQuestion(req, req.params.questionId)),
  getAIHint,
);
router.post(
  "/questions/:questionId/run-code",
  authorizePermission("QUIZ_QUESTIONS_RUN_CODE"),
  codeRunLimiter,
  runCode,
);

router.post(
  "/:quizId/questions",
  authorizePermission("QUIZZES_EDIT"),
  guard("assessment", byParam("quiz", "quizId")), createQuestion,
);
router.put("/questions/:id", authorizePermission("QUIZZES_EDIT"), guard("assessment", quizOfQuestion), updateQuestion);
router.delete(
  "/questions/:id",
  authorizePermission("QUIZZES_EDIT"),
  guard("assessment", quizOfQuestion), deleteQuestion,
);
router.put(
  "/:quizId/questions/reorder",
  authorizePermission("QUIZZES_EDIT"),
  guard("assessment", byParam("quiz", "quizId")), reorderQuestions,
);
router.post(
  "/:quizId/questions/bulk",
  authorizePermission("QUIZZES_EDIT"),
  guard("assessment", byParam("quiz", "quizId")), bulkImportQuestions,
);
router.post(
  "/generate-test-cases",
  authorizePermission("QUIZZES_CREATE", "QUIZZES_EDIT"),
  requireAi("author"),
  generateTestCases,
);
// Authors only: run code against draft test cases while preparing a
// question (no submission needed). QUIZZES_EDIT alone — students also hold
// QUIZ_QUESTIONS_RUN_CODE and must not post their own test data.
router.post(
  "/preview-run",
  authorizePermission("QUIZZES_EDIT"),
  codeRunLimiter,
  previewRunCode,
);

// Quiz submission routes
router.post("/submissions", authorizePermission("QUIZZES_ATTEMPT"), guard("own", ownWork("quiz", { body: "quiz_id" })), createQuizSubmission);
router.patch(
  "/submissions/:id",
  authorizePermission("QUIZZES_ATTEMPT", "QUIZZES_GRADE"),
  guard("mark", quizSubmission("id")), updateQuizSubmission,
);
router.post(
  "/submissions/:id/reset",
  authorizePermission("QUIZZES_GRADE", "QUIZZES_EDIT"),
  guard("mark", quizSubmission("id")), resetQuizSubmission,
);
router.delete(
  "/submissions/:submissionId/delete",
  authorizePermission("QUIZZES_GRADE", "QUIZZES_EDIT"),
  guard("mark", quizSubmission("submissionId")), deleteQuizSubmission,
);
router.delete(
  "/:quizId/submissions/all",
  authorizePermission("QUIZZES_DELETE"),
  guard("assessment", byParam("quiz", "quizId")), deleteAllQuizSubmissions,
);
router.post("/:quizId/start", authorizePermission("QUIZZES_ATTEMPT"), guard("own", ownWork("quiz", { param: "quizId" })), startQuizAttempt);
router.get(
  "/attempts/:submissionId",
  authorizePermission("QUIZZES_ATTEMPT"),
  getQuizAttemptStatus,
);
router.get(
  "/attempts/:submissionId/results",
  authorizePermission("QUIZZES_VIEW_RESULTS_OWN"),
  getSubmissionResults,
);

// Question answering routes
router.post(
  "/attempts/:submissionId/questions/:questionId/answer",
  authorizePermission("QUIZZES_ATTEMPT"),
  guard("own", quizSubmission("submissionId")), submitQuestionAnswer,
);
router.post(
  "/attempts/:submissionId/submit-all",
  authorizePermission("QUIZZES_ATTEMPT"),
  guard("own", quizSubmission("submissionId")), submitAllAnswers,
);

// Student quiz history
router.get(
  "/students/:studentId/history",
  authorizePermission("QUIZZES_VIEW_RESULTS_OWN", "QUIZZES_VIEW_RESULTS_ALL"),
  getStudentQuizHistory,
);

// Grading routes (for instructors and admins)
router.get(
  "/submissions/pending",
  authorizePermission("QUIZZES_GRADE"),
  getPendingSubmissions,
);
router.get(
  "/submissions/:submissionId/grade",
  authorizePermission("QUIZZES_GRADE"),
  getSubmissionForGrading,
);
router.post(
  "/submissions/:submissionId/grade",
  authorizePermission("QUIZZES_GRADE"),
  trackOnSuccess("tm.grade.save", (req) => ({
    kind: "quiz",
    submission_id: intOrNull(req.params.submissionId),
  })),
  guard("mark", quizSubmission("submissionId")), gradeSubmission,
);
router.put(
  "/submissions/:submissionId/feedback",
  authorizePermission("QUIZZES_GRADE"),
  updateSubmissionFeedback,
);

// Initialize a manual submission (instructor records paper-based marks)
router.post(
  "/:quizId/submissions/initialize-manual",
  authorizePermission("QUIZZES_GRADE", "QUIZZES_EDIT"),
  guard("mark", withStudents("quiz", "quizId", (req) => ({ local: [Number(req.body?.student_id)] }))), initializeManualSubmission,
);

// Paper answer sheets: print, scan, review, save (services/paperSheets.ts)
router.get("/:quizId/paper-sheet", authorizePermission("QUIZZES_GRADE"), getPaperSheet);
router.post(
  "/:quizId/paper-results",
  authorizePermission("QUIZZES_GRADE"),
  trackOnSuccess("tm.quiz.paper_results", (req) => ({ quiz_id: intOrNull(req.params.quizId) })),
  guard("mark", withStudents("quiz", "quizId", (req) => ({ local: (Array.isArray(req.body?.results) ? req.body.results : []).map((r: { studentId?: unknown }) => Number(r?.studentId)) }))), savePaperResults,
);

// Quiz submissions and analytics
router.get(
  "/:quizId/submissions",
  authorizePermission("QUIZZES_VIEW_RESULTS_ALL"),
  getInstructorQuizSubmissions,
);
router.get(
  "/:quizId/students",
  authorizePermission("QUIZZES_VIEW_RESULTS_ALL"),
  getQuizStudents,
);
router.get(
  "/:quizId/analytics",
  authorizePermission("QUIZZES_VIEW_RESULTS_ALL"),
  getQuizAnalytics,
);

export default router;
