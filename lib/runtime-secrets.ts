import "server-only";
import {
  decodeSecretPayload,
  parseSecretVersion,
  resolveSecretName,
  type RuntimeSecretKey,
  type SecretMeta,
} from "./runtime-secrets-shared";

type CachedSecret = {
  value: string;
  meta: SecretMeta;
  fetchedAt: number;
};

const CACHE_TTL_MS = 5 * 60 * 1000;
const PROJECT_ID_RE = /^[a-z0-9-]{4,64}$/;

const secretCache = new Map<RuntimeSecretKey, CachedSecret>();
let cachedToken: { token: string; expiresAt: number } | null = null;
let metadataUnavailableUntil = 0;

function secretManagerProject(): string | null {
  const project = process.env.GCP_SECRET_MANAGER_PROJECT?.trim();
  if (!project || !PROJECT_ID_RE.test(project)) return null;
  return project;
}

async function fetchMetadataAccessToken(force = false): Promise<string | null> {
  const now = Date.now();
  if (!force && cachedToken && now < cachedToken.expiresAt - 60_000) {
    return cachedToken.token;
  }
  if (!force && now < metadataUnavailableUntil) {
    return null;
  }
  try {
    const res = await fetch(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      {
        headers: { "Metadata-Flavor": "Google" },
        signal: AbortSignal.timeout(1500),
        cache: "no-store",
      },
    );
    if (!res.ok) {
      metadataUnavailableUntil = now + CACHE_TTL_MS;
      return null;
    }
    const json = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof json.access_token !== "string" || !json.access_token.trim()) {
      metadataUnavailableUntil = now + CACHE_TTL_MS;
      return null;
    }
    const expiresIn = typeof json.expires_in === "number" && json.expires_in > 60 ? json.expires_in : 300;
    cachedToken = { token: json.access_token, expiresAt: now + expiresIn * 1000 };
    metadataUnavailableUntil = 0;
    return cachedToken.token;
  } catch {
    metadataUnavailableUntil = now + CACHE_TTL_MS;
    return null;
  }
}

async function fetchLatestFromSecretManager(
  key: RuntimeSecretKey,
  forceToken = false,
): Promise<{ value: string; version: string | null } | null> {
  const project = secretManagerProject();
  if (!project) return null;
  const token = await fetchMetadataAccessToken(forceToken);
  if (!token) return null;

  const secretName = resolveSecretName(key, process.env);
  const url = `https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(project)}/secrets/${encodeURIComponent(secretName)}/versions/latest:access`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { name?: string; payload?: { data?: string } };
    const value = decodeSecretPayload(json.payload?.data);
    if (!value) return null;
    return { value, version: parseSecretVersion(json.name) };
  } catch {
    return null;
  }
}

export async function getRuntimeSecretEntry(
  key: RuntimeSecretKey,
  options: { force?: boolean } = {},
): Promise<{ value: string; meta: SecretMeta }> {
  const now = Date.now();
  const cached = secretCache.get(key);
  if (!options.force && cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return { value: cached.value, meta: cached.meta };
  }

  const fromSm = await fetchLatestFromSecretManager(key, Boolean(options.force));
  if (fromSm) {
    const entry: CachedSecret = {
      value: fromSm.value,
      meta: { configured: true, source: "secret_manager", version: fromSm.version },
      fetchedAt: now,
    };
    secretCache.set(key, entry);
    return { value: entry.value, meta: entry.meta };
  }

  const envValue = process.env[key]?.trim() || "";
  const entry: CachedSecret = {
    value: envValue,
    meta: {
      configured: Boolean(envValue),
      source: envValue ? "env" : "missing",
      version: null,
    },
    fetchedAt: now,
  };
  secretCache.set(key, entry);
  return { value: entry.value, meta: entry.meta };
}

export async function getRuntimeSecret(key: RuntimeSecretKey): Promise<string> {
  return (await getRuntimeSecretEntry(key)).value;
}

export async function getRuntimeSecretMeta(key: RuntimeSecretKey): Promise<SecretMeta> {
  return (await getRuntimeSecretEntry(key)).meta;
}

export async function reloadRuntimeSecrets(): Promise<Record<RuntimeSecretKey, SecretMeta>> {
  secretCache.clear();
  cachedToken = null;
  metadataUnavailableUntil = 0;

  const keys: RuntimeSecretKey[] = [
    "GEMINI_API_KEY",
    "GEMINI_API_KEY_FALLBACK",
    "MISTRAL_API_KEY",
    "RESEND_API_KEY",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
  ];
  const results = await Promise.all(keys.map((key) => getRuntimeSecretEntry(key, { force: true })));
  return {
    GEMINI_API_KEY: results[0].meta,
    GEMINI_API_KEY_FALLBACK: results[1].meta,
    MISTRAL_API_KEY: results[2].meta,
    RESEND_API_KEY: results[3].meta,
    STRIPE_SECRET_KEY: results[4].meta,
    STRIPE_WEBHOOK_SECRET: results[5].meta,
  };
}
