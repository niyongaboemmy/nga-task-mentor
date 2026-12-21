import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requireAi } from "../middleware/requireAi";
import {
  saveBuilder,
  getSubjectMapping,
  getMarksLock,
  saveSubjectMapping,
  saveAttributes,
  getStudentReportCard,
  myCardsOverview,
  myMarksHold,
  myTermCard,
  getAnnualReportCard,
  getReportCardPreview,
  getStudentEntryHistory,
  getCourseOverview,
  getSubjectOverview,
  updateStatus,
  generatePdf,
  generateAnnualPdf,
  listReportCardStudents,
  getAdminSummary,
  getComponentWeightsHandler,
  putDefaultComponentWeights,
  putSubjectComponentWeights,
  putSubjectWeight,
} from "../controllers/reportCard.controller";
import { getSubjectTerms, putSubjectTerms } from "../controllers/reportCardSubjectTerms.controller";
import { putHolds, putStudentsOff, getSubjectWeights, putModuleWeightOverride, putSampleModuleWeight } from "../controllers/reportCardRelease.controller";
import {
  holdsSchema,
  studentsOffSchema,
  subjectWeightSchema,
  subjectTermsSchema,
  moduleWeightSchema,
  schemeSaveSchema,
  defaultComponentWeightsSchema,
  subjectComponentWeightsSchema,
  schoolProfileSchema,
  mapFormativeSchema,
} from "../validations/reportCardRelease.validation";
import { protect, authorizePermission, authorizeCapability } from "../middleware/auth";
import { draftReportComment } from "../controllers/reportCommentAi.controller";
import {
  transitionCards,
  getCardHistory,
  getCardDiff,
  getScheme,
  putScheme,
  getStructure,
  getTemplateModules,
  getTemplateSchool,
  putTemplateSchool,
  putModuleWeight,
  postMapFormative,
  getCardLogo,
  putCardLogo,
  putSchoolLogo,
  logoUpload,
} from "../controllers/reportCardWorkflow.controller";
import { transitionSchema } from "../validations/reportCardWorkflow.validation";
// Report Card Studio (studio.enabled): V23 gate (422 MISSING_REQUIRED_DATA) + verification codes on approval.
import { gateLegacyStatus, gateTransition } from "../services/reportCardInputs/gating";
import { validate, validateBody } from "../middleware/validation.middleware";
import {
  builderSaveSchema,
  subjectMappingSaveSchema,
  attributesSaveSchema,
  generatePdfSchema,
  updateStatusSchema,
  aiCommentSchema,
} from "../validations/reportCard.validation";

const router = Router();

const logoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  keyGenerator: (req) => `t${req.tenant?.tid ?? 1}:u${(req as any).user?.id ?? req.ip}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ success: false, message: "Too many logo changes in the last hour. Wait a little and try again." }),
});

router.use(protect);

// ── Build (legacy, per-student) ─────────────────────────────────────────────────
// Superseded by the subject-mapping endpoints below for new saves — kept so
// any already-stored per-student mappings remain readable/editable. Any
// instructor or admin can call this for their course (subject); the
// controller does a partial replace scoped to the subject_ids in the payload.
router.post(
  "/builder/save",
  authorizePermission("REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT"),
  validate(builderSaveSchema),
  saveBuilder,
);

// ── Subject-wide mapping ─────────────────────────────────────────────────────────
// The builder now maps a subject's assessments into CW/HW/MD/EOT ONCE; saving
// fans the mapping out to every student currently enrolled in that subject
// (see saveSubjectMapping). No student_id in this payload at all.
// Which assessments (and whose marks) approved or published cards hold.
router.get(
  "/marks-lock",
  authorizePermission("QUIZZES_GRADE", "QUIZZES_EDIT", "SUBMISSIONS_GRADE", "ASSIGNMENTS_EDIT", "MANUAL_ASSESSMENTS_VIEW", "PROJECTS_MONITOR", "REPORT_CARDS_VIEW_ALL"),
  getMarksLock,
);
router.get(
  "/subject-mapping",
  authorizePermission("REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT", "REPORT_CARDS_VIEW_ALL"),
  getSubjectMapping,
);
router.post(
  "/subject-mapping/save",
  authorizePermission("REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT"),
  validate(subjectMappingSaveSchema),
  saveSubjectMapping,
);

// Kinds of work inside a category (FA = class work 30, homework 20...): the
// school's default (approvers) and each subject's own (who maps that subject).
router.get(
  "/component-weights",
  authorizePermission("REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT", "REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_APPROVE"),
  getComponentWeightsHandler,
);
router.put("/component-weights", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validate(defaultComponentWeightsSchema), putDefaultComponentWeights);
router.put(
  "/component-weights/subjects/:id(\\d+)",
  authorizePermission("REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT"),
  validate(subjectComponentWeightsSchema),
  putSubjectComponentWeights,
);

// ── Attributes (class teacher / admin) ────────────────────────────────────────
// Access control v2 (enforce): the class-teacher comment is its own
// capability, REPORT_CARDS_COMMENT, checked against the student's class
// group in the controller. Legacy (off/shadow): REPORT_CARDS_EDIT as before.
router.post(
  "/attributes/save",
  authorizeCapability({ legacy: ["REPORT_CARDS_EDIT"], v2: ["REPORT_CARDS_COMMENT"] }),
  validate(attributesSaveSchema),
  saveAttributes,
);

// AI draft of the class-teacher comment (nothing stored; same guard as saving it).
router.post(
  "/ai-comment",
  authorizeCapability({ legacy: ["REPORT_CARDS_EDIT"], v2: ["REPORT_CARDS_COMMENT"] }),
  requireAi("author"),
  validate(aiCommentSchema),
  draftReportComment,
);

// ── Course overview ────────────────────────────────────────────────────────────
// Returns report-card status rows for a batch of student IDs.
// The frontend provides student_ids (comma-separated) it already holds from
// the enrollment list, so this endpoint stays free of NGA MIS dependencies.
router.get(
  "/overview",
  authorizePermission("REPORT_CARDS_VIEW_ALL"),
  getCourseOverview,
);

// ── Subject overview (Grades → Subject dashboard) ─────────────────────────────
// Same student_ids-batch shape as /overview, plus one subject's computed
// grade per student and a class average — the single call the subject
// dashboard needs instead of scanning admin/summary or N calls to /student/:id.
router.get(
  "/subject-overview",
  authorizePermission("REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT", "REPORT_CARDS_VIEW_ALL"),
  getSubjectOverview,
);

// ── Admin cross-course reporting ────────────────────────────────────────────────
// Lists every report card for a term/year (used by the bulk export "by
// term/year" mode and admin student search) and an aggregate summary
// (status counts, per-category and per-subject averages) for that period.
router.get(
  "/admin/students",
  authorizePermission("REPORT_CARDS_VIEW_ALL"),
  listReportCardStudents,
);
router.get(
  "/admin/summary",
  authorizePermission("REPORT_CARDS_VIEW_ALL"),
  getAdminSummary,
);

// ── Workflow: draft -> reviewed -> approved -> published ───────────────────────
// One action over up to 200 cards; each card is checked on its own (scope,
// state, readiness, reason) and gets its own result. See
// controllers/reportCardWorkflow.controller.ts and services/reportCardWorkflow.ts.
router.post(
  "/transition",
  authorizePermission("REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"),
  validateBody(transitionSchema),
  gateTransition(),
  transitionCards,
);

// The school's report card scheme (weights, pass mark, attributes, subject
// groups, what the card shows). Read by anyone who works on cards.
router.get(
  "/scheme",
  authorizePermission("REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_EDIT", "REPORT_CARDS_COMMENT", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"),
  getScheme,
);
router.put("/scheme", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validate(schemeSaveSchema), putScheme);
// The builder the school chose (Normal / TVET) and its mapping categories:
// every signed-in user who maps marks (Grades page, report card builder).
router.get("/structure", getStructure);
// Modules with their MIS learning hours, for the TVET module-weight editor.
router.get("/templates/modules", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), getTemplateModules);
// A module's weight and the school's identity block live in MIS (per tenant):
// read here, saved through to MIS, which checks its own permission too.
router.put("/templates/modules/:id(\\d+)/weight", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validateBody(moduleWeightSchema), putModuleWeight);
// A module's own Task Mentor weight (one key of scheme.tvet.module_weights; null removes it).
router.put(
  "/templates/modules/:id(\\d+)/weight-override",
  authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"),
  validateBody(subjectWeightSchema),
  putModuleWeightOverride,
);

// ── Subject weights on the sample card ────────────────────────────────────────
// The subjects a sample card lists with the weight the school's card uses; a
// weight is changed from the card itself (Normal: the subject's weight in the
// overall average; TVET: the module's weight in MIS).
// Subjects switched on or off on the report card, term by term.
router.get("/subject-terms", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT", "REPORT_CARDS_REVIEW", "REPORT_CARDS_VIEW_ALL"), getSubjectTerms);
router.put("/subject-terms", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validateBody(subjectTermsSchema), putSubjectTerms);
router.get("/subject-weights", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT", "REPORT_CARD_TEMPLATES_MANAGE"), getSubjectWeights);
router.put("/subject-weights/:id(\\d+)", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validateBody(subjectWeightSchema), putSubjectWeight);
router.put("/subject-weights/:id(\\d+)/module", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validateBody(moduleWeightSchema), putSampleModuleWeight);

// ── Holds ─────────────────────────────────────────────────────────────────────
// View / download (the student and parents), print (everyone) and approval
// (left out of a round) holds over up to 500 cards; each card is checked on its own.
router.put(
  "/holds",
  authorizePermission("REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"),
  validateBody(holdsSchema),
  putHolds,
);
// Who gets no report card this term: out of every list, count and class figure.
router.put("/students-off", authorizePermission("REPORT_CARDS_PUBLISH"), validateBody(studentsOffSchema), putStudentsOff);
router.get("/templates/school", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), getTemplateSchool);
router.put("/templates/school", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validate(schoolProfileSchema), putTemplateSchool);
// The logo on the cards (brand kit; works with the Studio on or off) and, on
// request, the school's Documents logo in MIS, which checks its own permission too.
router.get("/card-logo", authorizePermission("REPORT_CARDS_APPROVE", "REPORT_CARD_TEMPLATES_MANAGE"), getCardLogo);
router.put("/card-logo", authorizePermission("REPORT_CARD_TEMPLATES_MANAGE"), logoLimiter, logoUpload, putCardLogo);
router.put("/card-logo/school", authorizePermission("REPORT_CARD_TEMPLATES_MANAGE"), logoLimiter, logoUpload, putSchoolLogo);
// TVET: map this term's unmapped work to FA (dry_run counts it first).
router.post("/templates/map-formative", authorizePermission("REPORT_CARDS_APPROVE", "USERS_EDIT"), validate(mapFormativeSchema), postMapFormative);

router.get("/:id(\\d+)/history", authorizePermission("REPORT_CARDS_VIEW_ALL"), getCardHistory);
router.get("/:id(\\d+)/diff", authorizePermission("REPORT_CARDS_VIEW_ALL"), getCardDiff);

// ── Status lifecycle ───────────────────────────────────────────────────────────
// PATCH /api/report-cards/:id/status (legacy, one release): the target status
// is mapped onto the workflow actions above, so the same rules apply.
router.patch(
  "/:id/status",
  authorizePermission("REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"),
  validate(updateStatusSchema),
  gateLegacyStatus(),
  updateStatus,
);

// ── The student's own cards ────────────────────────────────────────────────────
// Every term card of the signed-in student with what they may do with it, and
// one term's card to read on screen. Each follows the release rules.
router.get("/marks-hold", authorizePermission("REPORT_CARDS_VIEW_OWN"), myMarksHold);
router.get("/mine", authorizePermission("REPORT_CARDS_VIEW_OWN"), myCardsOverview);
router.get("/mine/card", authorizePermission("REPORT_CARDS_VIEW_OWN"), myTermCard);

// ── Read ───────────────────────────────────────────────────────────────────────
// Callers without REPORT_CARDS_VIEW_ALL receive only their own published cards.
router.get(
  "/student/:studentId",
  authorizePermission("REPORT_CARDS_VIEW_OWN", "REPORT_CARDS_VIEW_ALL"),
  getStudentReportCard,
);

// ── Provisional preview (staff) ───────────────────────────────────────────────
// What the card would show today, before it exists or every mark is in.
// Computed on demand, never stored; the controller also requires view-all
// access over the student.
// Who typed what on a student's card for the term (comments, attendance, ratings).
router.get("/student/:studentId/entries", authorizePermission("REPORT_CARDS_VIEW_ALL"), getStudentEntryHistory);

router.get(
  "/preview/:studentId",
  authorizePermission("REPORT_CARDS_VIEW_ALL"),
  getReportCardPreview,
);

// ── Annual (combined-terms) summary ───────────────────────────────────────────
// Read-only, computed on demand from the term cards that already exist —
// there is no "annual" ReportCard row to build/edit directly.
router.get(
  "/annual/:studentId",
  authorizePermission("REPORT_CARDS_VIEW_OWN", "REPORT_CARDS_VIEW_ALL"),
  getAnnualReportCard,
);

// ── PDF generation ─────────────────────────────────────────────────────────────
// Callers without REPORT_CARDS_VIEW_ALL can only generate PDFs for approved cards
// (enforced in controller).
router.post(
  "/generate-pdf",
  authorizePermission("REPORT_CARDS_EXPORT_PDF"),
  validate(generatePdfSchema),
  generatePdf,
);
router.post(
  "/annual/generate-pdf",
  authorizePermission("REPORT_CARDS_EXPORT_PDF"),
  generateAnnualPdf,
);

export default router;
