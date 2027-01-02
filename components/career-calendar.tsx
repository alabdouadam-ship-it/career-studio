"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  Bell,
  Calendar as CalendarIcon,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Filter,
  HelpCircle,
  Link2,
  MoreHorizontal,
  Phone,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Video,
} from "lucide-react";
import { CalendarDownload } from "./calendar-download";
import { calendarItems } from "@/lib/calendar/display";
import { InvitationCopyButton } from "@/components/invitation-copy-button";
import { CalendarWeek } from "@/components/calendar-week";
import { changeCalendar, readBookingNotifications, readCalendar, type BookingNotificationRow } from "@/app/actions/calendar";
import { calendarAttention } from "@/lib/calendar/attention";
import { BookingApplicationLink } from "@/components/calendar-application-link";
import { InterviewFormDialog } from "@/components/interview-form-dialog";
import { InterviewOutcomePanel } from "@/components/interview-outcome-panel";
import { PointCost } from "@/components/points-wallet";
import type { CalendarFeed } from "@/components/use-calendar-feed";
import type { ApplicationSummary } from "@/lib/career/applications";
import type { Tracker } from "@/lib/career/tracker";
import { useCalendarClock, useCalendarReady } from "@/components/use-calendar-clock";
import { useCalendarPreferences as usePreferences } from "./calendar-audience";
import { useConfirmAction } from "./confirm-action";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EntryForm, InvitationForm, ManualBookingForm } from "@/components/calendar-forms";
import {
  bookingStatuses,
  calendarCategories,
  invitationState,
  quotaUsage,
  type CalendarBooking,
  type CalendarEntry,
  type CalendarInvitation,
} from "@/lib/calendar/types";
import {
  classifyInterviewTiming,
  computeInterviewConversionStats,
  describeAvailabilityExposure,
  formatInterviewTitle,
  INTERVIEW_FORMAT_LABELS,
  INTERVIEW_OUTCOME_LABELS,
  INTERVIEW_TYPE_LABELS,
  safeHttpsMeetingUrl,
  selectNextInterview,
} from "@/lib/calendar/interviews-model";

function formSnapshot(root: HTMLElement | null) {
  return JSON.stringify(
    Array.from(root?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("form input, form textarea, form select") ?? []).map(
      (field) => [field.tagName, field.getAttribute("name"), field.type, field.value, "checked" in field ? field.checked : null],
    ),
  );
}

type Editor =
  | { kind: "entry"; item?: CalendarEntry; initialStart?: string }
  | { kind: "invitation"; item?: CalendarInvitation }
  | { kind: "move"; item: CalendarBooking };

type TopTab = "interviews" | "availability" | "invitations";
type InterviewBucket = "upcoming" | "past" | "cancelled";
type InvFilter = "all" | "active" | "expired" | "inactive";

export function CareerCalendar({
  feed,
  ownerName,
  seenAt,
  onSeen,
  applications,
  trackers,
  onOpenApplication,
  onOpenTracker,
  onTrackerSaved,
  onPrepareInterview,
  initialAddApplicationId,
  onInitialAddConsumed,
}: {
  feed: CalendarFeed;
  ownerName: string;
  seenAt: string | null;
  onSeen: (at: string) => void;
  applications: ApplicationSummary[];
  trackers: Record<string, Tracker>;
  onOpenApplication: (id: string) => void;
  onOpenTracker: (id: string) => void;
  onTrackerSaved: (tracker: Tracker) => void;
  onPrepareInterview?: (booking: CalendarBooking) => void;
  initialAddApplicationId?: string | null;
  onInitialAddConsumed?: () => void;
}) {
  const now = useCalendarClock();
  const ready = useCalendarReady();
  const { t, locale, recruiter } = usePreferences();
  const fr = locale === "fr";
  const tx = (a: string, b: string) => (fr ? a : b);
  const data = feed.data;
  const loading = !feed.loaded;
  const { confirm, confirmation } = useConfirmAction();

  const [busy, setBusy] = useState(false);
  const [actionError, setError] = useState("");
  const [notice, setNotice] = useState("");
  const error = actionError || feed.error;

  const [visitSince] = useState(seenAt);
  const attention = calendarAttention(data.bookings, visitSince, now);
  const freshIds = new Set(attention.fresh.map((f) => f.id));
  const latest = calendarAttention(data.bookings, null, now).latest;
  useEffect(() => {
    if (feed.loaded && !feed.error && latest) onSeen(latest);
  }, [feed.loaded, feed.error, latest, onSeen]);

  const [tab, setTab] = useState<TopTab>("interviews");
  const [view, setView] = useState<"list" | "week" | "month">("list");
  const [bucket, setBucket] = useState<InterviewBucket>("upcoming");
  const [month, setMonth] = useState(() => new Date());
  const [includeActivities, setIncludeActivities] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [invFilter, setInvFilter] = useState<InvFilter>("all");
  const [invitationId, setInvitationId] = useState<string | null>(null);
  const [justCreatedInvitationId, setJustCreatedInvitationId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [interviewForm, setInterviewForm] = useState<{
    editing?: CalendarBooking | null;
    preselectedAppId?: string | null;
  } | null>(() => (initialAddApplicationId ? { editing: null, preselectedAppId: initialAddApplicationId } : null));
  const [selectedBooking, setSelectedBooking] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const id = new URL(window.location.href).searchParams.get("booking");
    return id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
  });
  const [heroMenuOpen, setHeroMenuOpen] = useState(false);
  const [copiedAddrId, setCopiedAddrId] = useState<string | null>(null);
  const [notifRows, setNotifRows] = useState<BookingNotificationRow[]>([]);
  const [showConversion, setShowConversion] = useState(false);

  const pendingSectionRef = useRef<HTMLElement>(null);
  const reload = feed.reload;
  const writing = useRef(false);

  useEffect(() => {
    if (initialAddApplicationId) {
      onInitialAddConsumed?.();
    }
  }, [initialAddApplicationId, onInitialAddConsumed]);

  // Load sanitized notification log when viewing a booking's details
  useEffect(() => {
    if (!selectedBooking) return;
    let cancelled = false;
    void readBookingNotifications(selectedBooking)
      .then((res) => {
        if (!cancelled && res.ok) setNotifRows(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedBooking]);

  const [editorVersion, setEditorVersion] = useState(0);
  const editorElement = useRef<HTMLDivElement>(null);
  const initialForm = useRef("");
  const attachEditor = useCallback((node: HTMLDivElement | null) => {
    editorElement.current = node;
    if (node) initialForm.current = formSnapshot(node);
  }, []);
  const editorChanged = () => formSnapshot(editorElement.current) !== initialForm.current;
  const canLeaveEditor = () => !editorChanged() || window.confirm(t("Discard unsaved changes?"));

  async function mutate(action: string, p: unknown) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await changeCalendar(action, p);
      if (!r.ok) {
        setError(r.error);
        await reload();
        return;
      }
      setEditor(null);
      if (action === "save_invitation") {
        setTab("invitations");
        const id = (p as { id?: string }).id;
        if (id) {
          setInvitationId(id);
          setJustCreatedInvitationId(id);
        }
        setNotice(tx("Lien créé. Envoyez-le à votre contact.", "Link created. Send it to your contact."));
      } else {
        setNotice(
          r.data
            ? fr
              ? `${r.data.created} créneaux créés · ${r.data.skipped} doublons ignorés.`
              : `${r.data.created} slots created · ${r.data.skipped} duplicates skipped.`
            : tx("Enregistré.", "Saved."),
        );
      }
      await reload();
    } catch {
      setError("The change could not be saved. Please try again.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  async function reloadEditor() {
    if (!editor || !editor.item) return;
    if (editorChanged() && !window.confirm(t("Replace your unsaved form with the latest saved version?"))) return;
    setBusy(true);
    try {
      const r = await readCalendar();
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const id = editor.item.id;
      const next =
        editor.kind === "entry"
          ? r.data.entries.find((x) => x.id === id)
          : editor.kind === "invitation"
            ? r.data.invitations.find((x) => x.id === id)
            : r.data.bookings.find((x) => x.id === id);
      if (!next) {
        setEditor(null);
        setError("This calendar item no longer exists.");
        await reload();
        return;
      }
      setEditor({ ...editor, item: next } as Editor);
      setEditorVersion((v) => v + 1);
      setError("");
      await reload();
    } catch {
      setError("The calendar could not be loaded. Try refreshing it.");
    } finally {
      setBusy(false);
    }
  }

  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris" : "Europe/Paris";
  const formatDateFull = (iso: string) =>
    new Date(iso).toLocaleDateString(fr ? "fr-FR" : "en-GB", { weekday: "long", day: "numeric", month: "long" });
  const formatDateShort = (iso: string) =>
    new Date(iso).toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "short" });
  const formatTime = (iso: string) =>
    new Date(iso).toLocaleTimeString(fr ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  const formatDateTime = (iso: string) =>
    new Date(iso).toLocaleString(fr ? "fr-FR" : "en-GB", { dateStyle: "medium", timeStyle: "short" });

  // Derived interview metrics & states
  const nextInterview = useMemo(() => selectNextInterview(data.bookings, now), [data.bookings, now]);
  const pendingBookings = useMemo(
    () =>
      data.bookings
        .filter((b) => b.status === "pending")
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
    [data.bookings],
  );
  const upcomingConfirmedCount = useMemo(
    () => data.bookings.filter((b) => b.status === "confirmed" && Date.parse(b.ends_at) > now).length,
    [data.bookings, now],
  );
  const completedCount = useMemo(
    () => data.bookings.filter((b) => b.status === "completed").length,
    [data.bookings],
  );
  const activeInvitationsCount = useMemo(
    () => data.invitations.filter((inv) => invitationState(inv, now) === "active").length,
    [data.invitations, now],
  );
  const exposure = useMemo(() => describeAvailabilityExposure(data.invitations, now), [data.invitations, now]);
  const conversionStats = useMemo(
    () => computeInterviewConversionStats({ applications, trackers, bookings: data.bookings, periodDays: 90, now }),
    [applications, trackers, data.bookings, now],
  );

  const isFirstUse =
    !loading &&
    !error &&
    data.bookings.length === 0 &&
    data.entries.length === 0 &&
    data.invitations.length === 0;

  // Active filters count
  const activeFilterCount = (includeActivities ? 1 : 0) + (typeFilter !== "all" ? 1 : 0);

  // Filtered list of interviews for List view (default: interviews only, excluding hero card to avoid duplication)
  const filteredInterviews = useMemo(() => {
    return data.bookings
      .filter((b) => {
        if (bucket === "upcoming") {
          if (b.status !== "confirmed" || Date.parse(b.ends_at) <= now) return false;
          if (view === "list" && nextInterview?.booking.id === b.id) return false;
        } else if (bucket === "past") {
          const isPastConfirmed = b.status === "confirmed" && Date.parse(b.ends_at) <= now;
          if (b.status !== "completed" && !isPastConfirmed) return false;
        } else {
          if (b.status !== "cancelled" && b.status !== "declined") return false;
        }
        if (typeFilter !== "all") {
          const bType = b.private?.interview_type ?? "other";
          if (bType !== typeFilter) return false;
        }
        return true;
      })
      .sort((a, b) =>
        bucket === "past"
          ? Date.parse(b.starts_at) - Date.parse(a.starts_at)
          : Date.parse(a.starts_at) - Date.parse(b.starts_at),
      );
  }, [data.bookings, bucket, now, view, nextInterview, typeFilter]);

  const otherActivities = useMemo(() => {
    if (!includeActivities) return [];
    return data.entries
      .filter((e) => e.category !== "availability" && (bucket === "upcoming" ? Date.parse(e.ends_at) > now : Date.parse(e.ends_at) <= now))
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  }, [includeActivities, data.entries, bucket, now]);

  // Calendar Week / Month grid items (includes interviews + optional activities)
  const gridCategories = includeActivities ? Object.keys(calendarCategories) : ["interviews"];
  const gridItems = useMemo(
    () =>
      calendarItems(data, bucket === "cancelled")
        .filter((i) => gridCategories.includes(i.category))
        .map((i) => (i.booking && freshIds.has(i.booking.id) ? { ...i, title: tx("Nouveau", "New") + " · " + i.title } : i)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, bucket, includeActivities, freshIds.size],
  );

  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  first.setDate(1 - ((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + i);
    return d;
  });
  const weekStart = new Date(month);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
  const todayKey = new Date(now).toDateString();

  function navigate(amount: number) {
    const d = new Date(month);
    if (view === "week") d.setDate(d.getDate() + amount * 7);
    else {
      d.setDate(1);
      d.setMonth(d.getMonth() + amount);
    }
    setMonth(d);
  }

  // Availability list for Tab 2
  const upcomingAvailability = useMemo(
    () =>
      data.entries
        .filter((e) => e.category === "availability" && Date.parse(e.ends_at) > now)
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
    [data.entries, now],
  );

  // Filtered invitations for Tab 3
  const filteredInvitations = useMemo(
    () =>
      data.invitations.filter((inv) => {
        if (invFilter === "all") return true;
        return invitationState(inv, now) === invFilter;
      }),
    [data.invitations, invFilter, now],
  );

  const selectedInvitation = data.invitations.find((i) => i.id === invitationId);

  function renderJoinAction(b: CalendarBooking) {
    const fmt = b.private?.interview_format ?? "tbd";
    const safeUrl = safeHttpsMeetingUrl(b.private?.meeting_url);
    if (fmt === "video" && safeUrl) {
      return (
        <a className="button button-primary small-button" href={safeUrl} target="_blank" rel="noopener noreferrer">
          <Video size={15} aria-hidden="true" />
          {tx("Rejoindre l’entretien", "Join interview")}
        </a>
      );
    }
    if (fmt === "phone" && b.private?.meeting_phone?.trim()) {
      return (
        <a className="button button-primary small-button" href={`tel:${b.private.meeting_phone.replace(/[^+0-9]/g, "")}`}>
          <Phone size={15} aria-hidden="true" />
          {b.private.meeting_phone}
        </a>
      );
    }
    if (fmt === "onsite" && b.private?.meeting_address?.trim()) {
      const copied = copiedAddrId === b.id;
      return (
        <button
          type="button"
          className="button button-outline small-button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(b.private!.meeting_address);
              setCopiedAddrId(b.id);
              window.setTimeout(() => setCopiedAddrId(null), 2500);
            } catch {}
          }}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? tx("Adresse copiée", "Address copied") : tx("Copier l’adresse", "Copy address")}
        </button>
      );
    }
    return (
      <button
        type="button"
        className="button button-outline small-button"
        onClick={() => setInterviewForm({ editing: b })}
      >
        {tx("Ajouter les informations de connexion", "Add connection details")}
      </button>
    );
  }

  function renderBookingDetailModal(b: CalendarBooking) {
    const fmt = b.private?.interview_format ?? "tbd";
    const typ = b.private?.interview_type ?? "other";
    const hasSavedPrep = Boolean(b.application_id && trackers[b.application_id]?.notes?.trim());
    const safeLocation =
      fmt === "onsite" ? b.private?.meeting_address : fmt === "video" ? safeHttpsMeetingUrl(b.private?.meeting_url) ?? undefined : undefined;

    return (
      <article className="interview-detail-body" key={b.id}>
        <div className="interview-detail-head">
          <div>
            <h3>{formatInterviewTitle(b)}</h3>
            <p className="interview-detail-time">
              <Clock size={15} aria-hidden="true" />{" "}
              {formatDateFull(b.starts_at)} · {formatTime(b.starts_at)} – {formatTime(b.ends_at)} ({tz})
            </p>
          </div>
          <span className={`sharing-status-pill is-${b.status === "confirmed" || b.status === "completed" ? "active" : b.status === "pending" ? "changed" : "disabled"}`}>
            {t(bookingStatuses[b.status])}
          </span>
        </div>

        <div className="interview-detail-tags">
          <span>{fr ? INTERVIEW_TYPE_LABELS[typ].fr : INTERVIEW_TYPE_LABELS[typ].en}</span>
          <span aria-hidden="true">·</span>
          <span>{fr ? INTERVIEW_FORMAT_LABELS[fmt].fr : INTERVIEW_FORMAT_LABELS[fmt].en}</span>
          {b.private?.outcome && (
            <>
              <span aria-hidden="true">·</span>
              <strong>{fr ? INTERVIEW_OUTCOME_LABELS[b.private.outcome].fr : INTERVIEW_OUTCOME_LABELS[b.private.outcome].en}</strong>
            </>
          )}
        </div>

        {/* Contextual primary actions */}
        <div className="interviews-row-actions">
          {b.status === "pending" && (
            <>
              <button
                type="button"
                disabled={busy || Date.parse(b.starts_at) <= now}
                className="button button-primary small-button"
                onClick={() => void mutate("approve", { id: b.id, revision: b.revision })}
              >
                <Check size={14} aria-hidden="true" />
                {tx("Confirmer", "Confirm")}
              </button>
              <button
                type="button"
                disabled={busy}
                className="button button-outline small-button"
                onClick={async () => {
                  if (
                    await confirm({
                      title: tx("Refuser cette demande ?", "Decline this request?"),
                      subject: formatInterviewTitle(b),
                      description: formatDateTime(b.starts_at),
                      action: tx("Refuser", "Decline"),
                      destructive: true,
                    })
                  ) {
                    void mutate("decline", { id: b.id, revision: b.revision });
                  }
                }}
              >
                {tx("Refuser", "Decline")}
              </button>
            </>
          )}

          {b.status === "confirmed" && !recruiter && onPrepareInterview && (
            <button
              type="button"
              className="button button-primary small-button"
              onClick={() => {
                setSelectedBooking(null);
                onPrepareInterview(b);
              }}
            >
              <Sparkles size={14} aria-hidden="true" />
              {hasSavedPrep ? tx("Ouvrir la préparation", "Open preparation") : tx("Préparer avec l’IA", "Prepare with AI")}
              {!hasSavedPrep && <PointCost action="prepare_interview" />}
            </button>
          )}

          {b.status === "confirmed" && renderJoinAction(b)}
        </div>

        {/* Separated Edit / Reschedule / Cancel */}
        <div className="interviews-row-actions interview-manage-bar">
          {["confirmed", "pending", "completed"].includes(b.status) && (
            <button
              type="button"
              className="button button-outline small-button"
              disabled={busy}
              onClick={() => {
                setSelectedBooking(null);
                setInterviewForm({ editing: b });
              }}
            >
              {tx("Modifier les informations", "Edit details")}
            </button>
          )}
          {["confirmed", "pending"].includes(b.status) && (
            <>
              <button
                type="button"
                className="button button-outline small-button"
                disabled={busy}
                onClick={() => {
                  setSelectedBooking(null);
                  setEditor({ kind: "move", item: b });
                }}
              >
                {tx("Déplacer", "Reschedule")}
              </button>
              <button
                type="button"
                className="button button-quiet small-button is-destructive-text"
                disabled={busy}
                onClick={async () => {
                  if (
                    await confirm({
                      title: tx("Annuler l’entretien ?", "Cancel this interview?"),
                      subject: formatInterviewTitle(b),
                      description: b.invitation_id
                        ? tx(
                            "Le créneau sera libéré et votre contact verra l’annulation sur le lien d’invitation (et par e-mail si renseigné).",
                            "The slot will be released and your contact will see the cancellation on the invitation link (and by email if provided).",
                          )
                        : tx("Cet entretien sera marqué comme annulé dans votre historique.", "This interview will be marked cancelled in your history."),
                      action: tx("Annuler l’entretien", "Cancel interview"),
                      destructive: true,
                    })
                  ) {
                    void mutate("cancel", { id: b.id, revision: b.revision });
                  }
                }}
              >
                {tx("Annuler l’entretien", "Cancel interview")}
              </button>
            </>
          )}
        </div>

        {/* Private notes */}
        {b.private?.private_notes && (
          <div className="interview-private-box">
            <strong>{tx("Notes privées (visibles uniquement par vous)", "Private notes (visible only to you)")}</strong>
            <p className="calendar-wrap">{b.private.private_notes}</p>
          </div>
        )}

        {/* Shared contact details */}
        {(b.person || b.email || b.details) && (
          <div className="interview-shared-box">
            <strong>
              {b.invitation_id
                ? tx("Détails partagés avec votre contact", "Details shared with your contact")
                : tx("Contact et informations pratiques", "Contact & practical details")}
            </strong>
            {b.person && <p>{b.person}</p>}
            {b.email && <p>{b.email}</p>}
            {b.details && <p className="calendar-wrap">{b.details}</p>}
          </div>
        )}

        {/* Application link */}
        {!recruiter && (
          <BookingApplicationLink
            booking={b}
            applications={applications}
            trackers={trackers}
            disabled={busy}
            onChanged={reload}
            onOpen={(id) => {
              setSelectedBooking(null);
              onOpenApplication(id);
            }}
            onOpenTracker={(id) => {
              setSelectedBooking(null);
              onOpenTracker(id);
            }}
            onTrackerSaved={onTrackerSaved}
          />
        )}

        {/* Outcome & P1 post-interview tools */}
        {!recruiter && ["confirmed", "completed"].includes(b.status) && (
          <InterviewOutcomePanel
            booking={b}
            busy={busy}
            onMarkCompleted={() => mutate("complete", { id: b.id, revision: b.revision })}
            onReschedule={() => {
              setSelectedBooking(null);
              setEditor({ kind: "move", item: b });
            }}
            onCancel={async () => {
              if (
                await confirm({
                  title: tx("Annuler l’entretien ?", "Cancel this interview?"),
                  subject: formatInterviewTitle(b),
                  description: formatDateTime(b.starts_at),
                  action: tx("Annuler l’entretien", "Cancel interview"),
                  destructive: true,
                })
              ) {
                void mutate("cancel", { id: b.id, revision: b.revision });
              }
            }}
            onAddNextRound={() => {
              setSelectedBooking(null);
              setInterviewForm({ editing: null, preselectedAppId: b.application_id ?? null });
            }}
            onSaved={reload}
          />
        )}

        {/* Calendar export (Google Agenda + .ics) */}
        {b.status === "confirmed" && (
          <CalendarDownload
            id={"booking-" + b.id}
            title={(fr ? "Entretien : " : "Interview: ") + formatInterviewTitle(b)}
            start={b.starts_at}
            end={b.ends_at}
            revision={b.revision}
            location={safeLocation}
          />
        )}

        {/* Sanitized notification status log */}
        {notifRows.length > 0 && (
          <details className="interview-notif-log">
            <summary>
              <Bell size={14} aria-hidden="true" /> {tx("État des notifications", "Notification status")} ({notifRows.length})
            </summary>
            <ul>
              {notifRows.map((row, idx) => (
                <li key={idx}>
                  <strong>{row.event_type}</strong> ({row.recipient_role === "owner" ? tx("vous", "you") : tx("contact", "contact")}) ·{" "}
                  <span>{row.status}</span>
                  {row.sent_at && <> · {formatDateTime(row.sent_at)}</>}
                </li>
              ))}
            </ul>
          </details>
        )}

        <details>
          <summary>{t("Appointment history")}</summary>
          <ul>
            {b.history.map((h, index) => (
              <li key={index}>
                {formatDateTime(h.at)} · {t(h.action)} · {t(h.by)}
                {h.from_start && <> · {formatDateTime(h.from_start)} → </>}
                {h.starts_at && formatDateTime(h.starts_at)}
              </li>
            ))}
          </ul>
        </details>
      </article>
    );
  }

  const heroBooking = nextInterview?.booking ?? null;
  const heroInProgress = nextInterview?.inProgress ?? false;
  const heroTiming = heroBooking ? classifyInterviewTiming(heroBooking, now) : null;
  const heroFmt = heroBooking?.private?.interview_format ?? "tbd";
  const heroTyp = heroBooking?.private?.interview_type ?? "other";
  const heroHasSavedPrep = Boolean(heroBooking?.application_id && trackers[heroBooking.application_id]?.notes?.trim());

  async function cancelBookingWithConfirm(target: CalendarBooking) {
    if (
      await confirm({
        title: tx("Annuler l’entretien ?", "Cancel this interview?"),
        subject: formatInterviewTitle(target),
        description: formatDateTime(target.starts_at),
        action: tx("Annuler l’entretien", "Cancel interview"),
        destructive: true,
      })
    ) {
      void mutate("cancel", { id: target.id, revision: target.revision });
    }
  }

  if (!ready) return <p role="status">{tx("Chargement…", "Loading…")}</p>;

  return (
    <div className="view-stack career-calendar interviews-page">
      {/* Unified Header */}
      <header className="interviews-header">
        <div className="interviews-header-title">
          <h1>{tx("Mes entretiens", "My interviews")}</h1>
          <span className="interviews-tz-label">
            {tx(`Horaires · ${tz}`, `Times · ${tz}`)}
          </span>
        </div>
        <div className="interviews-header-actions">
          <button
            type="button"
            className="button button-outline small-button interviews-icon-btn"
            disabled={busy}
            aria-label={tx("Actualiser les entretiens", "Refresh interviews")}
            title={
              feed.loadedAt > 0
                ? tx(`Actualiser (mis à jour à ${formatTime(new Date(feed.loadedAt).toISOString())})`, `Refresh (updated at ${formatTime(new Date(feed.loadedAt).toISOString())})`)
                : tx("Actualiser les entretiens", "Refresh interviews")
            }
            onClick={() => {
              setError("");
              setBusy(true);
              void reload()
                .catch(() => setError("The calendar could not be loaded. Try refreshing it."))
                .finally(() => setBusy(false));
            }}
          >
            <RefreshCw size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={busy || loading}
            onClick={() => setInterviewForm({ editing: null, preselectedAppId: null })}
          >
            <Plus size={16} aria-hidden="true" />
            {tx("Ajouter un entretien", "Add an interview")}
          </button>
        </div>
      </header>

      {/* 3 Clean Persistent Tabs */}
      <nav className="hub-tabs interviews-tabs" aria-label={tx("Sections des entretiens", "Interview sections")}>
        <div className="hub-tabs-list">
          <button
            type="button"
            className={"hub-tab" + (tab === "interviews" ? " active" : "")}
            aria-current={tab === "interviews" ? "page" : undefined}
            onClick={() => setTab("interviews")}
          >
            <span>{tx("Mes entretiens", "My interviews")}</span>
          </button>
          <button
            type="button"
            className={"hub-tab" + (tab === "availability" ? " active" : "")}
            aria-current={tab === "availability" ? "page" : undefined}
            onClick={() => setTab("availability")}
          >
            <span>{tx("Mes disponibilités", "My availability")}</span>
          </button>
          <button
            type="button"
            className={"hub-tab" + (tab === "invitations" ? " active" : "")}
            aria-current={tab === "invitations" ? "page" : undefined}
            onClick={() => setTab("invitations")}
          >
            <span>
              {tx("Invitations", "Invitations")}
              {activeInvitationsCount > 0 && ` · ${activeInvitationsCount} ${tx(activeInvitationsCount > 1 ? "actives" : "active", "active")}`}
            </span>
          </button>
        </div>
      </nav>

      {/* Error & status banners (preserving stale data on refresh failure) */}
      {error && (
        <div className="interviews-error-bar" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>
            {t(error)}
            {feed.loadedAt > 0 && (
              <>
                {" · "}
                {tx(`Dernière mise à jour réussie : ${formatTime(new Date(feed.loadedAt).toISOString())}`, `Last successful update: ${formatTime(new Date(feed.loadedAt).toISOString())}`)}
              </>
            )}
          </span>
          <button
            type="button"
            className="button button-outline small-button"
            onClick={() => {
              setError("");
              void reload();
            }}
          >
            {tx("Réessayer", "Retry")}
          </button>
        </div>
      )}
      {notice && (
        <p role="status" aria-atomic="true" className="share-status is-current">
          {notice}
        </p>
      )}

      {/* Clickable Pending Requests Strip (always visible across tabs/months when non-empty) */}
      {pendingBookings.length > 0 && (
        <section ref={pendingSectionRef} className="interviews-pending-strip" aria-label={tx("Demandes à traiter", "Requests to review")}>
          <div className="interviews-pending-head">
            <strong>
              {pendingBookings.length}{" "}
              {tx(pendingBookings.length === 1 ? "demande à traiter" : "demandes à traiter", pendingBookings.length === 1 ? "request to review" : "requests to review")}
            </strong>
            <span className="field-help">
              {tx("En attente de votre confirmation — n’apparaît pas encore comme entretien confirmé.", "Awaiting your confirmation — not yet shown as a confirmed interview.")}
            </span>
          </div>
          <ul className="interviews-pending-list">
            {pendingBookings.map((b) => {
              const isPast = Date.parse(b.starts_at) <= now;
              return (
                <li key={b.id} className="interviews-pending-row">
                  <div className="interviews-pending-info">
                    <strong>{formatInterviewTitle(b)}</strong>
                    <span>
                      {b.person && `${b.person} · `}
                      {formatDateShort(b.starts_at)} · {formatTime(b.starts_at)} – {formatTime(b.ends_at)}
                    </span>
                    {isPast && (
                      <small className="inline-error">
                        {tx("Demande expirée (créneau passé). Refusez-la ou déplacez-la.", "Expired request (time passed). Decline or reschedule.")}
                      </small>
                    )}
                  </div>
                  <div className="interviews-row-actions">
                    <button
                      type="button"
                      className="button button-primary small-button"
                      disabled={busy || isPast}
                      onClick={() => void mutate("approve", { id: b.id, revision: b.revision })}
                    >
                      <Check size={14} aria-hidden="true" />
                      {tx("Confirmer", "Confirm")}
                    </button>
                    <button
                      type="button"
                      className="button button-outline small-button"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await confirm({
                            title: tx("Refuser cette demande ?", "Decline this request?"),
                            subject: formatInterviewTitle(b),
                            description: formatDateTime(b.starts_at),
                            action: tx("Refuser", "Decline"),
                            destructive: true,
                          })
                        ) {
                          void mutate("decline", { id: b.id, revision: b.revision });
                        }
                      }}
                    >
                      {tx("Refuser", "Decline")}
                    </button>
                    <button type="button" className="button button-quiet small-button" onClick={() => setSelectedBooking(b.id)}>
                      {tx("Détails", "Details")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* TAB 1: MES ENTRETIENS */}
      {tab === "interviews" && (
        <>
          {loading ? (
            <div className="interviews-skeleton panel" aria-busy="true" role="status">
              <p>{tx("Chargement de vos entretiens…", "Loading your interviews…")}</p>
            </div>
          ) : isFirstUse ? (
            /* First-use empty state (zero filters, zero empty counters) */
            <section className="interviews-first-use panel">
              <h2>{tx("Organisez vos entretiens", "Organize your interviews")}</h2>
              <p className="field-help">
                {tx(
                  "Choisissez comment démarrer selon votre situation. Aucun créneau n’est publié tant que vous ne le décidez pas.",
                  "Choose how to start based on your situation. No time slot is published until you choose to.",
                )}
              </p>
              <div className="interviews-onboarding-grid">
                <article className="interviews-onboarding-card">
                  <h3>{tx("J’ai déjà un entretien", "I already have an interview")}</h3>
                  <p>
                    {tx(
                      "Enregistrez la date, le lien visio, préparez vos réponses avec l’IA et notez le résultat.",
                      "Record the date and meeting link, prepare with AI, and track the outcome.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => setInterviewForm({ editing: null, preselectedAppId: null })}
                  >
                    <Plus size={16} aria-hidden="true" />
                    {tx("Ajouter un entretien", "Add an interview")}
                  </button>
                </article>
                <article className="interviews-onboarding-card">
                  <h3>{tx("Je souhaite proposer des créneaux", "I want to offer time slots")}</h3>
                  <p>
                    {tx(
                      "Définissez vos disponibilités puis partagez un lien d’invitation ou affichez-les sur votre vitrine.",
                      "Set your availability, then share an invitation link or show it on your showcase.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => {
                      setTab("availability");
                      setEditor({ kind: "entry" });
                    }}
                  >
                    <CalendarIcon size={16} aria-hidden="true" />
                    {tx("Définir mes disponibilités", "Set my availability")}
                  </button>
                </article>
              </div>
            </section>
          ) : (
            <>
              {/* Compact non-zero summary line */}
              {(upcomingConfirmedCount > 0 || pendingBookings.length > 0 || completedCount > 0) && (
                <p className="interviews-compact-counts">
                  {[
                    upcomingConfirmedCount > 0 ? `${upcomingConfirmedCount} ${tx("à venir", "upcoming")}` : "",
                    pendingBookings.length > 0 ? `${pendingBookings.length} ${tx("à traiter", "to review")}` : "",
                    completedCount > 0 ? `${completedCount} ${tx(completedCount > 1 ? "terminés" : "terminé", "completed")}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}

              {/* NEXT INTERVIEW HERO CARD (Prochain entretien) */}
              {heroBooking && view !== "list" && (
                <div className="interview-hero-compact panel">
                  <span>
                    <strong>{heroInProgress ? tx("En cours :", "In progress:") : tx("Prochain entretien :", "Next interview:")}</strong>{" "}
                    {formatDateShort(heroBooking.starts_at)} · {formatTime(heroBooking.starts_at)} — {formatInterviewTitle(heroBooking)}
                  </span>
                  <button type="button" className="button button-outline small-button" onClick={() => setSelectedBooking(heroBooking.id)}>
                    {tx("Ouvrir", "Open")}
                  </button>
                </div>
              )}

              {heroBooking && view === "list" && (
                <section className="interview-hero-card panel" aria-label={tx("Prochain entretien", "Next interview")}>
                  <div className="interview-hero-top">
                    <span className="interview-hero-eyebrow">
                      {heroInProgress ? tx("En cours", "In progress") : tx("Prochain entretien", "Next interview")}
                    </span>
                    <span className="sharing-status-pill is-active">
                      <Check size={13} aria-hidden="true" />
                      {heroInProgress ? tx("En cours", "In progress") : tx("Confirmé", "Confirmed")}
                    </span>
                  </div>

                  <p className="interview-hero-when">
                    {formatDateFull(heroBooking.starts_at)} · {formatTime(heroBooking.starts_at)} – {formatTime(heroBooking.ends_at)}
                  </p>
                  <h2 className="interview-hero-title">{formatInterviewTitle(heroBooking)}</h2>
                  <p className="interview-hero-meta">
                    <span>{fr ? INTERVIEW_TYPE_LABELS[heroTyp].fr : INTERVIEW_TYPE_LABELS[heroTyp].en}</span>
                    <span aria-hidden="true">·</span>
                    <span>{fr ? INTERVIEW_FORMAT_LABELS[heroFmt].fr : INTERVIEW_FORMAT_LABELS[heroFmt].en}</span>
                    {heroBooking.person && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{heroBooking.person}</span>
                      </>
                    )}
                  </p>

                  <div className="interview-hero-actions">
                    {heroTiming === "soon" || heroTiming === "in_progress" ? (
                      renderJoinAction(heroBooking)
                    ) : !recruiter && onPrepareInterview ? (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => onPrepareInterview(heroBooking)}
                      >
                        <Sparkles size={15} aria-hidden="true" />
                        {heroHasSavedPrep ? tx("Ouvrir la préparation", "Open preparation") : tx("Préparer avec l’IA", "Prepare with AI")}
                        {!heroHasSavedPrep && <PointCost action="prepare_interview" />}
                      </button>
                    ) : null}

                    <button type="button" className="button button-outline" onClick={() => setSelectedBooking(heroBooking.id)}>
                      {tx("Détails", "Details")}
                    </button>

                    <div className="sharing-more-wrap">
                      <button
                        type="button"
                        className="button button-outline sharing-more-trigger"
                        aria-expanded={heroMenuOpen}
                        aria-haspopup="menu"
                        aria-label={tx("Plus d’actions", "More actions")}
                        onClick={() => setHeroMenuOpen((v) => !v)}
                      >
                        <MoreHorizontal size={16} aria-hidden="true" />
                      </button>
                      {heroMenuOpen && (
                        <div className="sharing-more-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setHeroMenuOpen(false);
                              setInterviewForm({ editing: heroBooking });
                            }}
                          >
                            {tx("Modifier les informations", "Edit details")}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setHeroMenuOpen(false);
                              setEditor({ kind: "move", item: heroBooking });
                            }}
                          >
                            {tx("Déplacer", "Reschedule")}
                          </button>
                          <hr className="sharing-menu-sep" />
                          <button
                            type="button"
                            role="menuitem"
                            className="is-destructive"
                            onClick={() => {
                              setHeroMenuOpen(false);
                              void cancelBookingWithConfirm(heroBooking);
                            }}
                          >
                            {tx("Annuler l’entretien", "Cancel interview")}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* View & Filter Controls */}
              <section className="panel interviews-list-panel">
                <div className="interviews-toolbar">
                  <div className="interviews-buckets" role="tablist" aria-label={tx("Période des entretiens", "Interview period")}>
                    {(["upcoming", "past", "cancelled"] as const).map((bKey) => (
                      <button
                        key={bKey}
                        type="button"
                        role="tab"
                        aria-selected={bucket === bKey}
                        className={"button small-button " + (bucket === bKey ? "button-primary" : "button-outline")}
                        onClick={() => setBucket(bKey)}
                      >
                        {bKey === "upcoming"
                          ? tx("À venir", "Upcoming")
                          : bKey === "past"
                            ? tx("Passés", "Past")
                            : tx("Annulés", "Cancelled")}
                      </button>
                    ))}
                  </div>

                  <div className="interviews-view-controls">
                    <div className="interviews-view-switch" role="group" aria-label={tx("Mode d’affichage", "Display mode")}>
                      {(["list", "week", "month"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          className={"button small-button " + (view === v ? "button-primary" : "button-outline")}
                          aria-pressed={view === v}
                          onClick={() => setView(v)}
                        >
                          {v === "list" ? tx("Liste", "List") : v === "week" ? tx("Semaine", "Week") : tx("Mois", "Month")}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      className={"button small-button " + (activeFilterCount > 0 ? "button-primary" : "button-outline")}
                      aria-expanded={filtersOpen}
                      onClick={() => setFiltersOpen((v) => !v)}
                    >
                      <Filter size={14} aria-hidden="true" />
                      {tx("Filtres", "Filters")}
                      {activeFilterCount > 0 && ` (${activeFilterCount})`}
                    </button>
                  </div>
                </div>

                {filtersOpen && (
                  <div className="interviews-filters-drawer">
                    <label className="form-field">
                      <span>{tx("Type d’entretien", "Interview type")}</span>
                      <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                        <option value="all">{tx("Tous les types", "All types")}</option>
                        {(["hr", "technical", "manager", "other"] as const).map((k) => (
                          <option key={k} value={k}>
                            {fr ? INTERVIEW_TYPE_LABELS[k].fr : INTERVIEW_TYPE_LABELS[k].en}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="interview-check-inline">
                      <input
                        type="checkbox"
                        checked={includeActivities}
                        onChange={(e) => setIncludeActivities(e.target.checked)}
                      />
                      <span>{tx("Toutes mes activités (inclure apprentissage et autres)", "All activities (include learning & other)")}</span>
                    </label>

                    <div className="interviews-row-actions">
                      <button
                        type="button"
                        className="button button-outline small-button"
                        onClick={() => setEditor({ kind: "entry" })}
                      >
                        <Plus size={14} aria-hidden="true" />
                        {tx("Ajouter une activité", "Add an activity")}
                      </button>
                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          className="button button-quiet small-button"
                          onClick={() => {
                            setTypeFilter("all");
                            setIncludeActivities(false);
                          }}
                        >
                          {tx("Réinitialiser les filtres", "Reset filters")}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {view !== "list" && (
                  <div className="calendar-month-heading">
                    <button type="button" className="button button-quiet small-button" onClick={() => navigate(-1)}>
                      {tx("Précédent", "Previous")}
                    </button>
                    <h2>
                      {view === "week"
                        ? `${weekDays[0].toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "short" })} – ${weekDays[6].toLocaleDateString(fr ? "fr-FR" : "en-GB", { day: "numeric", month: "short", year: "numeric" })}`
                        : month.toLocaleDateString(fr ? "fr-FR" : "en-GB", { month: "long", year: "numeric" })}
                    </h2>
                    <button type="button" className="button button-quiet small-button" onClick={() => setMonth(new Date())}>
                      {tx("Aujourd’hui", "Today")}
                    </button>
                    <button type="button" className="button button-quiet small-button" onClick={() => navigate(1)}>
                      {tx("Suivant", "Next")}
                    </button>
                  </div>
                )}

                {/* LIST VIEW */}
                {view === "list" && (
                  <>
                    {filteredInterviews.length > 0 && (
                      <ul className="interviews-rows">
                        {filteredInterviews.map((b) => {
                          const typ = b.private?.interview_type ?? "other";
                          const timing = classifyInterviewTiming(b, now);
                          return (
                            <li key={b.id} className="interviews-row">
                              <div className="interviews-row-main">
                                <span className="interviews-row-date">
                                  {formatDateShort(b.starts_at)} · {formatTime(b.starts_at)}
                                </span>
                                <strong className="interviews-row-title">{formatInterviewTitle(b)}</strong>
                                <span className="interviews-row-type">
                                  {fr ? INTERVIEW_TYPE_LABELS[typ].fr : INTERVIEW_TYPE_LABELS[typ].en}
                                </span>
                                <span className={`sharing-status-pill is-${b.status === "confirmed" || b.status === "completed" ? "active" : "disabled"}`}>
                                  {t(bookingStatuses[b.status])}
                                </span>
                              </div>
                              <div className="interviews-row-actions">
                                {timing === "finished" && b.status === "confirmed" && (
                                  <button
                                    type="button"
                                    className="button button-primary small-button"
                                    onClick={() => setSelectedBooking(b.id)}
                                  >
                                    {tx("Noter le résultat", "Record outcome")}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="button button-outline small-button"
                                  onClick={() => setSelectedBooking(b.id)}
                                >
                                  {tx("Ouvrir", "Open")}
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {otherActivities.length > 0 && (
                      <div className="interviews-activities-block">
                        <h3>{tx("Autres activités", "Other activities")}</h3>
                        <ul className="interviews-rows">
                          {otherActivities.map((entry) => (
                            <li key={entry.id} className="interviews-row">
                              <div className="interviews-row-main">
                                <span className="interviews-row-date">
                                  {formatDateShort(entry.starts_at)} · {formatTime(entry.starts_at)}
                                </span>
                                <strong className="interviews-row-title">{entry.title}</strong>
                                <span className="interviews-row-type">{t(calendarCategories[entry.category])}</span>
                              </div>
                              <button
                                type="button"
                                className="button button-outline small-button"
                                onClick={() => setEditor({ kind: "entry", item: entry })}
                              >
                                {tx("Modifier", "Edit")}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {filteredInterviews.length === 0 && otherActivities.length === 0 && !(bucket === "upcoming" && nextInterview) && (
                      <div className="sharing-empty-state">
                        {activeFilterCount > 0 ? (
                          <>
                            <p><strong>{tx("Aucun résultat pour ces filtres", "No results for these filters")}</strong></p>
                            <button
                              type="button"
                              className="button button-outline small-button"
                              onClick={() => {
                                setTypeFilter("all");
                                setIncludeActivities(false);
                              }}
                            >
                              {tx("Réinitialiser les filtres", "Reset filters")}
                            </button>
                          </>
                        ) : bucket === "upcoming" ? (
                          <>
                            <p><strong>{tx("Aucun entretien à venir", "No upcoming interviews")}</strong></p>
                            <div className="interviews-row-actions">
                              <button
                                type="button"
                                className="button button-primary small-button"
                                onClick={() => setInterviewForm({ editing: null, preselectedAppId: null })}
                              >
                                <Plus size={14} aria-hidden="true" />
                                {tx("Ajouter un entretien", "Add an interview")}
                              </button>
                              {data.bookings.some((b) => b.status === "completed" || Date.parse(b.ends_at) <= now) && (
                                <button
                                  type="button"
                                  className="button button-outline small-button"
                                  onClick={() => setBucket("past")}
                                >
                                  {tx("Voir les entretiens passés", "View past interviews")}
                                </button>
                              )}
                            </div>
                          </>
                        ) : (
                          <p><strong>{tx("Aucun entretien dans cette catégorie.", "No interviews in this category.")}</strong></p>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* WEEK VIEW */}
                {view === "week" && (
                  <CalendarWeek
                    days={weekDays}
                    items={gridItems}
                    locale={locale}
                    addLabel={tx("Cliquez ou appuyez sur Entrée pour ajouter une disponibilité.", "Click or press Enter to add availability.")}
                    disabled={busy || loading}
                    onAdd={(d) => setEditor({ kind: "entry", initialStart: d.toISOString() })}
                    onOpen={(id) => {
                      const item = gridItems.find((i) => i.id === id);
                      if (item?.entry) setEditor({ kind: "entry", item: item.entry });
                      else setSelectedBooking(id);
                    }}
                  />
                )}

                {/* MONTH VIEW */}
                {view === "month" && (
                  <div className="calendar-grid">
                    {days.slice(0, 7).map((d) => (
                      <strong className="calendar-weekday" key={d.toISOString()}>
                        {d.toLocaleDateString(locale, { weekday: "short" })}
                      </strong>
                    ))}
                    {days.map((d) => {
                      const next = new Date(d);
                      next.setDate(d.getDate() + 1);
                      const isToday = d.toDateString() === todayKey;
                      return (
                        <div
                          key={d.toISOString()}
                          className={"calendar-day " + (d.getMonth() !== month.getMonth() ? "calendar-outside " : "") + (isToday ? "is-today" : "")}
                        >
                          <button
                            type="button"
                            className="calendar-day-add"
                            disabled={busy || loading}
                            aria-label={tx("Ajouter un créneau — ", "Add a time slot — ") + d.toLocaleDateString(locale)}
                            onClick={() => {
                              const a = new Date(d);
                              a.setHours(9, 0, 0, 0);
                              setEditor({ kind: "entry", initialStart: a.toISOString() });
                            }}
                          >
                            <time>{d.getDate()}</time>
                            <span className="calendar-day-plus" aria-hidden="true">+</span>
                          </button>
                          {gridItems
                            .filter((i) => Date.parse(i.start) < next.getTime() && Date.parse(i.end) > d.getTime())
                            .map((i) => (
                              <button
                                type="button"
                                key={i.id}
                                className={"calendar-item category-" + i.category}
                                onClick={() => (i.entry ? setEditor({ kind: "entry", item: i.entry }) : setSelectedBooking(i.id))}
                              >
                                <span>
                                  {formatTime(i.start)} {i.title}
                                </span>
                              </button>
                            ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* P2 Conversion stats (collapsible, only shown when user has applications or bookings) */}
              {!recruiter && (applications.length > 0 || data.bookings.length > 0) && (
                <section className="panel interviews-conversion-card">
                  <button
                    type="button"
                    className="showcase-analytics-toggle"
                    aria-expanded={showConversion}
                    onClick={() => setShowConversion((v) => !v)}
                  >
                    <span>
                      <BarChart3 size={16} aria-hidden="true" />{" "}
                      {tx("Suivi des résultats (90 derniers jours)", "Outcome overview (last 90 days)")}
                    </span>
                    <span>{showConversion ? tx("Masquer", "Hide") : tx("Afficher →", "Show →")}</span>
                  </button>
                  {showConversion && (
                    <div className="interviews-conversion-body">
                      {conversionStats.insufficientData ? (
                        <p className="field-help">
                          {tx(
                            "Données insuffisantes : marquez vos candidatures comme envoyées dans leur suivi pour calculer le taux de passage en entretien.",
                            "Insufficient data: mark applications as sent in their tracker to calculate the interview conversion rate.",
                          )}
                        </p>
                      ) : (
                        <p>
                          <strong>
                            {conversionStats.applicationsWithInterview} / {conversionStats.sentApplications}{" "}
                            {tx("candidatures envoyées ont abouti à un entretien", "sent applications reached an interview")} (
                            {conversionStats.conversionRatePct}%)
                          </strong>
                        </p>
                      )}
                      {conversionStats.unlinkedInterviews > 0 && (
                        <p className="field-help">
                          {tx(
                            `Entretiens non reliés à une candidature (comptés séparément) : ${conversionStats.unlinkedInterviews}`,
                            `Interviews not linked to an application (counted separately): ${conversionStats.unlinkedInterviews}`,
                          )}
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}
            </>
          )}

          {/* Collapsible help & accurate channel status */}
          <details className="share-help">
            <summary>
              <HelpCircle size={15} aria-hidden="true" /> {tx("Comment ça marche ?", "How does it work?")}
            </summary>
            <p className="field-help">
              {tx(
                "Ajoutez directement un entretien convenu avec « Ajouter un entretien », ou proposez des créneaux via « Mes disponibilités » et « Invitations ». Les réservations externes et modifications génèrent une alerte e-mail sur votre adresse vérifiée (aucune notification push). Vous pouvez aussi exporter chaque entretien vers Google Agenda ou en fichier .ics.",
                "Record an agreed interview directly with “Add an interview”, or offer slots via “My availability” and “Invitations”. External bookings and changes trigger email alerts to your verified address (no push notifications). You can also export any confirmed interview to Google Calendar or .ics.",
              )}
            </p>
          </details>
        </>
      )}

      {/* TAB 2: MES DISPONIBILITÉS */}
      {tab === "availability" && (
        <section className="panel interviews-list-panel">
          <div className="sharing-list-topbar">
            <div>
              <h2>{tx("Mes disponibilités", "My availability")}</h2>
              <p className="field-help">
                {tx(
                  "Créneaux ouverts à la réservation par invitation ou depuis votre vitrine. Vos activités personnelles et d’apprentissage ne sont jamais proposées.",
                  "Slots open for booking via invitations or your showcase. Personal and learning activities are never offered.",
                )}
              </p>
            </div>
            <button
              type="button"
              className="button button-primary"
              disabled={busy || loading}
              onClick={() => setEditor({ kind: "entry" })}
            >
              <Plus size={16} aria-hidden="true" />
              {tx("Ajouter un créneau", "Add a time slot")}
            </button>
          </div>

          {/* Qui peut réserver ? */}
          <div className="interviews-exposure-box">
            <strong>
              <Shield size={15} aria-hidden="true" /> {tx("Qui peut réserver ces créneaux ?", "Who can book these slots?")}
            </strong>
            <p className="field-help">
              {exposure.activeCount === 0
                ? tx("Aucune invitation active actuellement. Créez une invitation ou activez la réservation sur votre vitrine.", "No active invitations right now. Create an invitation or enable booking on your showcase.")
                : exposure.catchAllActive.length > 0
                  ? tx(
                      `${exposure.activeCount} invitation(s) active(s), dont ${exposure.catchAllActive.length} incluant automatiquement tous vos futurs créneaux.`,
                      `${exposure.activeCount} active invitation(s), including ${exposure.catchAllActive.length} automatically covering all future slots.`,
                    )
                  : tx(
                      `${exposure.activeCount} invitation(s) active(s) limitée(s) à des créneaux précis.`,
                      `${exposure.activeCount} active invitation(s) limited to specific slots.`,
                    )}
            </p>
            <div className="interviews-row-actions">
              <button
                type="button"
                className="button button-outline small-button"
                onClick={() => {
                  setTab("invitations");
                  setEditor({ kind: "invitation" });
                }}
              >
                <Link2 size={14} aria-hidden="true" />
                {tx("Inviter un recruteur", "Invite a recruiter")}
              </button>
              {!recruiter && (
                <Link className="button button-outline small-button" href="/?view=publication">
                  <ExternalLink size={14} aria-hidden="true" />
                  {tx("Afficher mes disponibilités sur ma vitrine", "Show availability on my profile")}
                </Link>
              )}
            </div>
          </div>

          {upcomingAvailability.length === 0 ? (
            <div className="sharing-empty-state">
              <p><strong>{tx("Aucun créneau disponible à venir", "No upcoming available slots")}</strong></p>
              <button type="button" className="button button-primary small-button" onClick={() => setEditor({ kind: "entry" })}>
                <Plus size={14} aria-hidden="true" />
                {tx("Ajouter un créneau", "Add a time slot")}
              </button>
            </div>
          ) : (
            <ul className="interviews-rows">
              {upcomingAvailability.map((slot) => {
                const bookedCount = data.bookings.filter(
                  (b) => b.slot_id === slot.id && (b.status === "confirmed" || b.status === "pending"),
                ).length;
                return (
                  <li key={slot.id} className="interviews-row">
                    <div className="interviews-row-main">
                      <span className="interviews-row-date">
                        {formatDateShort(slot.starts_at)} · {formatTime(slot.starts_at)} – {formatTime(slot.ends_at)}
                      </span>
                      <strong className="interviews-row-title">
                        {slot.availability_group ? `${slot.title} · ${slot.availability_group}` : slot.title}
                      </strong>
                      <span className="interviews-row-type">
                        {slot.duration} min · {slot.mode === "fixed" ? tx("Horaire fixe", "Exact time") : tx("Plage horaire", "Time window")}
                      </span>
                      <span className={`sharing-status-pill is-${bookedCount > 0 ? "changed" : "active"}`}>
                        {bookedCount > 0
                          ? tx(`${bookedCount} réservation(s)`, `${bookedCount} booking(s)`)
                          : tx("Disponible", "Available")}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="button button-outline small-button"
                      onClick={() => setEditor({ kind: "entry", item: slot })}
                    >
                      {tx("Modifier", "Edit")}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* TAB 3: INVITATIONS */}
      {tab === "invitations" && (
        <section className="panel interviews-list-panel">
          <div className="sharing-list-topbar">
            <div>
              <h2>{tx("Mes invitations", "My invitations")}</h2>
              <p className="field-help">
                {tx(
                  `${activeInvitationsCount} active${activeInvitationsCount > 1 ? "s" : ""} sur ${data.invitations.length} invitation${data.invitations.length > 1 ? "s" : ""}`,
                  `${activeInvitationsCount} active out of ${data.invitations.length} invitation${data.invitations.length === 1 ? "" : "s"}`,
                )}
              </p>
            </div>
            <button
              type="button"
              className="button button-primary"
              disabled={busy || loading}
              onClick={() => setEditor({ kind: "invitation" })}
            >
              <Plus size={16} aria-hidden="true" />
              {tx("Inviter un recruteur", "Invite a recruiter")}
            </button>
          </div>

          {data.invitations.length > 0 && (
            <div className="interviews-buckets" role="group" aria-label={tx("Filtrer les invitations", "Filter invitations")}>
              {(["all", "active", "expired", "inactive"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={"button small-button " + (invFilter === f ? "button-primary" : "button-outline")}
                  aria-pressed={invFilter === f}
                  onClick={() => setInvFilter(f)}
                >
                  {f === "all"
                    ? tx("Toutes", "All")
                    : f === "active"
                      ? tx("Actives", "Active")
                      : f === "expired"
                        ? tx("Expirées", "Expired")
                        : tx("Désactivées", "Disabled")}
                </button>
              ))}
            </div>
          )}

          {justCreatedInvitationId && selectedInvitation?.id === justCreatedInvitationId && (
            <div className="sharing-created-banner" role="status">
              <div>
                <strong>{tx("Lien créé. Envoyez-le à votre contact.", "Link created. Send it to your contact.")}</strong>
                <p>{selectedInvitation.label}</p>
              </div>
              <InvitationCopyButton key={selectedInvitation.token} token={selectedInvitation.token} />
            </div>
          )}

          {filteredInvitations.length === 0 ? (
            <div className="sharing-empty-state">
              <p>
                <strong>
                  {data.invitations.length === 0
                    ? tx("Aucune invitation créée", "No invitations yet")
                    : tx("Aucune invitation dans ce filtre", "No invitations match this filter")}
                </strong>
              </p>
              {data.invitations.length === 0 && (
                <button type="button" className="button button-primary small-button" onClick={() => setEditor({ kind: "invitation" })}>
                  <Plus size={14} aria-hidden="true" />
                  {tx("Inviter un recruteur", "Invite a recruiter")}
                </button>
              )}
            </div>
          ) : (
            <div className="calendar-invitation-list">
              {filteredInvitations.map((inv) => {
                const usage = quotaUsage(data.bookings.filter((b) => b.invitation_id === inv.id), now);
                const linkState = invitationState(inv, now);
                return (
                  <button
                    type="button"
                    className={"button button-outline invitation-select-card" + (invitationId === inv.id ? " is-selected" : "")}
                    key={inv.id}
                    aria-pressed={invitationId === inv.id}
                    onClick={() => setInvitationId(inv.id)}
                  >
                    <span className="invitation-card-content">
                      <strong className="invitation-person">{inv.label}</strong>
                      {inv.company && <span className="invitation-company">{inv.company}</span>}
                      <span className={`sharing-status-pill is-${linkState === "active" ? "active" : linkState === "expired" ? "changed" : "disabled"}`}>
                        {linkState === "expired" ? tx("Expirée", "Expired") : linkState === "active" ? tx("Active", "Active") : tx("Désactivée", "Disabled")}
                      </span>
                      <span className="invitation-quota">
                        {inv.expires_at ? `${tx("Expire le", "Expires")} ${formatDateShort(inv.expires_at)}` : tx("Sans expiration", "No expiration")} ·{" "}
                        {usage.total}/{inv.total_limit}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {selectedInvitation && (
            <div className="calendar-invitation-detail">
              <header className="invitation-detail-heading">
                <h3 className="invitation-person">{selectedInvitation.label}</h3>
                {selectedInvitation.company && <p className="invitation-company">{selectedInvitation.company}</p>}
              </header>
              <p className="field-help">
                {selectedInvitation.approval ? tx("Validation requise avant confirmation", "Approval required before confirmation") : tx("Confirmation immédiate", "Immediate confirmation")} ·{" "}
                {selectedInvitation.cutoff_hours} {tx("h de préavis", "hours notice")} ·{" "}
                {selectedInvitation.expires_at ? `${tx("Expire le", "Expires")} ${formatDateTime(selectedInvitation.expires_at)}` : tx("Sans expiration", "No expiration")}
              </p>
              <div className="interviews-row-actions">
                <InvitationCopyButton key={selectedInvitation.token} token={selectedInvitation.token} />
                <a className="button button-outline small-button" href={"/book/" + selectedInvitation.token} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} aria-hidden="true" />
                  {tx("Aperçu visiteur", "Visitor preview")}
                </a>
                <button
                  type="button"
                  className="button button-outline small-button"
                  disabled={busy}
                  onClick={() => setEditor({ kind: "invitation", item: selectedInvitation })}
                >
                  {tx("Modifier", "Edit")}
                </button>
                <button
                  type="button"
                  className="button button-outline small-button"
                  disabled={busy}
                  onClick={() => {
                    if (!selectedInvitation.active && selectedInvitation.expires_at && Date.parse(selectedInvitation.expires_at) <= now) {
                      setEditor({ kind: "invitation", item: { ...selectedInvitation, active: true } });
                      return;
                    }
                    void mutate("save_invitation", { ...selectedInvitation, active: !selectedInvitation.active });
                  }}
                >
                  {selectedInvitation.active ? tx("Désactiver", "Disable") : tx("Réactiver", "Reactivate")}
                </button>
                <button
                  type="button"
                  className="button button-quiet small-button is-destructive-text"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: tx("Remplacer ce lien ?", "Replace this link?"),
                        description: tx(
                          "L’ancien lien cessera immédiatement de fonctionner. Les entretiens existants et leur historique sont conservés.",
                          "The old link will stop working immediately. Existing appointments and history are kept.",
                        ),
                        action: tx("Remplacer le lien", "Replace link"),
                        destructive: true,
                      })
                    ) {
                      void mutate("rotate", { id: selectedInvitation.id, revision: selectedInvitation.revision });
                    }
                  }}
                >
                  {tx("Remplacer le lien", "Replace link")}
                </button>
              </div>
              <p className="field-help">
                {tx(
                  "Toute personne disposant de ce lien peut voir et gérer ses réservations (e-mail non vérifié). Créez une invitation distincte par interlocuteur et ne la publiez pas sur un réseau public. Désactiver l’invitation n’annule pas les entretiens déjà confirmés.",
                  "Anyone with this link can view and manage its appointments (email not verified). Create one invitation per contact and do not post it publicly. Disabling an invitation does not cancel confirmed interviews.",
                )}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Direct Add / Edit Interview Modal (INT-02) */}
      {interviewForm && (
        <InterviewFormDialog
          open
          editingBooking={interviewForm.editing}
          preselectedApplicationId={interviewForm.preselectedAppId}
          applications={applications}
          existingBookings={data.bookings}
          onSaved={async (bid) => {
            await reload();
            setNotice(tx("Entretien enregistré.", "Interview saved."));
            setSelectedBooking(bid);
          }}
          onClose={() => setInterviewForm(null)}
        />
      )}

      {/* Availability / Invitation / Move Dialog */}
      {editor && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy && canLeaveEditor()) setEditor(null);
          }}
        >
          <DialogContent
            scrollable
            ref={attachEditor}
            key={editor.kind + ":" + editorVersion + ":" + ("item" in editor ? editor.item?.id ?? "new" : "new")}
            className="calendar-dialog"
            closeLabel={tx("Fermer", "Close")}
          >
            <DialogHeader>
              <DialogTitle>
                {editor.kind === "entry"
                  ? tx("Ajouter ou modifier un créneau", "Add or edit a time slot")
                  : editor.kind === "invitation"
                    ? tx("Inviter un recruteur", "Invite a recruiter")
                    : tx("Déplacer l’entretien", "Reschedule interview")}
              </DialogTitle>
            </DialogHeader>
            {error && <p role="alert" className="inline-error">{t(error)}</p>}
            {editor.item && (
              <button type="button" className="button button-outline small-button" disabled={busy} onClick={() => void reloadEditor()}>
                {tx("Recharger la dernière version", "Reload latest version")}
              </button>
            )}
            {editor.kind === "entry" && (
              <>
                <EntryForm
                  saveSeries={(p) => void mutate("save_series", p)}
                  groups={[...new Set(feed.data.entries.map((e) => e.availability_group).filter((g): g is string => !!g))]}
                  item={editor.item}
                  initialStart={editor.initialStart}
                  busy={busy}
                  save={(p) => void mutate("save_entry", p)}
                />
                {editor.item && (
                  <div className="calendar-actions">
                    <button
                      type="button"
                      className="button button-quiet small-button is-destructive-text"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          editor.item &&
                          (await confirm({
                            title: tx("Supprimer ce créneau ?", "Delete this time slot?"),
                            description: tx("Cette disponibilité ou activité sera retirée de votre agenda.", "This availability or activity will be removed."),
                            action: tx("Supprimer", "Delete"),
                            destructive: true,
                          }))
                        ) {
                          void mutate("delete_entry", { id: editor.item.id, revision: editor.item.revision });
                        }
                      }}
                    >
                      {tx("Supprimer", "Delete")}
                    </button>
                  </div>
                )}
              </>
            )}
            {editor.kind === "invitation" && (
              <InvitationForm
                ownerName={ownerName}
                item={editor.item}
                entries={data.entries}
                busy={busy}
                save={(p) => void mutate("save_invitation", p)}
              />
            )}
            {editor.kind === "move" && (
              <ManualBookingForm booking={editor.item} invitations={data.invitations} busy={busy} save={(p) => void mutate("move", p)} />
            )}
          </DialogContent>
        </Dialog>
      )}

      {/* Interview Detail Modal */}
      {selectedBooking && !editor && !interviewForm && (
        <Dialog open onOpenChange={(open) => { if (!open && !busy) setSelectedBooking(null); }}>
          <DialogContent scrollable className="calendar-dialog interview-detail-dialog" closeLabel={tx("Fermer", "Close")}>
            <DialogHeader>
              <DialogTitle>{tx("Détails de l’entretien", "Interview details")}</DialogTitle>
            </DialogHeader>
            {error && <p role="alert" className="inline-error">{t(error)}</p>}
            {loading ? (
              <p>{tx("Chargement…", "Loading…")}</p>
            ) : !data.bookings.some((b) => b.id === selectedBooking) ? (
              <p>{tx("Cet entretien n’existe plus. Actualisez la page.", "This interview no longer exists. Refresh the page.")}</p>
            ) : (
              data.bookings.filter((b) => b.id === selectedBooking).map(renderBookingDetailModal)
            )}
          </DialogContent>
        </Dialog>
      )}

      {confirmation}
    </div>
  );
}
