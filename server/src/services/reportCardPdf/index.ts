/**
 * Report Card Studio PDF renderer (plan Phase 4): pdfkit twins of the card
 * blocks, driven by a template definition and the engine ResultSet.
 */
export type { AssetBytes, GetAssetBytes, LearnerExtras, RenderMode, SchoolDetails, StudioCardInput, StudioDocPayload, StudioPdfOptions, VerificationInfo } from "./types";
export { ImageLoader, registerAssetBytesProvider } from "./assets";
export { BLOCK_RENDERERS } from "./blocks";
export {
  StudioPdfError,
  drawPreparedCard,
  pageSizeOf,
  prepareStudioCard,
  renderStudioCardPdf,
  streamStudioClassPack,
  studioPageOptions,
  type ClassPackOptions,
  type DrawCardOptions,
  type PreparedCard,
} from "./render";
export { documentStudioInput, prepareStudioDocument, renderStudioDocumentPdf, sliceResultForStudent, studioPayloadOf, type StudioDocPdfOptions } from "./document";
export { PDF_STRINGS } from "./strings";
