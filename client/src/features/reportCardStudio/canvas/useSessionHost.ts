import { useEffect } from "react";
import { useStudio } from "../store/hooks";
import { useOverlayRoot } from "./overlayRoot";
import { studioSession } from "./session";

/**
 * Every guided step body calls this: it starts a fresh client session per
 * template, records the learners looked at (publish checklist) and keeps
 * the overlay root (reference photo) alive.
 */
export function useSessionHost() {
  const templateId = useStudio((s) => s.templateId);
  const studentId = useStudio((s) => s.view.studentId);
  const device = useStudio((s) => s.view.device);
  useOverlayRoot();
  useEffect(() => {
    studioSession.forTemplate(templateId);
  }, [templateId]);
  useEffect(() => {
    if (device === "print" || device === "phone") studioSession.markSeen(studentId);
  }, [studentId, device, templateId]);
}
