import { Request, Response } from "express";
import { draftComment } from "../services/ai/reportCommentDrafter";
import { sendControllerError } from "../utils/controllerErrors";
import { sendHandoff } from "../services/aiHandoff";
import { personalAiFrom } from "../services/myAiGateway";

/**
 * POST /api/report-cards/ai-comment
 * A draft class-teacher comment for one student ([NAME] in place of the name).
 * The screen sends what it already shows (subject totals, overall result and
 * position in class, ratings, attendance);
 * nothing is read from or written to the card here.
 */
export const draftReportComment = async (req: Request, res: Response) => {
  try {
    const { term, academic_year, subjects, overall, position, position_of, attributes, attendance, tone, current, provider } = req.body;
    const draft = await draftComment({
      term,
      academicYear: academic_year,
      subjects: subjects ?? [],
      overall: overall ?? null,
      position: position ?? null,
      positionOf: position_of ?? null,
      attributes: attributes ?? [],
      attendance: attendance ?? null,
      tone,
      current,
      provider,
      personal: personalAiFrom(req, "author", "tm.report-comment"),
    });
    return res.json({ success: true, data: draft, ai: draft.ai ?? null });
  } catch (error: any) {
    if (sendHandoff(res, error)) return;
    if ([400, 502, 503].includes(error?.statusCode)) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return sendControllerError(res, error, "drafting the comment");
  }
};
