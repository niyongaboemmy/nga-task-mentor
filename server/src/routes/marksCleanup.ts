import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { protect } from "../middleware/auth";
import { validateBody } from "../middleware/validation.middleware";
import { sendControllerError } from "../utils/controllerErrors";
import { clearEmptyAssessmentsCount, listEmptyAssessments, removeEmptyAssessments, restoreAssessments } from "../services/emptyAssessments";
import { clearInstructorOverviewCache, clearMarksAttentionCache } from "../controllers/instructorOverview.controller";
import { clearReportAnalyticsCache } from "../controllers/reportAnalytics.controller";
import { clearAdminReportsCache } from "../controllers/adminReports.controller";

/**
 * /api/marks-cleanup — assessments with no mark for any student, and taking
 * them out of every count (services/emptyAssessments.ts). Super admins only:
 * the caller must hold both *_MANAGE_ANY permissions (seeded on the admin
 * role), since this changes other teachers' quizzes and assignments.
 */

/** May this caller clean up other teachers' empty assessments? */
export const canCleanUpMarks = (req: Request): boolean => {
  const perms = (req as any).user?.permissions as Set<string> | undefined;
  return !!perms?.has("ASSIGNMENTS_MANAGE_ANY") && !!perms?.has("QUIZZES_MANAGE_ANY");
};

const superAdminOnly = (req: Request, res: Response, next: NextFunction) => {
  if (!canCleanUpMarks(req)) return res.status(403).json({ success: false, code: "FORBIDDEN", message: "Only a super admin can clean up empty assessments." });
  next();
};

const pickSchema = z.object({
  items: z
    .array(z.object({ kind: z.enum(["assignment", "quiz", "manual"] as const), id: z.number().int().positive() }).strict())
    .min(1, "Pick at least one assessment")
    .max(200, "At most 200 assessments at a time"),
});

const clearCaches = () => {
  clearEmptyAssessmentsCount();
  clearInstructorOverviewCache();
  clearMarksAttentionCache();
  clearReportAnalyticsCache();
  clearAdminReportsCache();
};

const router = Router();
router.use(protect, superAdminOnly);

router.get("/", async (req: Request, res: Response) => {
  try {
    res.status(200).json({ success: true, data: await listEmptyAssessments(req) });
  } catch (error) {
    sendControllerError(res, error, "listEmptyAssessments");
  }
});

router.post("/remove", validateBody(pickSchema), async (req: Request, res: Response) => {
  try {
    const outcome = await removeEmptyAssessments(req, req.body.items);
    if (outcome.done.length) clearCaches();
    res.status(200).json({ success: true, data: outcome });
  } catch (error) {
    sendControllerError(res, error, "removeEmptyAssessments");
  }
});

router.post("/restore", validateBody(pickSchema), async (req: Request, res: Response) => {
  try {
    const outcome = await restoreAssessments(req, req.body.items);
    if (outcome.done.length) clearCaches();
    res.status(200).json({ success: true, data: outcome });
  } catch (error) {
    sendControllerError(res, error, "restoreAssessments");
  }
});

export default router;
