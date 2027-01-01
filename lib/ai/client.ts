import type { AIRequest } from "./engine";
import { translate, type Locale } from "../i18n";
import { authorizePoints, pointsFailure, type AuthorizePointsOptions } from "../points/client";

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
  if (request.context.trim().length > 60000) {
    throw new Error(
      translate(
        messageLanguage ?? request.language ?? "fr",
        "The profile and offer exceed 60,000 characters. Shorten the supplied text before trying again.",
      ),
    );
  }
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
