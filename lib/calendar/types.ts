import { z } from "zod";

const uuid = z.string().uuid();
const instant = z.string().datetime({ offset: true });
const revision = z.number().int().nonnegative();
const optionalIdentity = { id: uuid.optional(), revision: revision.optional() };
export const entryInput = z.object({ ...optionalIdentity, category: z.enum(["availability", "learning", "other"]), availability_group: z.string().trim().max(80).optional(), title: z.string().trim().min(1).max(200), starts_at: instant, ends_at: instant, mode: z.enum(["range", "fixed"]), duration: z.number().int().min(15).max(240), notes: z.string().max(4000) }).refine((v) => {
  const minutes = (Date.parse(v.ends_at) - Date.parse(v.starts_at)) / 60000;
  return minutes > 0 && minutes <= 1440 && (v.category !== "availability" || (v.duration % 5 === 0 && minutes >= v.duration && (v.mode !== "fixed" || minutes === v.duration)));
}, "INVALID_TIME");
export const invitationInput = z.object({ ...optionalIdentity, label: z.string().trim().min(1).max(200), company: z.string().max(200), host_name: z.string().trim().max(200).optional(), host_email: z.union([z.literal(""), z.string().trim().email().max(320)]).optional(), active: z.boolean(), expires_at: instant.nullable(), total_limit: z.number().int().min(1).max(100), active_limit: z.number().int().min(1).max(100), approval: z.boolean(), cutoff_hours: z.number().int().min(0).max(720), slot_ids: z.array(uuid).max(500).nullable() });
export const bookingPrivateSchema = z.object({
  interview_type: z.enum(["hr", "technical", "manager", "other"]).default("other"),
  interview_format: z.enum(["video", "phone", "onsite", "tbd"]).default("tbd"),
  meeting_url: z.string().max(1000).default(""),
  meeting_phone: z.string().max(60).default(""),
  meeting_address: z.string().max(500).default(""),
  private_notes: z.string().max(8000).default(""),
  outcome: z.enum(["", "waiting", "next_step", "offer", "rejected", "withdrawn"]).default(""),
  outcome_notes: z.string().max(8000).default(""),
  followup_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  reminder_24h: z.boolean().default(true),
  reminder_1h: z.boolean().default(true),
  thank_you_draft: z.string().max(4000).default(""),
  updated_at: z.string().optional(),
});
export type BookingPrivate = z.infer<typeof bookingPrivateSchema>;

export const bookingInput = z.object({ id: uuid, invitation_id: uuid.nullable().optional(), slot_id: uuid.nullable(), starts_at: instant, ends_at: instant, person: z.string().trim().min(1).max(200), company: z.string().trim().min(1).max(200), email: z.union([z.literal(""), z.string().email().max(320)]), job_title: z.string().max(300), offer_url: z.string().max(1000), details: z.string().max(4000) });

/** Direct owner interview input: `person` is optional when not tied to an invitation, required when tied to an invitation. */
export const ownerBookingInput = z
  .object({
    id: uuid,
    invitation_id: uuid.nullable().optional(),
    slot_id: uuid.nullable(),
    starts_at: instant,
    ends_at: instant,
    person: z.string().trim().max(200),
    company: z.string().trim().min(1).max(200),
    email: z.union([z.literal(""), z.string().email().max(320)]),
    job_title: z.string().max(300),
    offer_url: z.string().max(1000),
    details: z.string().max(4000),
  })
  .refine((v) => !v.invitation_id || v.person.trim().length > 0, {
    message: "INVALID_INPUT",
    path: ["person"],
  });

/** Information of an appointment the owner can correct without cancelling it (not its time). */
export const bookingDetails = z.object({ id: uuid, revision, person: z.string().trim().max(200), company: z.string().trim().min(1).max(200), email: z.union([z.literal(""), z.string().trim().email().max(320)]), job_title: z.string().trim().max(300), offer_url: z.string().trim().max(1000), details: z.string().max(4000) });
export type BookingDetails = z.infer<typeof bookingDetails>;
export const bookingMove = z.object({ id: uuid, revision, slot_id: uuid.nullable(), starts_at: instant, ends_at: instant });
export const recordIdentity = z.object({ id: uuid, revision });
// Stored rows are read leniently: text is shown as it is stored. The input
// schemas above apply when writing through the app, but a row written another
// way (for example by calling the public booking function directly with an
// invitation link) must never stop the whole calendar from loading.
const storedText = z.string();
export const entrySchema = entryInput.innerType().extend({ id: uuid, revision, title: storedText, notes: storedText });
export const invitationSchema = invitationInput.extend({ id: uuid, revision, token: z.string(), label: storedText, company: storedText });
export const bookingSchema = z.object({
  id: uuid, invitation_id: uuid.nullable().optional(), slot_id: uuid.nullable(), starts_at: instant, ends_at: instant,
  person: storedText, company: storedText, email: storedText, job_title: storedText, offer_url: storedText, details: storedText,
  revision, application_id: uuid.nullable().optional(), status: z.enum(["pending", "confirmed", "completed", "cancelled", "declined"]),
  private: bookingPrivateSchema.nullable().optional(),
  history: z.array(z.object({ at: z.string(), action: z.string(), by: z.string(), starts_at: z.string().optional(), ends_at: z.string().optional(), from_start: z.string().optional(), from_end: z.string().optional() })),
});
export const calendarSchema = z.object({ entries: z.array(entrySchema), invitations: z.array(invitationSchema), bookings: z.array(bookingSchema) });
export const slotSchema = z.object({ slot_id: uuid, starts_at: z.string(), ends_at: z.string(), mode: z.enum(["range", "fixed"]), duration: z.number() });
export const guestSchema = z.object({ reservation_limit_reached: z.boolean(), invitation: invitationSchema.pick({ label: true, company: true, host_name: true, host_email: true, active: true, expires_at: true, approval: true, cutoff_hours: true }).extend({owner_kind:z.enum(["candidate","recruiter"]).optional()}), slots: z.array(slotSchema), bookings: z.array(bookingSchema.omit({ invitation_id: true, application_id: true })) });
export type CalendarData = z.infer<typeof calendarSchema>;
export type CalendarEntry = z.infer<typeof entrySchema>;
export type CalendarInvitation = z.infer<typeof invitationSchema>;
export type CalendarBooking = z.infer<typeof bookingSchema>;
export type GuestData = z.infer<typeof guestSchema>;
export type CalendarSlot = z.infer<typeof slotSchema>;

export const calendarError = (code: string, operation: "read" | "write" = "write") => ({
  SERIES_CONFLICT: "The series overlaps an existing event. No new slots were created. Adjust the dates or exclusions.",
  INVALID: "Check the required fields and the values entered, then try again.",
  INVALID_INPUT: "Check the required fields and the values entered, then try again.",
  AUTH_REQUIRED: "Please sign in again.", STALE: "This calendar changed. Refresh before trying again.",
  REQUEST_PASSED: "This request is in the past. Move it to a future time or decline it.",
  NOT_CONFIRMED: "Only a confirmed interview can be marked completed.",
  QUOTA: "This invitation has reached its reservation limit.", CONFLICT: "This time is no longer available. Choose another time.",
  DEADLINE: "The deadline for booking, moving or cancelling has passed.", INVALID_TIME: "Check the start, end and interview duration.",
  SLOT_UNAVAILABLE: "This availability is no longer offered.", INVITATION_INACTIVE: "This invitation is inactive or expired. Existing appointments remain visible.",
  INVITATION_UNAVAILABLE: "This invitation link is unavailable.", ENTRY_IN_USE: "Move or cancel the linked appointments before changing this availability.",
  BOOKING_CLOSED: "This appointment is already closed.", RATE_LIMIT: "Too many attempts. Please wait ten minutes before trying again.",
  NOT_FINISHED: "An appointment can be completed only after its end time.", DUPLICATE: "This request was already submitted. Refresh to see your appointments.",
  APPLICATION_UNAVAILABLE: "This application is not saved yet or no longer exists. Open it once in Create documents, then try again.",
  BOOKING_UNAVAILABLE: "This appointment no longer exists. Refresh the calendar.",
}[code] ?? (operation === "read" ? "The calendar could not be loaded. Try refreshing it." : "The change could not be saved. Please try again."));

export function quotaUsage(bookings: Pick<CalendarBooking, "status" | "starts_at" | "ends_at">[], now = Date.now()) {
  return { total: bookings.filter((b) => ["confirmed", "completed"].includes(b.status) || (b.status === "pending" && Date.parse(b.starts_at) > now)).length,
    active: bookings.filter((b) => (b.status === "pending" && Date.parse(b.starts_at) > now) || (b.status === "confirmed" && Date.parse(b.ends_at) > now)).length };
}
export function toLocalInput(iso: string) {
  const d = new Date(iso); if (!Number.isFinite(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}T${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
}
export function fromLocalInput(value: string) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime()) || toLocalInput(date.toISOString()) !== value) throw new Error("Check the start, end and interview duration.");
  return date.toISOString();
}
export const calendarCategories = { availability: "Interview availability", learning: "Learning", other: "Other activity", interviews: "Interviews" };
export const bookingStatuses = { pending: "Awaiting approval", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", declined: "Declined" };

export function invitationState(inv: Pick<CalendarInvitation, "active" | "expires_at">, now = Date.now()) {
  return !inv.active ? "inactive" : inv.expires_at && Date.parse(inv.expires_at) <= now ? "expired" : "active";
}
