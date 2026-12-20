import { Router } from "express";
import { protect, authorizePermission } from "../middleware/auth";
import { validateBody } from "../middleware/validation.middleware";
import {
  listCycles,
  getWorkbench,
  getClassPdf,
  putCycleSettings,
  previewSignoff,
  signoffSubject,
  importAttendance,
  remindMarks,
} from "../controllers/reportCardWorkflow.controller";
import { getReleaseSettings, putReleaseSettings, getClassAccess, getControlEvents } from "../controllers/reportCardRelease.controller";
import { releaseSettingsSchema } from "../validations/reportCardRelease.validation";
import {
  cycleSettingsSchema,
  signoffSchema,
  attendanceImportSchema,
  remindMarksSchema,
} from "../validations/reportCardWorkflow.validation";

/**
 * Report cycles: one class group x term, the unit report cards are managed
 * in (the workbench). See controllers/reportCardWorkflow.controller.ts.
 */
const router = Router();
router.use(protect);

const MANAGERS = ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT"];

router.get("/", authorizePermission(...MANAGERS), listCycles);
router.get("/workbench", authorizePermission(...MANAGERS), getWorkbench);
router.get("/class-pdf", authorizePermission(...MANAGERS), getClassPdf);
router.put(
  "/settings",
  authorizePermission("REPORT_CARDS_APPROVE", "REPORT_CARDS_REVIEW"),
  validateBody(cycleSettingsSchema),
  putCycleSettings,
);

// Release settings (who sees a published card, who counts): the school's
// default, then a grade's and a class's own. Who may change which is decided
// per field in the controller; the trail of every change is control-events.
router.get("/release-settings", authorizePermission(...MANAGERS), getReleaseSettings);
router.put(
  "/release-settings",
  authorizePermission("REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"),
  validateBody(releaseSettingsSchema),
  putReleaseSettings,
);
router.get("/access", authorizePermission("REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH", "REPORT_CARDS_VIEW_ALL"), getClassAccess);
router.get("/control-events", authorizePermission("REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"), getControlEvents);

// A subject teacher's "my marks for this class are final" (and the reverse).
router.get("/signoff/preview", authorizePermission("REPORT_CARDS_EDIT", "REPORT_CARDS_CREATE"), previewSignoff);
router.post(
  "/signoff",
  authorizePermission("REPORT_CARDS_EDIT", "REPORT_CARDS_CREATE", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"),
  validateBody(signoffSchema),
  signoffSubject,
);

router.post(
  "/attendance/import",
  authorizePermission("REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT", "REPORT_CARDS_REVIEW"),
  validateBody(attendanceImportSchema),
  importAttendance,
);

// Nudge the teachers of the subjects that still hold the class back (bell notice).
router.post("/remind-marks", authorizePermission("REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE"), validateBody(remindMarksSchema), remindMarks);

export default router;
