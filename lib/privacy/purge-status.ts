import { redactForLog, safeLogError } from "../safe-log.ts";

/** Maximum number of deletion admin alerts processed in a single manual retry/backfill batch. */
export const RETRY_ALERTS_BATCH_LIMIT = 25;

export type PurgeDisabledReason =
  | "none"
  | "service_flag_off"
  | "db_policy_off"
  | "both_off";

export type PurgeStatusSummary = {
  serviceFlagEnabled: boolean;
  policyEnabled: boolean;
  enabled: boolean;
  executionMode: "manual_confirmed" | "simulation";
  disabledReason: PurgeDisabledReason;
};

/**
 * Resolves the effective account purge execution mode from the two independent gates:
 * 1) Cloud Run service environment flag (`ACCOUNT_PURGE_ENABLED === "true"`)
 * 2) Supabase database policy (`public.purge_policy.enabled === true`)
 * Both gates must be enabled for manual per-account deletion in `/admin/purge`.
 */
export function resolvePurgeStatus(
  serviceFlagEnabled: boolean,
  policyEnabled: boolean,
): PurgeStatusSummary {
  const enabled = Boolean(serviceFlagEnabled && policyEnabled);
  const disabledReason: PurgeDisabledReason = enabled
    ? "none"
    : !serviceFlagEnabled && !policyEnabled
      ? "both_off"
      : !serviceFlagEnabled
        ? "service_flag_off"
        : "db_policy_off";
  return {
    serviceFlagEnabled: Boolean(serviceFlagEnabled),
    policyEnabled: Boolean(policyEnabled),
    enabled,
    executionMode: enabled ? "manual_confirmed" : "simulation",
    disabledReason,
  };
}

export type FailedAlertsStatus =
  | { status: "ok"; count: number }
  | { status: "unavailable" };

/**
 * Distinguishes a confirmed zero count of failed admin deletion alerts from a
 * read/database error. Never returns `0` when reading the outbox fails.
 */
export function resolveFailedAlertsStatus(
  result: { count?: number | null; error?: unknown },
  logger: (tag: string, fields: Record<string, unknown>) => void = safeLogError,
): FailedAlertsStatus {
  if (result.error) {
    const rawReason =
      typeof result.error === "object" && result.error !== null && "code" in result.error
        ? String((result.error as { code?: unknown; message?: unknown }).code || (result.error as { message?: unknown }).message || "read_error")
        : result.error instanceof Error
          ? result.error.message
          : String(result.error);
    logger("ADMIN_PURGE_ALERTS_READ", {
      status: "unavailable",
      reason: redactForLog(rawReason, 120),
    });
    return { status: "unavailable" };
  }
  const count = typeof result.count === "number" && Number.isFinite(result.count) && result.count >= 0 ? result.count : 0;
  return { status: "ok", count };
}

export type AlertHealthStatus =
  | {
      status: "ok";
      pendingOrFailed: number;
      expiredProcessing: number;
      missingAlerts: number;
      missingActive: number;
      missingCancellations: number;
      actionableTotal: number;
    }
  | { status: "unavailable" };

function safeNonNegInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.floor(value);
  return null;
}

/**
 * Resolves granular admin deletion-alert outbox health from `admin_deletion_alerts_health()`
 * without ever turning a read/RPC error into a false zero.
 */
export function resolveAlertHealthStatus(
  result: { data?: Record<string, unknown> | null; error?: unknown },
  logger: (tag: string, fields: Record<string, unknown>) => void = safeLogError,
): AlertHealthStatus {
  if (result.error || !result.data || typeof result.data !== "object") {
    const rawReason =
      result.error && typeof result.error === "object" && "code" in result.error
        ? String((result.error as { code?: unknown; message?: unknown }).code || (result.error as { message?: unknown }).message || "read_error")
        : result.error instanceof Error
          ? result.error.message
          : result.error
            ? String(result.error)
            : "invalid_health_payload";
    logger("ADMIN_PURGE_ALERTS_READ", {
      status: "unavailable",
      reason: redactForLog(rawReason, 120),
    });
    return { status: "unavailable" };
  }
  const pendingOrFailed = safeNonNegInt(result.data.pending_or_failed);
  const expiredProcessing = safeNonNegInt(result.data.expired_processing);
  const missingAlerts = safeNonNegInt(result.data.missing_alerts);
  const missingActive = safeNonNegInt(result.data.missing_active) ?? 0;
  const missingCancellations = safeNonNegInt(result.data.missing_cancellations) ?? 0;
  if (pendingOrFailed === null || expiredProcessing === null || missingAlerts === null) {
    logger("ADMIN_PURGE_ALERTS_READ", {
      status: "unavailable",
      reason: "malformed_health_counts",
    });
    return { status: "unavailable" };
  }
  return {
    status: "ok",
    pendingOrFailed,
    expiredProcessing,
    missingAlerts,
    missingActive,
    missingCancellations,
    actionableTotal: pendingOrFailed + expiredProcessing + missingAlerts,
  };
}
