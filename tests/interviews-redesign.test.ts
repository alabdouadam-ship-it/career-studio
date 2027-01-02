import test from "node:test";
import assert from "node:assert/strict";
import {
  buildThankYouDraft,
  classifyInterviewTiming,
  computeInterviewConversionStats,
  describeAvailabilityExposure,
  findConflictingBooking,
  safeHttpsMeetingUrl,
  selectNextInterview,
} from "../lib/calendar/interviews-model.ts";
import { bookingInput, ownerBookingInput, type CalendarBooking, type CalendarInvitation } from "../lib/calendar/types.ts";
import { calendarFile, googleCalendarUrl } from "../lib/calendar/ical.ts";

function makeBooking(overrides: Partial<CalendarBooking>): CalendarBooking {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    invitation_id: null,
    slot_id: null,
    starts_at: "2027-06-15T10:00:00.000Z",
    ends_at: "2027-06-15T11:00:00.000Z",
    person: "",
    company: "Société ABC",
    email: "",
    job_title: "Développeur Full Stack",
    offer_url: "",
    details: "",
    revision: 0,
    application_id: null,
    status: "confirmed",
    history: [],
    ...overrides,
  };
}

test("INT-01 selectNextInterview picks earliest confirmed non-ended interview and ignores pending/cancelled", () => {
  const now = Date.parse("2027-06-15T09:00:00.000Z");
  const pendingEarlier = makeBooking({ id: "00000000-0000-4000-8000-000000000001", status: "pending", starts_at: "2027-06-15T09:15:00.000Z", ends_at: "2027-06-15T09:45:00.000Z" });
  const cancelledEarlier = makeBooking({ id: "00000000-0000-4000-8000-000000000002", status: "cancelled", starts_at: "2027-06-15T09:30:00.000Z", ends_at: "2027-06-15T10:00:00.000Z" });
  const confirmedNext = makeBooking({ id: "00000000-0000-4000-8000-000000000003", status: "confirmed", starts_at: "2027-06-15T10:00:00.000Z", ends_at: "2027-06-15T11:00:00.000Z" });

  const picked = selectNextInterview([pendingEarlier, cancelledEarlier, confirmedNext], now);
  assert.ok(picked);
  assert.equal(picked.booking.id, confirmedNext.id);
  assert.equal(picked.inProgress, false);

  const during = selectNextInterview([confirmedNext], Date.parse("2027-06-15T10:30:00.000Z"));
  assert.ok(during);
  assert.equal(during.inProgress, true);
  assert.equal(classifyInterviewTiming(confirmedNext, Date.parse("2027-06-15T10:30:00.000Z")), "in_progress");
  assert.equal(classifyInterviewTiming(confirmedNext, Date.parse("2027-06-15T11:05:00.000Z")), "finished");
});

test("INT-02 ownerBookingInput allows optional person on direct interview, while guest bookingInput still requires person", () => {
  const direct = {
    id: "11111111-1111-4111-8111-111111111111",
    invitation_id: null,
    slot_id: null,
    starts_at: "2027-06-15T10:00:00.000Z",
    ends_at: "2027-06-15T11:00:00.000Z",
    person: "",
    company: "Société ABC",
    email: "",
    job_title: "QA",
    offer_url: "",
    details: "",
  };
  assert.equal(ownerBookingInput.safeParse(direct).success, true);
  assert.equal(bookingInput.safeParse(direct).success, false);
  // Tied to an invitation -> person required even via ownerBookingInput
  assert.equal(
    ownerBookingInput.safeParse({ ...direct, invitation_id: "22222222-2222-4222-8222-222222222222" }).success,
    false,
  );
});

test("INT-02 & INT-06 conflict detection, safe HTTPS meeting URL, and privacy-clean calendar export", () => {
  const b = makeBooking({});
  assert.ok(findConflictingBooking([b], "2027-06-15T10:30:00.000Z", "2027-06-15T11:30:00.000Z"));
  assert.equal(findConflictingBooking([b], "2027-06-15T11:00:00.000Z", "2027-06-15T12:00:00.000Z"), null);

  assert.equal(safeHttpsMeetingUrl("https://meet.google.com/abc-defg-hij"), "https://meet.google.com/abc-defg-hij");
  assert.equal(safeHttpsMeetingUrl("http://insecure.example.com"), null);
  assert.equal(safeHttpsMeetingUrl("javascript:alert(1)"), null);

  const gcal = googleCalendarUrl({
    title: "Entretien · Société ABC",
    start: "2027-06-15T10:00:00.000Z",
    end: "2027-06-15T11:00:00.000Z",
    location: "https://meet.google.com/abc",
  });
  assert.match(gcal, /^https:\/\/calendar\.google\.com\/calendar\/render\?/);
  assert.ok(!gcal.includes("private"));

  const ics = calendarFile({
    id: "booking-1",
    title: "Entretien : Développeur — Société ABC",
    start: "2027-06-15T10:00:00.000Z",
    end: "2027-06-15T11:00:00.000Z",
    revision: 2,
    location: "12 rue de la Paix, Paris",
  });
  assert.match(ics, /UID:booking-1@career-studio/);
  assert.match(ics, /SEQUENCE:2/);
  assert.match(ics, /LOCATION:12 rue de la Paix\\, Paris/);
});

test("INT-07 thank-you email draft uses strictly verified inputs without inventing names", () => {
  const frDraft = buildThankYouDraft({ locale: "fr", company: "Société ABC", jobTitle: "Chef de projet" });
  assert.match(frDraft.subject, /Chef de projet/);
  assert.match(frDraft.body, /^Bonjour,/);
  const enDraft = buildThankYouDraft({ locale: "en", company: "Acme", person: "Alex" });
  assert.match(enDraft.body, /^Hello Alex,/);
});

test("INT-08 conversion metric deduplicates multi-round interviews, excludes drafts/cancelled, and handles zero denominator (A19)", () => {
  const now = Date.parse("2027-06-15T12:00:00.000Z");
  const applications = Array.from({ length: 22 }, (_, i) => ({ id: `app-${i}` }));
  const trackers: Record<string, { status: string; events: Array<{ status: string; date: string }> }> = {};
  // 20 sent applications + 2 drafts (excluded)
  for (let i = 0; i < 20; i += 1) {
    trackers[`app-${i}`] = { status: "applied", events: [{ status: "applied", date: "2027-06-01" }] };
  }
  trackers["app-20"] = { status: "preparing", events: [] };
  trackers["app-21"] = { status: "preparing", events: [] };

  const bookings: Array<Pick<CalendarBooking, "application_id" | "status" | "starts_at">> = [
    // 3 rounds on app-0 -> counts as 1
    { application_id: "app-0", status: "completed", starts_at: "2027-06-05T10:00:00Z" },
    { application_id: "app-0", status: "completed", starts_at: "2027-06-08T10:00:00Z" },
    { application_id: "app-0", status: "confirmed", starts_at: "2027-06-18T10:00:00Z" },
    // 3 more distinct applications
    { application_id: "app-1", status: "confirmed", starts_at: "2027-06-16T10:00:00Z" },
    { application_id: "app-2", status: "completed", starts_at: "2027-06-10T10:00:00Z" },
    { application_id: "app-3", status: "confirmed", starts_at: "2027-06-17T10:00:00Z" },
    // Pending & cancelled only -> must NOT count
    { application_id: "app-4", status: "pending", starts_at: "2027-06-19T10:00:00Z" },
    { application_id: "app-5", status: "cancelled", starts_at: "2027-06-12T10:00:00Z" },
    // Unlinked interview -> counted separately
    { application_id: null, status: "confirmed", starts_at: "2027-06-16T14:00:00Z" },
  ];

  const stats = computeInterviewConversionStats({ applications, trackers, bookings, periodDays: 90, now });
  assert.equal(stats.sentApplications, 20);
  assert.equal(stats.applicationsWithInterview, 4);
  assert.equal(stats.conversionRatePct, 20);
  assert.equal(stats.unlinkedInterviews, 1);
  assert.equal(stats.insufficientData, false);

  const empty = computeInterviewConversionStats({ applications: [], trackers: {}, bookings: [], periodDays: 90, now });
  assert.equal(empty.insufficientData, true);
  assert.equal(empty.conversionRatePct, null);
});

test("INT-03 describeAvailabilityExposure detects active catch-all invitations", () => {
  const now = Date.parse("2027-06-15T12:00:00Z");
  const invs: CalendarInvitation[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      revision: 0,
      token: "a".repeat(64),
      label: "Recruiter A",
      company: "Co A",
      active: true,
      expires_at: null,
      total_limit: 2,
      active_limit: 1,
      approval: false,
      cutoff_hours: 4,
      slot_ids: null,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      revision: 0,
      token: "b".repeat(64),
      label: "Recruiter B",
      company: "Co B",
      active: false,
      expires_at: null,
      total_limit: 2,
      active_limit: 1,
      approval: false,
      cutoff_hours: 4,
      slot_ids: null,
    },
  ];
  const exp = describeAvailabilityExposure(invs, now);
  assert.equal(exp.activeCount, 1);
  assert.equal(exp.catchAllActive.length, 1);
  assert.equal(exp.scopedActive.length, 0);
});
