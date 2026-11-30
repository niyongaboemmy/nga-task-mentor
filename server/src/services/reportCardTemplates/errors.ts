import type { NextFunction, Request, Response } from "express";
import { UniqueConstraintError } from "sequelize";
import type { ZodError } from "zod";

/**
 * Studio API errors: every refusal is `{ code, message, details? }` with an
 * HTTP status. Routes throw StudioError; sendStudioError turns anything
 * thrown into that shape (unknown errors become 500 INTERNAL with an id that
 * is also logged, never a stack trace).
 */

export type StudioErrorCode =
  | "FEATURE_DISABLED"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VALIDATION"
  | "INVALID_DEFINITION"
  | "INVALID_THEME"
  | "NAME_TAKEN"
  | "CONFLICT"
  | "PRECONDITION_REQUIRED"
  | "BLOCKERS"
  | "NO_BINDING"
  | "SCOPE_UNKNOWN"
  | "SCOPE_TAKEN"
  | "ARCHIVED"
  | "IN_USE_BY_OPEN_CYCLE"
  | "NO_CLASS_DATA"
  | "UNSUPPORTED_TYPE"
  | "TOO_LARGE"
  | "UNSAFE_SVG"
  | "ASSET_IN_USE"
  | "UPLOAD_FAILED"
  | "MISSING_REQUIRED_DATA"
  | "INVALID_VALUES"
  | "CARD_LOCKED"
  | "NOT_REQUIRED"
  | "AI_DISABLED"
  | "AI_UNAVAILABLE"
  | "AI_NEEDS_IMAGE"
  | "CANCELLED"
  | "NOT_PUBLISHED"
  | "RATE_LIMITED"
  | "INTERNAL";

export class StudioError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: StudioErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "StudioError";
  }
}

export const notFound = (what = "Template") => new StudioError(404, "NOT_FOUND", `${what} not found.`);

/** zod issues as { path, message } details (paths joined with dots). */
export function zodDetails(err: ZodError): Array<{ path: string; message: string }> {
  return err.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
}

export function validationError(err: ZodError, message = "Some values are not valid."): StudioError {
  return new StudioError(400, "VALIDATION", message, zodDetails(err));
}

export function sendStudioError(res: Response, error: unknown, context: string): Response {
  if (error instanceof StudioError) {
    return res.status(error.status).json({
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    });
  }
  if (error instanceof UniqueConstraintError) {
    return res.status(409).json({ code: "CONFLICT", message: "Someone else saved the same item at the same time. Reload and try again." });
  }
  const errorId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  console.error(`[report-card-studio] ${context} failed (${errorId}):`, error);
  return res.status(500).json({
    code: "INTERNAL",
    message: `Something went wrong while ${context}. Try again; if it keeps happening, quote ${errorId}.`,
    details: { error_id: errorId },
  });
}

/**
 * The shared permission middleware (authorizePermission) answers 403
 * `{ success: false, message }` without a code. Studio routes promise
 * `{ code: "FORBIDDEN", message }` on every refusal (api.md), so this adds
 * the code to any 403 JSON body that has none. Mount it before the checks.
 */
export function studioForbiddenCode(_req: Request, res: Response, next: NextFunction) {
  const json = res.json.bind(res);
  res.json = ((body: any) => {
    if (res.statusCode === 403 && body && typeof body === "object" && !Array.isArray(body) && body.code == null) {
      return json({ code: "FORBIDDEN", ...body });
    }
    return json(body);
  }) as Response["json"];
  next();
}
