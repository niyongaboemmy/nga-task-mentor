import type { Request } from "express";
import { buildCardDocuments, type ReportCardDocument } from "../reportCardDocument";
import { notFound } from "../reportCardTemplates/errors";
import { withStudioAssetUrls } from "../reportCardTemplates/studioDocuments";
import { INPUT_MESSAGES } from "../reportCardTemplates/strings";
import { loadCycle, loadCycleContext } from "./context";

/**
 * The real card of one learner in a cycle, for "Fill in on the card" (plan
 * §11.2 #3): the same document (and Studio payload) the workbench preview
 * and the PDF draw, built live with the class as its cohort. Visible to
 * everyone who may open the cycle's data-entry grid (the grid already shows
 * every learner of the class to them).
 */
export async function cycleCardDocument(req: Request, cycleId: number, cardId: number): Promise<ReportCardDocument> {
  const cycle = await loadCycle(cycleId);
  const ctx = await loadCycleContext(req, cycle);
  const card = ctx.cards.find((c) => c.id === cardId);
  if (!card) throw notFound(INPUT_MESSAGES.cardNotFound);
  const docs = await buildCardDocuments(req, [card], { cohort: ctx.cards, directory: ctx.directory });
  const doc = docs.get(card.id!);
  if (!doc) throw notFound(INPUT_MESSAGES.cardNotFound);
  return withStudioAssetUrls(doc);
}
