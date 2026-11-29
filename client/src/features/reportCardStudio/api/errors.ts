/**
 * One error shape for every Studio call: { code, message, details? } from the
 * server, or a client code for network failures and timeouts.
 */
import { isAxiosError } from "../../../utils/axiosConfig";
import { STUDIO_STRINGS as T } from "../ui/strings";

export type StudioErrorCode =
  | "NETWORK"
  | "TIMEOUT"
  | "CONFLICT"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_DEFINITION"
  | "BLOCKERS"
  | "NAME_TAKEN"
  | "NO_CLASS_DATA"
  | "STUDIO_DISABLED"
  | "UNKNOWN"
  | (string & {});

/** 409 refusals from the server that are not edit conflicts. */
const NOT_CONFLICTS = new Set<string>(["NAME_TAKEN", "ARCHIVED", "IN_USE_BY_OPEN_CYCLE", "ASSET_IN_USE", "CARD_LOCKED"]);

export class StudioApiError extends Error {
  readonly code: StudioErrorCode;
  readonly status: number;
  readonly details: unknown;

  constructor(code: StudioErrorCode, message: string, status = 0, details?: unknown) {
    super(message);
    this.name = "StudioApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }

  /** Worth retrying automatically (connection, timeout, 5xx, 429). */
  get transient(): boolean {
    return this.code === "NETWORK" || this.code === "TIMEOUT" || this.status >= 500 || this.status === 429;
  }

  /** An edit conflict (someone saved first). Other 409s (NAME_TAKEN, ARCHIVED, IN_USE_...) are plain refusals. */
  get isConflict(): boolean {
    if (this.code === "CONFLICT") return true;
    return (this.status === 409 || this.status === 412) && !NOT_CONFLICTS.has(this.code);
  }
}

export function toStudioError(err: unknown): StudioApiError {
  if (err instanceof StudioApiError) return err;
  if (isAxiosError(err)) {
    if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") return new StudioApiError("TIMEOUT", T.errors.network);
    if (!err.response) return new StudioApiError("NETWORK", T.errors.network);
    const status = err.response.status;
    const body = (err.response.data || {}) as { code?: string; message?: string; details?: unknown; error?: string };
    const fallback =
      status === 403 ? "FORBIDDEN" : status === 404 ? "NOT_FOUND" : status === 409 || status === 412 ? "CONFLICT" : "UNKNOWN";
    const code = body.code || fallback;
    const message =
      body.message ||
      body.error ||
      (status === 403 ? T.errors.forbidden : status === 404 ? T.errors.notFound : T.errors.generic);
    return new StudioApiError(code, message, status, body.details);
  }
  if (err instanceof Error) return new StudioApiError("UNKNOWN", err.message || T.errors.generic);
  return new StudioApiError("UNKNOWN", T.errors.generic);
}

/** Run a request and rethrow failures as StudioApiError. */
export async function call<R>(fn: () => Promise<R>): Promise<R> {
  try {
    return await fn();
  } catch (e) {
    throw toStudioError(e);
  }
}
