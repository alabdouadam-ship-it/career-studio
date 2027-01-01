import { redactForLog, safeLogError } from "../safe-log.ts";

export type DeletionNotifyPayload = {
  subject: string;
  body: string;
  ctaPath: string;
  ctaLabel: string;
};

export type DeletionNotifySender = (
  payload: DeletionNotifyPayload,
) => Promise<{ ok: true; id: string } | { ok: false; reason: string }>;

export type DeletionNotifyResult = {
  delivered: boolean;
  attempts: number;
  reason?: string;
};

export type DeletionAlertStatus = "pending" | "delivered" | "failed" | "superseded";

export type DeletionAlertRecord = {
  userId: string;
  revision: number;
  action: "request" | "cancel";
  mode: string;
  scheduledFor?: string | null;
  status: DeletionAlertStatus;
  attempts: number;
  lastError?: string | null;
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
  }) => Promise<void>;
  markFailed: (entry: {
    userId: string;
    revision: number;
    action: "request" | "cancel";
    attempts: number;
    reason: string;
  }) => Promise<void>;
  markSuperseded: (entry: {
    userId: string;
    revision: number;
    action: "request" | "cancel";
  }) => Promise<void>;
  listPendingOrFailed: (limit: number) => Promise<DeletionAlertRecord[]>;
  isRequestStillCurrent: (entry: Pick<DeletionAlertRecord, "userId" | "revision" | "action">) => Promise<boolean>;
  /**
   * Optional atomic claim guard preventing two concurrent retry workers from
   * dispatching duplicate emails for the same outbox row.
   */
  claimForRetry?: (entry: Pick<DeletionAlertRecord, "userId" | "revision" | "action">) => Promise<boolean>;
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
  };
}

/**
 * Bounded, retryable admin alert for GDPR deletion request/cancellation.
 * Persists pending/delivered/failed status in `DeletionAlertStore` when provided.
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
}): Promise<DeletionNotifyResult> {
  const log = args.logger ?? safeLogError;
  const payload = buildDeletionNotifyPayload(args);

  if (args.store) {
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
            })
            .catch(() => {});
        }
        return { delivered: true, attempts };
      }
      lastReason = res.reason || "send_failed";
      // Non-transient configuration errors do not benefit from immediate retry.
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
 * Retries pending or failed deletion admin alerts from the durable outbox.
 * Supersedes stale alerts (for example a deletion "request" that was subsequently
 * cancelled or replaced by a newer revision) so cancelled requests are never processed
 * as active deletion alerts, and prevents duplicate sends for delivered/superseded rows.
 */
export async function retryPendingDeletionAlerts(args: {
  store: DeletionAlertStore;
  send: DeletionNotifySender;
  logger?: (tag: string, fields: Record<string, unknown>) => void;
  limit?: number;
}): Promise<{ checked: number; delivered: number; failed: number; superseded: number }> {
  const rows = await args.store.listPendingOrFailed(args.limit ?? 25);
  let delivered = 0;
  let failed = 0;
  let superseded = 0;

  for (const row of rows) {
    if (row.status === "delivered" || row.status === "superseded") continue;
    const stillCurrent = await args.store.isRequestStillCurrent({
      userId: row.userId,
      revision: row.revision,
      action: row.action,
    });
    if (!stillCurrent) {
      await args.store.markSuperseded({
        userId: row.userId,
        revision: row.revision,
        action: row.action,
      });
      superseded += 1;
      continue;
    }

    if (args.store.claimForRetry) {
      const claimed = await args.store.claimForRetry({
        userId: row.userId,
        revision: row.revision,
        action: row.action,
      });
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
      logger: args.logger,
    });
    if (res.delivered) delivered += 1;
    else failed += 1;
  }

  return { checked: rows.length, delivered, failed, superseded };
}

type SupabaseLikeClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
};

/**
 * Supabase service-role backed durable store for `public.deletion_admin_alerts`.
 * Degrades cleanly if the outbox migration has not been applied yet.
 */
export function createSupabaseDeletionAlertStore(db: SupabaseLikeClient): DeletionAlertStore {
  return {
    async recordPending(entry) {
      const now = new Date().toISOString();
      if (entry.action === "cancel") {
        await db
          .from("deletion_admin_alerts")
          .update({ status: "superseded", updated_at: now })
          .eq("user_id", entry.userId)
          .lt("revision", entry.revision)
          .in("status", ["pending", "failed"]);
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
    },
    async markFailed(entry) {
      const now = new Date().toISOString();
      await db
        .from("deletion_admin_alerts")
        .update({
          status: "failed",
          attempts: entry.attempts,
          last_error: redactForLog(entry.reason, 120),
          updated_at: now,
        })
        .eq("user_id", entry.userId)
        .eq("revision", entry.revision)
        .eq("action", entry.action);
    },
    async markSuperseded(entry) {
      const now = new Date().toISOString();
      await db
        .from("deletion_admin_alerts")
        .update({ status: "superseded", updated_at: now })
        .eq("user_id", entry.userId)
        .eq("revision", entry.revision)
        .eq("action", entry.action);
    },
    async listPendingOrFailed(limit) {
      const { data, error } = await db
        .from("deletion_admin_alerts")
        .select("user_id,revision,action,mode,scheduled_for,status,attempts,last_error")
        .in("status", ["pending", "failed"])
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
      }));
    },
    async isRequestStillCurrent(entry) {
      const { data, error } = await db
        .from("account_deletion_requests")
        .select("revision,cancelled_at")
        .eq("user_id", entry.userId)
        .maybeSingle();
      if (error || !data) return false;
      const currentRevision = Number(data.revision ?? 0);
      const isCancelled = Boolean(data.cancelled_at);
      if (currentRevision !== entry.revision) return false;
      if (entry.action === "request" && isCancelled) return false;
      return true;
    },
    async claimForRetry(entry) {
      const now = new Date().toISOString();
      const { data, error } = await db
        .from("deletion_admin_alerts")
        .update({ status: "pending", updated_at: now })
        .eq("user_id", entry.userId)
        .eq("revision", entry.revision)
        .eq("action", entry.action)
        .in("status", ["pending", "failed"])
        .select("id");
      return !error && Array.isArray(data) && data.length > 0;
    },
  };
}
