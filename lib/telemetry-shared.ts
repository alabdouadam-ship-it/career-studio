import { z } from "zod";

export const PRODUCT_EVENT_NAMES = [
  "landing_viewed",
  "signup_started",
  "signup_completed",
  "session_started",
  "cv_import_succeeded",
  "cv_import_failed",
  "offer_analyzed",
  "documents_generated",
  "document_exported",
  "points_insufficient_seen",
  "checkout_started",
  "checkout_completed",
] as const;

export type ProductEventName = (typeof PRODUCT_EVENT_NAMES)[number];

export const PUBLIC_PRODUCT_EVENTS = [
  "landing_viewed",
  "signup_started",
] as const;

export const CLIENT_PRODUCT_EVENTS = [
  "landing_viewed",
  "signup_started",
  "signup_completed",
  "session_started",
  "cv_import_succeeded",
  "cv_import_failed",
  "document_exported",
] as const;

export const clientProductEventSchema = z
  .object({
    event: z.enum(CLIENT_PRODUCT_EVENTS),
    meta: z
      .record(z.string().max(40), z.union([z.string().max(80), z.number(), z.boolean()]))
      .optional(),
  })
  .strict();

export type AiTelemetryRow = {
  task: string;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  status: "ok" | "error";
  error_code?: string | null;
  created_at?: string;
};

export type ProductEventRow = {
  event_name: string;
  user_id: string | null;
  created_at?: string;
};

export type ModelRateEntry = {
  inputUsdPerMillion?: number;
  outputUsdPerMillion?: number;
};

export type TaskTelemetrySummary = {
  task: string;
  calls: number;
  okCount: number;
  errorCount: number;
  errorRatePct: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  p95LatencyMs: number;
  totalEstimatedUsd: number;
  avgCostUsd: number;
};

export type FunnelStepSummary = {
  eventName: ProductEventName;
  totalEvents: number;
  uniqueUsers: number;
};

export type TelemetrySummary = {
  northStarExporters: number;
  totalAiCalls: number;
  overallAiErrorRatePct: number;
  totalEstimatedAiUsd: number;
  funnel: FunnelStepSummary[];
  tasks: TaskTelemetrySummary[];
};

function p95(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return sorted[idx];
}

function lookupRate(
  rates: Record<string, ModelRateEntry> | undefined,
  provider: string,
  model: string,
): ModelRateEntry | undefined {
  if (!rates) return undefined;
  return (
    rates[`${provider}:${model}`] ??
    rates[model] ??
    rates[`${provider}:${model.replace(/^models\//, "")}`] ??
    rates[model.replace(/^models\//, "")]
  );
}

export function estimateRowUsd(
  row: Pick<AiTelemetryRow, "provider" | "model" | "input_tokens" | "output_tokens">,
  rates?: Record<string, ModelRateEntry>,
): number {
  const rate = lookupRate(rates, row.provider, row.model);
  if (!rate) return 0;
  const inCost = ((row.input_tokens || 0) / 1_000_000) * (rate.inputUsdPerMillion ?? 0);
  const outCost = ((row.output_tokens || 0) / 1_000_000) * (rate.outputUsdPerMillion ?? 0);
  return inCost + outCost;
}

export function summarizeTelemetry(
  aiRows: AiTelemetryRow[],
  eventRows: ProductEventRow[],
  modelRates?: Record<string, ModelRateEntry>,
): TelemetrySummary {
  const byEvent = new Map<ProductEventName, { total: number; users: Set<string> }>();
  for (const name of PRODUCT_EVENT_NAMES) {
    byEvent.set(name, { total: 0, users: new Set() });
  }
  for (const row of eventRows) {
    const bucket = byEvent.get(row.event_name as ProductEventName);
    if (!bucket) continue;
    bucket.total += 1;
    if (row.user_id) bucket.users.add(row.user_id);
  }

  const funnel: FunnelStepSummary[] = PRODUCT_EVENT_NAMES.map((eventName) => {
    const b = byEvent.get(eventName)!;
    return {
      eventName,
      totalEvents: b.total,
      uniqueUsers: b.users.size,
    };
  });

  const byTask = new Map<
    string,
    {
      calls: number;
      okCount: number;
      errorCount: number;
      inSum: number;
      outSum: number;
      latencies: number[];
      usdSum: number;
    }
  >();

  let totalErrors = 0;
  let totalUsd = 0;

  for (const row of aiRows) {
    let bucket = byTask.get(row.task);
    if (!bucket) {
      bucket = { calls: 0, okCount: 0, errorCount: 0, inSum: 0, outSum: 0, latencies: [], usdSum: 0 };
      byTask.set(row.task, bucket);
    }
    bucket.calls += 1;
    if (row.status === "ok") {
      bucket.okCount += 1;
    } else {
      bucket.errorCount += 1;
      totalErrors += 1;
    }
    bucket.inSum += Math.max(0, row.input_tokens || 0);
    bucket.outSum += Math.max(0, row.output_tokens || 0);
    bucket.latencies.push(Math.max(0, row.latency_ms || 0));
    const cost = estimateRowUsd(row, modelRates);
    bucket.usdSum += cost;
    totalUsd += cost;
  }

  const tasks: TaskTelemetrySummary[] = Array.from(byTask.entries())
    .map(([task, b]) => ({
      task,
      calls: b.calls,
      okCount: b.okCount,
      errorCount: b.errorCount,
      errorRatePct: b.calls ? Math.round((b.errorCount / b.calls) * 1000) / 10 : 0,
      avgInputTokens: b.okCount ? Math.round(b.inSum / b.okCount) : 0,
      avgOutputTokens: b.okCount ? Math.round(b.outSum / b.okCount) : 0,
      p95LatencyMs: p95(b.latencies),
      totalEstimatedUsd: Math.round(b.usdSum * 10000) / 10000,
      avgCostUsd: b.calls ? Math.round((b.usdSum / b.calls) * 100000) / 100000 : 0,
    }))
    .sort((a, b) => b.calls - a.calls);

  const northStarExporters = byEvent.get("document_exported")?.users.size ?? 0;
  const totalAiCalls = aiRows.length;
  const overallAiErrorRatePct = totalAiCalls ? Math.round((totalErrors / totalAiCalls) * 1000) / 10 : 0;

  return {
    northStarExporters,
    totalAiCalls,
    overallAiErrorRatePct,
    totalEstimatedAiUsd: Math.round(totalUsd * 10000) / 10000,
    funnel,
    tasks,
  };
}
