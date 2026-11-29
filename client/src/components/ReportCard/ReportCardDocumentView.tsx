import { NormalTemplate } from "./templates/NormalTemplate";
import { TvetTemplate } from "./templates/TvetTemplate";
import type { TemplateProps } from "./templates/types";
import StudioDocumentView from "./StudioDocumentView";
import { studioPayloadOf } from "./studioPayload";

/**
 * The report card as issued, in the template of the builder it was made with
 * (the document records it, so a frozen card keeps its format if the school
 * later switches): TVET (RTB / CAMIS) or Normal. A snapshot from before
 * builders existed has no builder and is Normal. A document built from a
 * published Report Card Studio template carries `studio` and is drawn by the
 * Studio block renderer.
 */
export function ReportCardDocumentView(props: TemplateProps) {
  // Report Card Studio: a card from a published template (not in the old template editor's preview).
  const studio = props.editor ? null : studioPayloadOf(props.doc);
  if (studio) return <StudioDocumentView doc={props.doc} payload={studio} verificationUrl={props.verificationUrl} />;
  if (props.doc.builder === "tvet" && props.doc.tvet) return <TvetTemplate {...props} />;
  return <NormalTemplate {...props} />;
}

export default ReportCardDocumentView;
