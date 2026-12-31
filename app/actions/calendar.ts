"use server";
import { createClient } from "@/lib/supabase/server";
import { createClient as publicClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { bookingDetails, bookingInput, bookingMove, calendarError, calendarSchema, entryInput, guestSchema, invitationInput, recordIdentity, quotaUsage, type CalendarData, type GuestData } from "@/lib/calendar/types";
import { notifyCalendarBooking } from "@/lib/email-notifications";
import { z } from "zod";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
// Technical diagnostics stay on the server and never include submitted fields or tokens.
function failure(error: unknown, operation: "read" | "write" = "write"): string {
  const value = error && typeof error === "object" ? error as { code?: string; name?: string; message?: string } : {};
  const code = value.code ?? value.name ?? "UNKNOWN";
  console.error("[calendar]", operation, /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "UNKNOWN");
  return calendarError(operation === "write" && value.code === "23514" ? "INVALID_INPUT" : value.message ?? "", operation);
}
const seriesInput = z.object({entries:z.array(entryInput.refine(v=>!v.id&&v.revision===undefined&&v.category==="availability"&&v.mode==="fixed")).min(1).max(180)});
const inputs = { save_series: seriesInput, save_entry: entryInput, delete_entry: recordIdentity, save_invitation: invitationInput, rotate: recordIdentity, book: bookingInput, move: bookingMove, approve: recordIdentity, cancel: recordIdentity, decline: recordIdentity, complete: recordIdentity };
export async function readCalendar(): Promise<Result<CalendarData>> {
  try {
    const client = await createClient();
    const { data, error } = await client.rpc("calendar_owner", { action: "read", p: {} });
    if (error) return { ok: false, error: failure(error, "read") };
    return { ok: true, data: calendarSchema.parse(data) };
  } catch (error) { return { ok: false, error: failure(error, "read") }; }
}
export async function changeCalendar(action: string, input: unknown): Promise<Result<{created:number;skipped:number}|null>> {
  if (!Object.hasOwn(inputs, action)) return { ok: false, error: calendarError("INVALID_INPUT") };
  const parsed = inputs[action as keyof typeof inputs].safeParse(input);
  if (!parsed.success) return { ok: false, error: calendarError(parsed.error.issues.some((i) => i.message === "INVALID_TIME") ? "INVALID_TIME" : "INVALID_INPUT") };
  try {
    const client = await createClient();
    if(action === "save_series") {
      const {data,error}=await client.rpc("calendar_create_series",{p:parsed.data});
      if(error)return {ok:false,error:failure(error)};
      return {ok:true,data:z.object({created:z.number().int().nonnegative(),skipped:z.number().int().nonnegative()}).parse(data)};
    }
    if (action === "save_invitation" && ("host_name" in parsed.data || "host_email" in parsed.data)) {
      const { error } = await client.from("calendar_invitations").select("host_name,host_email").limit(0);
      if (error) return { ok: false, error: failure(error) };
    }
    const { error } = await client.rpc("calendar_owner", { action, p: parsed.data });
    return error ? { ok: false, error: failure(error) } : { ok: true, data: null };
  } catch (error) { return { ok: false, error: failure(error) }; }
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
      return { ok: false, error: failure(error) };
    }
    return { ok: true, data: null };
  } catch (error) { return { ok: false, error: failure(error) }; }
}
/** Links an appointment to one of the owner's applications, or removes the link (null). Private to the owner. */
export async function linkBookingApplication(bookingId: string, applicationId: string | null): Promise<Result<null>> {
  const ids = z.object({ booking: z.string().uuid(), application: z.string().uuid().nullable() }).safeParse({ booking: bookingId, application: applicationId });
  if (!ids.success) return { ok: false, error: calendarError("INVALID_INPUT") };
  try {
    const client = await createClient();
    const { error } = await client.rpc("calendar_link_application", ids.data);
    if (error) {
      return { ok: false, error: failure(error) };
    }
    return { ok: true, data: null };
  } catch (error) { return { ok: false, error: failure(error) }; }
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
    if (error) return { ok: false, error: failure(error, "read") };
    if (typeof data.reservation_limit_reached !== "boolean") {
      const usage = quotaUsage(data.bookings, Date.now());
      data.reservation_limit_reached = usage.total >= data.invitation.total_limit || usage.active >= data.invitation.active_limit;
    }
    return { ok: true, data: guestSchema.parse(data) };
  } catch (error) { return { ok: false, error: failure(error, "read") }; }
}
export async function bookInvitation(token: string, action: string, input: unknown): Promise<Result<null>> {
  if (!/^[a-f0-9]{64}$/.test(token) || !["book", "move", "cancel"].includes(action)) return { ok: false, error: calendarError("INVALID_INPUT") };
  const parsed = (action === "book" ? bookingInput : action === "move" ? bookingMove : recordIdentity).safeParse(input);
  if (!parsed.success) return { ok: false, error: calendarError("INVALID_INPUT") };
  try {
    const { data, error } = await guestClient().rpc("calendar_guest", { token_value: token, action, p: parsed.data });
    if (error || data?.error) return { ok: false, error: error ? failure(error) : calendarError(data.error) };
    const d = parsed.data as { person?: string; company?: string; email?: string; starts_at?: string; ends_at?: string; details?: string };
    void notifyCalendarBooking({
      token,
      action: action as "book" | "move" | "cancel",
      person: d.person,
      company: d.company,
      guestEmail: d.email,
      startsAt: d.starts_at,
      endsAt: d.ends_at,
      details: d.details,
    });
    return { ok: true, data: null };
  } catch (error) { return { ok: false, error: failure(error) }; }
}
