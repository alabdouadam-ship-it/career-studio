"use server";
import { createClient } from "@/lib/supabase/server";
import { createClient as publicClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { bookingDetails, bookingInput, bookingMove, calendarError, calendarSchema, entryInput, guestSchema, invitationInput, recordIdentity, quotaUsage, type CalendarData, type GuestData } from "@/lib/calendar/types";
import { z } from "zod";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const inputs = { save_entry: entryInput, delete_entry: recordIdentity, save_invitation: invitationInput, rotate: recordIdentity, book: bookingInput, move: bookingMove, approve: recordIdentity, cancel: recordIdentity, decline: recordIdentity, complete: recordIdentity };
export async function readCalendar(): Promise<Result<CalendarData>> {
  try {
    const client = await createClient();
    const { data, error } = await client.rpc("calendar_owner", { action: "read", p: {} });
    if (error) return { ok: false, error: calendarError(error.message) };
    return { ok: true, data: calendarSchema.parse(data) };
  } catch { return { ok: false, error: calendarError("") }; }
}
export async function changeCalendar(action: string, input: unknown): Promise<Result<null>> {
  if (!Object.hasOwn(inputs, action)) return { ok: false, error: calendarError("") };
  const parsed = inputs[action as keyof typeof inputs].safeParse(input);
  if (!parsed.success) return { ok: false, error: calendarError(parsed.error.issues.some((i) => i.message === "INVALID_TIME") ? "INVALID_TIME" : "") };
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_owner", { action, p: parsed.data });
    return error ? { ok: false, error: calendarError(error.message) } : { ok: true, data: null };
  } catch { return { ok: false, error: calendarError("") }; }
}
/** Corrects an appointment's information (person, company, contact, offer, details) without changing its time or status. */
export async function updateBookingDetails(input: unknown): Promise<Result<null>> {
  const parsed = bookingDetails.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the person, company and email of this appointment." };
  const { id, revision, ...p } = parsed.data;
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_update_booking", { booking: id, expected_revision: revision, p });
    if (error) {
      const missing = ["42883", "PGRST202"].includes(error.code ?? "");
      return { ok: false, error: missing ? "Editing appointment information needs the latest database migration." : calendarError(error.message) };
    }
    return { ok: true, data: null };
  } catch { return { ok: false, error: calendarError("") }; }
}
/** Links an appointment to one of the owner's applications, or removes the link (null). Private to the owner. */
export async function linkBookingApplication(bookingId: string, applicationId: string | null): Promise<Result<null>> {
  const ids = z.object({ booking: z.string().uuid(), application: z.string().uuid().nullable() }).safeParse({ booking: bookingId, application: applicationId });
  if (!ids.success) return { ok: false, error: calendarError("") };
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_link_application", ids.data);
    if (error) {
      const missing = ["42883", "PGRST202"].includes(error.code ?? "");
      return { ok: false, error: missing ? "Linking interviews needs the latest database migration." : calendarError(error.message) };
    }
    return { ok: true, data: null };
  } catch { return { ok: false, error: calendarError("") }; }
}
function guestClient() {
  const config = getSupabaseConfig();
  if (!config) throw new Error("Missing config");
  return publicClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }) } });
}
export async function readInvitation(token: string, bookingId?: string): Promise<Result<GuestData>> {
  if (!/^[a-f0-9]{64}$/.test(token) || (bookingId && !z.string().uuid().safeParse(bookingId).success)) return { ok: false, error: calendarError("INVITATION_UNAVAILABLE") };
  try {
    const { data, error } = await guestClient().rpc("calendar_guest", { token_value: token, action: "read", p: { booking_id: bookingId } });
    if (error) return { ok: false, error: calendarError(error.message) };
    if (typeof data.reservation_limit_reached !== "boolean") {
      const usage = quotaUsage(data.bookings, Date.now());
      data.reservation_limit_reached = usage.total >= data.invitation.total_limit || usage.active >= data.invitation.active_limit;
    }
    return { ok: true, data: guestSchema.parse(data) };
  } catch { return { ok: false, error: calendarError("") }; }
}
export async function bookInvitation(token: string, action: string, input: unknown): Promise<Result<null>> {
  if (!/^[a-f0-9]{64}$/.test(token) || !["book", "move", "cancel"].includes(action)) return { ok: false, error: calendarError("") };
  const parsed = (action === "book" ? bookingInput : action === "move" ? bookingMove : recordIdentity).safeParse(input);
  if (!parsed.success) return { ok: false, error: calendarError("") };
  try {
    const { data, error } = await guestClient().rpc("calendar_guest", { token_value: token, action, p: parsed.data });
    if (error || data?.error) return { ok: false, error: calendarError(error?.message ?? data.error) };
    return { ok: true, data: null };
  } catch { return { ok: false, error: calendarError("") }; }
}
