"use server";
import { createClient } from "@/lib/supabase/server";
import { createClient as publicClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import {
  bookingDetails,
  bookingInput,
  bookingMove,
  bookingPrivateSchema,
  calendarError,
  calendarSchema,
  entryInput,
  guestSchema,
  invitationInput,
  ownerBookingInput,
  quotaUsage,
  recordIdentity,
  type BookingPrivate,
  type CalendarData,
  type GuestData,
} from "@/lib/calendar/types";
import { enqueueCalendarNotifications } from "@/lib/calendar/notifications";
import { z } from "zod";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
// Technical diagnostics stay on the server and never include submitted fields or tokens.
function failure(error: unknown, operation: "read" | "write" = "write"): string {
  const value = error && typeof error === "object" ? (error as { code?: string; name?: string; message?: string }) : {};
  const code = value.code ?? value.name ?? "UNKNOWN";
  console.error("[calendar]", operation, /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "UNKNOWN");
  return calendarError(operation === "write" && value.code === "23514" ? "INVALID_INPUT" : value.message ?? "", operation);
}

const seriesInput = z.object({
  entries: z
    .array(entryInput.refine((v) => !v.id && v.revision === undefined && v.category === "availability" && v.mode === "fixed"))
    .min(1)
    .max(180),
});

const inputs = {
  save_series: seriesInput,
  save_entry: entryInput,
  delete_entry: recordIdentity,
  save_invitation: invitationInput,
  rotate: recordIdentity,
  book: ownerBookingInput,
  move: bookingMove,
  approve: recordIdentity,
  cancel: recordIdentity,
  decline: recordIdentity,
  complete: recordIdentity,
};

export async function readCalendar(): Promise<Result<CalendarData>> {
  try {
    const client = await createClient();
    const { data, error } = await client.rpc("calendar_owner", { action: "read", p: {} });
    if (error) return { ok: false, error: failure(error, "read") };
    return { ok: true, data: calendarSchema.parse(data) };
  } catch (error) {
    return { ok: false, error: failure(error, "read") };
  }
}

export async function changeCalendar(
  action: string,
  input: unknown,
): Promise<Result<{ created: number; skipped: number } | null>> {
  if (!Object.hasOwn(inputs, action)) return { ok: false, error: calendarError("INVALID_INPUT") };
  const parsed = inputs[action as keyof typeof inputs].safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: calendarError(parsed.error.issues.some((i) => i.message === "INVALID_TIME") ? "INVALID_TIME" : "INVALID_INPUT"),
    };
  }
  try {
    const client = await createClient();
    if (action === "save_series") {
      const { data, error } = await client.rpc("calendar_create_series", { p: parsed.data });
      if (error) return { ok: false, error: failure(error) };
      return { ok: true, data: z.object({ created: z.number().int().nonnegative(), skipped: z.number().int().nonnegative() }).parse(data) };
    }
    if (action === "save_invitation" && ("host_name" in parsed.data || "host_email" in parsed.data)) {
      const { error } = await client.from("calendar_invitations").select("host_name,host_email").limit(0);
      if (error) return { ok: false, error: failure(error) };
    }
    const { error } = await client.rpc("calendar_owner", { action, p: parsed.data });
    if (error) return { ok: false, error: failure(error) };

    // Enqueue durable operational notifications/reminders non-blocking for booking mutations.
    if (["book", "move", "approve", "cancel", "decline", "complete"].includes(action)) {
      const bookingId = (parsed.data as { id?: string }).id;
      if (bookingId) {
        void (async () => {
          const { data: auth } = await client.auth.getUser();
          const { data: row } = await client
            .from("calendar_bookings")
            .select("id,revision,email,starts_at,ends_at,status")
            .eq("id", bookingId)
            .maybeSingle();
          if (auth.user && row) {
            await enqueueCalendarNotifications({
              bookingId: row.id,
              revision: row.revision,
              event: action as "book" | "move" | "approve" | "cancel" | "decline" | "complete",
              actor: "owner",
              ownerUserId: auth.user.id,
              guestEmail: row.email || undefined,
              startsAt: row.starts_at,
              endsAt: row.ends_at,
              status: row.status,
            });
          }
        })();
      }
    }
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: failure(error) };
  }
}

/** Saves owner-only private interview metadata (type, format, meeting link, notes, outcome, reminders). */
export async function saveBookingPrivate(bookingId: string, input: unknown): Promise<Result<null>> {
  const idCheck = z.string().uuid().safeParse(bookingId);
  const parsed = bookingPrivateSchema.safeParse(input);
  if (!idCheck.success || !parsed.success) return { ok: false, error: calendarError("INVALID_INPUT") };
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_save_private", { p_booking: idCheck.data, p: parsed.data });
    if (error) return { ok: false, error: failure(error) };
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: failure(error) };
  }
}

/**
 * Direct owner interview creation: saves the appointment, persists private metadata,
 * and optionally links an application. If linking fails after booking creation,
 * returns `{ ok: true, data: { bookingId, linkFailed: true } }` so the UI retries linking alone.
 */
export async function createOwnerInterview(input: {
  booking: unknown;
  privateMeta?: Partial<BookingPrivate>;
  applicationId?: string | null;
}): Promise<Result<{ bookingId: string; linkFailed: boolean }>> {
  const parsed = ownerBookingInput.safeParse(input.booking);
  if (!parsed.success) {
    return {
      ok: false,
      error: calendarError(parsed.error.issues.some((i) => i.message === "INVALID_TIME") ? "INVALID_TIME" : "INVALID_INPUT"),
    };
  }
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_owner", { action: "book", p: parsed.data });
    if (error) return { ok: false, error: failure(error) };

    const bookingId = parsed.data.id;
    const priv = bookingPrivateSchema.safeParse(input.privateMeta ?? {});
    if (priv.success) {
      await client.rpc("calendar_save_private", { p_booking: bookingId, p: priv.data });
    }

    let linkFailed = false;
    if (input.applicationId && z.string().uuid().safeParse(input.applicationId).success) {
      const linkRes = await client.rpc("calendar_link_application", {
        booking: bookingId,
        application: input.applicationId,
      });
      if (linkRes.error) linkFailed = true;
    }

    // Schedule reminders for confirmed owner interview
    const { data: auth } = await client.auth.getUser();
    if (auth.user) {
      void enqueueCalendarNotifications({
        bookingId,
        revision: 0,
        event: "book",
        actor: "owner",
        ownerUserId: auth.user.id,
        startsAt: parsed.data.starts_at,
        endsAt: parsed.data.ends_at,
        status: "confirmed",
        reminder24h: priv.success ? priv.data.reminder_24h : true,
        reminder1h: priv.success ? priv.data.reminder_1h : true,
      });
    }

    return { ok: true, data: { bookingId, linkFailed } };
  } catch (error) {
    return { ok: false, error: failure(error) };
  }
}

export type BookingNotificationRow = {
  event_type: string;
  recipient_role: "owner" | "guest";
  status: "pending" | "processing" | "sent" | "failed" | "cancelled";
  scheduled_for: string;
  sent_at: string | null;
  attempts: number;
};

/** Returns sanitized notification delivery statuses for an owner's appointment. */
export async function readBookingNotifications(bookingId: string): Promise<Result<BookingNotificationRow[]>> {
  if (!z.string().uuid().safeParse(bookingId).success) return { ok: false, error: calendarError("INVALID_INPUT") };
  try {
    const client = await createClient();
    const { data, error } = await client.rpc("calendar_notification_summary", { p_booking: bookingId });
    if (error) return { ok: false, error: failure(error, "read") };
    return { ok: true, data: Array.isArray(data) ? (data as BookingNotificationRow[]) : [] };
  } catch (error) {
    return { ok: false, error: failure(error, "read") };
  }
}

/** Corrects an appointment's information (person, company, contact, offer, details) without changing its time or status. */
export async function updateBookingDetails(input: unknown): Promise<Result<null>> {
  const parsed = bookingDetails.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the person, company and email of this appointment." };
  const { id, revision, ...p } = parsed.data;
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_update_booking", { booking: id, expected_revision: revision, p });
    if (error) return { ok: false, error: failure(error) };
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: failure(error) };
  }
}

/** Links an appointment to one of the owner's applications, or removes the link (null). Private to the owner. */
export async function linkBookingApplication(bookingId: string, applicationId: string | null): Promise<Result<null>> {
  const ids = z
    .object({ booking: z.string().uuid(), application: z.string().uuid().nullable() })
    .safeParse({ booking: bookingId, application: applicationId });
  if (!ids.success) return { ok: false, error: calendarError("INVALID_INPUT") };
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_link_application", ids.data);
    if (error) return { ok: false, error: failure(error) };
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: failure(error) };
  }
}

function guestClient() {
  const config = getSupabaseConfig();
  if (!config) throw new Error("Missing config");
  return publicClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }) },
  });
}

export async function readInvitation(token: string, bookingId?: string): Promise<Result<GuestData>> {
  if (!/^[a-f0-9]{64}$/.test(token) || (bookingId && !z.string().uuid().safeParse(bookingId).success)) {
    return { ok: false, error: calendarError("INVITATION_UNAVAILABLE") };
  }
  try {
    const { data, error } = await guestClient().rpc("calendar_guest", {
      token_value: token,
      action: "read",
      p: { booking_id: bookingId },
    });
    if (error) return { ok: false, error: failure(error, "read") };
    if (typeof data.reservation_limit_reached !== "boolean") {
      const usage = quotaUsage(data.bookings, Date.now());
      data.reservation_limit_reached = usage.total >= data.invitation.total_limit || usage.active >= data.invitation.active_limit;
    }
    return { ok: true, data: guestSchema.parse(data) };
  } catch (error) {
    return { ok: false, error: failure(error, "read") };
  }
}

export async function bookInvitation(token: string, action: string, input: unknown): Promise<Result<null>> {
  if (!/^[a-f0-9]{64}$/.test(token) || !["book", "move", "cancel"].includes(action)) {
    return { ok: false, error: calendarError("INVALID_INPUT") };
  }
  const parsed = (action === "book" ? bookingInput : action === "move" ? bookingMove : recordIdentity).safeParse(input);
  if (!parsed.success) return { ok: false, error: calendarError("INVALID_INPUT") };
  try {
    const { data, error } = await guestClient().rpc("calendar_guest", { token_value: token, action, p: parsed.data });
    if (error || data?.error) return { ok: false, error: error ? failure(error) : calendarError(data.error) };

    const d = parsed.data as {
      id: string;
      revision?: number;
      email?: string;
      starts_at?: string;
      ends_at?: string;
    };

    // Enqueue durable owner + guest notifications via service_role outbox
    const config = getSupabaseConfig();
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (config && serviceKey) {
      const admin = publicClient(config.url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      void (async () => {
        const { data: inv } = await admin
          .from("calendar_invitations")
          .select("user_id,host_email,approval")
          .eq("token", token)
          .maybeSingle();
        const { data: bRow } = await admin
          .from("calendar_bookings")
          .select("id,revision,email,starts_at,ends_at,status")
          .eq("id", d.id)
          .maybeSingle();
        if (inv && bRow) {
          await enqueueCalendarNotifications({
            bookingId: bRow.id,
            revision: bRow.revision,
            event: action as "book" | "move" | "cancel",
            actor: "guest",
            ownerUserId: String(inv.user_id),
            hostEmail: typeof inv.host_email === "string" ? inv.host_email : undefined,
            guestEmail: bRow.email || d.email,
            startsAt: bRow.starts_at,
            endsAt: bRow.ends_at,
            status: bRow.status,
          });
        }
      })();
    }

    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: failure(error) };
  }
}
