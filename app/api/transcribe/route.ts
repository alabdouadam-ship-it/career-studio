import { createClient } from "@/lib/supabase/server";
import { audioType, resolveTranscriptionConfig, transcribeAudio, TranscriptionError } from "@/lib/voice/transcription";

export const runtime = "nodejs";

// Voice entry: receives one recording, transcribes it with the configured
// provider, and returns the text. The audio is only held in memory for this
// request; it is not stored, logged, or kept after the response.

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
const fail = (code: string, message: string, status: number) => json({ error: { code, message } }, status);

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

    // Reserve the seconds against the daily limit before calling the provider.
    const claim = await supabase.rpc("claim_voice_seconds", { requested: Math.min(seconds, 3600), daily_limit: config.dailySeconds });
    if (claim.error) {
      if (claim.error.code === "CS429") return fail("limit_reached", "You reached today’s voice entry limit. You can still type your description.", 429);
      if (["42883", "42P01", "PGRST202", "PGRST205"].includes(claim.error.code ?? "")) {
        return fail("migration_needed", "Voice entry needs the latest database migration.", 503);
      }
      return fail("unavailable", "Voice entry is temporarily unavailable. Please try again.", 503);
    }
    try {
      const result = await transcribeAudio({ audio, type }, config);
      if (result.model !== config.model) console.info(`Transcription used the fallback model ${result.model}.`);
      return json({ data: { text: result.text } });
    } catch (error) {
      // Nothing was transcribed: the seconds are given back.
      await supabase.rpc("release_voice_seconds", { claim_id: claim.data });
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
