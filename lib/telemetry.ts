import "server-only";
import { pointsDb } from "./points/server";
import type { ProductEventName } from "./telemetry-shared";

export async function recordAiTelemetry(entry: {
  userId?: string | null;
  task: string;
  provider: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
  status: "ok" | "error";
  errorCode?: string | null;
}): Promise<void> {
  try {
    const db = pointsDb();
    await db.from("ai_usage_telemetry").insert({
      user_id: entry.userId || null,
      task: entry.task,
      provider: entry.provider,
      model: entry.model,
      input_tokens: Math.max(0, Math.round(entry.inputTokens ?? 0)),
      output_tokens: Math.max(0, Math.round(entry.outputTokens ?? 0)),
      latency_ms: Math.max(0, Math.round(entry.latencyMs)),
      status: entry.status,
      error_code: entry.errorCode ?? null,
    });
  } catch {
    // Non-blocking telemetry: never fail a user AI request if telemetry table is not migrated yet.
  }
}

export async function recordProductEvent(
  userId: string | null | undefined,
  eventName: ProductEventName,
  meta?: Record<string, string | number | boolean>,
): Promise<void> {
  try {
    const db = pointsDb();
    await db.from("product_events").insert({
      user_id: userId || null,
      event_name: eventName,
      meta: meta ?? {},
    });
  } catch {
    // Non-blocking telemetry: never fail user flows if telemetry table is not migrated yet.
  }
}
