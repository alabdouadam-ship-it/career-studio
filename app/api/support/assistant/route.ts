import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkOrigin, wallet } from "@/lib/points/server";
import { applyActiveGeminiKey } from "@/lib/ai/key-failover";
import { getRuntimeSecret } from "@/lib/runtime-secrets";
import { runSupportAssistantAI } from "@/lib/ai/support-chat";
import { supportRateLimitMessage } from "@/lib/ai/free-abuse-guards";
import { checkSupportAssistantQuota, recordSupportAssistantAttempt } from "@/lib/ai/free-abuse-guards-server";
import { recordAiTelemetry } from "@/lib/telemetry";
import { buildSupportKnowledgePrompt, formatDirectPricingReply, isPurePricingQuestion, matchSupportFaq, type SupportLivePricing } from "@/lib/support-faq";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

const requestSchema = z.object({
  message: z.string().trim().min(2).max(600),
  locale: z.enum(["fr", "en"]).default("fr"),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().trim().min(1).max(600),
      }),
    )
    .max(6)
    .default([]),
});

function buildKbFallback(
  message: string,
  locale: "fr" | "en",
  rateLimitReason: false | "burst" | "daily" = false,
  livePricing?: SupportLivePricing,
): { reply: string; relatedFaqIds: string[]; suggestTicket: boolean } {
  const directPrice = formatDirectPricingReply(message, locale, livePricing);
  if (directPrice) {
    return {
      reply: directPrice,
      relatedFaqIds: ["welcome-points", "packs-stripe"],
      suggestTicket: false,
    };
  }
  const match = matchSupportFaq(message, locale);
  if (match.best && match.confident) {
    return {
      reply: match.best.a[locale],
      relatedFaqIds: match.related.map((i) => i.id),
      suggestTicket: false,
    };
  }
  const baseReply = rateLimitReason
    ? supportRateLimitMessage(locale, rateLimitReason)
    : locale === "fr"
      ? "Pouvez-vous préciser un peu votre question (par exemple : points, packs Stripe, CV IA, audio, extension ou confidentialité) ? Vous pouvez aussi parcourir les catégories de la FAQ."
      : "Could you share a bit more detail (for example: points, Stripe packs, AI CVs, voice minutes, browser extensions, or privacy)? You can also browse the FAQ categories.";

  return {
    reply: match.best ? `${match.best.a[locale]}\n\n${baseReply}` : baseReply,
    relatedFaqIds: match.related.map((i) => i.id),
    suggestTicket: false,
  };
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const db = await createClient();
    const { data } = await db.auth.getUser();
    if (!data.user) {
      return Response.json({ error: "unauthorized" }, { status: 401, headers });
    }

    const parsed = requestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return Response.json({ error: "invalid_request" }, { status: 400, headers });
    }

    const { message, locale, history } = parsed.data;
    const match = matchSupportFaq(message, locale);
    let livePricing: SupportLivePricing | undefined;
    try {
      const w = await wallet(data.user.id);
      if (w && typeof w === "object" && w.prices && typeof w.prices === "object") {
        const remainingSeconds = Number(w.voiceFree?.remainingSeconds ?? 0);
        livePricing = {
          prices: w.prices,
          freeVoiceMinutes: remainingSeconds > 0 ? Math.ceil(remainingSeconds / 60) : 0,
        };
      }
    } catch {
      // Points lookup is optional for support; never fail the assistant if unavailable.
    }
    if (isPurePricingQuestion(message) && livePricing) {
      const directReply = formatDirectPricingReply(message, locale, livePricing);
      if (directReply) {
        return Response.json(
          {
            ok: true,
            reply: directReply,
            relatedFaqIds: ["welcome-points", "packs-stripe"],
            suggestTicket: false,
            source: "pricing" as const,
          },
          { headers },
        );
      }
    }

    const quota = await checkSupportAssistantQuota(data.user.id);
    if (!quota.allowed) {
      const kb = buildKbFallback(message, locale, quota.reason, livePricing);
      return Response.json({ ok: true, ...kb, source: "kb" as const }, { headers });
    }

    const primaryProvider = process.env.AI_PROVIDER?.trim() || "gemini";
    const [mistralApiKey, keyConfig] = await Promise.all([
      primaryProvider === "mistral" ? getRuntimeSecret("MISTRAL_API_KEY") : Promise.resolve(""),
      applyActiveGeminiKey<{
        provider: string;
        apiKey: string;
        fallbackApiKey?: string;
      }>({ provider: "gemini", apiKey: "" }),
    ]);
    const mistralModel =
      primaryProvider === "mistral"
        ? process.env.AI_FAST_MODEL?.trim() || "mistral-5-nano"
        : "mistral-5-nano";
    const geminiModel =
      primaryProvider === "mistral"
        ? process.env.AI_FALLBACK_PROVIDER_FAST_MODEL?.trim() || "gemini-3.1-flash-lite"
        : process.env.AI_FAST_MODEL?.trim() || "gemini-3.1-flash-lite";

    if (mistralApiKey || keyConfig.apiKey) {
      const systemPrompt = buildSupportKnowledgePrompt(locale, match.related, livePricing);
      recordSupportAssistantAttempt(data.user.id);
      const startedAt = Date.now();
      try {
        const aiRes = await runSupportAssistantAI({
          primaryProvider,
          mistralApiKey,
          mistralBaseUrl: process.env.MISTRAL_BASE_URL,
          mistralModel,
          geminiApiKey: keyConfig.apiKey,
          geminiFallbackApiKey: keyConfig.fallbackApiKey,
          geminiModel,
          systemPrompt,
          history,
          message,
        });
        if (aiRes.ok) {
          void recordAiTelemetry({
            userId: data.user.id,
            task: "support_assistant",
            provider: aiRes.provider,
            model: aiRes.model,
            latencyMs: Date.now() - startedAt,
            status: "ok",
          });
          return Response.json(
            {
              ok: true,
              reply: aiRes.text,
              relatedFaqIds: match.related.map((i) => i.id),
              suggestTicket: false,
              source: "ai" as const,
            },
            { headers },
          );
        }
      } catch {
        // Fall through cleanly to local KB response
      }
    }

    const kb = buildKbFallback(message, locale, false, livePricing);
    return Response.json({ ok: true, ...kb, source: "kb" as const }, { headers });
  } catch {
    return Response.json({ error: "assistant_unavailable" }, { status: 500, headers });
  }
}
