import { safeLogError } from "../safe-log.ts";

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

/**
 * Bounded, retryable admin alert for GDPR deletion request/cancellation.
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
  logger?: (tag: string, fields: Record<string, unknown>) => void;
}): Promise<DeletionNotifyResult> {
  const isReq = args.action === "request";
  const payload: DeletionNotifyPayload = {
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

  let lastReason = "unknown";
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const res = await args.send(payload);
      if (res.ok) {
        return { delivered: true, attempts: attempt };
      }
      lastReason = res.reason || "send_failed";
      // Non-transient configuration errors do not benefit from immediate retry.
      if (lastReason === "resend_not_configured" || lastReason === "admin_email_not_configured") {
        break;
      }
    } catch (error) {
      lastReason = error instanceof Error ? error.message : "exception";
    }
  }

  const log = args.logger ?? safeLogError;
  log("PRIVACY_DELETION_NOTIFY", {
    action: args.action,
    revision: args.revision,
    mode: args.mode,
    delivered: false,
    reason: lastReason,
    userRef: args.userId.slice(0, 8),
  });
  return { delivered: false, attempts: 2, reason: lastReason };
}
