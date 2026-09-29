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
export function emptyTracker(applicationId: string): Tracker { return { application_id: applicationId, status: "preparing", notes: "", events: [], revision: 0 }; }
export function localToday() { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; }
