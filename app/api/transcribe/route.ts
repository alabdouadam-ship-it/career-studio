import { createClient } from "@/lib/supabase/server";
import { audioType, resolveTranscriptionConfig, transcribeAudio, TranscriptionError } from "@/lib/voice/transcription";
import { billedSeconds } from "@/lib/voice/duration";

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
async function reserveSeconds(supabase: Supabase, requested: number, dailyLimit: number): Promise<{ ok: true; release: () => Promise<void> } | { ok: false; code: string }> {
  const reserved = await supabase.rpc("reserve_voice_seconds", { requested, daily_limit: dailyLimit });
  if (!reserved.error) {
    const claim = reserved.data as { id?: unknown; key?: unknown } | null;
    if (typeof claim?.id !== "number" || typeof claim.key !== "string") return { ok: false, code: "invalid_claim" };
    return { ok: true, release: async () => { await supabase.rpc("return_voice_seconds", { claim_id: claim.id, claim_key: claim.key }); } };
  }
  if (!MISSING.includes(reserved.error.code ?? "")) return { ok: false, code: reserved.error.code ?? "" };
  const legacy = await supabase.rpc("claim_voice_seconds", { requested, daily_limit: dailyLimit });
  if (legacy.error) return { ok: false, code: legacy.error.code ?? "" };
  return { ok: true, release: async () => { await supabase.rpc("release_voice_seconds", { claim_id: legacy.data }); } };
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

    const config = resolveTranscriptionConfig(process.env);
    if (!config) return fail("not_configured", "Voice entry is not configured yet.", 503);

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
    if (billed.measured !== null && billed.measured > config.maxSeconds + 2) return fail("too_long", "The recording is too long.", 413);

    // Reserve the seconds against the daily limit before calling the provider.
    if (billed.seconds > 3600) return fail("too_long", "The recording is too long.", 413);
    const claim = await reserveSeconds(supabase, billed.seconds, config.dailySeconds);
    if (!claim.ok) {
      if (claim.code === "CS429") return fail("limit_reached", "You reached today’s voice entry limit. You can still type your description.", 429);
      if (MISSING.includes(claim.code)) return fail("migration_needed", "Voice entry needs the latest database migration.", 503);
      return fail("unavailable", "Voice entry is temporarily unavailable. Please try again.", 503);
    }
    try {
      const result = await transcribeAudio({ audio, type }, config);
      if (result.model !== config.model) console.info(`Transcription used the fallback model ${result.model}.`);
      return json({ data: { text: result.text } });
    } catch (error) {
      // Nothing was transcribed: the seconds are given back.
      await claim.release();
      throw error;
    }
  } catch (error) {
    if (error instanceof TranscriptionError) {
      // The provider's own reason, for the site owner. Never the audio or the key.
      if (error.log) console.error("Transcription failed: " + error.log);
      return json({ error: { code: error.code, message: error.message, detail: error.detail || undefined } }, error.status);
    }
    console.error("Transcription failed:", error instanceof Error ? error.name + ": " + error.message : "unknown error");
    return fail("unavailable", "Voice entry is temporarily unavailable. Please try again.", 503);
  } finally {
    // The recording is not kept after the request.
    audio?.fill(0);
    audio = null;
  }
}
