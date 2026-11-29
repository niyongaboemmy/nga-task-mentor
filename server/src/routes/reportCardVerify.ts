import { Router, type Request, type Response } from "express";
import { countMetric } from "../services/reportCardTemplates/metrics";
import rateLimit from "express-rate-limit";
import { tenantFromCallerHint } from "../tenancy/request";
import { normalizeVerificationCode } from "../vendor/report-card-engine";
import { verifyCode } from "../services/reportCardTemplates/verification";
import { sendStudioError } from "../services/reportCardTemplates/errors";
import { STUDIO_MESSAGES } from "../services/reportCardTemplates/strings";

/**
 * Public verification of a report card by the code printed on it (QR):
 *
 *   GET /api/report-card-verify/:code?v=<version>&tid=<school>
 *
 * No sign-in; 60 requests per IP per minute. Like the legacy QR endpoint it
 * reads ONE school's database (the ?tid= the link carries, else the legacy
 * default) and never searches the others (TM-ISO-5). Not gated by the
 * studio.enabled flag: printed cards must stay verifiable if the Studio is
 * turned off. Answers only the school, the learner's initials, class, term,
 * status (valid | replaced | withdrawn) and issue date.
 */

const router = Router();

const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: (req) => `rc-verify:${req.ip}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ code: "RATE_LIMITED", message: STUDIO_MESSAGES.rateLimited }),
});

router.get("/:code", verifyLimiter, tenantFromCallerHint, async (req: Request, res: Response) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    if (!normalizeVerificationCode(req.params.code)) return res.status(404).json({ code: "NOT_FOUND", message: STUDIO_MESSAGES.verifyNotFound });
    const result = await verifyCode(req.params.code);
    countMetric(result ? `verify.${result.status}` : "verify.not_found");
    if (!result) return res.status(404).json({ code: "NOT_FOUND", message: STUDIO_MESSAGES.verifyNotFound });
    const asked = req.query.v != null ? Number(req.query.v) : null;
    res.json({ ...result, version_matches: asked == null || asked === result.version });
  } catch (e) {
    sendStudioError(res, e, "checking the report card");
  }
});

export default router;
