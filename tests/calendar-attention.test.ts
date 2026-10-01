import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarAttention, suggestApplication } from "../lib/calendar/attention.ts";
import { bookingSchema, guestSchema } from "../lib/calendar/types.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = Date.parse("2026-10-01T10:00:00Z");
const booking = (n: number, status: string, history: Array<{ at: string; action: string; by: string }>, ends_at = "2026-10-05T10:30:00Z") =>
  ({ id: id(n), status: status as "pending", ends_at, history });

test("pending requests and recruiter activity since the last visit need attention", () => {
  const bookings = [
    booking(1, "pending", [{ at: "2026-09-30T08:00:00Z", action: "book", by: "recruiter" }]),
    booking(2, "confirmed", [{ at: "2026-09-29T08:00:00Z", action: "book", by: "recruiter" }, { at: "2026-10-01T09:00:00Z", action: "move", by: "recruiter" }]),
    booking(3, "confirmed", [{ at: "2026-10-01T09:30:00Z", action: "book", by: "owner" }]),
    booking(4, "pending", [{ at: "2026-09-01T08:00:00Z", action: "book", by: "recruiter" }], "2026-09-02T10:00:00Z"),
    booking(5, "cancelled", [{ at: "2026-09-20T08:00:00Z", action: "book", by: "recruiter" }, { at: "2026-09-30T12:00:00Z", action: "cancel", by: "recruiter" }]),
  ];
  const result = calendarAttention(bookings, "2026-09-30T09:00:00Z", now);
  // Past requests still need a decision and must not disappear from attention.
  assert.deepEqual(result.pending, [id(1), id(4)]);
  assert.deepEqual(result.pastPending, [id(4)]);
  // The owner's own actions are never "new"; the latest recruiter action is reported.
  assert.deepEqual(result.fresh.map((item) => [item.id, item.action]), [[id(2), "move"], [id(5), "cancel"]]);
  assert.equal(result.latest, "2026-10-01T09:00:00Z");
  assert.equal(result.count, 4);
  // Without a last visit, nothing is new, but pending requests still count.
  assert.deepEqual(calendarAttention(bookings, null, now).fresh, []);
  assert.equal(calendarAttention(bookings, "", now).count, 2);
  assert.equal(calendarAttention([], "2026-09-30T09:00:00Z", now).latest, "");
});

test("an appointment suggests the application of the same company", () => {
  const apps = [
    { id: "a", jobTitle: "Data engineer", company: "Globex" },
    { id: "b", jobTitle: "Développeur Java", company: "Société Générale" },
    { id: "c", jobTitle: "Développeur Java", company: "Acme" },
  ];
  assert.equal(suggestApplication({ company: "societe generale", job_title: "" }, apps)?.id, "b");
  assert.equal(suggestApplication({ company: "ACME", job_title: "Développeur Java senior" }, apps)?.id, "c");
  assert.equal(suggestApplication({ company: "Initech", job_title: "Data engineer" }, apps), null);
});

test("the private application link is read for the owner and never kept for recruiters", () => {
  const row = {
    id: id(1), invitation_id: id(2), application_id: id(3), slot_id: null, starts_at: "2026-10-05T10:00:00+00:00", ends_at: "2026-10-05T10:30:00+00:00",
    person: "Mme Durand", company: "Globex", email: "", job_title: "", offer_url: "", details: "", revision: 0, status: "confirmed", history: [],
  };
  assert.equal(bookingSchema.parse(row).application_id, id(3));
  assert.equal(bookingSchema.parse({ ...row, application_id: undefined }).application_id, undefined);
  const guest = guestSchema.parse({ reservation_limit_reached: false, invitation: { label: "x", company: "", active: true, expires_at: null, approval: false, cutoff_hours: 4 }, slots: [], bookings: [row] });
  assert.equal("application_id" in guest.bookings[0], false);
});
