import type { SaveResult } from "../save-queue.ts";

type Failure = Extract<SaveResult, { ok: false }>;
type ServiceError = { code?: string; status?: number };

export const SESSION_SAVE_ERROR: Failure = { ok: false, error: "Please sign in again.", retryable: false };

export function authSaveFailure(error: ServiceError): Failure {
  if (error.status === 400 || error.code === "AuthSessionMissingError") return SESSION_SAVE_ERROR;
  return saveFailure(error);
}

/** Only temporary failures should hold later saves behind the failed request. */
export function saveFailure(error: ServiceError, fallback = "Your changes could not be saved. Please try again."): Failure {
  const code = error.code ?? "";
  if (error.status === 401 || ["PGRST301", "PGRST302", "PGRST303", "bad_jwt", "session_not_found", "refresh_token_not_found", "refresh_token_already_used"].includes(code)) return SESSION_SAVE_ERROR;
  if (error.status === 403 || code === "42501") return { ok: false, error: "Saving was refused. Check your account permissions before trying again.", retryable: false };
  if (["42P01", "42703", "42883", "PGRST200", "PGRST202", "PGRST204", "PGRST205"].includes(code)) return { ok: false, error: "Saving requires a database update. Contact the site administrator.", retryable: false };
  if (code.startsWith("22") || code.startsWith("23") || error.status === 400 || error.status === 413 || error.status === 422) return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  // Connection failures, timeouts, transaction conflicts and unknown failures
  // remain retryable: lack of evidence must not discard a potentially valid save.
  return { ok: false, error: fallback, retryable: true };
}
