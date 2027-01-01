import { randomUUID } from "node:crypto";
import { redactForLog, safeLogError } from "../safe-log.ts";

export type DeletionNotifyPayload = {
  subject: string;
  body: string;
  ctaPath: string;
  ctaLabel: string;
  idempotencyKey: string;
};

export type DeletionNotifySender = (
  payload: DeletionNotifyPayload,
) => Promise<{ ok: true; id: string } | { ok: false; reason: string }>;

export type DeletionNotifyResult = {
  delivered: boolean;
  /** True when the mail provider accepted the email (even if DB finish recording failed). */
  providerAccepted?: boolean;
  /** True when the fenced DB finish update succeeded. */
  finishRecorded?: boolean;
  /** Set when sending was intentionally skipped because no valid lease was acquired. */
  skipped?: "lease_rejected" | "lease_unavailable";
  attempts: number;
  reason?: string;
};

export type DeletionAlertStatus =
  | "pending"
  | "processing"
  | "delivered"
  | "failed"
  | "superseded";

export type RequestCurrentness = "current" | "stale" | "unavailable";

export type LeaseClaimOutcome = "claimed" | "rejected" | "unavailable";

export type DeletionAlertRecord = {
  userId: string;
  revision: number;
  action: "request" | "cancel";
  mode: string;
  scheduledFor?: string | null;
  status: DeletionAlertStatus;
  attempts: number;
  lastError?: string | null;
  leaseOwner?: string | null;
  leaseToken?: string | null;
  leaseExpiresAt?: string | null;
};

export type DeletionAlertStore = {
  recordPending: (entry: {
    userId: string;
    revision: number;
    action: "request" | "cancel";
    mode: string;
    scheduledFor?: string | null;
  }) => Promise<void>;
  markDelivered: (entry: {
    userId: string;
    revision: number;
    action: "request" | "cancel";
    attempts: number;
    leaseToken?: string;
  }) => Promise<boolean | void>;
  markFailed: (entry: {
    userId: string;
    revision: number;
    action: "request" | "cancel";
    attempts: number;
    reason: string;
    leaseToken?: string;
  }) => Promise<boolean | void>;
  markSuperseded: (entry: {
    userId: string;
    revision: number;
    action: "request" | "cancel";
    leaseToken?: string;
  }) => Promise<boolean | void>;
  listPendingOrFailed: (limit: number) => Promise<DeletionAlertRecord[]>;
  /**
   * 3-state check:
   * - "current": request still matches (userId, revision, action).
   * - "stale": proven cancelled or superseded by a newer revision.
   * - "unavailable": transient read/DB error — MUST NOT supersede the alert.
   */
  isRequestStillCurrent: (
    entry: Pick<DeletionAlertRecord, "userId" | "revision" | "action">,
  ) => Promise<RequestCurrentness>;
  /**
   * Atomic lease claim transitioning eligible rows to 'processing' with a unique
   * fencing token and expiry so concurrent workers cannot double-send.
   * Returns:
   * - "claimed": this worker owns the lease and may send.
   * - "rejected": another worker holds the lease or row is already delivered/superseded -> MUST NOT send.
   * - "unavailable": transient RPC/DB error -> MUST NOT send; leave retryable.
   */
  claimForRetry?: (
    entry: Pick<DeletionAlertRecord, "userId" | "revision" | "action">,
    owner: string,
    leaseToken: string,
    leaseSeconds?: number,
  ) => Promise<LeaseClaimOutcome>;
  /**
   * Optional reconciliation hook that backfills missing outbox rows from
   * `account_deletion_requests` using a set-based SQL query BEFORE LIMIT.
   * Returns `{ ok: true, reconciled }` or `{ ok: false, reason }` (never turns read errors into 0).
   */
  reconcileMissingAlerts?: (
    limit?: number,
  ) => Promise<number | { ok: true; reconciled: number } | { ok: false; reason: string }>;
};

const NON_TRANSIENT_REASONS = new Set([
  "resend_not_configured",
  "admin_email_not_configured",
]);

function buildDeletionNotifyPayload(args: {
  action: "request" | "cancel";
  userId: string;
  revision: number;
  mode: string;
  scheduledFor?: string | null;
}): DeletionNotifyPayload {
  const isReq = args.action === "request";
  return {
    subject: isReq
      ? "[RGPD] Demande de suppression de compte"
      : "[RGPD] Annulation de demande de suppression",
    body: [
      `Action : ${args.action}`,
      `Identifiant compte : ${args.userId}`,
      `Révision : ${args.revision}`,
      `Mode purge automatique : ${args.mode}`,
      typeof args.scheduledFor === "string" && args.scheduledFor
        ? `Échéance prévue : ${args.scheduledFor}`
        : "",
      "",
      "Ouvrez la console Rétention & Purge (/admin/purge) pour suivre l’échéance et la procédure manuelle si nécessaire.",
    ]
      .filter(Boolean)
      .join("\n"),
    ctaPath: "/admin/purge",
    ctaLabel: "Ouvrir Rétention & Purge",
    idempotencyKey: `deletion-alert:${args.userId}:${args.revision}:${args.action}`,
  };
}

/**
 * Unified, lease-gated admin alert delivery for GDPR deletion requests/cancellations.
 * - Both direct (`/api/privacy/deletion`) and periodic (`retryPendingDeletionAlerts`)
 *   paths MUST acquire a valid lease before calling `send` whenever `store.claimForRetry`
 *   is configured.
 * - If lease claim is `"rejected"` or `"unavailable"`, stops immediately with 0 sends
 *   and 0 DB overwrites.
 * - Separates `providerAccepted` from `finishRecorded` so a lost lease or DB write
 *   failure is never misreported as `delivered: true`.
 * - Never throws and never alters the committed user deletion request.
 */
export async function deliverDeletionAdminAlert(args: {
  action: "request" | "cancel";
  userId: string;
  revision: number;
  mode: string;
  scheduledFor?: string | null;
  send: DeletionNotifySender;
  store?: DeletionAlertStore;
  /** When true (production route), refuses to send unleased if store initialization failed. */
  requireStore?: boolean;
  logger?: (tag: string, fields: Record<string, unknown>) => void;
  /** When invoked by retryPendingDeletionAlerts after claiming a lease. */
  leaseToken?: string;
  skipRecordPending?: boolean;
}): Promise<DeletionNotifyResult> {
  const log = args.logger ?? safeLogError;
  const payload = buildDeletionNotifyPayload(args);
  let activeLeaseToken = args.leaseToken;

  if (args.requireStore && !args.store) {
    log("PRIVACY_DELETION_ALERT_STORE_UNAVAILABLE", {
      action: args.action,
      revision: args.revision,
      reason: "store_missing",
      userRef: args.userId.slice(0, 8),
    });
    return {
      delivered: false,
      providerAccepted: false,
      finishRecorded: false,
      skipped: "lease_unavailable",
      attempts: 0,
      reason: "store_unavailable",
    };
  }

  if (args.store && !args.skipRecordPending) {
    try {
      await args.store.recordPending({
        userId: args.userId,
        revision: args.revision,
        action: args.action,
        mode: args.mode,
        scheduledFor: args.scheduledFor ?? null,
      });
    } catch (error) {
      log("PRIVACY_DELETION_ALERT_STORE", {
        action: args.action,
        revision: args.revision,
        stage: "record_pending",
        reason: redactForLog(error instanceof Error ? error.message : "store_error", 120),
        userRef: args.userId.slice(0, 8),
      });
      return {
        delivered: false,
        skipped: "lease_unavailable",
        attempts: 0,
        reason: "store_unavailable",
      };
    }

    if (!activeLeaseToken && args.store.claimForRetry) {
      const candidateToken = randomUUID();
      let claimOutcome: LeaseClaimOutcome = "unavailable";
      try {
        claimOutcome = await args.store.claimForRetry(
          { userId: args.userId, revision: args.revision, action: args.action },
          "direct-request",
          candidateToken,
          120,
        );
      } catch (error) {
        log("PRIVACY_DELETION_ALERT_LEASE_UNAVAILABLE", {
          action: args.action,
          revision: args.revision,
          stage: "direct_claim",
          reason: redactForLog(error instanceof Error ? error.message : "claim_exception", 120),
          userRef: args.userId.slice(0, 8),
        });
        return {
          delivered: false,
          skipped: "lease_unavailable",
          attempts: 0,
          reason: "lease_unavailable",
        };
      }

      if (claimOutcome === "rejected") {
        return {
          delivered: false,
          skipped: "lease_rejected",
          attempts: 0,
          reason: "lease_not_acquired",
        };
      }
      if (claimOutcome === "unavailable") {
        log("PRIVACY_DELETION_ALERT_LEASE_UNAVAILABLE", {
          action: args.action,
          revision: args.revision,
          stage: "direct_claim",
          reason: "rpc_unavailable",
          userRef: args.userId.slice(0, 8),
        });
        return {
          delivered: false,
          skipped: "lease_unavailable",
          attempts: 0,
          reason: "lease_unavailable",
        };
      }
      activeLeaseToken = candidateToken;
    }
  }

  let attempts = 0;
  let lastReason = "unknown";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    attempts = attempt;
    try {
      const res = await args.send(payload);
      if (res.ok) {
        if (args.store) {
          let finishRecorded = false;
          let finishReason = "finish_rejected";
          try {
            const recorded = await args.store.markDelivered({
              userId: args.userId,
              revision: args.revision,
              action: args.action,
              attempts,
              leaseToken: activeLeaseToken,
            });
            finishRecorded = recorded !== false;
          } catch (error) {
            finishRecorded = false;
            finishReason = error instanceof Error ? error.message : "finish_exception";
          }
          if (!finishRecorded) {
            log("PRIVACY_DELETION_ALERT_FINISH_FAILED", {
              action: args.action,
              revision: args.revision,
              attempts,
              providerAccepted: true,
              reason: redactForLog(finishReason, 120),
              userRef: args.userId.slice(0, 8),
            });
            return {
              delivered: false,
              providerAccepted: true,
              finishRecorded: false,
              attempts,
              reason: "finish_not_recorded",
            };
          }
        }
        return {
          delivered: true,
          providerAccepted: true,
          finishRecorded: Boolean(args.store),
          attempts,
        };
      }
      lastReason = res.reason || "send_failed";
      if (NON_TRANSIENT_REASONS.has(lastReason)) {
        break;
      }
    } catch (error) {
      lastReason = error instanceof Error ? error.message : "exception";
    }
  }

  const safeReason = redactForLog(lastReason, 120);
  if (args.store) {
    let finishRecorded = false;
    try {
      const recorded = await args.store.markFailed({
        userId: args.userId,
        revision: args.revision,
        action: args.action,
        attempts,
        reason: safeReason,
        leaseToken: activeLeaseToken,
      });
      finishRecorded = recorded !== false;
    } catch {
      finishRecorded = false;
    }
    if (!finishRecorded) {
      log("PRIVACY_DELETION_ALERT_FINISH_FAILED", {
        action: args.action,
        revision: args.revision,
        attempts,
        providerAccepted: false,
        reason: "mark_failed_rejected",
        userRef: args.userId.slice(0, 8),
      });
    }
  }

  log("PRIVACY_DELETION_NOTIFY", {
    action: args.action,
    revision: args.revision,
    mode: args.mode,
    delivered: false,
    attempts,
    reason: safeReason,
    userRef: args.userId.slice(0, 8),
  });
  return { delivered: false, providerAccepted: false, attempts, reason: lastReason };
}

async function runReconcileHook(
  store: DeletionAlertStore,
  limit: number,
  log: (tag: string, fields: Record<string, unknown>) => void,
): Promise<{ ok: true; reconciled: number } | { ok: false; reason: string }> {
  if (!store.reconcileMissingAlerts) return { ok: true, reconciled: 0 };
  try {
    const raw = await store.reconcileMissingAlerts(limit);
    if (typeof raw === "number") {
      return { ok: true, reconciled: Number.isFinite(raw) && raw >= 0 ? raw : 0 };
    }
    if (raw && typeof raw === "object" && raw.ok === true) {
      return { ok: true, reconciled: Number.isFinite(raw.reconciled) && raw.reconciled >= 0 ? raw.reconciled : 0 };
    }
    const reason = raw && typeof raw === "object" && "reason" in raw ? String(raw.reason || "reconcile_failed") : "reconcile_failed";
    log("PRIVACY_DELETION_ALERT_RECONCILE_ERROR", { reason: redactForLog(reason, 120) });
    return { ok: false, reason };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "reconcile_exception";
    log("PRIVACY_DELETION_ALERT_RECONCILE_ERROR", { reason: redactForLog(reason, 120) });
    return { ok: false, reason };
  }
}

/**
 * Runs ONLY missing-alert reconciliation (backfilling missing outbox rows without
 * sending any email), so admins can audit/review historical backfills before sending.
 */
export async function reconcileDeletionAlertsOnly(args: {
  store: DeletionAlertStore;
  limit?: number;
  logger?: (tag: string, fields: Record<string, unknown>) => void;
}): Promise<{ ok: boolean; reconciled: number; reason?: string }> {
  const log = args.logger ?? safeLogError;
  const res = await runReconcileHook(args.store, args.limit ?? 25, log);
  if (!res.ok) return { ok: false, reconciled: 0, reason: res.reason };
  return { ok: true, reconciled: res.reconciled };
}

/**
 * Retries pending, failed, or lease-expired deletion admin alerts from the durable outbox.
 * - Uses an atomic lease (`claimForRetry`) with fencing token so concurrent workers never double-send.
 * - Distinguishes "current", "stale", and "unavailable" when checking `account_deletion_requests`:
 *   transient read errors NEVER supersede valid alerts.
 * - Surfaces reconciliation failures honestly via `reconcileFailed` + `unavailable` (never silent 0).
 */
export async function retryPendingDeletionAlerts(args: {
  store: DeletionAlertStore;
  send: DeletionNotifySender;
  logger?: (tag: string, fields: Record<string, unknown>) => void;
  limit?: number;
  workerOwner?: string;
  leaseSeconds?: number;
  /** Set false when manual sending must NOT silently backfill unreviewed historical missing events. */
  includeReconcile?: boolean;
}): Promise<{
  checked: number;
  delivered: number;
  failed: number;
  superseded: number;
  unavailable: number;
  reconciled: number;
  reconcileFailed: boolean;
  listFailed: boolean;
}> {
  const log = args.logger ?? safeLogError;
  const owner = args.workerOwner ?? `retry-${randomUUID().slice(0, 8)}`;
  const shouldReconcile = args.includeReconcile !== false;
  const reconcileOutcome = shouldReconcile
    ? await runReconcileHook(args.store, args.limit ?? 25, log)
    : ({ ok: true as const, reconciled: 0 });
  const reconciled = reconcileOutcome.ok ? reconcileOutcome.reconciled : 0;
  const reconcileFailed = !reconcileOutcome.ok;
  let rows: DeletionAlertRecord[];
  try {
    rows = await args.store.listPendingOrFailed(args.limit ?? 25);
    if (!Array.isArray(rows)) {
      throw new Error("invalid_alert_list");
    }
  } catch (error) {
    log("PRIVACY_DELETION_ALERT_LIST_ERROR", {
      reason: redactForLog(error instanceof Error ? error.message : "list_error", 120),
    });
    return {
      checked: 0,
      delivered: 0,
      failed: 0,
      superseded: 0,
      unavailable: (reconcileFailed ? 1 : 0) + 1,
      reconciled,
      reconcileFailed,
      listFailed: true,
    };
  }
  let delivered = 0;
  let failed = 0;
  let superseded = 0;
  let unavailable = reconcileFailed ? 1 : 0;

  for (const row of rows) {
    if (row.status === "delivered" || row.status === "superseded") continue;

    const currentness = await args.store.isRequestStillCurrent({
      userId: row.userId,
      revision: row.revision,
      action: row.action,
    });

    if (currentness === "unavailable") {
      unavailable += 1;
      log("PRIVACY_DELETION_ALERT_CHECK", {
        action: row.action,
        revision: row.revision,
        status: "unavailable",
        userRef: row.userId.slice(0, 8),
      });
      continue;
    }

    if (currentness === "stale") {
      await args.store.markSuperseded({
        userId: row.userId,
        revision: row.revision,
        action: row.action,
      });
      superseded += 1;
      continue;
    }

    let leaseToken: string | undefined;
    if (args.store.claimForRetry) {
      leaseToken = randomUUID();
      let claimOutcome: LeaseClaimOutcome = "unavailable";
      try {
        claimOutcome = await args.store.claimForRetry(
          { userId: row.userId, revision: row.revision, action: row.action },
          owner,
          leaseToken,
          args.leaseSeconds ?? 120,
        );
      } catch {
        claimOutcome = "unavailable";
      }
      if (claimOutcome === "rejected") continue;
      if (claimOutcome === "unavailable") {
        unavailable += 1;
        log("PRIVACY_DELETION_ALERT_LEASE_UNAVAILABLE", {
          action: row.action,
          revision: row.revision,
          stage: "periodic_claim",
          userRef: row.userId.slice(0, 8),
        });
        continue;
      }
    }

    const res = await deliverDeletionAdminAlert({
      action: row.action,
      userId: row.userId,
      revision: row.revision,
      mode: row.mode,
      scheduledFor: row.scheduledFor ?? null,
      send: args.send,
      store: args.store,
      logger: log,
      leaseToken,
      skipRecordPending: true,
    });
    if (res.delivered) delivered += 1;
    else failed += 1;
  }

  return { checked: rows.length, delivered, failed, superseded, unavailable, reconciled, reconcileFailed, listFailed: false };
}

type SupabaseLikeClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc?: (fn: string, params?: Record<string, unknown>) => any;
};

/**
 * Supabase service-role backed durable store for `public.deletion_admin_alerts`.
 * Enforces fenced lease RPCs (`upsert_deletion_admin_alert_pending`,
 * `claim_deletion_admin_alert`, `finish_deletion_admin_alert`) and NEVER performs
 * an unfenced overwrite when a lease token is missing or rejected.
 */
export function createSupabaseDeletionAlertStore(db: SupabaseLikeClient): DeletionAlertStore {
  return {
    async recordPending(entry) {
      if (typeof db.rpc !== "function") {
        throw new Error("rpc_unavailable");
      }
      const { error } = await db.rpc("upsert_deletion_admin_alert_pending", {
        p_user_id: entry.userId,
        p_revision: entry.revision,
        p_action: entry.action,
        p_mode: entry.mode,
        p_scheduled_for: entry.scheduledFor ?? null,
      });
      if (error) {
        throw new Error(error.code || error.message || "alert_upsert_failed");
      }
    },
    async markDelivered(entry) {
      if (!entry.leaseToken || typeof db.rpc !== "function") {
        return false;
      }
      const { data, error } = await db.rpc("finish_deletion_admin_alert", {
        p_user_id: entry.userId,
        p_revision: entry.revision,
        p_action: entry.action,
        p_token: entry.leaseToken,
        p_status: "delivered",
        p_attempts: entry.attempts,
        p_last_error: null,
      });
      if (error) return false;
      return data === true;
    },
    async markFailed(entry) {
      if (!entry.leaseToken || typeof db.rpc !== "function") {
        return false;
      }
      const safeReason = redactForLog(entry.reason, 120);
      const { data, error } = await db.rpc("finish_deletion_admin_alert", {
        p_user_id: entry.userId,
        p_revision: entry.revision,
        p_action: entry.action,
        p_token: entry.leaseToken,
        p_status: "failed",
        p_attempts: entry.attempts,
        p_last_error: safeReason,
      });
      if (error) return false;
      return data === true;
    },
    async markSuperseded(entry) {
      const now = new Date().toISOString();
      const { error } = await db
        .from("deletion_admin_alerts")
        .update({
          status: "superseded",
          lease_owner: null,
          lease_token: null,
          lease_expires_at: null,
          updated_at: now,
        })
        .eq("user_id", entry.userId)
        .eq("revision", entry.revision)
        .eq("action", entry.action)
        .in("status", ["pending", "failed", "processing"]);
      return !error;
    },
    async listPendingOrFailed(limit) {
      const now = new Date().toISOString();
      const { data, error } = await db
        .from("deletion_admin_alerts")
        .select("user_id,revision,action,mode,scheduled_for,status,attempts,last_error,lease_owner,lease_token,lease_expires_at")
        .or(`status.in.(pending,failed),and(status.eq.processing,lease_expires_at.lt.${now})`)
        .order("updated_at", { ascending: true })
        .limit(limit);
      if (error || !Array.isArray(data)) {
        const raw =
          error && typeof error === "object" && "message" in error
            ? String((error as { message?: unknown }).message || "alert_list_read_error")
            : "invalid_alert_list_response";
        throw new Error(redactForLog(raw, 120));
      }
      return data.map((row: Record<string, unknown>) => ({
        userId: String(row.user_id),
        revision: Number(row.revision ?? 0),
        action: row.action === "cancel" ? "cancel" : "request",
        mode: String(row.mode ?? "simulation"),
        scheduledFor: typeof row.scheduled_for === "string" ? row.scheduled_for : null,
        status: (row.status as DeletionAlertStatus) ?? "pending",
        attempts: Number(row.attempts ?? 0),
        lastError: typeof row.last_error === "string" ? row.last_error : null,
        leaseOwner: typeof row.lease_owner === "string" ? row.lease_owner : null,
        leaseToken: typeof row.lease_token === "string" ? row.lease_token : null,
        leaseExpiresAt: typeof row.lease_expires_at === "string" ? row.lease_expires_at : null,
      }));
    },
    async isRequestStillCurrent(entry) {
      const { data, error } = await db
        .from("account_deletion_requests")
        .select("revision,cancelled_at")
        .eq("user_id", entry.userId)
        .maybeSingle();
      if (error) return "unavailable";
      if (!data) return "stale";
      const currentRevision = Number(data.revision ?? 0);
      const isCancelled = Boolean(data.cancelled_at);
      if (currentRevision !== entry.revision) return "stale";
      if (entry.action === "request" && isCancelled) return "stale";
      return "current";
    },
    async claimForRetry(entry, owner, leaseToken, leaseSeconds = 120) {
      if (typeof db.rpc !== "function") return "unavailable";
      const { data, error } = await db.rpc("claim_deletion_admin_alert", {
        p_user_id: entry.userId,
        p_revision: entry.revision,
        p_action: entry.action,
        p_owner: owner,
        p_token: leaseToken,
        p_lease_seconds: leaseSeconds,
      });
      if (error) return "unavailable";
      return data === true ? "claimed" : "rejected";
    },
    async reconcileMissingAlerts(limit = 25) {
      if (typeof db.rpc !== "function") {
        return { ok: false, reason: "rpc_unavailable" };
      }
      const { data, error } = await db.rpc("reconcile_missing_deletion_alerts", {
        p_limit: limit,
        p_mode: process.env.ACCOUNT_PURGE_ENABLED === "true" ? "enabled" : "simulation",
      });
      if (error) {
        const msg =
          typeof error === "object" && error !== null && "message" in error
            ? String((error as { message?: unknown }).message || "reconcile_rpc_error")
            : "reconcile_rpc_error";
        return { ok: false, reason: redactForLog(msg, 120) };
      }
      if (typeof data !== "number" || !Number.isFinite(data) || data < 0) {
        return { ok: false, reason: "invalid_rpc_response" };
      }
      return { ok: true, reconciled: Math.floor(data) };
    },
  };
}
