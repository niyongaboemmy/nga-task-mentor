import { REFERENCE_STRINGS as R } from "./strings";

/** Message of a failed suggest call, by error code. */
export function suggestErrorMessage(code: string): string | null {
  if (code === "AI_UNAVAILABLE") return R.aiUnavailable;
  if (code === "AI_NEEDS_IMAGE") return R.aiNeedsImage;
  return null;
}
