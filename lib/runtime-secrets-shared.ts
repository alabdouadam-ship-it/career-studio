export type RuntimeSecretKey =
  | "GEMINI_API_KEY"
  | "GEMINI_API_KEY_FALLBACK"
  | "MISTRAL_API_KEY"
  | "RESEND_API_KEY"
  | "STRIPE_SECRET_KEY"
  | "STRIPE_WEBHOOK_SECRET";

export type SecretSource = "secret_manager" | "env" | "missing";

export type SecretMeta = {
  configured: boolean;
  source: SecretSource;
  version: string | null;
};

export const DEFAULT_SECRET_NAMES: Record<RuntimeSecretKey, string> = {
  GEMINI_API_KEY: "career-studio-gemini-api-key",
  GEMINI_API_KEY_FALLBACK: "career-studio-gemini-api-key-fallback",
  MISTRAL_API_KEY: "career-studio-mistral-api-key",
  RESEND_API_KEY: "career-studio-resend-api-key",
  STRIPE_SECRET_KEY: "career-studio-stripe-secret-key",
  STRIPE_WEBHOOK_SECRET: "career-studio-stripe-webhook-secret",
};

const SECRET_NAME_RE = /^[a-zA-Z0-9_-]{1,120}$/;

export function resolveSecretName(
  key: RuntimeSecretKey,
  env: Record<string, string | undefined>,
): string {
  const override = env[`SECRET_NAME_${key}`]?.trim();
  if (override && SECRET_NAME_RE.test(override)) return override;
  return DEFAULT_SECRET_NAMES[key];
}

export function parseSecretVersion(resourceName: string | undefined): string | null {
  if (!resourceName) return null;
  const match = resourceName.match(/\/versions\/([a-zA-Z0-9_-]+)$/);
  return match ? match[1] : null;
}

export function decodeSecretPayload(base64Data: string | undefined): string {
  if (!base64Data) return "";
  try {
    return Buffer.from(base64Data, "base64").toString("utf8").trim();
  } catch {
    return "";
  }
}
