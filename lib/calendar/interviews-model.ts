import { invitationState, type CalendarBooking, type CalendarInvitation } from "./types.ts";

export type InterviewTiming = "upcoming" | "soon" | "in_progress" | "finished";

/** Proximity threshold before start time where joining/connection details become primary. */
export const INTERVIEW_SOON_WINDOW_MINUTES = 30;

export type InterviewPrimaryAction =
  | { kind: "reschedule" }
  | { kind: "none" }
  | { kind: "confirm_decline"; expired: boolean }
  | { kind: "confirm_attendance" }
  | { kind: "followup"; followupDate: string | null }
  | { kind: "record_outcome" }
  | { kind: "view_summary" }
  | { kind: "summarize_interview" }
  | { kind: "add_next_round" }
  | { kind: "edit_outcome" }
  | { kind: "join_video"; url: string }
  | { kind: "call_phone"; phone: string }
  | { kind: "copy_address"; address: string }
  | { kind: "open_details" }
  | { kind: "prepare_ai"; hasSavedPrep: boolean };

export const INTERVIEW_TYPE_LABELS: Record<
  "hr" | "technical" | "manager" | "other",
  { fr: string; en: string }
> = {
  hr: { fr: "Entretien RH", en: "HR interview" },
  technical: { fr: "Entretien technique", en: "Technical interview" },
  manager: { fr: "Entretien manager", en: "Manager interview" },
  other: { fr: "Autre entretien", en: "Other interview" },
};

export const INTERVIEW_FORMAT_LABELS: Record<
  "video" | "phone" | "onsite" | "tbd",
  { fr: string; en: string }
> = {
  video: { fr: "Visioconférence", en: "Video call" },
  phone: { fr: "Téléphone", en: "Phone" },
  onsite: { fr: "Sur place", en: "On-site" },
  tbd: { fr: "À préciser", en: "To be confirmed" },
};

export const INTERVIEW_OUTCOME_LABELS: Record<
  "" | "waiting" | "next_step" | "offer" | "rejected" | "withdrawn",
  { fr: string; en: string }
> = {
  "": { fr: "Non renseigné", en: "Not recorded" },
  waiting: { fr: "En attente de réponse", en: "Waiting for response" },
  next_step: { fr: "Étape suivante", en: "Next stage" },
  offer: { fr: "Offre reçue", en: "Offer received" },
  rejected: { fr: "Refus", en: "Rejected" },
  withdrawn: { fr: "Retrait", en: "Withdrawn" },
};

/**
 * Selects the closest confirmed interview that has not ended yet.
 * Never returns pending requests, cancelled, declined, or already completed appointments.
 */
export function selectNextInterview(
  bookings: ReadonlyArray<CalendarBooking>,
  now = Date.now(),
): { booking: CalendarBooking; inProgress: boolean } | null {
  const candidates = bookings
    .filter((b) => b.status === "confirmed" && Date.parse(b.ends_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  if (candidates.length === 0) return null;
  const first = candidates[0];
  const inProgress = Date.parse(first.starts_at) <= now && Date.parse(first.ends_at) > now;
  return { booking: first, inProgress };
}

/**
 * Classifies an interview's timing to pick the contextual primary CTA:
 * - upcoming (> 30 min before start): Prepare with AI
 * - soon (<= 30 min before start) / in_progress: Join interview (if link/phone/address)
 * - finished (ends_at <= now): Record outcome
 */
export function classifyInterviewTiming(
  booking: Pick<CalendarBooking, "starts_at" | "ends_at" | "status">,
  now = Date.now(),
): InterviewTiming {
  const startMs = Date.parse(booking.starts_at);
  const endMs = Date.parse(booking.ends_at);
  if (booking.status === "completed" || endMs <= now) return "finished";
  if (startMs <= now && endMs > now) return "in_progress";
  if (startMs - now <= INTERVIEW_SOON_WINDOW_MINUTES * 60_000) return "soon";
  return "upcoming";
}

/**
 * Single source of truth for the primary contextual action across Hero card, List rows, and Detail modal (R04).
 * Separates appointment lifecycle status from hiring outcome and follows strict top-to-bottom priority:
 * 1. Declined -> none (never auto-converts to a new interview)
 * 2. Cancelled -> reschedule (new interview)
 * 3. Pending -> confirm / decline (with expiry check)
 * 4. Confirmed & past end time -> confirm_attendance (demotes AI prep & connection info)
 * 5. Completed -> waiting: followup; empty outcome: record_outcome; saved summary: view_summary;
 *    sufficient notes & enabled summary: summarize_interview; next_step: add_next_round; else edit_outcome
 * 6. Confirmed & soon (<= 30 min) or in progress -> join_video / call_phone / copy_address / open_details
 * 7. Confirmed & upcoming -> prepare_ai (open saved prep or generate with AI)
 */
export function resolveInterviewPrimaryAction(
  booking: Pick<CalendarBooking, "status" | "starts_at" | "ends_at" | "private">,
  options: {
    now?: number;
    hasSavedPrep?: boolean;
    hasSavedSummary?: boolean;
    canRunPaidSummary?: boolean;
  } = {},
): InterviewPrimaryAction {
  const now = options.now ?? Date.now();
  const hasSavedPrep = Boolean(options.hasSavedPrep);
  const hasSavedSummary = Boolean(options.hasSavedSummary);
  const canRunPaidSummary = options.canRunPaidSummary ?? true;

  if (booking.status === "declined") return { kind: "none" };
  if (booking.status === "cancelled") return { kind: "reschedule" };
  if (booking.status === "pending") {
    return { kind: "confirm_decline", expired: Date.parse(booking.starts_at) <= now };
  }

  const endMs = Date.parse(booking.ends_at);
  if (booking.status === "confirmed" && endMs <= now) {
    return { kind: "confirm_attendance" };
  }

  if (booking.status === "completed") {
    const outcome = booking.private?.outcome ?? "";
    if (outcome === "waiting") {
      return { kind: "followup", followupDate: booking.private?.followup_date ?? null };
    }
    if (!outcome) {
      return { kind: "record_outcome" };
    }
    if (hasSavedSummary) {
      return { kind: "view_summary" };
    }
    const notesLen = (booking.private?.outcome_notes ?? "").trim().length;
    if (notesLen >= 20 && canRunPaidSummary) {
      return { kind: "summarize_interview" };
    }
    if (outcome === "next_step") {
      return { kind: "add_next_round" };
    }
    return { kind: "edit_outcome" };
  }

  const timing = classifyInterviewTiming(booking, now);
  if (timing === "soon" || timing === "in_progress") {
    const fmt = booking.private?.interview_format ?? "tbd";
    const safeUrl = safeHttpsMeetingUrl(booking.private?.meeting_url);
    if (fmt === "video" && safeUrl) return { kind: "join_video", url: safeUrl };
    if (fmt === "phone" && booking.private?.meeting_phone?.trim()) {
      return { kind: "call_phone", phone: booking.private.meeting_phone.trim() };
    }
    if (fmt === "onsite" && booking.private?.meeting_address?.trim()) {
      return { kind: "copy_address", address: booking.private.meeting_address.trim() };
    }
    return { kind: "open_details" };
  }

  return { kind: "prepare_ai", hasSavedPrep };
}

/**
 * Interview-scoped status labels with proper French masculine singular agreement ("Terminé", never "Terminées") (R06).
 */
export function formatInterviewStatusLabel(status: CalendarBooking["status"], locale: "fr" | "en"): string {
  if (locale === "fr") {
    switch (status) {
      case "pending":
        return "En attente de validation";
      case "confirmed":
        return "Confirmé";
      case "completed":
        return "Terminé";
      case "cancelled":
        return "Annulé";
      case "declined":
        return "Refusé";
    }
  }
  switch (status) {
    case "pending":
      return "Awaiting approval";
    case "confirmed":
      return "Confirmed";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "declined":
      return "Declined";
  }
}

/** Singular/plural formatter for completed interview counts in FR and EN (R06). */
export function formatCompletedInterviewsCount(count: number, locale: "fr" | "en"): string {
  if (locale === "fr") {
    return count <= 1 ? `${count} entretien terminé` : `${count} entretiens terminés`;
  }
  return count === 1 ? "1 completed interview" : `${count} completed interviews`;
}

/** Singular/plural formatter for active/total invitations summary in FR and EN (R06). */
export function formatInvitationsCountSummary(active: number, total: number, locale: "fr" | "en"): string {
  if (locale === "fr") {
    return active <= 1 ? `${active} invitation active sur ${total}` : `${active} invitations actives sur ${total}`;
  }
  return active === 1 ? `1 active invitation of ${total}` : `${active} active invitations of ${total}`;
}

/**
 * Finds the first confirmed booking overlapping [startsAt, endsAt] (owner-side helper).
 */
export function findConflictingBooking(
  bookings: ReadonlyArray<CalendarBooking>,
  startsAt: string,
  endsAt: string,
  excludeId?: string,
): CalendarBooking | null {
  const a = Date.parse(startsAt);
  const b = Date.parse(endsAt);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return (
    bookings.find(
      (item) =>
        item.status === "confirmed" &&
        item.id !== excludeId &&
        Date.parse(item.starts_at) < b &&
        Date.parse(item.ends_at) > a,
    ) ?? null
  );
}

/**
 * Validates that a meeting URL is a safe HTTPS URL (rejects http:, javascript:, data:, etc.).
 */
export function safeHttpsMeetingUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname || parsed.hostname.includes(" ")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Formats a concise human title for an interview: Job title · Company (or Company alone when role is empty).
 */
export function formatInterviewTitle(booking: Pick<CalendarBooking, "company" | "job_title" | "person">): string {
  const role = booking.job_title.trim();
  const company = booking.company.trim();
  if (role && company) return `${role} · ${company}`;
  if (company) return company;
  return booking.person.trim() || "Entretien";
}

/**
 * Builds an editable, strictly factual FR/EN thank-you email draft without inventing names, figures, or promises.
 */
export function buildThankYouDraft(input: {
  locale: "fr" | "en";
  company: string;
  jobTitle?: string;
  person?: string;
  highlights?: string;
}): { subject: string; body: string } {
  const company = input.company.trim();
  const role = input.jobTitle?.trim() || "";
  const person = input.person?.trim() || "";
  const highlights = input.highlights?.trim() || "";

  if (input.locale === "fr") {
    const subject = role
      ? `Merci pour notre échange — ${role}${company ? ` (${company})` : ""}`
      : `Merci pour notre échange${company ? ` — ${company}` : ""}`;
    const greeting = person ? `Bonjour ${person},` : "Bonjour,";
    const lines = [
      greeting,
      "",
      role
        ? `Je vous remercie pour le temps que vous m’avez accordé lors de notre entretien concernant le poste de ${role}${company ? ` chez ${company}` : ""}.`
        : `Je vous remercie pour le temps que vous m’avez accordé lors de notre échange${company ? ` avec ${company}` : ""}.`,
      highlights ? `\nPoints retenus de notre échange :\n${highlights}` : "",
      "",
      "Je reste à votre disposition pour toute information complémentaire et me tiens disponible pour la suite du processus.",
      "",
      "Bien cordialement,",
    ].filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""));
    return { subject, body: lines.join("\n") };
  }

  const subject = role
    ? `Thank you for our conversation — ${role}${company ? ` (${company})` : ""}`
    : `Thank you for our conversation${company ? ` — ${company}` : ""}`;
  const greeting = person ? `Hello ${person},` : "Hello,";
  const lines = [
    greeting,
    "",
    role
      ? `Thank you for taking the time to speak with me regarding the ${role} role${company ? ` at ${company}` : ""}.`
      : `Thank you for taking the time to speak with me${company ? ` at ${company}` : ""}.`,
    highlights ? `\nKey takeaways from our conversation:\n${highlights}` : "",
    "",
    "Please let me know if I can provide any additional information, and I look forward to the next steps.",
    "",
    "Best regards,",
  ].filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""));
  return { subject, body: lines.join("\n") };
}

export type InterviewConversionStats = {
  periodDays: number;
  sentApplications: number;
  applicationsWithInterview: number;
  unlinkedInterviews: number;
  conversionRatePct: number | null;
  insufficientData: boolean;
};

/**
 * P2 Metric: distinct sent applications in period that reached at least one confirmed or completed interview.
 * Excludes drafts, pending-only booking requests, and cancelled-only appointments.
 * Deduplicates multiple interview rounds for the same application; tracks unlinked interviews separately.
 */
export function computeInterviewConversionStats(input: {
  applications: ReadonlyArray<{ id: string }>;
  trackers: Record<string, { status: string; events?: ReadonlyArray<{ status: string; date: string }> }>;
  bookings: ReadonlyArray<Pick<CalendarBooking, "application_id" | "status" | "starts_at">>;
  periodDays: number;
  now?: number;
}): InterviewConversionStats {
  const now = input.now ?? Date.now();
  const cutoffMs = now - input.periodDays * 86_400_000;
  const sentAppIds = new Set<string>();

  for (const app of input.applications) {
    const tracker = input.trackers[app.id];
    if (!tracker || tracker.status === "preparing") continue;
    const sentEvent = (tracker.events ?? []).find((ev) => ev.status === "applied" && Number.isFinite(Date.parse(ev.date)));
    if (sentEvent) {
      const sentMs = Date.parse(sentEvent.date);
      if (sentMs >= cutoffMs && sentMs <= now + 86_400_000) {
        sentAppIds.add(app.id);
      }
    } else if (["applied", "interview", "offer", "rejected", "withdrawn"].includes(tracker.status)) {
      // Fallback when tracker moved past draft without an explicit dated applied event.
      const anyEvent = (tracker.events ?? []).find((ev) => Number.isFinite(Date.parse(ev.date)));
      if (anyEvent && Date.parse(anyEvent.date) >= cutoffMs) {
        sentAppIds.add(app.id);
      }
    }
  }

  const reachedInterviewAppIds = new Set<string>();
  let unlinkedInterviews = 0;

  for (const booking of input.bookings) {
    if (booking.status !== "confirmed" && booking.status !== "completed") continue;
    if (booking.application_id) {
      if (sentAppIds.has(booking.application_id)) {
        reachedInterviewAppIds.add(booking.application_id);
      }
    } else if (Date.parse(booking.starts_at) >= cutoffMs) {
      unlinkedInterviews += 1;
    }
  }

  const sentApplications = sentAppIds.size;
  const applicationsWithInterview = reachedInterviewAppIds.size;
  const insufficientData = sentApplications === 0;
  const conversionRatePct = insufficientData
    ? null
    : Math.round((applicationsWithInterview / sentApplications) * 100);

  return {
    periodDays: input.periodDays,
    sentApplications,
    applicationsWithInterview,
    unlinkedInterviews,
    conversionRatePct,
    insufficientData,
  };
}

/**
 * Summarizes who can currently book availability slots ("Qui peut réserver ?").
 * Explicitly flags active catch-all invitations (slot_ids === null) that automatically include future slots.
 */
export function describeAvailabilityExposure(
  invitations: ReadonlyArray<CalendarInvitation>,
  now = Date.now(),
): {
  activeCount: number;
  catchAllActive: CalendarInvitation[];
  scopedActive: CalendarInvitation[];
} {
  const active = invitations.filter((inv) => invitationState(inv, now) === "active");
  return {
    activeCount: active.length,
    catchAllActive: active.filter((inv) => inv.slot_ids === null),
    scopedActive: active.filter((inv) => inv.slot_ids !== null),
  };
}
