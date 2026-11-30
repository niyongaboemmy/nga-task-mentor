import { useEffect } from "react";
import { useStudio } from "../store/hooks";
import { useOverlayRoot } from "./overlayRoot";
import { studioSession } from "./session";
import { useTemplateReference } from "../reference/useTemplateReference";

/**
 * Every guided step body calls this: it starts a fresh client session per
 * template, records the learners looked at (publish checklist) and keeps
 * the overlay root (reference example) alive, and loads the template's
 * stored example once.
 */
export function useSessionHost() {
  const templateId = useStudio((s) => s.templateId);
  const studentId = useStudio((s) => s.view.studentId);
  const device = useStudio((s) => s.view.device);
  useOverlayRoot();
  useEffect(() => {
    studioSession.forTemplate(templateId);
  }, [templateId]);
  useTemplateReference(templateId);
  useEffect(() => {
    if (device === "print" || device === "phone") studioSession.markSeen(studentId);
  }, [studentId, device, templateId]);
}
