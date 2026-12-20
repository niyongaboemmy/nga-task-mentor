import express from "express";
import jwt from "jsonwebtoken";
import { sequelize } from "../config/database";
import { setupAssociations, User, Role } from "../models";
import proctoringRoutes from "../routes/proctoring";
import usersRoutes from "../routes/users";
import databaseRoutes from "../routes/database.routes";
import rolesPermissionsRoutes from "../routes/rolesPermissions";
import assignmentRoutes from "../routes/assignments";
import submissionRoutes from "../routes/submissions";
import quizRoutes from "../routes/quizzes";
import courseRoutes from "../routes/courses";
import reportCardRoutes from "../routes/reportCards";
import marksCleanupRoutes from "../routes/marksCleanup";
import reportCycleRoutes from "../routes/reportCycles";
import reportCardTemplateRoutes from "../routes/reportCardTemplates";
import reportCardVerifyRoutes from "../routes/reportCardVerify";
import { cardInputsRouter, cycleInputsRouter } from "../routes/reportCardInputs";
import schoolReportRoutes from "../routes/schoolReports";
import manualAssessmentRoutes from "../routes/manualAssessments";
import accessRoutes from "../routes/access";
import integrationRoutes from "../routes/integration";
import questionBankHubRoutes from "../routes/questionBankHub";
import rankingRoutes from "../routes/rankings";
import questionBankRoutes from "../routes/questionBank";
import dashboardRoutes from "../routes/dashboard";
import mediaRoutes from "../routes/media";
import competencyRoutes from "../routes/competency";
import tmcodeRoutes from "../routes/tmcode";
import codeRunnerRoutes from "../routes/codeRunner";
import codeRoutes from "../routes/code";
import aiRoutes from "../routes/ai";
import adminAiRoutes from "../routes/adminAi";
import tenancyRoutes from "../routes/tenancy";
import settingsRoutes from "../routes/settings";
import uploadsRoutes from "../routes/uploads";
import cookieParser from "cookie-parser";

/**
 * Minimal test harness app — mounts only the routers under test against the
 * real (dev) database, using the real middleware chain. Deliberately does
 * NOT import src/index.ts, since that module calls startServer()
 * unconditionally at import time (binds a port, starts the file server,
 * etc.) which is unsafe/heavy to trigger from a test run.
 */
export function buildTestApp() {
  const app = express();
  app.use(cookieParser());
  app.use("/api/tmcode", express.json({ limit: "8mb" }), tmcodeRoutes);
  // Practice runs carry whole projects (up to 1 MB of files).
  app.use("/api/code", express.json({ limit: "2mb" }));
  // Report Card Studio definitions and brand kits pass the default 100 kB (as index.ts).
  app.use("/api/report-card-templates", express.json({ limit: "1mb" }));
  app.use(express.json());
  app.use("/api/proctoring", proctoringRoutes);
  app.use("/api/users", usersRoutes);
  app.use("/api/database", databaseRoutes);
  app.use("/api/roles-permissions", rolesPermissionsRoutes);
  app.use("/api/code-runner", codeRunnerRoutes);
  app.use("/api/code", codeRoutes);
  app.use("/api/assignments", assignmentRoutes);
  app.use("/api/submissions", submissionRoutes);
  app.use("/api/quizzes", quizRoutes);
  app.use("/api/courses", courseRoutes);
  // Studio data entry first, as index.ts: it only matches /:id(\\d+)/... paths the routers below don't define.
  app.use("/api/report-cards", cardInputsRouter);
  app.use("/api/report-cycles", cycleInputsRouter);
  app.use("/api/report-cards", reportCardRoutes);
  app.use("/api/marks-cleanup", marksCleanupRoutes);
  app.use("/api/report-cycles", reportCycleRoutes);
  app.use("/api/report-card-templates", reportCardTemplateRoutes);
  app.use("/api/report-card-verify", reportCardVerifyRoutes);
  app.use("/api/reports", schoolReportRoutes);
  app.use("/api/manual-assessments", manualAssessmentRoutes);
  app.use("/api/access", accessRoutes);
  app.use("/api/integration/tenants", tenancyRoutes);
  app.use("/api/integration", integrationRoutes);
  app.use("/api/settings", settingsRoutes);
  app.use("/uploads", uploadsRoutes);
  app.use("/api/question-bank", questionBankHubRoutes);
  app.use("/api/rankings", rankingRoutes);
  app.use("/api/courses/:courseId/question-bank", questionBankRoutes);
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/media", mediaRoutes);
  app.use("/api/competency", competencyRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api/admin/ai", adminAiRoutes);
  return app;
}

let modelsRegistered = false;

export async function ensureModelsRegistered() {
  if (modelsRegistered) return;
  const models = await import("../models");
  const { REPORT_CARD_STUDIO_MODELS } = await import("../models/ReportCardTemplate.models");
  sequelize.addModels([
    models.User,
    models.Assignment,
    models.Submission,
    models.Quiz,
    models.QuizQuestion,
    models.QuizAttempt,
    models.QuizSubmission,
    models.ProctoringSession,
    models.ProctoringEvent,
    models.ProctoringSettings,
    models.BloomsTaxonomyLevel,
    models.QuestionBank,
    models.ReportCard,
    models.ReportCardAttribute,
    models.ReportCardAssessment,
    models.SubjectAssessmentMapping,
    models.ManualAssessment,
    models.ManualAssessmentScore,
    models.DatabaseQueryLog,
    models.Role,
    models.Permission,
    models.RolePermission,
    ...models.TMCODE_MODELS,
    ...models.PROJECT_MODELS,
    ...models.REPORT_CARD_WORKFLOW_MODELS,
    ...REPORT_CARD_STUDIO_MODELS,
  ]);
  setupAssociations();
  modelsRegistered = true;
}

export async function findSeededUserByRole(roleName: "admin" | "instructor" | "student") {
  const role = await Role.findOne({ where: { name: roleName } });
  if (!role) {
    throw new Error(
      `Role '${roleName}' not found — run migrations before running integration tests`,
    );
  }
  const user = await User.findOne({ where: { role_id: role.id } });
  if (!user) {
    throw new Error(
      `No seeded user with role '${roleName}' found in the dev DB — integration tests need at least one user per role`,
    );
  }
  return user;
}

export function signTokenFor(userId: number): string {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET!, { expiresIn: "1h" });
}
