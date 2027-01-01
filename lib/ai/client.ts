import type { AIRequest } from "./engine.ts";
import { translate, type Locale } from "../i18n.ts";
import { authorizePoints, pointsFailure, type AuthorizePointsOptions } from "../points/client.ts";
import { contextTooLargeMessage, maxContextCharsForTask } from "./free-abuse-guards.ts";

export const MAX_AI_CONTEXT_CHARS = 60000;

export function validateAIContextLength(
  request: Pick<AIRequest, "context" | "language"> & { task?: AIRequest["task"] },
  messageLanguage?: Locale,
): void {
  const limit = maxContextCharsForTask(request.task);
  if (request.context.trim().length > limit) {
    throw new Error(contextTooLargeMessage(request.task, messageLanguage ?? request.language ?? "fr"));
  }
}

export function validateAIRequestsBatch(
  requests: Array<Pick<AIRequest, "context" | "language"> & { task?: AIRequest["task"] }>,
  messageLanguage?: Locale,
): void {
  for (const request of requests) {
    validateAIContextLength(request, messageLanguage);
  }
}

// This is the only AI entry point the browser needs. No provider information.
// Errors carry the translated message and, when known, a short status such as
// "HTTP 429 RESOURCE_EXHAUSTED (daily quota)". Messages use `messageLanguage`
// (the interface language) when the result is written in another language.
export async function requestAI(
  request: AIRequest,
  signal?: AbortSignal,
  messageLanguage?: Locale,
  regenerationOf?: string,
  billingOptions?: AuthorizePointsOptions,
): Promise<{ text: string; operationId?: string }> {
  validateAIContextLength(request, messageLanguage);
  const locale = messageLanguage ?? request.language ?? "fr";
  const action = request.task === "structure_experience" && regenerationOf ? "regenerate_experience" : request.task;
  const billing =
    action === "name_application"
      ? { headers: {}, complete: () => {} }
      : billingOptions?.preAuthorized ??
        (await authorizePoints(action, JSON.stringify(request), locale, signal, billingOptions));
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...billing.headers,
      ...(regenerationOf ? { "X-Points-Regenerate": regenerationOf } : {}),
    },
    body: JSON.stringify(request),
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (result?.error?.code?.startsWith("points_")) {
      if (["points_price_changed", "points_result_deleted"].includes(result.error.code)) billing.complete();
      throw pointsFailure(result.error.code, locale);
    }
    const message = translate(locale, result?.error?.message || "AI could not complete this request.");
    throw new Error(result?.error?.detail ? `${message} (${result.error.detail})` : message);
  }
  if (typeof result?.data?.text !== "string") throw new Error("AI returned an unusable response.");
  billing.complete();
  return { ...result.data, operationId: result.operationId };
}
