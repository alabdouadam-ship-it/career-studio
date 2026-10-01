import type { CalendarBooking } from "./types.ts";

// What in the calendar needs the owner's attention: requests awaiting
// approval, and what recruiters did since the owner last looked (a booking,
// a move, or a cancellation). Nothing is sent by e-mail; this feeds the
// in-app indicator only.

type Booking = Pick<CalendarBooking, "id" | "status" | "ends_at" | "history">;

export type CalendarAttention = {
  /** All requests needing a decision, including past requests. */
  pending: string[];
  pastPending: string[];
  /** Appointments with recruiter activity after `seenAt`, with the latest action. */
  fresh: Array<{ id: string; action: string; at: string }>;
  /** Latest recruiter activity in the calendar (ISO time), "" when none. */
  latest: string;
  /** Distinct appointments to look at (pending or fresh). */
  count: number;
};

const time = (value: string) => {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** seenAt: time of the last recruiter activity the owner has seen; null or "" when unknown (nothing is "new" then). */
export function calendarAttention(bookings: Booking[], seenAt: string | null, now = Date.now()): CalendarAttention {
  const seen = seenAt ? time(seenAt) : Number.POSITIVE_INFINITY;
  let latest = "";
  const fresh: CalendarAttention["fresh"] = [];
  for (const booking of bookings) {
    const byRecruiter = booking.history.filter((item) => item.by === "recruiter" && time(item.at) > 0);
    const last = byRecruiter.reduce<(typeof byRecruiter)[number] | null>((best, item) => (!best || time(item.at) > time(best.at) ? item : best), null);
    if (!last) continue;
    if (!latest || time(last.at) > time(latest)) latest = last.at;
    if (time(last.at) > seen) fresh.push({ id: booking.id, action: last.action, at: last.at });
  }
  fresh.sort((a, b) => time(b.at) - time(a.at));
  const pending = bookings.filter((booking) => booking.status === "pending").map((booking) => booking.id);
  const pastPending = bookings.filter((booking) => booking.status === "pending" && time(booking.ends_at) <= now).map((booking) => booking.id);
  return { pending, pastPending, fresh, latest, count: new Set([...pending, ...fresh.map((item) => item.id)]).size };
}

const key = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

type ApplicationLike = { id: string; jobTitle: string; company: string };

/**
 * The application an appointment most likely belongs to, from its company and
 * job title, or null. Only a suggestion: the owner confirms the link.
 */
export function suggestApplication<T extends ApplicationLike>(booking: Pick<CalendarBooking, "company" | "job_title">, applications: T[]): T | null {
  const company = key(booking.company);
  const title = key(booking.job_title);
  let best: { app: T; score: number } | null = null;
  for (const app of applications) {
    const appCompany = key(app.company);
    const appTitle = key(app.jobTitle);
    let score = 0;
    if (company && appCompany && (company === appCompany || company.includes(appCompany) || appCompany.includes(company))) score += 2;
    if (title && appTitle && (title === appTitle || title.includes(appTitle) || appTitle.includes(title))) score += 1;
    // A company match is required; a title alone is too weak a hint.
    if (score >= 2 && (!best || score > best.score)) best = { app, score };
  }
  return best?.app ?? null;
}

/** Local calendar date (YYYY-MM-DD) of an ISO time, for tracker events. */
export function localDate(iso: string) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
