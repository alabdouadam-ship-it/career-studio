// Reads a provider's error answer (Gemini, OpenAI, Anthropic, OpenRouter...) into
// a short summary that is safe to show, and a redacted one for the server log.
// Never includes the request, the audio, or keys.

import { redactForLog } from "../safe-log.ts";

export type ProviderFailure = {
  /** e.g. "HTTP 429 RESOURCE_EXHAUSTED", shown to the user. */
  detail: string;
  /** Provider's own message, for the server log only. */
  message: string;
  /** Gemini: the daily quota of this model is used up (waiting a minute will not help). */
  perDay: boolean;
};

export async function readProviderFailure(response: Response): Promise<ProviderFailure> {
  let reason = "";
  let message = "";
  let perDay = false;
  try {
    const body = await response.json() as {
      error?: { status?: unknown; code?: unknown; type?: unknown; message?: unknown; details?: Array<{ violations?: Array<{ quotaId?: unknown }> }> };
    };
    const word = [body.error?.status, body.error?.code, body.error?.type].find((value) => typeof value === "string");
    reason = typeof word === "string" ? word.replace(/[^\w.-]/g, "").slice(0, 40) : "";
    message = typeof body.error?.message === "string" ? redactForLog(body.error.message, 220) : "";
    perDay = (body.error?.details ?? []).some((detail) => (detail.violations ?? []).some((violation) => typeof violation.quotaId === "string" && /PerDay/i.test(violation.quotaId)));
  } catch { /* not JSON */ }
  return { detail: `HTTP ${response.status}${reason ? " " + reason : ""}${perDay ? " (daily quota)" : ""}`, message, perDay };
}

/** Exponential backoff with jitter, as Google recommends for 429 and 5xx. */
export const backoff = (ms: number) => Math.round(ms * (0.75 + Math.random() * 0.5));

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Model list from an env value such as "a, b". */
export const modelList = (value: string | undefined, max = 3) =>
  (value ?? "").split(",").map((model) => model.trim()).filter(Boolean).slice(0, max);
