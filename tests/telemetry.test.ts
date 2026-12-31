import { test } from "node:test";
import assert from "node:assert/strict";
import { extractTokenUsage } from "../lib/ai/engine.ts";
import { clientProductEventSchema, summarizeTelemetry } from "../lib/telemetry-shared.ts";

test("extractTokenUsage extracts real token counts from Gemini, OpenAI, Anthropic, and Mistral payloads", () => {
  assert.deepEqual(
    extractTokenUsage({ usageMetadata: { promptTokenCount: 1450, candidatesTokenCount: 620 } }),
    { inputTokens: 1450, outputTokens: 620 },
  );
  assert.deepEqual(
    extractTokenUsage({ usage: { input_tokens: 900, output_tokens: 310 } }),
    { inputTokens: 900, outputTokens: 310 },
  );
  assert.deepEqual(
    extractTokenUsage({ usage: { prompt_tokens: 1200, completion_tokens: 450 } }),
    { inputTokens: 1200, outputTokens: 450 },
  );
  assert.equal(extractTokenUsage({}), undefined);
});

test("summarizeTelemetry computes funnel unique users, North Star exporters, p95 latency and real USD cost", () => {
  const rates = {
    "gemini:gemini-2.5-flash": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5 },
  };
  const summary = summarizeTelemetry(
    [
      { task: "analyze_job", provider: "gemini", model: "gemini-2.5-flash", input_tokens: 2000, output_tokens: 800, latency_ms: 4200, status: "ok" },
      { task: "analyze_job", provider: "gemini", model: "gemini-2.5-flash", input_tokens: 4000, output_tokens: 1200, latency_ms: 9500, status: "ok" },
      { task: "analyze_job", provider: "gemini", model: "gemini-2.5-flash", input_tokens: 0, output_tokens: 0, latency_ms: 15000, status: "error", error_code: "timeout" },
    ],
    [
      { event_name: "offer_analyzed", user_id: "u1" },
      { event_name: "offer_analyzed", user_id: "u1" },
      { event_name: "offer_analyzed", user_id: "u2" },
      { event_name: "document_exported", user_id: "u1" },
    ],
    rates,
  );

  assert.equal(summary.northStarExporters, 1);
  assert.equal(summary.totalAiCalls, 3);
  assert.equal(summary.overallAiErrorRatePct, 33.3);
  const analyze = summary.tasks.find((t) => t.task === "analyze_job");
  assert.ok(analyze);
  assert.equal(analyze.avgInputTokens, 3000);
  assert.equal(analyze.avgOutputTokens, 1000);
  assert.equal(analyze.p95LatencyMs, 15000);
  assert.ok(summary.totalEstimatedAiUsd > 0);

  const analyzedFunnel = summary.funnel.find((f) => f.eventName === "offer_analyzed");
  assert.deepEqual(analyzedFunnel, { eventName: "offer_analyzed", totalEvents: 3, uniqueUsers: 2 });
});

test("clientProductEventSchema allows client funnel events and rejects server-only or unknown events", () => {
  assert.equal(clientProductEventSchema.safeParse({ event: "landing_viewed" }).success, true);
  assert.equal(clientProductEventSchema.safeParse({ event: "signup_started" }).success, true);
  assert.equal(clientProductEventSchema.safeParse({ event: "session_started" }).success, true);
  assert.equal(clientProductEventSchema.safeParse({ event: "document_exported", meta: { format: "pdf" } }).success, true);
  assert.equal(clientProductEventSchema.safeParse({ event: "cv_import_succeeded", meta: { method: "ai" } }).success, true);
  assert.equal(clientProductEventSchema.safeParse({ event: "checkout_completed" }).success, false);
  assert.equal(clientProductEventSchema.safeParse({ event: "unknown_event" }).success, false);
});

test("summarizeTelemetry tracks anonymous landing_viewed events alongside authenticated funnel steps", () => {
  const summary = summarizeTelemetry(
    [],
    [
      { event_name: "landing_viewed", user_id: null },
      { event_name: "landing_viewed", user_id: null },
      { event_name: "signup_started", user_id: null },
      { event_name: "session_started", user_id: "u1" },
    ],
  );
  assert.deepEqual(
    summary.funnel.find((f) => f.eventName === "landing_viewed"),
    { eventName: "landing_viewed", totalEvents: 2, uniqueUsers: 0 },
  );
  assert.deepEqual(
    summary.funnel.find((f) => f.eventName === "session_started"),
    { eventName: "session_started", totalEvents: 1, uniqueUsers: 1 },
  );
});
