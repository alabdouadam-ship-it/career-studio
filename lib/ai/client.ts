import type { AIRequest } from "./engine";
import { translate, type Locale } from "../i18n";

// This is the only AI entry point the browser needs. No provider information.
// Errors carry the translated message and, when known, a short status such as
// "HTTP 429 RESOURCE_EXHAUSTED (daily quota)". Messages use `messageLanguage`
// (the interface language) when the result is written in another language.
export async function requestAI(request: AIRequest, signal?: AbortSignal, messageLanguage?: Locale): Promise<{ text: string }> {
  const response = await fetch("/api/ai", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const locale: Locale = (messageLanguage ?? request.language) === "en" ? "en" : "fr";
    const message = translate(locale, result?.error?.message || "AI could not complete this request.");
    throw new Error(result?.error?.detail ? `${message} (${result.error.detail})` : message);
  }
  if (typeof result?.data?.text !== "string") throw new Error("AI returned an unusable response.");
  return result.data;
}
