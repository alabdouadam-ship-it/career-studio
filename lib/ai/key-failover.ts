import "server-only";
import { randomUUID } from "node:crypto";
import { pointsDb } from "@/lib/points/server";
import { notifyAdminEmail } from "@/lib/email";
import { getRuntimeSecret, getRuntimeSecretEntry, getRuntimeSecretMeta } from "@/lib/runtime-secrets";
import { detectStripeMode, type StripeMode } from "@/lib/stripe-shared";
import type { SecretSource } from "@/lib/runtime-secrets-shared";
import {
  ALERT_SUBJECT_PREFIX,
  EMPTY_MODEL_OVERRIDES,
  formatFailoverAlert,
  mergeModelEnv,
  resolveGeminiKeyPair,
  slotLabelFr,
  type AiModelOverrides,
  type GeminiKeySlot,
  type KeyFailoverEvent,
} from "./key-failover-shared";

export type GeminiKeyPolicyState = {
  activeKey: GeminiKeySlot;
  lastFailoverAt: string | null;
  lastFailoverFrom: GeminiKeySlot | null;
  lastFailoverReason: string;
  updatedAt: string | null;
  primaryConfigured: boolean;
  secondaryConfigured: boolean;
  primaryVersion: string | null;
  secondaryVersion: string | null;
  primarySource: SecretSource;
  secondarySource: SecretSource;
  resendConfigured: boolean;
  resendVersion: string | null;
  adminAlertEmail: string;
  stripeConfigured: boolean;
  stripeMode: StripeMode;
  stripeVersion: string | null;
  stripeWebhookConfigured: boolean;
  models: AiModelOverrides;
  effectiveModels: AiModelOverrides;
};

const CACHE_TTL_MS = 15_000;
const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

let cachedActiveKey: GeminiKeySlot = "primary";
let cachedModels: AiModelOverrides = { ...EMPTY_MODEL_OVERRIDES };
let cachedAt = 0;
const lastAlertBySlot: Record<GeminiKeySlot, number> = { primary: 0, secondary: 0 };

function setCachedActiveKey(slot: GeminiKeySlot) {
  cachedActiveKey = slot;
  cachedAt = Date.now();
}

function setCachedModels(models: AiModelOverrides) {
  cachedModels = { ...models };
  cachedAt = Date.now();
}

function effectiveModelsFor(overrides: AiModelOverrides): AiModelOverrides {
  const merged = mergeModelEnv(process.env, overrides);
  return {
    aiModel: merged.AI_MODEL?.trim() ?? "",
    aiFallbackModel: merged.AI_FALLBACK_MODEL?.trim() ?? "",
    aiFastModel: merged.AI_FAST_MODEL?.trim() ?? "",
    transcriptionModel: merged.TRANSCRIPTION_MODEL?.trim() ?? "",
    transcriptionFallbackModel: merged.TRANSCRIPTION_FALLBACK_MODEL?.trim() ?? "",
  };
}

export async function getGeminiKeyPolicyState(): Promise<GeminiKeyPolicyState> {
  const [primaryMeta, secondaryMeta, resendMeta, stripeKeyEntry, stripeWebhookMeta] = await Promise.all([
    getRuntimeSecretMeta("GEMINI_API_KEY"),
    getRuntimeSecretMeta("GEMINI_API_KEY_FALLBACK"),
    getRuntimeSecretMeta("RESEND_API_KEY"),
    getRuntimeSecretEntry("STRIPE_SECRET_KEY"),
    getRuntimeSecretMeta("STRIPE_WEBHOOK_SECRET"),
  ]);
  const stripeMode = detectStripeMode(stripeKeyEntry.value);
  const keyMetaFields = {
    primaryConfigured: primaryMeta.configured,
    secondaryConfigured: secondaryMeta.configured,
    primaryVersion: primaryMeta.version,
    secondaryVersion: secondaryMeta.version,
    primarySource: primaryMeta.source,
    secondarySource: secondaryMeta.source,
    resendConfigured: resendMeta.configured,
    resendVersion: resendMeta.version,
    adminAlertEmail: process.env.ADMIN_ALERT_EMAIL?.trim() || "",
    stripeConfigured: stripeMode !== "off",
    stripeMode,
    stripeVersion: stripeKeyEntry.meta.version,
    stripeWebhookConfigured: stripeWebhookMeta.configured,
  };
  try {
    const db = pointsDb();
    const full = await db
      .from("ai_gemini_key_policy")
      .select(
        "active_key,last_failover_at,last_failover_from,last_failover_reason,updated_at,ai_model,ai_fallback_model,ai_fast_model,transcription_model,transcription_fallback_model",
      )
      .eq("id", true)
      .single();

    if (!full.error && full.data) {
      const data = full.data;
      const activeKey: GeminiKeySlot = data.active_key === "secondary" ? "secondary" : "primary";
      const models: AiModelOverrides = {
        aiModel: typeof data.ai_model === "string" ? data.ai_model.trim() : "",
        aiFallbackModel: typeof data.ai_fallback_model === "string" ? data.ai_fallback_model.trim() : "",
        aiFastModel: typeof data.ai_fast_model === "string" ? data.ai_fast_model.trim() : "",
        transcriptionModel: typeof data.transcription_model === "string" ? data.transcription_model.trim() : "",
        transcriptionFallbackModel:
          typeof data.transcription_fallback_model === "string" ? data.transcription_fallback_model.trim() : "",
      };
      setCachedActiveKey(activeKey);
      setCachedModels(models);
      return {
        activeKey,
        lastFailoverAt: typeof data.last_failover_at === "string" ? data.last_failover_at : null,
        lastFailoverFrom:
          data.last_failover_from === "primary" || data.last_failover_from === "secondary"
            ? data.last_failover_from
            : null,
        lastFailoverReason: typeof data.last_failover_reason === "string" ? data.last_failover_reason : "",
        updatedAt: typeof data.updated_at === "string" ? data.updated_at : null,
        ...keyMetaFields,
        models,
        effectiveModels: effectiveModelsFor(models),
      };
    }

    // Fallback when 20261116130000_ai_runtime_models.sql has not been applied yet.
    const basic = await db
      .from("ai_gemini_key_policy")
      .select("active_key,last_failover_at,last_failover_from,last_failover_reason,updated_at")
      .eq("id", true)
      .single();

    if (!basic.error && basic.data) {
      const data = basic.data;
      const activeKey: GeminiKeySlot = data.active_key === "secondary" ? "secondary" : "primary";
      setCachedActiveKey(activeKey);
      return {
        activeKey,
        lastFailoverAt: typeof data.last_failover_at === "string" ? data.last_failover_at : null,
        lastFailoverFrom:
          data.last_failover_from === "primary" || data.last_failover_from === "secondary"
            ? data.last_failover_from
            : null,
        lastFailoverReason: typeof data.last_failover_reason === "string" ? data.last_failover_reason : "",
        updatedAt: typeof data.updated_at === "string" ? data.updated_at : null,
        ...keyMetaFields,
        models: { ...cachedModels },
        effectiveModels: effectiveModelsFor(cachedModels),
      };
    }
  } catch {
    // Graceful fallback when migration is not applied yet.
  }
  return {
    activeKey: cachedActiveKey,
    lastFailoverAt: null,
    lastFailoverFrom: null,
    lastFailoverReason: "",
    updatedAt: null,
    ...keyMetaFields,
    models: { ...cachedModels },
    effectiveModels: effectiveModelsFor(cachedModels),
  };
}

async function getActiveSlotFast(): Promise<GeminiKeySlot> {
  if (Date.now() - cachedAt < CACHE_TTL_MS) return cachedActiveKey;
  const state = await getGeminiKeyPolicyState();
  return state.activeKey;
}

export async function getRuntimeAiEnv(): Promise<Record<string, string | undefined>> {
  if (Date.now() - cachedAt >= CACHE_TTL_MS) {
    await getGeminiKeyPolicyState();
  }
  return mergeModelEnv(process.env, cachedModels);
}

export async function setAiModelOverrides(models: AiModelOverrides): Promise<GeminiKeyPolicyState> {
  const clean: AiModelOverrides = {
    aiModel: models.aiModel.trim(),
    aiFallbackModel: models.aiFallbackModel.trim(),
    aiFastModel: models.aiFastModel.trim(),
    transcriptionModel: models.transcriptionModel.trim(),
    transcriptionFallbackModel: models.transcriptionFallbackModel.trim(),
  };
  setCachedModels(clean);
  try {
    await pointsDb()
      .from("ai_gemini_key_policy")
      .upsert(
        {
          id: true,
          ai_model: clean.aiModel,
          ai_fallback_model: clean.aiFallbackModel,
          ai_fast_model: clean.aiFastModel,
          transcription_model: clean.transcriptionModel,
          transcription_fallback_model: clean.transcriptionFallbackModel,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      );
  } catch {
    // Keep in-memory overrides if migration is pending.
  }
  return getGeminiKeyPolicyState();
}

export async function setGeminiActiveKey(slot: GeminiKeySlot): Promise<GeminiKeyPolicyState> {
  setCachedActiveKey(slot);
  try {
    await pointsDb()
      .from("ai_gemini_key_policy")
      .upsert(
        { id: true, active_key: slot, updated_at: new Date().toISOString() },
        { onConflict: "id" },
      );
  } catch {
    // Keep in-memory override if table does not exist yet.
  }
  return getGeminiKeyPolicyState();
}

export async function applyActiveGeminiKey<
  T extends { provider: string; apiKey: string; fallbackApiKey?: string; keySlot?: GeminiKeySlot },
>(config: T): Promise<T> {
  if (config.provider !== "gemini") return config;
  const [primaryKey, secondaryKey, activeSlot] = await Promise.all([
    getRuntimeSecret("GEMINI_API_KEY"),
    getRuntimeSecret("GEMINI_API_KEY_FALLBACK"),
    getActiveSlotFast(),
  ]);
  const pair = resolveGeminiKeyPair(
    { GEMINI_API_KEY: primaryKey || config.apiKey, GEMINI_API_KEY_FALLBACK: secondaryKey },
    activeSlot,
  );
  if (!pair.apiKey) return config;
  return {
    ...config,
    apiKey: pair.apiKey,
    keySlot: pair.keySlot,
    fallbackApiKey: pair.fallbackApiKey,
  };
}

async function sendResendAlertEmail(subject: string, body: string): Promise<void> {
  await notifyAdminEmail({
    subject,
    body,
    ctaPath: "/admin/budget",
    ctaLabel: "Ouvrir /admin/budget",
  });
}

export async function handleGeminiKeyFailover(event: KeyFailoverEvent): Promise<void> {
  const nowIso = new Date().toISOString();
  setCachedActiveKey(event.toSlot);

  console.error(
    "[AI_KEY_FAILOVER]",
    JSON.stringify({
      service: event.service,
      provider: event.provider,
      model: event.model,
      fromSlot: event.fromSlot,
      toSlot: event.toSlot,
      code: event.code,
      detail: event.detail,
    }),
  );

  // Persist active key flip so all Cloud Run instances switch immediately.
  try {
    await pointsDb()
      .from("ai_gemini_key_policy")
      .upsert(
        {
          id: true,
          active_key: event.toSlot,
          last_failover_at: nowIso,
          last_failover_from: event.fromSlot,
          last_failover_reason: (event.detail || event.code).slice(0, 200),
          updated_at: nowIso,
        },
        { onConflict: "id" },
      );
  } catch {
    // Non-blocking if migration is pending.
  }

  // Deduplicate alerts per exhausted slot over a 6-hour window.
  const nowMs = Date.now();
  if (nowMs - lastAlertBySlot[event.fromSlot] < ALERT_COOLDOWN_MS) return;

  const { subject, body } = formatFailoverAlert(event);
  const slotMarker = `${ALERT_SUBJECT_PREFIX} ${slotLabelFr(event.fromSlot)}%`;
  const sixHoursAgoIso = new Date(nowMs - ALERT_COOLDOWN_MS).toISOString();

  try {
    const db = pointsDb();
    const recent = await db
      .from("direct_messages")
      .select("id")
      .ilike("subject", slotMarker)
      .gte("created_at", sixHoursAgoIso)
      .limit(1);

    if (!recent.error && (recent.data?.length ?? 0) > 0) {
      lastAlertBySlot[event.fromSlot] = nowMs;
      return;
    }

    lastAlertBySlot[event.fromSlot] = nowMs;

    // Channel 1: Immediate in-app critical direct message to all admins.
    const listed = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const adminIds = (listed.data?.users ?? [])
      .filter((u) => u.app_metadata?.role === "admin")
      .map((u) => u.id);

    if (adminIds.length > 0) {
      const batchId = randomUUID();
      await db.from("direct_messages").insert(
        adminIds.map((recipient_id) => ({
          batch_id: batchId,
          recipient_id,
          sender_id: null,
          subject,
          body,
          tone: "critical",
        })),
      );
    }
  } catch {
    // Alert delivery must never break AI requests.
  }

  // Channel 2: Resend email hook (activates automatically once configured).
  try {
    await sendResendAlertEmail(subject, body);
  } catch {
    // Ignore email errors during failover.
  }
}
