import "server-only";
import { pointsDb, pointsEnabled } from "@/lib/points/server";
import {
  CONTEXTUALIZE_MONTHLY_LIMIT,
  CONTEXTUALIZE_MONTHLY_WINDOW_MS,
  NAME_APPLICATION_DAILY_LIMIT,
  NAME_APPLICATION_DAILY_WINDOW_MS,
  SUPPORT_CHAT_BURST_LIMIT,
  SUPPORT_CHAT_BURST_WINDOW_MS,
  SUPPORT_CHAT_DAILY_LIMIT,
  SUPPORT_CHAT_DAILY_WINDOW_MS,
  SlidingWindowLimiter,
  evaluateQuota,
} from "./free-abuse-guards";

const supportBurstLimiter = new SlidingWindowLimiter();
const supportDailyLimiter = new SlidingWindowLimiter();
const nameApplicationDailyLimiter = new SlidingWindowLimiter();
const contextualizeMonthlyLimiter = new SlidingWindowLimiter();

async function countTelemetryTaskSince(userId: string, task: string, windowMs: number): Promise<number | null> {
  try {
    const sinceIso = new Date(Date.now() - windowMs).toISOString();
    const { count, error } = await pointsDb()
      .from("ai_usage_telemetry")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("task", task)
      .eq("status", "ok")
      .gt("created_at", sinceIso);
    if (error || typeof count !== "number") return null;
    return count;
  } catch {
    return null;
  }
}

async function countContextualizeOperationsSince(userId: string, windowMs: number): Promise<number | null> {
  if (!pointsEnabled()) {
    return countTelemetryTaskSince(userId, "contextualize_transcript", windowMs);
  }
  try {
    const sinceIso = new Date(Date.now() - windowMs).toISOString();
    const { count, error } = await pointsDb()
      .from("points_operations")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("action", "contextualize_transcript")
      .eq("state", "succeeded")
      .gt("created_at", sinceIso);
    if (error || typeof count !== "number") {
      return countTelemetryTaskSince(userId, "contextualize_transcript", windowMs);
    }
    return count;
  } catch {
    return countTelemetryTaskSince(userId, "contextualize_transcript", windowMs);
  }
}

export async function checkSupportAssistantQuota(
  userId: string,
): Promise<{ allowed: true } | { allowed: false; reason: "burst" | "daily" }> {
  if (!supportBurstLimiter.check(userId, SUPPORT_CHAT_BURST_LIMIT, SUPPORT_CHAT_BURST_WINDOW_MS)) {
    return { allowed: false, reason: "burst" };
  }
  const inMemoryDaily = supportDailyLimiter.count(userId, SUPPORT_CHAT_DAILY_WINDOW_MS);
  const dbDaily = await countTelemetryTaskSince(userId, "support_assistant", SUPPORT_CHAT_DAILY_WINDOW_MS);
  const verdict = evaluateQuota({
    inMemoryCount: inMemoryDaily,
    dbCount: dbDaily,
    limit: SUPPORT_CHAT_DAILY_LIMIT,
  });
  if (!verdict.allowed) {
    return { allowed: false, reason: "daily" };
  }
  return { allowed: true };
}

export function recordSupportAssistantAttempt(userId: string): void {
  supportBurstLimiter.record(userId, SUPPORT_CHAT_BURST_WINDOW_MS);
  supportDailyLimiter.record(userId, SUPPORT_CHAT_DAILY_WINDOW_MS);
}

export async function checkAndRecordNameApplicationQuota(userId: string): Promise<boolean> {
  const inMemoryCount = nameApplicationDailyLimiter.count(userId, NAME_APPLICATION_DAILY_WINDOW_MS);
  const dbCount = await countTelemetryTaskSince(userId, "name_application", NAME_APPLICATION_DAILY_WINDOW_MS);
  const verdict = evaluateQuota({
    inMemoryCount,
    dbCount,
    limit: NAME_APPLICATION_DAILY_LIMIT,
  });
  if (!verdict.allowed) return false;
  nameApplicationDailyLimiter.record(userId, NAME_APPLICATION_DAILY_WINDOW_MS);
  return true;
}

export async function checkAndRecordContextualizeQuota(userId: string): Promise<boolean> {
  const inMemoryCount = contextualizeMonthlyLimiter.count(userId, CONTEXTUALIZE_MONTHLY_WINDOW_MS);
  const dbCount = await countContextualizeOperationsSince(userId, CONTEXTUALIZE_MONTHLY_WINDOW_MS);
  const verdict = evaluateQuota({
    inMemoryCount,
    dbCount,
    limit: CONTEXTUALIZE_MONTHLY_LIMIT,
  });
  if (!verdict.allowed) return false;
  contextualizeMonthlyLimiter.record(userId, CONTEXTUALIZE_MONTHLY_WINDOW_MS);
  return true;
}
