import type { NextFunction, Request, Response } from "express";
import { ReportCard } from "../../models/ReportCard.model";
import { legacyStatusToActions, type WorkflowAction } from "../reportCardWorkflow";
import { studioEnabled } from "../reportCardTemplates/flags";
import { assignVerification } from "../reportCardTemplates/verification";
import { INPUT_MESSAGES } from "../reportCardTemplates/strings";
import { missingRequiredFor, type GateFailure } from "./service";
import { settleDecisions } from "./values";

/**
 * Workflow hooks for the Studio, mounted on the existing transition routes
 * (routes/reportCards.ts) so the workflow controller stays untouched:
 *
 *  V23 gate     "review" (submit for review) and "approve" are refused per
 *               card with MISSING_REQUIRED_DATA while a required item is
 *               missing and not waived. A batch where every card fails is
 *               422; otherwise the passing cards go through and the failing
 *               ones are merged into the per-card results.
 *  approval     approved cards' snapshots get template_version_id and a
 *               verification code; the proposed decision settles.
 *
 * Both run only while the tenant's studio.enabled flag is on.
 */

const GATED: WorkflowAction[] = ["review", "approve"];

const failureResult = (f: GateFailure, status: string | null) => ({
  report_card_id: f.report_card_id,
  student_id: f.student_id,
  ok: false,
  status,
  code: "MISSING_REQUIRED_DATA",
  message: INPUT_MESSAGES.missingRequired(f.missing.length),
  blockers: f.missing.map((m) => ({ code: "MISSING_REQUIRED_DATA", message: m.key })),
  missing: f.missing,
});

/** Run `after` with the JSON body before it is sent (async work allowed). */
function beforeJson(res: Response, after: (body: any) => Promise<void>) {
  const original = res.json.bind(res);
  res.json = ((body: any) => {
    after(body)
      .catch((e) => console.error("[report-card-studio] transition hook failed:", e?.message ?? e))
      .finally(() => original(body));
    return res;
  }) as Response["json"];
}

async function afterApproval(req: Request, cardIds: number[]) {
  if (!cardIds.length) return;
  await assignVerification(req, cardIds);
  await settleDecisions(cardIds, (req as any).user?.id ?? null);
}

/** POST /api/report-cards/transition (after validateBody(transitionSchema)). */
export function gateTransition() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const action = req.body?.action as WorkflowAction;
      if (!(await studioEnabled())) return next();
      const ids: number[] = Array.isArray(req.body?.card_ids) ? req.body.card_ids : [];
      let failures: GateFailure[] = [];
      if (GATED.includes(action) && ids.length) {
        failures = await missingRequiredFor(req, ids, action === "review" ? "review" : "approve");
        if (failures.length && failures.length >= new Set(ids).size) {
          return res.status(422).json({
            success: false,
            code: "MISSING_REQUIRED_DATA",
            message: failures.length === 1 ? INPUT_MESSAGES.missingRequired(failures[0].missing.length) : `${failures.length} report cards have required items missing.`,
            details: { cards: failures },
          });
        }
        const failing = new Set(failures.map((f) => f.report_card_id));
        req.body.card_ids = ids.filter((id) => !failing.has(id));
      }
      if (!failures.length && action !== "approve") return next();
      const statusOf = new Map((await ReportCard.findAll({ where: { id: failures.map((f) => f.report_card_id) }, attributes: ["id", "status"] })).map((c) => [c.id!, c.status]));
      beforeJson(res, async (body) => {
        const results: any[] = body?.data?.results;
        if (action === "approve" && Array.isArray(results)) {
          await afterApproval(req, results.filter((r) => r.ok).map((r) => Number(r.report_card_id)));
        }
        if (failures.length && body?.data && Array.isArray(results)) {
          for (const f of failures) results.push(failureResult(f, statusOf.get(f.report_card_id) ?? null));
          body.data.failed = (body.data.failed ?? 0) + failures.length;
          const ok = body.data.ok ?? 0;
          body.message = `${ok} of ${results.length} report cards updated; ${results.length - ok} could not continue (${failures.length} with required items missing)`;
        }
      });
      next();
    } catch (e) {
      next(e);
    }
  };
}

/** PATCH /api/report-cards/:id/status (legacy): the same gate and approval hook for one card. */
export function gateLegacyStatus() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!(await studioEnabled())) return next();
      const cardId = Number(req.params.id);
      const card = Number.isInteger(cardId) ? await ReportCard.findByPk(cardId, { attributes: ["id", "status"] }) : null;
      if (!card) return next();
      const actions = legacyStatusToActions(card.status, String(req.body?.status ?? "")) ?? [];
      if (actions.some((a) => GATED.includes(a))) {
        const [failure] = await missingRequiredFor(req, [cardId], actions.includes("approve") ? "approve" : "review");
        if (failure) {
          return res.status(422).json({ success: false, code: "MISSING_REQUIRED_DATA", message: INPUT_MESSAGES.missingRequired(failure.missing.length), details: { cards: [failure] } });
        }
      }
      if (actions.includes("approve")) {
        beforeJson(res, async (body) => {
          if (body?.success) await afterApproval(req, [cardId]);
        });
      }
      next();
    } catch (e) {
      next(e);
    }
  };
}
