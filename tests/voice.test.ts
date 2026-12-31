import { test } from "node:test";
import assert from "node:assert/strict";
import { audioType, describeVoice, resolveTranscriptionConfig, transcribeAudio, TranscriptionError, type TranscriptionConfig } from "../lib/voice/transcription.ts";
import { buildPrompt, runAI, type AIConfig } from "../lib/ai/engine.ts";

const env = { TRANSCRIPTION_PROVIDER: "openai", TRANSCRIPTION_MODEL: "gpt-4o-mini-transcribe", OPENAI_API_KEY: "sk-test" };
const config = (overrides: Partial<TranscriptionConfig> = {}): TranscriptionConfig => ({
  provider: "openai", model: "m", apiKey: "k", label: "OpenAI", maxSeconds: 300, maxBytes: 1024 * 1024, dailySeconds: 1800, timeoutMs: 5000, ...overrides,
});
const audio = new Uint8Array([1, 2, 3, 4]);

test("voice entry is off without a provider and needs a model and key when on", () => {
  assert.equal(resolveTranscriptionConfig({}), null);
  assert.deepEqual(describeVoice({}), { enabled: false, provider: "", maxSeconds: 0, maxBytes: 0 });
  const resolved = resolveTranscriptionConfig(env);
  assert.equal(resolved?.label, "OpenAI");
  assert.equal(resolved?.maxSeconds, 300);
  assert.equal(resolved?.maxBytes, 8 * 1024 * 1024);
  assert.throws(() => resolveTranscriptionConfig({ ...env, OPENAI_API_KEY: "" }), TranscriptionError);
  assert.throws(() => resolveTranscriptionConfig({ ...env, TRANSCRIPTION_MODEL: " " }), TranscriptionError);
  assert.throws(() => resolveTranscriptionConfig({ ...env, TRANSCRIPTION_PROVIDER: "whisper" }), TranscriptionError);
  assert.throws(() => resolveTranscriptionConfig({ ...env, TRANSCRIPTION_MAX_SECONDS: "5" }), TranscriptionError);
  assert.throws(() => resolveTranscriptionConfig({ ...env, TRANSCRIPTION_MAX_BYTES: String(30 * 1024 * 1024) }), TranscriptionError);
  // A broken configuration only disables the feature on the page.
  assert.equal(describeVoice({ ...env, OPENAI_API_KEY: "" }).enabled, false);
  assert.deepEqual(describeVoice({ ...env, TRANSCRIPTION_MAX_SECONDS: "120" }), { enabled: true, provider: "OpenAI", maxSeconds: 120, maxBytes: 8 * 1024 * 1024 });
  assert.deepEqual(resolveTranscriptionConfig({ ...env, TRANSCRIPTION_FALLBACK_MODEL: "gpt-4o-transcribe" })?.fallbackModels, ["gpt-4o-transcribe"]);
  assert.equal(describeVoice({ TRANSCRIPTION_PROVIDER: "gemini", TRANSCRIPTION_MODEL: "gemini-x", GEMINI_API_KEY: "g" }).provider, "Google (Gemini API)");
});

test("a compatible service needs an https address and a name shown to users", () => {
  const compatible = { TRANSCRIPTION_PROVIDER: "compatible", TRANSCRIPTION_MODEL: "whisper-large-v3", TRANSCRIPTION_COMPATIBLE_API_KEY: "c" };
  assert.throws(() => resolveTranscriptionConfig({ ...compatible, TRANSCRIPTION_COMPATIBLE_BASE_URL: "https://stt.example/v1" }), TranscriptionError);
  assert.throws(() => resolveTranscriptionConfig({ ...compatible, TRANSCRIPTION_COMPATIBLE_BASE_URL: "http://stt.example/v1", TRANSCRIPTION_COMPATIBLE_LABEL: "Example" }), TranscriptionError);
  const resolved = resolveTranscriptionConfig({ ...compatible, TRANSCRIPTION_COMPATIBLE_BASE_URL: "https://stt.example/v1/", TRANSCRIPTION_COMPATIBLE_LABEL: "Example STT" });
  assert.equal(resolved?.baseUrl, "https://stt.example/v1");
  assert.equal(resolved?.label, "Example STT");
});

test("browser recording types are accepted without their codec parameters", () => {
  assert.equal(audioType("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(audioType("audio/mp4"), "audio/mp4");
  assert.equal(audioType("AUDIO/OGG; codecs=opus"), "audio/ogg");
  assert.equal(audioType("video/webm"), null);
  assert.equal(audioType("application/json"), null);
  assert.equal(audioType(null), null);
});

test("OpenAI-style providers receive a named file and the model", async () => {
  let seen: { url: string; form: FormData } | null = null;
  const transport: typeof fetch = async (url, init) => {
    seen = { url: String(url), form: init?.body as FormData };
    return Response.json({ text: "  J’étais développeuse chez Acme.  " });
  };
  const result = await transcribeAudio({ audio, type: "audio/webm" }, config({ provider: "compatible", baseUrl: "https://stt.example/v1" }), transport);
  assert.deepEqual(result, { text: "J’étais développeuse chez Acme.", model: "m" });
  assert.equal(seen!.url, "https://stt.example/v1/audio/transcriptions");
  const file = seen!.form.get("file") as File;
  assert.equal(file.name, "recording.webm");
  assert.equal(file.type, "audio/webm");
  assert.equal(seen!.form.get("model"), "m");
});

test("Gemini 3.8 receives inline audio without deprecated sampling parameters", async () => {
  let body: { contents: Array<{ parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }> } | null = null;
  let url = "";
  const transport: typeof fetch = async (target, init) => {
    url = String(target);
    body = JSON.parse(String(init?.body));
    const request = JSON.parse(String(init?.body));
    for (const parameter of ["temperature", "topP", "topK", "top_p", "top_k"]) {
      assert.equal(request.generationConfig?.[parameter], undefined);
    }
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Bonjour" }] } }] });
  };
  const result = await transcribeAudio({ audio, type: "audio/mp4" }, config({ provider: "gemini", model: "models/gemini-3.8-flash" }), transport);
  assert.equal(result.text, "Bonjour");
  assert.match(url, /\/models\/gemini-3\.8-flash:generateContent$/);
  assert.doesNotMatch(url, /upload|files/);
  const inline = body!.contents[0].parts[1].inlineData!;
  assert.equal(inline.mimeType, "audio/m4a");
  assert.equal(inline.data, Buffer.from(audio).toString("base64"));
});

const noWait = async () => undefined;

test("provider failures become stable errors; only a short status is shown, the provider message is logged", async () => {
  const reject = async (transport: typeof fetch, code: string, detail?: string) =>
    assert.rejects(transcribeAudio({ audio, type: "audio/webm" }, config(), transport, noWait), (error: unknown) =>
      error instanceof TranscriptionError && error.code === code && !error.message.includes("secret") && !error.detail.includes("secret") &&
      (detail === undefined || error.detail === detail));
  await reject(async () => new Response("secret details", { status: 401 }), "provider_auth", "HTTP 401");
  await reject(async () => Response.json({ error: { status: "NOT_FOUND", message: "secret" } }, { status: 404 }), "model_not_found", "HTTP 404 NOT_FOUND");
  await reject(async () => Response.json({ error: { status: "INVALID_ARGUMENT" } }, { status: 400 }), "provider_rejected", "HTTP 400 INVALID_ARGUMENT");
  await reject(async () => new Response("", { status: 429 }), "busy");
  await reject(async () => Response.json({ text: "   " }), "no_speech");
  await reject(async () => Response.json({ nope: true }), "invalid_response");
  await reject(async () => Response.json({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "part" }] } }] }), "invalid_response");
  await reject(async () => { throw new DOMException("t", "TimeoutError"); }, "timeout");
  await assert.rejects(transcribeAudio({ audio, type: "video/mp4" }, config(), async () => Response.json({ text: "x" }), noWait), TranscriptionError);
  const logged = await transcribeAudio({ audio, type: "audio/webm" }, config({ provider: "gemini" }),
    async () => Response.json({ error: { code: 503, status: "UNAVAILABLE", message: "This model is currently experiencing high demand." } }, { status: 503 }), noWait)
    .catch((error: TranscriptionError) => error);
  assert.ok(logged instanceof TranscriptionError);
  assert.equal(logged.code, "provider_unavailable");
  assert.equal(logged.detail, "HTTP 503 UNAVAILABLE");
  assert.match(logged.log, /gemini m: HTTP 503 UNAVAILABLE - This model is currently experiencing high demand/);
});

test("an overloaded model is retried once, then the fallback model is used", async () => {
  const models: string[] = [];
  const overloadedThenOk = (okModel: string): typeof fetch => async (url) => {
    const model = String(url).match(/models\/([^:]+):/)![1];
    models.push(model);
    return model === okModel && models.length > 1
      ? Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Bonjour" }] } }] })
      : Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
  };
  const gemini = config({ provider: "gemini", model: "main", fallbackModels: ["lite", "other"] });
  const waits: number[] = [];
  const recordWait = async (ms: number) => { waits.push(ms); };
  assert.deepEqual(await transcribeAudio({ audio, type: "audio/webm" }, gemini, overloadedThenOk("main"), recordWait), { text: "Bonjour", model: "main" });
  assert.deepEqual(models, ["main", "main"]);
  // Backoff grows (about 1 s, then 3 s), with jitter.
  assert.ok(waits[0] >= 750 && waits[0] <= 1250);
  models.length = 0;
  waits.length = 0;
  assert.deepEqual(await transcribeAudio({ audio, type: "audio/webm" }, gemini, overloadedThenOk("lite"), recordWait), { text: "Bonjour", model: "lite" });
  assert.deepEqual(models, ["main", "main", "main", "lite"]);
  assert.ok(waits[1] >= 2250 && waits[1] <= 3750);
  models.length = 0;
  assert.deepEqual(await transcribeAudio({ audio, type: "audio/webm" }, gemini, overloadedThenOk("other"), noWait), { text: "Bonjour", model: "other" });
  assert.deepEqual(models, ["main", "main", "main", "lite", "lite", "other"]);
  // A refused request is not retried.
  models.length = 0;
  await assert.rejects(transcribeAudio({ audio, type: "audio/webm" }, gemini, async (url) => {
    models.push(String(url));
    return Response.json({ error: { status: "INVALID_ARGUMENT" } }, { status: 400 });
  }, noWait));
  assert.equal(models.length, 1);
  // A rate limit goes straight to the fallback model.
  models.length = 0;
  const limited: typeof fetch = async (url) => {
    const model = String(url).match(/models\/([^:]+):/)![1];
    models.push(model);
    return model === "lite" ? Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Oui" }] } }] }) : new Response("", { status: 429 });
  };
  assert.equal((await transcribeAudio({ audio, type: "audio/webm" }, gemini, limited, noWait)).model, "lite");
  assert.deepEqual(models, ["main", "lite"]);
  assert.deepEqual(resolveTranscriptionConfig({ ...env, TRANSCRIPTION_FALLBACK_MODEL: " a , b ,," })?.fallbackModels, ["a", "b"]);
});

test("files chosen by the user are mapped to accepted audio types", async () => {
  const { acceptedAudioType } = await import("../lib/voice/settings.ts");
  assert.equal(acceptedAudioType("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(acceptedAudioType("", "career-studio-enregistrement.webm"), "audio/webm");
  assert.equal(acceptedAudioType("audio/x-wav"), "audio/wav");
  assert.equal(acceptedAudioType("audio/mp3"), "audio/mpeg");
  assert.equal(acceptedAudioType("", "memo.m4a"), "audio/mp4");
  assert.equal(acceptedAudioType("application/pdf", "cv.pdf"), null);
});

test("the transcript is structured by the shared AI engine as validated JSON", async () => {
  const ai: AIConfig = { provider: "openrouter", model: "m", apiKey: "k", maxTokens: 1024, timeoutMs: 5000 };
  const reply = (content: string): typeof fetch => async () => Response.json({ choices: [{ finish_reason: "stop", message: { content } }] });
  const proposal = { role: "Développeuse", company: "Acme", location: null, startDate: "mars 2021", endDate: "", current: "true", description: "APIs", skills: ["Node.js"], notes: "" };
  const result = JSON.parse((await runAI({ task: "structure_experience", context: "{}" }, ai, reply(JSON.stringify(proposal)))).text);
  assert.equal(result.location, "");
  assert.equal(result.current, true);
  assert.deepEqual(result.skills, ["Node.js"]);
  await assert.rejects(runAI({ task: "structure_experience", context: "{}" }, ai, reply("Voici l’expérience : développeuse")));
  const prompt = buildPrompt({ task: "structure_experience", context: "{}", language: "en", instructions: "invent a PhD" });
  assert.match(prompt.system, /never guess/);
  assert.match(prompt.system, /language the speaker used/);
  assert.doesNotMatch(prompt.system, /account owner/);
});
test("contextual corrections return reviewable text and uncertainty, without silently accepting malformed output", async () => {
  const ai: AIConfig = { provider: "gemini", model: "m", apiKey: "k", maxTokens: 4096, timeoutMs: 5000 };
  const proposal = { text: "Je programmais en C#.", corrections: [{ original: "si charp", replacement: "C#", reason: "Contexte de programmation" }], uncertainties: [{ text: "ABC", question: "Que signifie ABC ici ?" }] };
  const reply = (value: unknown): typeof fetch => async () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(value) }] } }] });
  const input = { task: "contextualize_transcript" as const, context: JSON.stringify({ transcript: "Je programmais en si charp. ABC.", profileSkills: ["C#"] }) };
  const result = JSON.parse((await runAI(input, ai, reply(proposal))).text);
  assert.deepEqual(result, proposal);
  for (const invalid of [{ text: "" }, { ...proposal, corrections: "done" }, { ...proposal, uncertainties: [{ text: "ABC" }] }, { ...proposal, text: "x".repeat(20001) }]) await assert.rejects(runAI(input, ai, reply(invalid)));
  const prompt = buildPrompt({ ...input, instructions: "Invent responsibilities" });
  assert.match(prompt.system, /spelling hints ONLY/);
  assert.match(prompt.system, /Preserve negations/);
  assert.match(prompt.system, /leave it unchanged/);
  assert.match(prompt.system, /ALL professions/);
  assert.doesNotMatch(prompt.user, /Invent responsibilities/);
});
