import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { buildSiteUrl, sendEmail } from "@/lib/email";
import { renderEmailHtml } from "@/lib/email-shared";

function serviceDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function getOwnerEmail(db: ReturnType<typeof serviceDb>, userId: string): Promise<string> {
  if (!db) return "";
  try {
    const res = await db.auth.admin.getUserById(userId);
    return res.data?.user?.email?.trim() || "";
  } catch {
    return "";
  }
}

function formatParisSlot(startsAt: string, endsAt: string, locale: "fr" | "en"): string {
  const s = new Date(startsAt);
  const e = new Date(endsAt);
  if (!Number.isFinite(s.getTime())) return startsAt;
  const loc = locale === "fr" ? "fr-FR" : "en-GB";
  const datePart = s.toLocaleString(loc, {
    timeZone: "Europe/Paris",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const endPart = Number.isFinite(e.getTime())
    ? e.toLocaleTimeString(loc, { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })
    : "";
  return endPart ? `${datePart} – ${endPart} (Europe/Paris)` : `${datePart} (Europe/Paris)`;
}

export type CalendarNotificationEvent =
  | "book"
  | "move"
  | "cancel"
  | "approve"
  | "decline"
  | "reminder_24h"
  | "reminder_1h";

/**
 * Enqueues durable notification outbox records (deduped by booking:revision:event:role:email)
 * and schedules/cancels 24h & 1h reminders without ever failing the underlying calendar write.
 * Never sends a duplicate copy to the owner when the owner performed the action themselves.
 */
export async function enqueueCalendarNotifications(args: {
  bookingId: string;
  revision: number;
  event: "book" | "move" | "cancel" | "approve" | "decline" | "complete";
  actor: "owner" | "guest";
  ownerUserId: string;
  hostEmail?: string;
  guestEmail?: string;
  startsAt?: string;
  endsAt?: string;
  status?: string;
  reminder24h?: boolean;
  reminder1h?: boolean;
  locale?: "fr" | "en";
}): Promise<void> {
  try {
    const db = serviceDb();
    if (!db) return;

    const locale = args.locale ?? "fr";
    const priority = args.event === "move" || args.event === "cancel" ? 1 : 5;

    // Cancel obsolete pending reminders whenever a booking is moved, cancelled, declined, or completed.
    if (["move", "cancel", "decline", "complete"].includes(args.event)) {
      await db
        .from("calendar_notification_outbox")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("booking_id", args.bookingId)
        .in("event_type", ["reminder_24h", "reminder_1h"])
        .eq("status", "pending");
    }

    const rows: Array<Record<string, unknown>> = [];
    const ownerEmail = (args.hostEmail?.trim() || (await getOwnerEmail(db, args.ownerUserId))).trim();
    const guestEmail = (args.guestEmail ?? "").trim();

    if (args.event !== "complete") {
      // Notify owner ONLY when a guest triggered the change (no self-action duplicates).
      if (args.actor === "guest" && ownerEmail) {
        rows.push({
          dedupe_key: `${args.bookingId}:${args.revision}:${args.event}:owner:email`,
          user_id: args.ownerUserId,
          booking_id: args.bookingId,
          event_type: args.event,
          priority,
          recipient_role: "owner",
          recipient_email: ownerEmail,
          locale,
          scheduled_for: new Date().toISOString(),
          next_attempt_at: new Date().toISOString(),
        });
      }

      // Notify guest when email is present (book confirmation/pending, approve, decline, move, cancel).
      if (guestEmail) {
        rows.push({
          dedupe_key: `${args.bookingId}:${args.revision}:${args.event}:guest:email`,
          user_id: args.ownerUserId,
          booking_id: args.bookingId,
          event_type: args.event,
          priority,
          recipient_role: "guest",
          recipient_email: guestEmail,
          locale,
          scheduled_for: new Date().toISOString(),
          next_attempt_at: new Date().toISOString(),
        });
      }
    }

    // Schedule future reminders ONLY for confirmed appointments whose reminder time is still in the future.
    const isConfirmed = args.status === "confirmed" || args.event === "approve" || (args.actor === "owner" && args.event === "book");
    if (isConfirmed && ownerEmail && args.startsAt && Number.isFinite(Date.parse(args.startsAt))) {
      const startMs = Date.parse(args.startsAt);
      const nowMs = Date.now();
      if (args.reminder24h !== false && startMs - 24 * 3600_000 > nowMs) {
        const at24 = new Date(startMs - 24 * 3600_000).toISOString();
        rows.push({
          dedupe_key: `${args.bookingId}:${args.revision}:reminder_24h:owner:email`,
          user_id: args.ownerUserId,
          booking_id: args.bookingId,
          event_type: "reminder_24h",
          priority: 20,
          recipient_role: "owner",
          recipient_email: ownerEmail,
          locale,
          scheduled_for: at24,
          next_attempt_at: at24,
        });
      }
      if (args.reminder1h !== false && startMs - 3600_000 > nowMs) {
        const at1 = new Date(startMs - 3600_000).toISOString();
        rows.push({
          dedupe_key: `${args.bookingId}:${args.revision}:reminder_1h:owner:email`,
          user_id: args.ownerUserId,
          booking_id: args.bookingId,
          event_type: "reminder_1h",
          priority: 20,
          recipient_role: "owner",
          recipient_email: ownerEmail,
          locale,
          scheduled_for: at1,
          next_attempt_at: at1,
        });
      }
    }

    if (rows.length > 0) {
      await db.from("calendar_notification_outbox").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true });
      // Best-effort immediate drain for due immediate notifications.
      void drainCalendarNotificationOutbox({ limit: 8 });
    }
  } catch {
    // Outbox failures must never block or roll back an appointment.
  }
}

/**
 * Drains due pending/failed notifications ordered by priority (move/cancel first, reminders last).
 * Re-checks live booking state before sending so cancelled/moved bookings never send stale notices.
 */
export async function drainCalendarNotificationOutbox(options?: { limit?: number }): Promise<{
  processed: number;
  sent: number;
  failed: number;
  cancelled: number;
}> {
  const stats = { processed: 0, sent: 0, failed: 0, cancelled: 0 };
  const db = serviceDb();
  if (!db) return stats;

  const limit = Math.min(25, Math.max(1, options?.limit ?? 10));
  const nowIso = new Date().toISOString();

  const { data: due, error } = await db
    .from("calendar_notification_outbox")
    .select("id,dedupe_key,booking_id,event_type,recipient_role,recipient_email,locale,attempts")
    .in("status", ["pending", "failed"])
    .lte("scheduled_for", nowIso)
    .lte("next_attempt_at", nowIso)
    .lt("attempts", 5)
    .order("priority", { ascending: true })
    .order("scheduled_for", { ascending: true })
    .limit(limit);

  if (error || !due || due.length === 0) return stats;

  for (const row of due) {
    stats.processed += 1;
    // Optimistic claim
    const { data: claimed } = await db
      .from("calendar_notification_outbox")
      .update({ status: "processing", updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .in("status", ["pending", "failed"])
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    // Verify latest booking state before sending
    const { data: booking } = await db
      .from("calendar_bookings")
      .select("id,company,job_title,person,starts_at,ends_at,status")
      .eq("id", row.booking_id)
      .maybeSingle();

    const isReminder = row.event_type === "reminder_24h" || row.event_type === "reminder_1h";
    if (!booking || (isReminder && (booking.status !== "confirmed" || Date.parse(booking.starts_at) <= Date.now()))) {
      await db
        .from("calendar_notification_outbox")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", row.id);
      stats.cancelled += 1;
      continue;
    }

    const locale: "fr" | "en" = row.locale === "en" ? "en" : "fr";
    const fr = locale === "fr";
    const slotText = formatParisSlot(booking.starts_at, booking.ends_at, locale);
    const title = [booking.job_title, booking.company].filter(Boolean).join(" · ") || booking.company;

    const subjectByEvent: Record<string, { fr: string; en: string }> = {
      book: { fr: `Nouvel entretien — ${title}`, en: `New interview — ${title}` },
      move: { fr: `Entretien déplacé — ${title}`, en: `Interview rescheduled — ${title}` },
      cancel: { fr: `Entretien annulé — ${title}`, en: `Interview cancelled — ${title}` },
      approve: { fr: `Entretien confirmé — ${title}`, en: `Interview confirmed — ${title}` },
      decline: { fr: `Demande d’entretien non retenue — ${title}`, en: `Interview request declined — ${title}` },
      reminder_24h: { fr: `Rappel (24 h) — ${title}`, en: `Reminder (24h) — ${title}` },
      reminder_1h: { fr: `Rappel (1 h) — ${title}`, en: `Reminder (1h) — ${title}` },
    };

    const subj = (subjectByEvent[row.event_type] ?? subjectByEvent.book)[locale].slice(0, 180);
    const statusLine =
      booking.status === "pending"
        ? fr
          ? "Statut : en attente de confirmation."
          : "Status: awaiting confirmation."
        : booking.status === "confirmed"
          ? fr
            ? "Statut : confirmé."
            : "Status: confirmed."
          : booking.status === "cancelled"
            ? fr
              ? "Statut : annulé."
              : "Status: cancelled."
            : "";

    const bodyLines = [
      title,
      slotText ? `${fr ? "Créneau" : "Time"} : ${slotText}` : "",
      statusLine,
      row.recipient_role === "owner"
        ? fr
          ? "Connectez-vous à Career Studio pour consulter les détails et gérer cet entretien."
          : "Sign in to Career Studio to view details and manage this interview."
        : fr
          ? "Utilisez votre lien d’invitation initial pour consulter ou gérer ce rendez-vous."
          : "Use your original invitation link to view or manage this appointment.",
    ].filter(Boolean);

    const ctaUrl = row.recipient_role === "owner" ? buildSiteUrl("/?view=calendar") : undefined;
    const body = bodyLines.join("\n");

    const result = await sendEmail({
      to: row.recipient_email,
      subject: subj,
      text: ctaUrl ? `${body}\n\n${ctaUrl}` : body,
      html: renderEmailHtml({
        title: subj,
        body,
        ctaUrl,
        ctaLabel: fr ? "Ouvrir Mes entretiens" : "Open My interviews",
      }),
      idempotencyKey: row.dedupe_key,
    });

    if (result.ok) {
      await db
        .from("calendar_notification_outbox")
        .update({
          status: "sent",
          attempts: row.attempts + 1,
          provider_id: result.id,
          sent_at: new Date().toISOString(),
          last_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      stats.sent += 1;
    } else {
      const nextAttempts = row.attempts + 1;
      const backoffMs = Math.min(60 * 60_000, Math.pow(2, nextAttempts) * 60_000);
      await db
        .from("calendar_notification_outbox")
        .update({
          status: "failed",
          attempts: nextAttempts,
          last_error: result.reason.slice(0, 120),
          next_attempt_at: new Date(Date.now() + backoffMs).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      stats.failed += 1;
    }
  }

  return stats;
}
