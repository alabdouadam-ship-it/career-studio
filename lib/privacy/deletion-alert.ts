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
   */
  claimForRetry?: (
    entry: Pick<DeletionAlertRecord, "userId" | "revision" | "action">,
    owner: string,
    leaseToken: string,
    leaseSeconds?: number,
  ) => Promise<boolean>;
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
 * Bounded, retryable admin alert for GDPR deletion request/cancellation.
 * Persists pending/processing/delivered/failed status in `DeletionAlertStore` when provided.
 * Never throws and never alters the committed user request if mail fails;
 * database `account_deletion_requests` remains the primary source of truth.
 */
export async function deliverDeletionAdminAlert(args: {
  action: "request" | "cancel";
  userId: string;
  revision: number;
  mode: string;
  scheduledFor?: string | null;
  send: DeletionNotifySender;
  store?: DeletionAlertStore;
  logger?: (tag: string, fields: Record<string, unknown>) => void;
  /** When invoked by retryPendingDeletionAlerts after claiming a lease. */
  leaseToken?: string;
  skipRecordPending?: boolean;
}): Promise<DeletionNotifyResult> {
  const log = args.logger ?? safeLogError;
  const payload = buildDeletionNotifyPayload(args);
  let activeLeaseToken = args.leaseToken;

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
        reason: error instanceof Error ? error.message : "store_error",
        userRef: args.userId.slice(0, 8),
      });
    }
    if (!activeLeaseToken && args.store.claimForRetry) {
      const candidateToken = randomUUID();
      try {
        const claimed = await args.store.claimForRetry(
          { userId: args.userId, revision: args.revision, action: args.action },
          "direct-request",
          candidateToken,
          120,
        );
        if (claimed) activeLeaseToken = candidateToken;
      } catch {
        // Proceed best-effort if lease RPC is unavailable before migration.
      }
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
          await args.store
            .markDelivered({
              userId: args.userId,
              revision: args.revision,
              action: args.action,
              attempts,
              leaseToken: activeLeaseToken,
            })
            .catch(() => {});
        }
        return { delivered: true, attempts };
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
    await args.store
      .markFailed({
        userId: args.userId,
        revision: args.revision,
        action: args.action,
        attempts,
        reason: safeReason,
        leaseToken: activeLeaseToken,
      })
      .catch(() => {});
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
  return { delivered: false, attempts, reason: lastReason };
}

/**
 * Retries pending, failed, or lease-expired deletion admin alerts from the durable outbox.
 * - Uses an atomic lease (`claimForRetry`) with fencing token so concurrent workers never double-send.
 * - Distinguishes "current", "stale", and "unavailable" when checking `account_deletion_requests`:
 *   transient read errors NEVER supersede valid alerts.
 */
export async function retryPendingDeletionAlerts(args: {
  store: DeletionAlertStore;
  send: DeletionNotifySender;
  logger?: (tag: string, fields: Record<string, unknown>) => void;
  limit?: number;
  workerOwner?: string;
  leaseSeconds?: number;
}): Promise<{
  checked: number;
  delivered: number;
  failed: number;
  superseded: number;
  unavailable: number;
}> {
  const log = args.logger ?? safeLogError;
  const owner = args.workerOwner ?? `retry-${randomUUID().slice(0, 8)}`;
  const rows = await args.store.listPendingOrFailed(args.limit ?? 25);
  let delivered = 0;
  let failed = 0;
  let superseded = 0;
  let unavailable = 0;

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
      const claimed = await args.store.claimForRetry(
        { userId: row.userId, revision: row.revision, action: row.action },
        owner,
        leaseToken,
        args.leaseSeconds ?? 120,
      );
      if (!claimed) continue;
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

  return { checked: rows.length, delivered, failed, superseded, unavailable };
}

type SupabaseLikeClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc?: (fn: string, params?: Record<string, unknown>) => any;
};

/**
 * Supabase service-role backed durable store for `public.deletion_admin_alerts`.
 * Uses atomic lease RPCs (`upsert_deletion_admin_alert_pending`,
 * `claim_deletion_admin_alert`, `finish_deletion_admin_alert`) and degrades
 * cleanly if migrations have not been applied yet.
 */
export function createSupabaseDeletionAlertStore(db: SupabaseLikeClient): DeletionAlertStore {
  return {
    async recordPending(entry) {
      if (typeof db.rpc === "function") {
        const { error } = await db.rpc("upsert_deletion_admin_alert_pending", {
          p_user_id: entry.userId,
          p_revision: entry.revision,
          p_action: entry.action,
          p_mode: entry.mode,
          p_scheduled_for: entry.scheduledFor ?? null,
        });
        if (!error) return;
        if (error.code === "42P01") return;
        if (error.code !== "42883" && error.code !== "PGRST202") {
          throw new Error(error.message || "alert_upsert_failed");
        }
      }
      // Fallback when lease RPC is not yet deployed.
      const now = new Date().toISOString();
      if (entry.action === "cancel") {
        await db
          .from("deletion_admin_alerts")
          .update({ status: "superseded", updated_at: now })
          .eq("user_id", entry.userId)
          .lt("revision", entry.revision)
          .in("status", ["pending", "failed", "processing"]);
      }
      const { error } = await db.from("deletion_admin_alerts").upsert(
        {
          user_id: entry.userId,
          revision: entry.revision,
          action: entry.action,
          mode: entry.mode,
          scheduled_for: entry.scheduledFor ?? null,
          status: "pending",
          updated_at: now,
        },
        { onConflict: "user_id,revision,action" },
      );
      if (error && error.code !== "42P01") throw new Error(error.message || "alert_upsert_failed");
    },
    async markDelivered(entry) {
      if (entry.leaseToken && typeof db.rpc === "function") {
        const { data, error } = await db.rpc("finish_deletion_admin_alert", {
          p_user_id: entry.userId,
          p_revision: entry.revision,
          p_action: entry.action,
          p_token: entry.leaseToken,
          p_status: "delivered",
          p_attempts: entry.attempts,
          p_last_error: null,
        });
        if (!error) return Boolean(data);
        if (error.code !== "42883" && error.code !== "PGRST202") return false;
      }
      const now = new Date().toISOString();
      await db
        .from("deletion_admin_alerts")
        .update({
          status: "delivered",
          attempts: entry.attempts,
          last_error: null,
          delivered_at: now,
          updated_at: now,
        })
        .eq("user_id", entry.userId)
        .eq("revision", entry.revision)
        .eq("action", entry.action);
      return true;
    },
    async markFailed(entry) {
      const safeReason = redactForLog(entry.reason, 120);
      if (entry.leaseToken && typeof db.rpc === "function") {
        const { data, error } = await db.rpc("finish_deletion_admin_alert", {
          p_user_id: entry.userId,
          p_revision: entry.revision,
          p_action: entry.action,
          p_token: entry.leaseToken,
          p_status: "failed",
          p_attempts: entry.attempts,
          p_last_error: safeReason,
        });
        if (!error) return Boolean(data);
        if (error.code !== "42883" && error.code !== "PGRST202") return false;
      }
      const now = new Date().toISOString();
      await db
        .from("deletion_admin_alerts")
        .update({
          status: "failed",
          attempts: entry.attempts,
          last_error: safeReason,
          updated_at: now,
        })
        .eq("user_id", entry.userId)
        .eq("revision", entry.revision)
        .eq("action", entry.action);
      return true;
    },
    async markSuperseded(entry) {
      const now = new Date().toISOString();
      await db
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
      return true;
    },
    async listPendingOrFailed(limit) {
      const now = new Date().toISOString();
      const { data, error } = await db
        .from("deletion_admin_alerts")
        .select("user_id,revision,action,mode,scheduled_for,status,attempts,last_error,lease_owner,lease_token,lease_expires_at")
        .or(`status.in.(pending,failed),and(status.eq.processing,lease_expires_at.lt.${now})`)
        .order("updated_at", { ascending: true })
        .limit(limit);
      if (error || !Array.isArray(data)) return [];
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
      if (typeof db.rpc !== "function") return false;
      const { data, error } = await db.rpc("claim_deletion_admin_alert", {
        p_user_id: entry.userId,
        p_revision: entry.revision,
        p_action: entry.action,
        p_owner: owner,
        p_token: leaseToken,
        p_lease_seconds: leaseSeconds,
      });
      if (error) return false;
      return data === true;
    },
  };
}
