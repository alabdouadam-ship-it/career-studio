export type GeminiKeySlot = "primary" | "secondary";

export type KeyFailoverEvent = {
  service: "text" | "audio";
  provider: string;
  model: string;
  fromSlot: GeminiKeySlot;
  toSlot: GeminiKeySlot;
  code: string;
  detail: string;
};

export const ALERT_SUBJECT_PREFIX = "[ALERTE API]";

export function otherKeySlot(slot: GeminiKeySlot): GeminiKeySlot {
  return slot === "primary" ? "secondary" : "primary";
}

export function resolveGeminiKeyPair(
  env: Record<string, string | undefined>,
  activeSlot: GeminiKeySlot,
): { apiKey: string; keySlot: GeminiKeySlot; fallbackApiKey?: string } {
  const primary = env.GEMINI_API_KEY?.trim() || "";
  const secondary = env.GEMINI_API_KEY_FALLBACK?.trim() || "";
  if (activeSlot === "secondary" && secondary) {
    return {
      apiKey: secondary,
      keySlot: "secondary",
      fallbackApiKey: primary && primary !== secondary ? primary : undefined,
    };
  }
  return {
    apiKey: primary,
    keySlot: "primary",
    fallbackApiKey: secondary && secondary !== primary ? secondary : undefined,
  };
}

export function shouldFailoverAIError(code: string): boolean {
  return code === "busy" || code === "provider_access";
}

export function shouldFailoverAudioError(code: string): boolean {
  return code === "busy" || code === "provider_auth";
}

export function slotLabelFr(slot: GeminiKeySlot): string {
  return slot === "primary" ? "Clé Gemini #1 (principale)" : "Clé Gemini #2 (secours)";
}

export function formatFailoverAlert(event: KeyFailoverEvent): { subject: string; body: string } {
  const fromLabel = slotLabelFr(event.fromSlot);
  const toLabel = slotLabelFr(event.toSlot);
  const serviceLabel = event.service === "audio" ? "Transcription audio" : "Génération texte IA";
  const reason = (event.detail || event.code || "quota/auth").slice(0, 120);

  const subject = `${ALERT_SUBJECT_PREFIX} ${fromLabel} épuisée — bascule vers ${toLabel}`;
  const body = [
    `${fromLabel} a rencontré une erreur bloquante (${reason}) sur le service « ${serviceLabel} » (modèle : ${event.model}).`,
    "",
    `Action automatique : le trafic a immédiatement basculé vers ${toLabel} afin de maintenir le service sans interruption.`,
    "",
    "Que faire ?",
    "- Vérifiez le quota et la facturation sur Google AI Studio.",
    "- Vous pouvez forcer la clé #1 ou la clé #2 à tout moment depuis /admin/budget.",
  ].join("\n");

  return { subject, body };
}

export type AiModelOverrides = {
  aiModel: string;
  aiFallbackModel: string;
  aiFastModel: string;
  transcriptionModel: string;
  transcriptionFallbackModel: string;
};

export const EMPTY_MODEL_OVERRIDES: AiModelOverrides = {
  aiModel: "",
  aiFallbackModel: "",
  aiFastModel: "",
  transcriptionModel: "",
  transcriptionFallbackModel: "",
};

const SINGLE_MODEL_RE = /^[a-zA-Z0-9._:/-]{1,120}$/;

export function isValidModelSpec(raw: string, allowCommaList = false): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  const parts = allowCommaList ? trimmed.split(",").map((p) => p.trim()) : [trimmed];
  if (parts.length === 0 || parts.length > 3) return false;
  return parts.every((part) => SINGLE_MODEL_RE.test(part) && !part.includes(".."));
}

function isCompatibleTextModelOverride(provider: string | undefined, modelListValue: string): boolean {
  const trimmed = modelListValue.trim();
  if (!trimmed) return false;
  if (provider?.trim() === "mistral") {
    // Ignore stale Gemini overrides persisted in ai_gemini_key_policy when Mistral is primary.
    const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.some((p) => /^gemini-/i.test(p))) return false;
  }
  return true;
}

export function mergeModelEnv(
  env: Record<string, string | undefined>,
  overrides: AiModelOverrides,
): Record<string, string | undefined> {
  const next: Record<string, string | undefined> = { ...env };
  const textProvider = env.AI_PROVIDER;
  if (isCompatibleTextModelOverride(textProvider, overrides.aiModel)) {
    next.AI_MODEL = overrides.aiModel.trim();
  }
  if (isCompatibleTextModelOverride(textProvider, overrides.aiFallbackModel)) {
    next.AI_FALLBACK_MODEL = overrides.aiFallbackModel.trim();
  }
  if (isCompatibleTextModelOverride(textProvider, overrides.aiFastModel)) {
    next.AI_FAST_MODEL = overrides.aiFastModel.trim();
  }
  if (overrides.transcriptionModel.trim()) next.TRANSCRIPTION_MODEL = overrides.transcriptionModel.trim();
  if (overrides.transcriptionFallbackModel.trim()) {
    next.TRANSCRIPTION_FALLBACK_MODEL = overrides.transcriptionFallbackModel.trim();
  }
  return next;
}
