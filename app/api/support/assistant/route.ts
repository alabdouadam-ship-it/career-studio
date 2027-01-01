import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkOrigin, wallet } from "@/lib/points/server";
import { applyActiveGeminiKey } from "@/lib/ai/key-failover";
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

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 15;
const rateBuckets = new Map<string, number[]>();

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const recent = (rateBuckets.get(userId) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(userId, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(userId, recent);
  if (rateBuckets.size > 2000) {
    for (const [k, list] of rateBuckets) {
      if (!list.some((ts) => ts > cutoff)) rateBuckets.delete(k);
    }
  }
  return false;
}

async function callGeminiSupport(
  apiKey: string,
  model: string,
  systemPrompt: string,
  history: Array<{ role: "user" | "assistant"; text: string }>,
  message: string,
): Promise<{ ok: true; text: string } | { ok: false; status: number }> {
  const contents = [
    ...history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 360,
        },
      }),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    },
  );

  if (!res.ok) return { ok: false, status: res.status };
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!text) return { ok: false, status: 502 };
  return { ok: true, text };
}

function buildKbFallback(
  message: string,
  locale: "fr" | "en",
  rateLimited = false,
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
  const baseReply =
    locale === "fr"
      ? rateLimited
        ? "Vous avez atteint la limite temporaire de l’assistant IA. Vous pouvez consulter les catégories de la FAQ ci-contre pour trouver votre réponse."
        : "Pouvez-vous préciser un peu votre question (par exemple : points, packs Stripe, CV IA, audio, extension ou confidentialité) ? Vous pouvez aussi parcourir les catégories de la FAQ."
      : rateLimited
        ? "You reached the temporary AI assistant limit. You can browse the FAQ categories right next to this window to find your answer."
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
    if (isRateLimited(data.user.id)) {
      const kb = buildKbFallback(message, locale, true);
      return Response.json({ ok: true, ...kb, source: "kb" as const }, { headers });
    }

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

    const keyConfig = await applyActiveGeminiKey<{
      provider: string;
      apiKey: string;
      fallbackApiKey?: string;
    }>({ provider: "gemini", apiKey: "" });
    const model = process.env.AI_FAST_MODEL?.trim() || "gemini-3.1-flash-lite";

    if (keyConfig.apiKey) {
      const systemPrompt = buildSupportKnowledgePrompt(locale, match.related, livePricing);
      try {
        let aiRes = await callGeminiSupport(keyConfig.apiKey, model, systemPrompt, history, message);
        if (!aiRes.ok && keyConfig.fallbackApiKey && [401, 403, 429, 503].includes(aiRes.status)) {
          aiRes = await callGeminiSupport(keyConfig.fallbackApiKey, model, systemPrompt, history, message);
        }
        if (aiRes.ok) {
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
