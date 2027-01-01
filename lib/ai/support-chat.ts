import { extractChoiceMessageText, MISTRAL_DEFAULT_BASE_URL } from "./engine.ts";

export type SupportChatTurn = { role: "user" | "assistant"; text: string };

export async function callMistralSupport(args: {
  apiKey: string;
  baseUrl?: string;
  model: string;
  systemPrompt: string;
  history: SupportChatTurn[];
  message: string;
  transport?: typeof fetch;
}): Promise<{ ok: true; text: string } | { ok: false; status: number }> {
  const transport = args.transport ?? fetch;
  const base = (args.baseUrl?.trim() || MISTRAL_DEFAULT_BASE_URL).replace(/\/$/, "");
  const isMistral5 = /^mistral-5/i.test(args.model);
  const messages = [
    { role: "system", content: args.systemPrompt },
    ...args.history.map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: args.message },
  ];
  const body: Record<string, unknown> = {
    model: args.model,
    messages,
    max_tokens: isMistral5 ? 1024 : 360,
    stream: false,
  };
  if (isMistral5) {
    body.reasoning_effort = "low";
  } else {
    body.temperature = 0.2;
  }

  try {
    const res = await transport(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${args.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
      redirect: "error",
    });
    if (!res.ok) return { ok: false, status: res.status };
    const data = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | Array<{ type: string; text?: string }> | null;
          refusal?: string | null;
        };
      }>;
    };
    const choice = data.choices?.[0];
    if (!choice || choice.message?.refusal) return { ok: false, status: 502 };
    const text = extractChoiceMessageText(choice.message?.content).trim();
    if (!text) return { ok: false, status: 502 };
    return { ok: true, text };
  } catch {
    return { ok: false, status: 504 };
  }
}

export async function callGeminiSupport(args: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: SupportChatTurn[];
  message: string;
  transport?: typeof fetch;
}): Promise<{ ok: true; text: string } | { ok: false; status: number }> {
  const transport = args.transport ?? fetch;
  const contents = [
    ...args.history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    { role: "user", parts: [{ text: args.message }] },
  ];

  try {
    const res = await transport(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(args.model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": args.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: args.systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 360,
          },
        }),
        signal: AbortSignal.timeout(12_000),
        cache: "no-store",
        redirect: "error",
      },
    );

    if (!res.ok) return { ok: false, status: res.status };
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!text) return { ok: false, status: 502 };
    return { ok: true, text };
  } catch {
    return { ok: false, status: 504 };
  }
}

export async function runSupportAssistantAI(args: {
  primaryProvider: string;
  mistralApiKey?: string;
  mistralBaseUrl?: string;
  mistralModel?: string;
  geminiApiKey?: string;
  geminiFallbackApiKey?: string;
  geminiModel?: string;
  systemPrompt: string;
  history: SupportChatTurn[];
  message: string;
  transport?: typeof fetch;
}): Promise<{ ok: true; text: string; provider: "mistral" | "gemini"; model: string } | { ok: false }> {
  const mistralModel = args.mistralModel?.trim() || "mistral-5-nano";
  const geminiModel = args.geminiModel?.trim() || "gemini-3.1-flash-lite";

  if (args.primaryProvider === "mistral" && args.mistralApiKey?.trim()) {
    const mistralRes = await callMistralSupport({
      apiKey: args.mistralApiKey.trim(),
      baseUrl: args.mistralBaseUrl,
      model: mistralModel,
      systemPrompt: args.systemPrompt,
      history: args.history,
      message: args.message,
      transport: args.transport,
    });
    if (mistralRes.ok) {
      return { ok: true, text: mistralRes.text, provider: "mistral", model: mistralModel };
    }
  }

  if (args.geminiApiKey?.trim()) {
    let geminiRes = await callGeminiSupport({
      apiKey: args.geminiApiKey.trim(),
      model: geminiModel,
      systemPrompt: args.systemPrompt,
      history: args.history,
      message: args.message,
      transport: args.transport,
    });
    if (
      !geminiRes.ok &&
      args.geminiFallbackApiKey?.trim() &&
      [401, 403, 429, 503, 504].includes(geminiRes.status)
    ) {
      geminiRes = await callGeminiSupport({
        apiKey: args.geminiFallbackApiKey.trim(),
        model: geminiModel,
        systemPrompt: args.systemPrompt,
        history: args.history,
        message: args.message,
        transport: args.transport,
      });
    }
    if (geminiRes.ok) {
      return { ok: true, text: geminiRes.text, provider: "gemini", model: geminiModel };
    }
  }

  return { ok: false };
}
