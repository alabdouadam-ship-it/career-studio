import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractTokenUsage,
  MISTRAL_DEFAULT_BASE_URL,
  resolveConfig,
  resolveFallbackConfig,
  runAI,
  shouldFallbackToAlternateProvider,
} from "../lib/ai/engine.ts";
import { mergeModelEnv } from "../lib/ai/key-failover-shared.ts";
import { runSupportAssistantAI } from "../lib/ai/support-chat.ts";

test("Mistral provider routes fast/mechanical tasks to mistral-5-nano and core tasks to mistral-5-flash on EU endpoint by default", () => {
  const env = {
    AI_PROVIDER: "mistral",
    AI_MODEL: "mistral-5-flash",
    AI_FAST_MODEL: "mistral-5-nano",
    AI_FALLBACK_MODEL: "mistral-5-flash",
    MISTRAL_API_KEY: "test-mistral-key",
  };

  for (const fastTask of [
    "extract_profile",
    "structure_experience",
    "name_application",
    "contextualize_transcript",
  ] as const) {
    const cfg = resolveConfig(env, fastTask);
    assert.equal(cfg.provider, "mistral");
    assert.equal(cfg.model, "mistral-5-nano");
    assert.equal(cfg.baseUrl, MISTRAL_DEFAULT_BASE_URL);
    assert.deepEqual(cfg.fallbackModels, ["mistral-5-flash"]);
  }

  for (const coreTask of [
    "analyze_job",
    "rewrite_cv",
    "generate_letter",
    "prepare_interview",
    "review_experience",
  ] as const) {
    const cfg = resolveConfig(env, coreTask);
    assert.equal(cfg.provider, "mistral");
    assert.equal(cfg.model, "mistral-5-flash");
    assert.equal(cfg.baseUrl, MISTRAL_DEFAULT_BASE_URL);
    assert.deepEqual(cfg.fallbackModels, []);
  }
});

test("Mistral 5 sends reasoning_effort=low, json_object, no temperature, >=2048 max_tokens, and parses array content stripping thinking blocks", async () => {
  let seenUrl = "";
  let seenAuth = "";
  let seenBody: Record<string, unknown> = {};
  let seenUsage: { inputTokens: number; outputTokens: number } | undefined;

  const transport: typeof fetch = async (url, init) => {
    seenUrl = String(url);
    seenAuth = (init?.headers as Record<string, string>).Authorization;
    seenBody = JSON.parse(String(init?.body));
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: [
              { type: "thinking", thinking: [{ type: "text", text: "internal chain of thought" }] },
              { type: "text", text: '{"name":"Lead QA – Atelier Nacre"}' },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 420, completion_tokens: 95 },
    });
  };

  const cfg = resolveConfig(
    {
      AI_PROVIDER: "mistral",
      AI_MODEL: "mistral-5-flash",
      AI_FAST_MODEL: "mistral-5-nano",
      MISTRAL_API_KEY: "secret-mistral",
    },
    "name_application",
  );

  const res = await runAI({ task: "name_application", context: '{"jobTitle":"Lead QA"}' }, cfg, transport, undefined, {
    onUsage: (info) => {
      seenUsage = info.usage;
    },
  });

  assert.equal(seenUrl, "https://api.eu.mistral.ai/v1/chat/completions");
  assert.equal(seenAuth, "Bearer secret-mistral");
  assert.equal(seenBody.model, "mistral-5-nano");
  assert.equal(seenBody.reasoning_effort, "low");
  assert.deepEqual(seenBody.response_format, { type: "json_object" });
  assert.equal("temperature" in seenBody, false);
  assert.equal(seenBody.max_tokens, 2048);
  assert.deepEqual(JSON.parse(res.text), { name: "Lead QA – Atelier Nacre" });
  assert.deepEqual(seenUsage, { inputTokens: 420, outputTokens: 95 });
});

test("resolveFallbackConfig resolves Gemini cross-provider fallback and shouldFallbackToAlternateProvider filters policy errors", () => {
  const env = {
    AI_PROVIDER: "mistral",
    AI_MODEL: "mistral-5-flash",
    AI_FAST_MODEL: "mistral-5-nano",
    MISTRAL_API_KEY: "m-key",
    AI_FALLBACK_PROVIDER: "gemini",
    AI_FALLBACK_PROVIDER_MODEL: "gemini-3.8-flash",
    AI_FALLBACK_PROVIDER_FAST_MODEL: "gemini-3.1-flash-lite",
    AI_FALLBACK_PROVIDER_FALLBACK_MODEL: "gemini-3.1-flash-lite",
    GEMINI_API_KEY: "g-key",
  };

  for (const coreTask of ["analyze_job", "rewrite_cv", "generate_letter", "prepare_interview", "review_experience"] as const) {
    const coreFallback = resolveFallbackConfig(env, coreTask);
    assert.ok(coreFallback);
    assert.equal(coreFallback.provider, "gemini");
    assert.equal(coreFallback.model, "gemini-3.8-flash");
    assert.deepEqual(coreFallback.fallbackModels, ["gemini-3.1-flash-lite"]);
  }

  for (const nanoTask of ["extract_profile", "structure_experience", "name_application", "contextualize_transcript"] as const) {
    const fastFallback = resolveFallbackConfig(env, nanoTask);
    assert.ok(fastFallback);
    assert.equal(fastFallback.provider, "gemini");
    assert.equal(fastFallback.model, "gemini-3.1-flash-lite");
    assert.deepEqual(fastFallback.fallbackModels, ["gemini-3.8-flash"]);
  }

  assert.equal(resolveFallbackConfig({ ...env, AI_FALLBACK_PROVIDER: "" }, "rewrite_cv"), null);
  assert.equal(resolveFallbackConfig({ ...env, GEMINI_API_KEY: "" }, "rewrite_cv"), null);

  for (const code of ["busy", "provider_unavailable", "provider_unreachable", "provider_access", "timeout", "invalid_response"]) {
    assert.equal(shouldFallbackToAlternateProvider(code), true);
  }
  for (const code of ["user_budget", "budget_unavailable", "maintenance", "access_suspended", "forbidden"]) {
    assert.equal(shouldFallbackToAlternateProvider(code), false);
  }
});

test("mergeModelEnv ignores stale Gemini text overrides when AI_PROVIDER is mistral while preserving audio overrides", () => {
  const merged = mergeModelEnv(
    {
      AI_PROVIDER: "mistral",
      AI_MODEL: "mistral-5-flash",
      AI_FAST_MODEL: "mistral-5-nano",
      AI_FALLBACK_MODEL: "mistral-5-flash",
      TRANSCRIPTION_MODEL: "gemini-3.1-flash-lite",
    },
    {
      aiModel: "gemini-3.8-flash",
      aiFastModel: "gemini-3.1-flash-lite",
      aiFallbackModel: "gemini-3.1-flash-lite",
      transcriptionModel: "gemini-3.1-flash-lite",
      transcriptionFallbackModel: "gemini-3.8-flash",
    },
  );
  assert.equal(merged.AI_MODEL, "mistral-5-flash");
  assert.equal(merged.AI_FAST_MODEL, "mistral-5-nano");
  assert.equal(merged.AI_FALLBACK_MODEL, "mistral-5-flash");
  assert.equal(merged.TRANSCRIPTION_MODEL, "gemini-3.1-flash-lite");
  assert.equal(merged.TRANSCRIPTION_FALLBACK_MODEL, "gemini-3.8-flash");
});

test("extractTokenUsage includes Gemini thoughtsTokenCount in outputTokens", () => {
  assert.deepEqual(
    extractTokenUsage({
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 400, thoughtsTokenCount: 1200 },
    }),
    { inputTokens: 1000, outputTokens: 1600 },
  );
});

test("runSupportAssistantAI uses Mistral Nano EU first and falls back automatically to Gemini Flash-Lite", async () => {
  const calls: string[] = [];

  // Case 1: Mistral succeeds with array thinking+text content
  const okMistral = await runSupportAssistantAI({
    primaryProvider: "mistral",
    mistralApiKey: "m-key",
    mistralBaseUrl: "https://api.eu.mistral.ai/v1",
    mistralModel: "mistral-5-nano",
    geminiApiKey: "g-key",
    geminiModel: "gemini-3.1-flash-lite",
    systemPrompt: "You are Career Studio support.",
    history: [],
    message: "Comment exporter mon CV en PDF ?",
    transport: async (url) => {
      calls.push(String(url));
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: [
                { type: "thinking", thinking: [{ type: "text", text: "hidden" }] },
                { type: "text", text: "Cliquez sur Exporter en PDF depuis l’étape Vérifier et exporter." },
              ],
            },
          },
        ],
      });
    },
  });
  assert.equal(okMistral.ok, true);
  if (okMistral.ok) {
    assert.equal(okMistral.provider, "mistral");
    assert.equal(okMistral.model, "mistral-5-nano");
    assert.match(okMistral.text, /Exporter en PDF/);
  }
  assert.deepEqual(calls, ["https://api.eu.mistral.ai/v1/chat/completions"]);

  // Case 2: Mistral returns 503 -> falls back cleanly to Gemini primary, then secondary on 429
  const fallbackCalls: Array<{ url: string; key: string }> = [];
  const fallbackRes = await runSupportAssistantAI({
    primaryProvider: "mistral",
    mistralApiKey: "m-key",
    geminiApiKey: "g-primary",
    geminiFallbackApiKey: "g-secondary",
    geminiModel: "gemini-3.1-flash-lite",
    systemPrompt: "You are Career Studio support.",
    history: [],
    message: "How do points work?",
    transport: async (url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      fallbackCalls.push({ url: String(url), key: headers["x-goog-api-key"] || headers.Authorization || "" });
      if (String(url).includes("mistral.ai")) {
        return new Response("overloaded", { status: 503 });
      }
      if (headers["x-goog-api-key"] === "g-primary") {
        return new Response("quota", { status: 429 });
      }
      return Response.json({
        candidates: [{ content: { parts: [{ thought: true, text: "think" }, { text: "Points cover AI actions." }] } }],
      });
    },
  });
  assert.equal(fallbackRes.ok, true);
  if (fallbackRes.ok) {
    assert.equal(fallbackRes.provider, "gemini");
    assert.equal(fallbackRes.model, "gemini-3.1-flash-lite");
    assert.equal(fallbackRes.text, "Points cover AI actions.");
  }
  assert.equal(fallbackCalls.length, 3);
  assert.match(fallbackCalls[0].url, /api\.eu\.mistral\.ai/);
  assert.equal(fallbackCalls[1].key, "g-primary");
  assert.equal(fallbackCalls[2].key, "g-secondary");
});
