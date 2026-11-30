/**
 * Loads the template's stored reference example into the session when a
 * template opens (once per template per page load). A primed local copy of
 * the same asset (New card dialog) stays, so the image doesn't flash.
 */
import { useEffect } from "react";
import { startApi } from "../manager/api";
import { studioSession } from "../canvas/session";

const loaded = new Set<number>();

export function forgetTemplateReference(templateId: number) {
  loaded.delete(templateId);
}

export function useTemplateReference(templateId: number | null) {
  useEffect(() => {
    if (templateId == null || loaded.has(templateId)) return;
    loaded.add(templateId);
    // Not cancelled on unmount: step bodies come and go, and the session checks the template id itself.
    Promise.resolve()
      .then(() => startApi.reference(templateId))
      .then((ref) => studioSession.setStoredReference(templateId, ref ?? null))
      .catch(() => {
        // Older server or no access: the Start step still lets people add one.
        loaded.delete(templateId);
      });
  }, [templateId]);
}
