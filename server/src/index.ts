import "reflect-metadata";
import { startAvatarSync } from "./services/misAvatar";
import dotenv from "dotenv";
import path from "path";

// Load environment variables before anything that reads them at import time
// (e.g. config/database.ts constructs its Sequelize connection at module
// load, so this must run before that import below.) Resolve .env relative
// to this file, not process.cwd() — pm2 restarts can run with a different
// working directory, which otherwise makes dotenv silently find nothing.
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import express, { Application, Request, Response, NextFunction } from "express";
import cors from "cors";
import { syncModels } from "./utils/syncModels";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { startJudgeMaintenance } from "./services/codeRegrade.service";
import tmcodeRoutes from "./routes/tmcode";
import tmcodeCodeRoutes from "./routes/tmcodeCode";
import tmcodeExamCodeRoutes from "./routes/tmcodeExamCode";
import { startTmcodeWorker } from "./services/tmcodeGrading.service";
import { Sequelize } from "sequelize-typescript";
import http from "http";
import fs from "fs";
import fileServer from "./utils/fileServer";
import {
  sequelize as sequelizeInstance,
  testConnection,
} from "./config/database";
import { setupAssociations } from "./models";
import { primaryTenantCtx, runWithTenant } from "./vendor/nga-tenancy";
import { allTenants } from "./tenancy/jobs";
import { tenantFromCallerHint } from "./tenancy/request";
import { tenantDatabaseExists } from "./tenancy/provision";

console.log("Environment variables loaded:");
console.log("JWT_SECRET:", process.env.JWT_SECRET ? "SET" : "NOT SET");
console.log("NODE_ENV:", process.env.NODE_ENV);
console.log("PORT:", process.env.PORT);

// Set server timezone to UTC for consistent date handling
process.env.TZ = "UTC";
console.log("Server timezone set to:", process.env.TZ);

const app: Application = express();
// The super admin's MIS token is ~8 KB (it carries every permission) and the
// browser sends it twice -- misToken cookie + x-mis-token header -- next to the
// shared .amashuri.com cookies. That is >16 KB, Node's default header limit, so
// every request answered 431 and the super admin could not sign in (2026-11-22).
// nginx in front has large_client_header_buffers 8 32k for the same reason.
const MAX_HEADER_SIZE = 64 * 1024;
const server = http.createServer({ maxHeaderSize: MAX_HEADER_SIZE }, app);

// Import routes
import authRoutes from "./routes/auth";
import userRoutes from "./routes/users";
import courseRoutes from "./routes/courses";
import assignmentRoutes from "./routes/assignments";
import submissionRoutes from "./routes/submissions";
import dashboardRoutes from "./routes/dashboard";
import quizRoutes from "./routes/quizzes";
import proctoringRoutes from "./routes/proctoring";
import questionBankRoutes from "./routes/questionBank";
import questionBankHubRoutes from "./routes/questionBankHub";
import rankingRoutes from "./routes/rankings";
import academicsRoutes from "./routes/academics";
import reportCardRoutes from "./routes/reportCards";
import reportCycleRoutes from "./routes/reportCycles";
import reportCardTemplateRoutes from "./routes/reportCardTemplates";
import reportCardVerifyRoutes from "./routes/reportCardVerify";
import { cardInputsRouter, cycleInputsRouter } from "./routes/reportCardInputs";
import { startReportCardStudioJobs } from "./services/reportCardInputs/reminders";
import schoolReportRoutes from "./routes/schoolReports";
import { startReportCardPublishSweep } from "./services/reportCardPublishSweep";
import manualAssessmentRoutes from "./routes/manualAssessments";
import databaseRoutes from "./routes/database.routes";
import rolesPermissionsRoutes from "./routes/rolesPermissions";
import codeRunnerRoutes from "./routes/codeRunner";
import adminAiRoutes from "./routes/adminAi";
import { startJudgeInfo } from "./services/coderunner/judgeInfo";
import codeRoutes from "./routes/code";
import accessRoutes from "./routes/access";
import integrationRoutes from "./routes/integration";
import activityRoutes from "./routes/activity";
import mediaRoutes from "./routes/media";
import uploadsRoutes from "./routes/uploads";
import tenancyRoutes from "./routes/tenancy";
import settingsRoutes from "./routes/settings";
import { activityRelay } from "./activity/relay";
import activityCatalog from "./activity/catalog.json";
import aiService from "./services/ai/aiService";
import { startReminderSweep } from "./services/reminderSync";
import { startCompetencyPush } from "./services/competencyEvidence";
import competencyRoutes from "./routes/competency";
import aiRoutes from "./routes/ai";
import { startEarlyWarningSchedule } from "./services/earlyWarningPush";
import { startMisStatusSweepSchedule } from "./services/misStatusSweep";
import { startFallbackReporter } from "./tenancy/fallbacks";
import { verifyReportCard } from "./controllers/reportCard.controller";

import cookieParser from "cookie-parser";

// Security middleware
app.set("trust proxy", 1); // Trust one proxy (e.g., cPanel)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "frame-src": ["'self'", "blob:", "http://localhost:*", "https://*"],
        "img-src": [
          "'self'",
          "data:",
          "blob:",
          "http://localhost:*",
          "https://*",
        ],
        "connect-src": ["'self'", "http://localhost:*", "https://*"],
      },
    },
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(cookieParser()); // Parse cookies
// Collect allowed origins from all env vars that may define them
const allowedOrigins = [
  process.env.ALLOWED_ORIGINS,
  process.env.CORS_ORIGIN,
  process.env.FRONTEND_URL,
  // Hard-coded dev fallbacks and production domains
  "http://localhost:5173,http://localhost:5174,http://localhost:3000",
  "https://nga.ac.rw,https://taskmentor.hts.rw,https://task-mentor-gamma.vercel.app",
]
  .filter(Boolean)
  .flatMap((s) => s!.split(","))
  .map((o) => o.trim())
  .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i);

const appCors = cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);

    // Check if origin is in allowedOrigins list
    if (allowedOrigins.includes(origin)) return callback(null, true);

    // Additional check for known production domains and localhost
    if (
      origin.includes("nga.ac.rw") ||
      origin.includes("hts.rw") ||
      origin.startsWith("http://localhost") ||
      origin.startsWith("http://127.0.0.1")
    ) {
      return callback(null, true);
    }

    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "x-mis-token",
    "X-Db-Access-Token",
    // Browser saves of a project (client codeApi.saveProjectFiles) send it
    // with each blob; without it the preflight fails and the PUT never leaves
    // the browser ("Network Error"), so code couldn't be saved or submitted.
    "X-Blob-Size",
    // Safe Exam Browser adds these to every request (lockdown_browser).
    "X-SafeExamBrowser-ConfigKeyHash",
    "X-SafeExamBrowser-RequestHash",
    // Report Card Studio saves drafts and the brand kit with If-Match (optimistic concurrency).
    // Without it here the preflight fails, the PATCH never leaves the browser, and the Studio
    // reported every save as "Offline" although the user was online.
    "If-Match",
    "If-None-Match",
  ],
  // Response headers the browser hides from scripts unless exposed: the Studio reads the template
  // ETag after a save and the card count of a class-pack PDF.
  exposedHeaders: ["ETag", "X-Card-Count", "Content-Disposition"],
});

// Project previews (GET /api/tmcode/preview/:token/*) run in a sandboxed
// iframe, an opaque origin: its module scripts and fetches send "Origin:
// null". The token in the path is the only credential, so these answer any
// origin, without cookies; every other route keeps the allow-list above.
const PREVIEW_PATH = /^\/api\/tmcode\/preview\//;
const previewCors = cors({ origin: "*", credentials: false, methods: ["GET", "HEAD", "OPTIONS"] });
app.use((req, res, next) => (PREVIEW_PATH.test(req.path) ? previewCors(req, res, next) : appCors(req, res, next)));

// Platform usage analytics relay. Mounted before the global body parser: it
// has its own 256 kB JSON/text parser (sendBeacon posts text/plain) and no
// auth middleware -- a request without a valid session is a public visitor.
app.use("/api/activity", activityRoutes);

// TMCode desktop API: its own JSON parser (snapshots carry whole
// workspaces, beyond the default 100 kB). Mounted before the global parser.
// TMCode's code runner (user token, and inside an exam session): mounted
// before the general /api/tmcode router so nothing there intercepts them.
app.use("/api/tmcode/code", express.json({ limit: "2mb" }), tmcodeCodeRoutes);
app.use("/api/tmcode/sessions/:sid/code", express.json({ limit: "2mb" }), tmcodeExamCodeRoutes);
app.use("/api/tmcode", express.json({ limit: "8mb" }), tmcodeRoutes);

// Body parser middleware
// Practice runs carry whole projects (up to 1 MB of files).
app.use("/api/code", express.json({ limit: "2mb" }));
app.use("/api/integration/code", express.json({ limit: "2mb" }));
// Quiz answers carry coding answers too (a project-mode answer is every file,
// and the final submit sends all answers at once): past the default 100 kB
// they were refused with 413.
app.use("/api/quizzes", express.json({ limit: "2mb" }));
// Report Card Studio: template definitions and brand kits pass the default 100 kB (capped at 256 kB per definition).
app.use("/api/report-card-templates", express.json({ limit: "1mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Stored files (/uploads/<subpath>, the URL shape every DB record and
// frontend reference uses), proxied from the shared file-server -- now
// authenticated and authorised against the owning record (routes/uploads.ts).
app.use("/uploads", uploadsRoutes);

// Test database connection and sync models
const initializeDatabase = async (): Promise<void> => {
  try {
    await testConnection();

    // Import all models to ensure they're registered with Sequelize
    const {
      User,
      Assignment,
      Submission,
      Quiz,
      QuizQuestion,
      QuizAttempt,
      QuizSubmission,
      ProctoringSession,
      ProctoringEvent,
      ProctoringSettings,
      BloomsTaxonomyLevel,
      QuestionBank,
      ReportCard,
      ReportCardAttribute,
      ReportCardAssessment,
      SubjectAssessmentMapping,
      ManualAssessment,
      ManualAssessmentScore,
      DatabaseQueryLog,
      Role,
      Permission,
      RolePermission,
      TMCODE_MODELS,
      PROJECT_MODELS,
      REPORT_CARD_WORKFLOW_MODELS,
    } = await import("./models");
    const { REPORT_CARD_STUDIO_MODELS } = await import("./models/ReportCardTemplate.models");

    // Add models to Sequelize instance
    sequelizeInstance.addModels([
      User,
      Assignment,
      Submission,
      Quiz,
      QuizQuestion,
      QuizAttempt,
      QuizSubmission,
      ProctoringSession,
      ProctoringEvent,
      ProctoringSettings,
      BloomsTaxonomyLevel,
      QuestionBank,
      ReportCard,
      ReportCardAttribute,
      ReportCardAssessment,
      SubjectAssessmentMapping,
      ManualAssessment,
      ManualAssessmentScore,
      DatabaseQueryLog,
      Role,
      Permission,
      RolePermission,
      ...TMCODE_MODELS,
      ...PROJECT_MODELS,
      ...REPORT_CARD_WORKFLOW_MODELS,
      ...REPORT_CARD_STUDIO_MODELS,
    ]);

    // Set up model associations
    const models = await import("./models");
    models.setupAssociations();

    // Create missing tables (alter: true causes a "too many keys" error). An
    // index the data can't take yet is logged, not fatal: see syncModels.
    // Tenant 1 (DB_NAME) first, explicitly: startup has no request context.
    const synced = await runWithTenant(primaryTenantCtx(), () => syncModels(sequelizeInstance, { alter: false }));
    console.log(
      `Database synchronized${synced.skippedIndexes.length ? ` (${synced.skippedIndexes.length} index(es) skipped)` : ""}`,
    );
    // Every other provisioned tenant database gets the same model sync
    // (tables added since it was provisioned). Non-fatal per tenant.
    void allTenants("startup-sync", async (t) => {
      if (t.isPrimary || !(await tenantDatabaseExists(t.tid))) return;
      await syncModels(sequelizeInstance, { alter: false });
    });

    // Add any additional initialization here
  } catch (error) {
    console.error("Unable to connect to the database:", error);
    process.exit(1);
  }
};

// Initialize database first, then start server
const startServer = async (): Promise<void> => {
  try {
    await initializeDatabase();

    // API Routes (only set up after database is ready)
    app.use("/api/auth", authRoutes);
    app.use("/api/academics", academicsRoutes);
    app.use("/api/users", userRoutes);
    app.use("/api/courses", courseRoutes);
    app.use("/api/courses/:courseId/question-bank", questionBankRoutes);
    app.use("/api/question-bank", questionBankHubRoutes);
    app.use("/api/rankings", rankingRoutes);
    app.use("/api/assignments", assignmentRoutes);
    app.use("/api/submissions", submissionRoutes);
    app.use("/api/dashboard", dashboardRoutes);
    app.use("/api/quizzes", quizRoutes);
    app.use("/api/proctoring", proctoringRoutes);
    // Studio data entry first: it only matches /:id(\d+)/... paths the routers below don't define.
    app.use("/api/report-cards", cardInputsRouter);
    app.use("/api/report-cycles", cycleInputsRouter);
    app.use("/api/report-cards", reportCardRoutes);
    app.use("/api/report-cycles", reportCycleRoutes);
    app.use("/api/report-card-templates", reportCardTemplateRoutes);
    // Public (no auth, rate limited): verification by the code printed on Studio cards.
    app.use("/api/report-card-verify", reportCardVerifyRoutes);
    app.use("/api/reports", schoolReportRoutes);
    app.use("/api/manual-assessments", manualAssessmentRoutes);
    app.use("/api/database", databaseRoutes);
    app.use("/api/roles-permissions", rolesPermissionsRoutes);
    app.use("/api/code-runner", codeRunnerRoutes);
    app.use("/api/admin/ai", adminAiRoutes);
    app.use("/api/code", codeRoutes);
    app.use("/api/access", accessRoutes);
    // MIS control plane -> Task Mentor: tenant provisioning / registry pushes.
    app.use("/api/integration/tenants", tenancyRoutes);
    // MIS -> Task Mentor server-to-server reads (MIS bearer token, read-only)
    app.use("/api/integration", integrationRoutes);
    app.use("/api/settings", settingsRoutes);
    app.use("/api/media", mediaRoutes);
    app.use("/api/competency", competencyRoutes);
    app.use("/api/ai", aiRoutes);
    // Public (no auth) — QR code verification
    // The QR names no school: ?tid= (printed on new cards) or the legacy default.
    // By design (TM-ISO-5): it reads ONE school's database -- the hinted one,
    // else school 1 -- by an unguessable uuid, and never searches the others,
    // so a card of school 2 without ?tid is simply "not found". Once
    // TENANCY_LEGACY_DEFAULT_TID=none, a QR without ?tid is refused instead.
    app.get("/api/public/verify/report-card/:uuid", tenantFromCallerHint, verifyReportCard);

    // Health check endpoint
    app.get("/health", (req: Request, res: Response) => {
      res.status(200).json({
        status: "ok",
        timestamp: new Date().toISOString(),
        aiProviders: aiService.getProviderStatus(),
      });
    });

    // 404 handler
    app.use((req: Request, res: Response) => {
      res.status(404).json({
        status: "error",
        message: "Not Found",
        path: req.path,
      });
    });

    // Error handling middleware
    app.use((err: any, req: Request, res: Response, next: NextFunction) => {
      console.error("Error:", err);

      const statusCode = err.statusCode || 500;
      const message = err.message || "Internal Server Error";

      res.status(statusCode).json({
        status: "error",
        statusCode,
        message,
        ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
      });
    });

    const PORT = process.env.PORT || 5000;

    server.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
      // What tm-judge runs (catalog kinds, unit tests, sessions), refreshed in the background.
      startJudgeInfo();
      console.log(
        `Note: Socket functionality moved to live-server (port 5002)`,
      );
      // Backstop for the per-request pushes to the MIS Reminder Hub.
      startReminderSweep();
      // Scheduled report card releases (approved cards whose publish_at passed).
      startReportCardPublishSweep();
      // Report Card Studio: missing-data reminders (3 d / 1 d / 48 h escalation) and stale-draft notices.
      startReportCardStudioJobs();
      // Daily early-warning signals (work due/missed, mark trends) to the MIS.
      startEarlyWarningSchedule();
      // Daily MIS account status (users.mis_status) so inactive people leave rosters.
      startMisStatusSweepSchedule();
      // Tenant fallback counts to MIS: once now, then hourly (plan Appendix A.6).
      startFallbackReporter();
      // Graded results of quizzes/assignments tagged with learning outcomes, to the MIS competency map.
      startCompetencyPush();
      // Everyone's NGA profile photo from the MIS, every 15 minutes.
      startAvatarSync();
      // Judge runtimes (newest per language), daily health/quota check, and
      // re-grading of answers left pending while the judge was down.
      startJudgeMaintenance();
      // TMCode grading queue (tmcode_runs), one job at a time.
      void startTmcodeWorker();
      // Publish the page -> feature catalog to the MIS analytics console (non-fatal).
      void activityRelay.pushCatalog(activityCatalog);
    });

    // A promise nobody awaited failed: log it loudly, but keep serving. One
    // request's failure (a code runner refusing a run, say) must never take
    // the API down for everyone; the process state is still sound, unlike
    // after an uncaught exception below.
    process.on("unhandledRejection", (reason: unknown) => {
      const err = reason instanceof Error ? reason : new Error(String(reason));
      console.error("UNHANDLED REJECTION (server kept running):", err.name, err.message, err.stack);
    });

    // Handle uncaught exceptions
    process.on("uncaughtException", (err: Error) => {
      console.error("UNCAUGHT EXCEPTION! 💥 Shutting down...");
      console.error(err.name, err.message);
      server.close(() => {
        process.exit(1);
      });
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
};

// Start the server
startServer();

export default app;
