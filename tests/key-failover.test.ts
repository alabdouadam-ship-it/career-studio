import { test } from "node:test";
import assert from "node:assert/strict";
import { AIError, resolveConfig, runAI, type AIConfig } from "../lib/ai/engine.ts";
import { resolveTranscriptionConfig, transcribeAudio, TranscriptionError, type TranscriptionConfig } from "../lib/voice/transcription.ts";
import {
  ALERT_SUBJECT_PREFIX,
  EMPTY_MODEL_OVERRIDES,
  formatFailoverAlert,
  isValidModelSpec,
  mergeModelEnv,
  otherKeySlot,
  resolveGeminiKeyPair,
  shouldFailoverAIError,
  shouldFailoverAudioError,
} from "../lib/ai/key-failover-shared.ts";

test("resolveGeminiKeyPair supports symmetric primary and secondary selection", () => {
  const env = { GEMINI_API_KEY: "key-1", GEMINI_API_KEY_FALLBACK: "key-2" };
  assert.deepEqual(resolveGeminiKeyPair(env, "primary"), {
    apiKey: "key-1",
    keySlot: "primary",
    fallbackApiKey: "key-2",
  });
  assert.deepEqual(resolveGeminiKeyPair(env, "secondary"), {
    apiKey: "key-2",
    keySlot: "secondary",
    fallbackApiKey: "key-1",
  });
  // Falls back safely to primary if secondary is missing
  assert.deepEqual(resolveGeminiKeyPair({ GEMINI_API_KEY: "key-1" }, "secondary"), {
    apiKey: "key-1",
    keySlot: "primary",
    fallbackApiKey: undefined,
  });
  assert.equal(otherKeySlot("primary"), "secondary");
  assert.equal(otherKeySlot("secondary"), "primary");
});

test("resolveConfig and resolveTranscriptionConfig wire GEMINI_API_KEY_FALLBACK", () => {
  const env = {
    AI_PROVIDER: "gemini",
    AI_MODEL: "gemini-3.8-flash",
    GEMINI_API_KEY: "key-1",
    GEMINI_API_KEY_FALLBACK: "key-2",
    TRANSCRIPTION_PROVIDER: "gemini",
    TRANSCRIPTION_MODEL: "gemini-3.1-flash-lite",
  };
  const aiCfg = resolveConfig(env, "rewrite_cv");
  assert.equal(aiCfg.apiKey, "key-1");
  assert.equal(aiCfg.fallbackApiKey, "key-2");
  assert.equal(aiCfg.keySlot, "primary");

  const voiceCfg = resolveTranscriptionConfig(env)!;
  assert.equal(voiceCfg.apiKey, "key-1");
  assert.equal(voiceCfg.fallbackApiKey, "key-2");
  assert.equal(voiceCfg.keySlot, "primary");
});

test("runAI fails over bidirectionally (1 -> 2 and 2 -> 1) and stops cleanly if both keys fail", async () => {
  const noWait = async () => undefined;
  const req = { task: "generate_letter" as const, context: "Confirmed: engineer at Acme." };

  // 1 -> 2 on 429 busy
  const usedKeys1: string[] = [];
  const events1: Array<{ fromSlot: string; toSlot: string; code: string }> = [];
  const cfg1: AIConfig = {
    provider: "gemini",
    model: "gemini-3.8-flash",
    apiKey: "key-1",
    fallbackApiKey: "key-2",
    keySlot: "primary",
    maxTokens: 1024,
    timeoutMs: 5000,
  };
  const res1 = await runAI(
    req,
    cfg1,
    async (_url, init) => {
      const k = (init?.headers as Record<string, string>)["x-goog-api-key"];
      usedKeys1.push(k);
      if (k === "key-1") return new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }), { status: 429 });
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ letterText: "From key 2", confirmations: [] }) }] } }] });
    },
    noWait,
    { onKeyFailover: (info) => { events1.push({ fromSlot: info.fromSlot, toSlot: info.toSlot, code: info.code }); } },
  );
  assert.equal(JSON.parse(res1.text).letterText, "From key 2");
  assert.deepEqual(usedKeys1, ["key-1", "key-2"]);
  assert.deepEqual(events1, [{ fromSlot: "primary", toSlot: "secondary", code: "busy" }]);

  // 2 -> 1 on 403 provider_access when secondary is active
  const usedKeys2: string[] = [];
  const events2: Array<{ fromSlot: string; toSlot: string; code: string }> = [];
  const cfg2: AIConfig = {
    ...cfg1,
    apiKey: "key-2",
    fallbackApiKey: "key-1",
    keySlot: "secondary",
  };
  const res2 = await runAI(
    req,
    cfg2,
    async (_url, init) => {
      const k = (init?.headers as Record<string, string>)["x-goog-api-key"];
      usedKeys2.push(k);
      if (k === "key-2") return new Response(JSON.stringify({ error: { status: "PERMISSION_DENIED" } }), { status: 403 });
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ letterText: "From key 1", confirmations: [] }) }] } }] });
    },
    noWait,
    { onKeyFailover: (info) => { events2.push({ fromSlot: info.fromSlot, toSlot: info.toSlot, code: info.code }); } },
  );
  assert.equal(JSON.parse(res2.text).letterText, "From key 1");
  assert.deepEqual(usedKeys2, ["key-2", "key-1"]);
  assert.deepEqual(events2, [{ fromSlot: "secondary", toSlot: "primary", code: "provider_access" }]);

  // Both keys exhausted -> stops cleanly without infinite recursion
  const bothKeys: string[] = [];
  await assert.rejects(
    runAI(
      req,
      cfg1,
      async (_url, init) => {
        bothKeys.push((init?.headers as Record<string, string>)["x-goog-api-key"]);
        return new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }), { status: 429 });
      },
      noWait,
    ),
    (err: unknown) => err instanceof AIError && err.code === "busy",
  );
  assert.deepEqual(bothKeys, ["key-1", "key-2"]);
});

test("transcribeAudio fails over bidirectionally (1 -> 2 and 2 -> 1)", async () => {
  const noWait = async () => undefined;
  const audio = new Uint8Array([1, 2, 3, 4]);
  const base: TranscriptionConfig = {
    provider: "gemini",
    model: "gemini-3.1-flash-lite",
    apiKey: "key-2",
    fallbackApiKey: "key-1",
    keySlot: "secondary",
    label: "Google (Gemini API)",
    maxSeconds: 300,
    maxBytes: 8 * 1024 * 1024,
    dailySeconds: 1800,
    timeoutMs: 5000,
  };
  const used: string[] = [];
  const events: Array<{ fromSlot: string; toSlot: string }> = [];
  const out = await transcribeAudio(
    { audio, type: "audio/webm" },
    base,
    async (_url, init) => {
      const k = (init?.headers as Record<string, string>)["x-goog-api-key"];
      used.push(k);
      if (k === "key-2") return new Response("", { status: 429 });
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Bonjour" }] } }] });
    },
    noWait,
    undefined,
    (info) => { events.push({ fromSlot: info.fromSlot, toSlot: info.toSlot }); },
  );
  assert.equal(out.text, "Bonjour");
  assert.deepEqual(used, ["key-2", "key-1"]);
  assert.deepEqual(events, [{ fromSlot: "secondary", toSlot: "primary" }]);

  // Both exhausted
  await assert.rejects(
    transcribeAudio(
      { audio, type: "audio/webm" },
      base,
      async () => new Response("", { status: 401 }),
      noWait,
    ),
    (err: unknown) => err instanceof TranscriptionError && err.code === "provider_auth",
  );
});

test("formatFailoverAlert describes direction clearly and never includes secrets", () => {
  assert.equal(shouldFailoverAIError("busy"), true);
  assert.equal(shouldFailoverAIError("provider_access"), true);
  assert.equal(shouldFailoverAIError("invalid_response"), false);
  assert.equal(shouldFailoverAudioError("provider_auth"), true);

  const alert1 = formatFailoverAlert({
    service: "text",
    provider: "gemini",
    model: "gemini-3.8-flash",
    fromSlot: "primary",
    toSlot: "secondary",
    code: "busy",
    detail: "HTTP 429 RESOURCE_EXHAUSTED",
  });
  assert.ok(alert1.subject.startsWith(ALERT_SUBJECT_PREFIX));
  assert.match(alert1.subject, /#1.*#2/);
  assert.match(alert1.body, /\/admin\/budget/);

  const alert2 = formatFailoverAlert({
    service: "audio",
    provider: "gemini",
    model: "gemini-3.1-flash-lite",
    fromSlot: "secondary",
    toSlot: "primary",
    code: "busy",
    detail: "HTTP 429",
  });
  assert.match(alert2.subject, /#2.*#1/);
});

test("model overrides validate safely and merge over environment defaults", () => {
  assert.equal(isValidModelSpec(""), true);
  assert.equal(isValidModelSpec("gemini-3.8-flash"), true);
  assert.equal(isValidModelSpec("gemini-3.1-flash-lite, gemini-3.8-flash", true), true);
  assert.equal(isValidModelSpec("gemini-3.1-flash-lite, gemini-3.8-flash", false), false);
  assert.equal(isValidModelSpec("../bad-model"), false);
  assert.equal(isValidModelSpec("model with spaces"), false);

  const baseEnv = {
    AI_PROVIDER: "gemini",
    AI_MODEL: "gemini-3.8-flash",
    AI_FALLBACK_MODEL: "gemini-3.1-flash-lite",
    AI_FAST_MODEL: "gemini-3.1-flash-lite",
    TRANSCRIPTION_PROVIDER: "gemini",
    TRANSCRIPTION_MODEL: "gemini-3.1-flash-lite",
    TRANSCRIPTION_FALLBACK_MODEL: "gemini-3.8-flash",
    GEMINI_API_KEY: "key-1",
  };
  const merged = mergeModelEnv(baseEnv, {
    ...EMPTY_MODEL_OVERRIDES,
    aiModel: "gemini-4.0-flash",
    transcriptionModel: "gemini-4.0-flash-lite",
  });
  assert.equal(resolveConfig(merged, "rewrite_cv").model, "gemini-4.0-flash");
  assert.deepEqual(resolveConfig(merged, "rewrite_cv").fallbackModels, ["gemini-3.1-flash-lite"]);
  assert.equal(resolveConfig(merged, "name_application").model, "gemini-3.1-flash-lite");
  assert.equal(resolveTranscriptionConfig(merged)!.model, "gemini-4.0-flash-lite");
  assert.deepEqual(resolveTranscriptionConfig(merged)!.fallbackModels, ["gemini-3.8-flash"]);
});
