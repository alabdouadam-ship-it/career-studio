import { accountAccess, aiServiceAvailable } from "@/lib/account-access";
import { createClient } from "@/lib/supabase/server";
import { audioType, resolveTranscriptionConfig, transcribeAudio, TranscriptionError } from "@/lib/voice/transcription";
import { billedSeconds } from "@/lib/voice/duration";
import { paidOperation, hashInput, pointsDb, pointsEnabled, pointFailure, PointsError } from "@/lib/points/server";
import { transcribeMinutesForSeconds } from "@/lib/points/catalog";
import { budgetContext } from "@/lib/ai/budget-context";
import { generateAI } from "@/lib/ai/controller";
import { AIError } from "@/lib/ai/engine";
import { reserveProviderEstimate } from "@/lib/ai/budget-server";
import {accountKind} from "@/lib/account-kind";
import { contextualTranscriptSchema } from "@/lib/ai/schemas";
import { routedAudio, routingEnabled, pooledVoiceLimits } from "@/lib/ai/routing-server";
import { applyActiveGeminiKey, getRuntimeAiEnv, handleGeminiKeyFailover } from "@/lib/ai/key-failover";
import { redactForLog } from "@/lib/safe-log";

export const runtime = "nodejs";

// Voice entry: receives one recording, transcribes it with the configured
// provider, and returns the text. The audio is only held in memory for this
// request; it is not stored, logged, or kept after the response.

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
const fail = (code: string, message: string, status: number) => json({ error: { code, message } }, status);

// Error codes for a database function or table that does not exist yet.
const MISSING = ["42883", "42P01", "PGRST202", "PGRST205"];
type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Reserves seconds against the daily limit. The key returned with the claim is
 * only known here: the browser cannot give seconds back. Until the migration
 * adding reserve_voice_seconds is applied, the previous functions are used.
 */
async function reserveSeconds(
  supabase: Supabase,
  requested: number,
  dailyLimit: number,
  requireFree = false,
): Promise<{ ok: true; free: boolean; remainingSeconds: number; release: () => Promise<void> } | { ok: false; code: string; detail?: string }> {
  const reserved = await supabase.rpc("reserve_voice_seconds", { requested, daily_limit: dailyLimit, require_free: requireFree });
  if (!reserved.error) {
    const claim = reserved.data as { id?: unknown; key?: unknown; free?: unknown; remainingSeconds?: unknown } | null;
    if (typeof claim?.id !== "number" || typeof claim.key !== "string") return { ok: false, code: "invalid_claim" };
    return {
      ok: true,
      free: Boolean(claim.free),
      remainingSeconds: typeof claim.remainingSeconds === "number" ? claim.remainingSeconds : 0,
      release: async () => { await supabase.rpc("return_voice_seconds", { claim_id: claim.id, claim_key: claim.key }); },
    };
  }
  if (!MISSING.includes(reserved.error.code ?? "")) return { ok: false, code: reserved.error.code ?? "", detail: reserved.error.details ?? "" };
  if (requireFree) return { ok: false, code: reserved.error.code ?? "", detail: reserved.error.details ?? "" };
  // Backwards compatibility when the 3-arg migration has not been applied yet.
  const reservedTwoArg = await supabase.rpc("reserve_voice_seconds", { requested, daily_limit: dailyLimit });
  if (!reservedTwoArg.error) {
    const claim = reservedTwoArg.data as { id?: unknown; key?: unknown } | null;
    if (typeof claim?.id !== "number" || typeof claim.key !== "string") return { ok: false, code: "invalid_claim" };
    return {
      ok: true,
      free: false,
      remainingSeconds: 0,
      release: async () => { await supabase.rpc("return_voice_seconds", { claim_id: claim.id, claim_key: claim.key }); },
    };
  }
  if (!MISSING.includes(reservedTwoArg.error.code ?? "")) return { ok: false, code: reservedTwoArg.error.code ?? "" };
  const legacy = await supabase.rpc("claim_voice_seconds", { requested, daily_limit: dailyLimit });
  if (legacy.error) return { ok: false, code: legacy.error.code ?? "" };
  return {
    ok: true,
    free: false,
    remainingSeconds: 0,
    release: async () => { await supabase.rpc("release_voice_seconds", { claim_id: legacy.data }); },
  };
}

export async function POST(request: Request) {
  const siteUrl = process.env.SITE_URL;
  if (!siteUrl || request.headers.get("origin") !== new URL(siteUrl).origin) {
    return fail("forbidden", "Request not allowed.", 403);
  }
  let audio: Uint8Array | null = null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return fail("unauthorized", "Please sign in again.", 401);
    await accountKind(supabase); // Both registered account types may transcribe their own audio.
    if(!await aiServiceAvailable(supabase))return fail("maintenance","AI is temporarily paused. Please try again later.",503);
    if(await accountAccess(supabase)!=="active")return fail("access_suspended","AI access is suspended. Contact support.",403);

    const rawConfig = routingEnabled() ? pooledVoiceLimits() : resolveTranscriptionConfig(await getRuntimeAiEnv());
    if (!rawConfig) return fail("not_configured", "Voice entry is not configured yet.", 503);
    const config = routingEnabled() ? rawConfig : await applyActiveGeminiKey(rawConfig);

    const type = audioType(request.headers.get("content-type"));
    if (!type) return fail("unsupported_audio", "This recording format is not supported.", 415);
    // The browser reports the duration; the byte limit below is enforced regardless.
    const seconds = Math.ceil(Number(request.headers.get("x-recording-seconds")));
    if (!Number.isFinite(seconds) || seconds < 1) return fail("invalid_request", "The recording is empty.", 400);
    if (seconds > config.maxSeconds + 2) return fail("too_long", "The recording is too long.", 413);
    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > config.maxBytes) return fail("too_large", "The recording is too large.", 413);

    const reader = request.body?.getReader();
    if (!reader) return fail("invalid_request", "The recording is empty.", 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > config.maxBytes) {
        await reader.cancel();
        chunks.forEach((chunk) => chunk.fill(0));
        return fail("too_large", "The recording is too large.", 413);
      }
      chunks.push(value);
    }
    if (!length) return fail("invalid_request", "The recording is empty.", 400);
    audio = Buffer.concat(chunks);
    chunks.forEach((chunk) => chunk.fill(0));

    // The length counted against the daily limit is read from the audio itself;
    // the length the browser reports is only a minimum.
    const billed = billedSeconds(audio, type, seconds);
    // An estimate based on file size is not safe for enforcing a duration quota.
    if (billed.measured === null) return fail("unsupported_audio", "This recording format is not supported.", 415);
    if (billed.measured !== null && billed.measured > Math.min(config.maxSeconds, pointsEnabled() ? 300 : config.maxSeconds) + 2) return fail("too_long", "The recording is too long.", 413);

    // Reserve the seconds against the daily limit before calling the provider.
    if (billed.seconds > 3600) return fail("too_long", "The recording is too long.", 413);
    const language = request.headers.get("x-language") === "en" ? "en" : "fr";
    const payload = audio;
    const executeTranscription = async (claim: { release: () => Promise<void> }) => {
      try {
        const result = routingEnabled() ? await routedAudio({audio:payload,type},billed.seconds,request.signal) : await transcribeAudio({ audio: payload, type }, config,fetch,undefined,async model=>{
          request.signal.throwIfAborted();
          await reserveProviderEstimate({provider:config.provider==="compatible"?new URL(config.baseUrl!).origin:config.provider,model,kind:"audio",seconds:billed.seconds});
        },(info)=>handleGeminiKeyFailover({service:"audio",...info}));
        if (!routingEnabled() && result.model !== config.model) console.info(`Transcription used the fallback model ${result.model}.`);
        let text = result.text;
        let contextFailed = false;
        let questions: string[] = [];
        if (pointsEnabled()) {
          try {
            const contextual = await generateAI({ task: "contextualize_transcript", context: JSON.stringify({ transcript: result.text }), language }, { userId: data.user.id });
            const corrected = contextualTranscriptSchema.parse(JSON.parse(contextual.text));
            text = corrected.text;
            questions = corrected.uncertainties.map(item=>item.question);
          } catch { contextFailed = true; }
        }
        return { text, originalText: result.text, contextualized: pointsEnabled(), contextFailed, questions };
      } catch (error) {
        // Nothing was transcribed: the seconds are given back.
        await claim.release();
        throw error;
      }
    };

    const rawPrice = request.headers.get("x-points-price");
    if (pointsEnabled() && rawPrice === null) {
      throw new PointsError("points_confirmation_required", 400);
    }
    if (pointsEnabled() && rawPrice === "0") {
      const claim = await reserveSeconds(supabase, billed.seconds, config.dailySeconds, true);
      if (!claim.ok) {
        if (claim.code === "CS402" || MISSING.includes(claim.code)) {
          throw new PointsError("points_price_changed", 409);
        }
        throw new PointsError(claim.code === "CS429" ? (claim.detail === "free_daily_limit" ? "points_voice_limit_free" : claim.detail === "paid_safety_limit" ? "points_voice_limit_safety" : "points_voice_limit") : "points_unavailable", claim.code === "CS429" ? 429 : 503);
      }
      const output = await budgetContext.run({ userId: data.user.id }, () => executeTranscription(claim));
      return json({ data: { ...output, freeMinutesUsed: true, remainingFreeSeconds: claim.remainingSeconds } });
    }

    if (pointsEnabled() && rawPrice !== null && rawPrice !== "0") {
      // Never charge points if the user actually has free voice minutes remaining.
      const summary = await pointsDb().rpc("voice_free_summary", { p_user: data.user.id });
      const remainingFree = !summary.error && summary.data ? Number((summary.data as { remainingSeconds?: unknown }).remainingSeconds ?? 0) : 0;
      if (remainingFree > 0) {
        throw new PointsError("points_price_changed", 409);
      }
    }

    const billedMinutes = transcribeMinutesForSeconds(billed.seconds);
    const output = await paidOperation({ userId: data.user.id, request, action: "transcribe", inputHash: hashInput(Buffer.concat([Buffer.from(language),payload])), units: billedMinutes, run: async () => {
      const claim = await reserveSeconds(supabase, billed.seconds, config.dailySeconds, false);
      if (!claim.ok) {
        throw new PointsError(claim.code === "CS429" ? (claim.detail === "free_daily_limit" ? "points_voice_limit_free" : claim.detail === "paid_safety_limit" ? "points_voice_limit_safety" : "points_voice_limit") : "points_unavailable", claim.code === "CS429" ? 429 : 503);
      }
      return executeTranscription(claim);
    }});
    return json({ data: output });
  } catch (error) {
    if (error instanceof PointsError) return pointFailure(error);
    if (error instanceof TranscriptionError || error instanceof AIError) {
      // The provider's own reason, redacted for the site owner. Never the audio or the key.
      if (error.log) console.error("Transcription failed: " + redactForLog(error.log));
      return json({ error: { code: error.code, message: error.message, detail: error.detail || undefined } }, error.status);
    }
    console.error("Transcription failed:", error instanceof Error ? redactForLog(error.name + ": " + error.message) : "unknown error");
    return fail("unavailable", "Voice entry is temporarily unavailable. Please try again.", 503);
  } finally {
    // The recording is not kept after the request.
    audio?.fill(0);
    audio = null;
  }
}
