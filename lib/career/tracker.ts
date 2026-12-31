import { z } from "zod";

export const APPLICATION_STATUSES = ["preparing", "applied", "interview", "offer", "rejected", "withdrawn"] as const;
export const STATUS_LABELS = { preparing: "Preparing", applied: "Applied", interview: "Interview", offer: "Offer received", rejected: "Rejected", withdrawn: "Withdrawn" };
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const trackerDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Invalid date");
export const reminderSchema = z.object({ action: z.string().trim().min(1).max(500), date: trackerDate, done: z.boolean() });
export type ApplicationReminder = z.infer<typeof reminderSchema>;
export function reminderTiming(reminder: ApplicationReminder, today: string): "done" | "overdue" | "today" | "upcoming" { return reminder.done ? "done" : reminder.date < today ? "overdue" : reminder.date === today ? "today" : "upcoming"; }
export const trackerEvent = z.object({ id: z.string().uuid(), status: z.enum(APPLICATION_STATUSES), date: trackerDate, note: z.string().max(4000) });
export const trackerSchema = z.object({ application_id: z.string().uuid(), status: z.enum(APPLICATION_STATUSES), reminder: reminderSchema.nullable().optional(), notes: z.string().max(10000), events: z.array(trackerEvent), revision: z.number().int().nonnegative() });
export type Tracker = z.infer<typeof trackerSchema>;
export type TrackerEvent = z.infer<typeof trackerEvent>;
export const trackerInput = z.object({ applicationId: z.string().uuid(), revision: z.number().int().nonnegative(), notes: z.string().max(10000), reminder: reminderSchema.nullable().optional(), event: trackerEvent.nullable(), edit: z.boolean() });
export type TrackerInput = z.infer<typeof trackerInput>;
/** Each form saves only its own fields; unrelated unsaved drafts stay local. */
export function trackerFormInput(tracker: Tracker, change: { kind: "notes"; notes: string; reminder: ApplicationReminder | null } | { kind: "event"; event: TrackerEvent; edit: boolean }): TrackerInput {
  return {
    applicationId: tracker.application_id, revision: tracker.revision,
    notes: change.kind === "notes" ? change.notes : tracker.notes,
    reminder: change.kind === "notes" ? change.reminder : tracker.reminder ?? null,
    event: change.kind === "event" ? change.event : null,
    edit: change.kind === "event" && change.edit,
  };
}
export function emptyTracker(applicationId: string): Tracker { return { application_id: applicationId, status: "preparing", notes: "", events: [], revision: 0 }; }
export function localToday() { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; }
/** A tracker date is a calendar day, not an instant in the viewer's time zone. */
export function formatTrackerDate(value: string, locale: string) {
  return new Date(value + "T12:00:00Z").toLocaleDateString(locale, { timeZone: "UTC" });
}

/** A saved reminder always wins over a suggested workflow step. */
export function nextApplicationAction(
  tracker: Tracker | undefined,
  hasDocuments: boolean,
  verdict?: "apply" | "prepare_then_apply" | "not_recommended",
): { label: string; target: "tracker" | "documents" | "interview"; date?: string; custom?: boolean } {
  if (tracker?.reminder && !tracker.reminder.done) return { label: tracker.reminder.action, date: tracker.reminder.date, custom: true, target: "tracker" };
  switch (tracker?.status ?? "preparing") {
    case "preparing":
      if (hasDocuments) return { label: "Review documents and record your application", target: "tracker" };
      if (verdict === "not_recommended") return { label: "Review blocking requirements or archive this offer", target: "tracker" };
      return { label: "Prepare application documents", target: "documents" };
    case "applied": return { label: "Plan a follow-up", target: "tracker" };
    case "interview": return { label: "Prepare for the interview", target: "interview" };
    case "offer": return { label: "Review the offer and note your decision", target: "tracker" };
    default: return { label: "Record feedback and lessons learned", target: "tracker" };
  }
}
