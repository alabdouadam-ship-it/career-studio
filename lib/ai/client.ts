import type { AIRequest } from "./engine";

// This is the only AI entry point the browser needs. No provider information.
export async function requestAI(request: AIRequest): Promise<{ text: string }> {
  const response = await fetch("/api/ai", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "AI could not complete this request.");
  if (typeof result.data?.text !== "string") throw new Error("AI returned an unusable response.");
  return result.data;
}
