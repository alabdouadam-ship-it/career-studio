import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildThankYouDraft,
  classifyInterviewTiming,
  computeInterviewConversionStats,
  describeAvailabilityExposure,
  findConflictingBooking,
  formatCompletedInterviewsCount,
  formatInterviewStatusLabel,
  formatInvitationsCountSummary,
  INTERVIEW_SOON_WINDOW_MINUTES,
  resolveInterviewPrimaryAction,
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

test("R04 resolveInterviewPrimaryAction follows strict state and fixed-clock priority order", () => {
  assert.equal(INTERVIEW_SOON_WINDOW_MINUTES, 30);

  const base = makeBooking({
    starts_at: "2027-06-15T10:00:00.000Z",
    ends_at: "2027-06-15T11:00:00.000Z",
  });

  // 1. Declined -> never auto-converts to a new interview
  assert.deepEqual(
    resolveInterviewPrimaryAction({ ...base, status: "declined" }, { now: Date.parse("2027-06-15T08:00:00.000Z") }),
    { kind: "none" },
  );

  // 2. Cancelled -> reschedule
  assert.deepEqual(
    resolveInterviewPrimaryAction({ ...base, status: "cancelled" }, { now: Date.parse("2027-06-15T08:00:00.000Z") }),
    { kind: "reschedule" },
  );

  // 3. Pending future vs expired
  assert.deepEqual(
    resolveInterviewPrimaryAction({ ...base, status: "pending" }, { now: Date.parse("2027-06-15T09:00:00.000Z") }),
    { kind: "confirm_decline", expired: false },
  );
  assert.deepEqual(
    resolveInterviewPrimaryAction({ ...base, status: "pending" }, { now: Date.parse("2027-06-15T10:00:00.000Z") }),
    { kind: "confirm_decline", expired: true },
  );

  // 4. Confirmed upcoming (> 30 min before start) -> prepare_ai (with/without saved prep)
  assert.deepEqual(
    resolveInterviewPrimaryAction(base, { now: Date.parse("2027-06-15T09:00:00.000Z"), hasSavedPrep: false }),
    { kind: "prepare_ai", hasSavedPrep: false },
  );
  assert.deepEqual(
    resolveInterviewPrimaryAction(base, { now: Date.parse("2027-06-15T09:00:00.000Z"), hasSavedPrep: true }),
    { kind: "prepare_ai", hasSavedPrep: true },
  );

  // 5. Soon (<= 30 min before start) & in progress -> join / phone / address / open_details
  const soonNow = Date.parse("2027-06-15T09:40:00.000Z");
  const duringNow = Date.parse("2027-06-15T10:30:00.000Z");
  assert.deepEqual(
    resolveInterviewPrimaryAction(
      {
        ...base,
        private: {
          interview_type: "technical",
          interview_format: "video",
          meeting_url: "https://meet.google.com/abc",
          meeting_phone: "",
          meeting_address: "",
          private_notes: "",
          outcome: "",
          outcome_notes: "",
          followup_date: null,
          reminder_24h: true,
          reminder_1h: true,
          thank_you_draft: "",
        },
      },
      { now: soonNow },
    ),
    { kind: "join_video", url: "https://meet.google.com/abc" },
  );
  assert.deepEqual(
    resolveInterviewPrimaryAction(
      {
        ...base,
        private: {
          interview_type: "hr",
          interview_format: "phone",
          meeting_url: "",
          meeting_phone: "+33 6 12 34 56 78",
          meeting_address: "",
          private_notes: "",
          outcome: "",
          outcome_notes: "",
          followup_date: null,
          reminder_24h: true,
          reminder_1h: true,
          thank_you_draft: "",
        },
      },
      { now: duringNow },
    ),
    { kind: "call_phone", phone: "+33 6 12 34 56 78" },
  );
  assert.deepEqual(
    resolveInterviewPrimaryAction(
      {
        ...base,
        private: {
          interview_type: "manager",
          interview_format: "onsite",
          meeting_url: "",
          meeting_phone: "",
          meeting_address: "12 rue de la Paix, Paris",
          private_notes: "",
          outcome: "",
          outcome_notes: "",
          followup_date: null,
          reminder_24h: true,
          reminder_1h: true,
          thank_you_draft: "",
        },
      },
      { now: duringNow },
    ),
    { kind: "copy_address", address: "12 rue de la Paix, Paris" },
  );
  // Missing connection info while soon/in-progress -> open_details
  assert.deepEqual(resolveInterviewPrimaryAction(base, { now: duringNow }), { kind: "open_details" });

  // 6. Exact end time & after end time (unconfirmed) -> confirm_attendance (never paid AI prep)
  assert.deepEqual(
    resolveInterviewPrimaryAction(base, { now: Date.parse("2027-06-15T11:00:00.000Z") }),
    { kind: "confirm_attendance" },
  );
  assert.deepEqual(
    resolveInterviewPrimaryAction(base, { now: Date.parse("2027-06-15T12:00:00.000Z") }),
    { kind: "confirm_attendance" },
  );

  // 7. Completed states
  const completedBase = {
    ...base,
    status: "completed" as const,
    private: {
      interview_type: "technical" as const,
      interview_format: "video" as const,
      meeting_url: "",
      meeting_phone: "",
      meeting_address: "",
      private_notes: "",
      outcome: "" as const,
      outcome_notes: "",
      followup_date: null as string | null,
      reminder_24h: true,
      reminder_1h: true,
      thank_you_draft: "",
    },
  };
  const afterNow = Date.parse("2027-06-15T15:00:00.000Z");

  // Completed without outcome -> record_outcome
  assert.deepEqual(resolveInterviewPrimaryAction(completedBase, { now: afterNow }), { kind: "record_outcome" });

  // Completed waiting without/with followup_date -> followup
  assert.deepEqual(
    resolveInterviewPrimaryAction(
      { ...completedBase, private: { ...completedBase.private, outcome: "waiting", followup_date: null } },
      { now: afterNow },
    ),
    { kind: "followup", followupDate: null },
  );
  assert.deepEqual(
    resolveInterviewPrimaryAction(
      { ...completedBase, private: { ...completedBase.private, outcome: "waiting", followup_date: "2027-06-22" } },
      { now: afterNow },
    ),
    { kind: "followup", followupDate: "2027-06-22" },
  );

  // Completed with outcome + sufficient notes -> summarize_interview when enabled, view_summary when saved, never disabled paid CTA
  const withNotes = {
    ...completedBase,
    private: {
      ...completedBase.private,
      outcome: "offer" as const,
      outcome_notes: "Discussed SQL architecture and team roadmap in detail.",
    },
  };
  assert.deepEqual(resolveInterviewPrimaryAction(withNotes, { now: afterNow, canRunPaidSummary: true }), {
    kind: "summarize_interview",
  });
  assert.deepEqual(resolveInterviewPrimaryAction(withNotes, { now: afterNow, hasSavedSummary: true }), {
    kind: "view_summary",
  });
  assert.deepEqual(resolveInterviewPrimaryAction(withNotes, { now: afterNow, canRunPaidSummary: false }), {
    kind: "edit_outcome",
  });

  // Completed with next_step and short notes -> add_next_round
  assert.deepEqual(
    resolveInterviewPrimaryAction(
      { ...completedBase, private: { ...completedBase.private, outcome: "next_step", outcome_notes: "OK" } },
      { now: afterNow },
    ),
    { kind: "add_next_round" },
  );
});

test("R06 French masculine interview status and FR/EN singular-plural count formatters", () => {
  assert.equal(formatInterviewStatusLabel("completed", "fr"), "Terminé");
  assert.equal(formatInterviewStatusLabel("completed", "en"), "Completed");
  assert.equal(formatInterviewStatusLabel("confirmed", "fr"), "Confirmé");
  assert.equal(formatInterviewStatusLabel("cancelled", "fr"), "Annulé");

  assert.equal(formatCompletedInterviewsCount(0, "fr"), "0 entretien terminé");
  assert.equal(formatCompletedInterviewsCount(1, "fr"), "1 entretien terminé");
  assert.equal(formatCompletedInterviewsCount(2, "fr"), "2 entretiens terminés");
  assert.equal(formatCompletedInterviewsCount(0, "en"), "0 completed interviews");
  assert.equal(formatCompletedInterviewsCount(1, "en"), "1 completed interview");
  assert.equal(formatCompletedInterviewsCount(2, "en"), "2 completed interviews");

  assert.equal(formatInvitationsCountSummary(0, 5, "fr"), "0 invitation active sur 5");
  assert.equal(formatInvitationsCountSummary(1, 5, "fr"), "1 invitation active sur 5");
  assert.equal(formatInvitationsCountSummary(2, 5, "fr"), "2 invitations actives sur 5");
  assert.equal(formatInvitationsCountSummary(0, 5, "en"), "0 active invitations of 5");
  assert.equal(formatInvitationsCountSummary(1, 5, "en"), "1 active invitation of 5");
  assert.equal(formatInvitationsCountSummary(2, 5, "en"), "2 active invitations of 5");
});

test("B0-01 mobile interview modal resets Tailwind v4 CSS translate property so dialog stays in viewport", () => {
  const interviewsCss = fs.readFileSync(path.join(process.cwd(), "app", "interviews.css"), "utf8");
  const mobileBlockStart = interviewsCss.indexOf("@media (max-width: 640px)");
  assert.ok(mobileBlockStart !== -1, "Expected @media (max-width: 640px) block in app/interviews.css");
  const mobileBlock = interviewsCss.slice(mobileBlockStart);
  assert.match(mobileBlock, /\[data-slot="dialog-content"\]\.interview-modal-dialog[\s\S]*translate:\s*none;/);
  assert.match(mobileBlock, /--tw-translate-x:\s*0px;/);
  assert.match(mobileBlock, /--tw-translate-y:\s*0px;/);
  assert.match(mobileBlock, /right:\s*0;/);
  assert.match(mobileBlock, /bottom:\s*0;/);

  const globalsCss = fs.readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");
  assert.match(globalsCss, /\.job-preview-dialog\{[^}]*translate:none!important;/);
});
