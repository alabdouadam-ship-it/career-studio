"use client";
import { useState } from "react";
import { ArrowRight, FolderOpen, Link2, Unlink } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { linkBookingApplication } from "@/app/actions/calendar";
import { loadTrackers, saveTracker } from "@/app/actions/tracker";
import { localDate, suggestApplication } from "@/lib/calendar/attention";
import type { CalendarBooking } from "@/lib/calendar/types";
import { applicationLabel, type ApplicationSummary } from "@/lib/career/applications";
import { STATUS_LABELS, type Tracker } from "@/lib/career/tracker";

// Private link between an appointment and one of the owner's applications:
// open the application's documents from the appointment, and optionally move
// its tracker to "Interview". Recruiters never see the link.
export function BookingApplicationLink({ booking, applications, trackers, disabled, onChanged, onOpen, onOpenTracker, onTrackerSaved }: {
  booking: CalendarBooking;
  applications: ApplicationSummary[];
  trackers: Record<string, Tracker>;
  disabled: boolean;
  onChanged: () => Promise<void> | void;
  onOpen: (applicationId: string) => void;
  onOpenTracker: (applicationId: string) => void;
  onTrackerSaved: (tracker: Tracker) => void;
}) {
  const { t, locale } = usePreferences();
  const linked = booking.application_id ? applications.find((app) => app.id === booking.application_id) ?? null : null;
  const suggestion = booking.application_id ? null : suggestApplication(booking, applications);
  const [choice, setChoice] = useState(suggestion?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [declined, setDeclined] = useState(false);
  const [done, setDone] = useState("");
  const label = (app: ApplicationSummary) => applicationLabel(app) || t("Untitled application");

  async function link(applicationId: string | null) {
    setBusy(true); setError(""); setDone("");
    try {
      const result = await linkBookingApplication(booking.id, applicationId);
      if (!result.ok) { setError(result.error); return; }
      setDeclined(false);
      await onChanged();
    } catch { setError("The change could not be saved. Please try again."); }
    finally { setBusy(false); }
  }

  // Records "Interview" in the application's tracker, dated on the appointment day.
  async function markInterview(applicationId: string) {
    setBusy(true); setError(""); setDone("");
    try {
      // The latest tracker (revision and notes), so nothing written elsewhere is overwritten.
      const fresh = await loadTrackers();
      if (!fresh.ok) { setError(fresh.error); return; }
      const current = fresh.trackers.find((item) => item.application_id === applicationId);
      // Another tab may have advanced the application since this prompt appeared.
      if (current && current.status !== "preparing" && current.status !== "applied") {
        onTrackerSaved(current);
        return;
      }
      const when = new Date(booking.starts_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
      const result = await saveTracker({
        applicationId,
        revision: current?.revision ?? 0,
        notes: current?.notes ?? "",
        event: { id: crypto.randomUUID(), status: "interview", date: localDate(booking.starts_at), note: `${t("Interview with ")}${booking.person} (${booking.company}) · ${when}`.slice(0, 4000) },
        edit: false,
      });
      if (!result.ok) { setError(result.error); return; }
      onTrackerSaved(result.tracker);
      setDone(t("Status changed to “Interview”."));
    } catch { setError("The tracker could not be saved. Your draft is still open."); }
    finally { setBusy(false); }
  }

  const status = linked ? trackers[linked.id]?.status ?? "preparing" : null;
  // Only suggested before the interview stage; an offer or a rejection is never replaced.
  const canPropose = linked && (status === "preparing" || status === "applied") && ["pending", "confirmed", "completed"].includes(booking.status) && !declined;
  const off = disabled || busy;

  return (
    <section className="calendar-link" aria-label={t("Linked application")}>
      <h5><Link2 size={14} aria-hidden="true" /> {t("Linked application")} <small>{t("(visible only to you)")}</small></h5>
      {linked ? (
        <>
          <p className="calendar-link-name"><strong>{label(linked)}</strong> <span>· {t("Tracker: ") + t(STATUS_LABELS[status ?? "preparing"])}</span></p>
          <div className="calendar-actions">
            <button className="button button-primary small-button" disabled={off} onClick={() => onOpen(linked.id)} type="button"><FolderOpen size={14} /> {t("Open the documents")}</button>
            <button className="button button-outline small-button" disabled={off} onClick={() => onOpenTracker(linked.id)} type="button">{t("Application tracker")}</button>
            <button className="button button-quiet small-button" disabled={off} onClick={() => { if (window.confirm(t("Remove the link to this application? The application itself is kept."))) void link(null); }} type="button"><Unlink size={14} /> {t("Remove the link")}</button>
          </div>
          {canPropose && (
            <div className="calendar-link-proposal" role="note">
              <span>{t("This application’s tracker is “") + t(STATUS_LABELS[status ?? "preparing"]) + t("”. Record this interview in its tracker?")}</span>
              <div className="calendar-actions">
                <button className="button button-outline small-button" disabled={off} onClick={() => void markInterview(linked.id)} type="button"><ArrowRight size={14} /> {t("Change to “Interview”")}</button>
                <button className="button button-quiet small-button" disabled={off} onClick={() => setDeclined(true)} type="button">{t("Not now")}</button>
              </div>
            </div>
          )}
        </>
      ) : booking.application_id ? (
        <>
          <p className="field-help">{t("The linked application is no longer in your list.")}</p>
          <button className="button button-quiet small-button" disabled={off} onClick={() => void link(null)} type="button"><Unlink size={14} /> {t("Remove the link")}</button>
        </>
      ) : applications.length === 0 ? (
        <p className="field-help">{t("Create an application with the job offer in Create documents to link it here.")}</p>
      ) : (
        <>
          {suggestion && <p className="field-help">{t("Suggested from the company: ") + label(suggestion)}</p>}
          <div className="calendar-link-choose">
            <select aria-label={t("Application to link")} disabled={off} onChange={(event) => setChoice(event.target.value)} value={choice}>
              <option value="">{t("Choose an application…")}</option>
              {applications.map((app) => <option key={app.id} value={app.id}>{label(app)}</option>)}
            </select>
            <button className="button button-outline small-button" disabled={off || !choice} onClick={() => void link(choice)} type="button"><Link2 size={14} /> {t("Link")}</button>
          </div>
        </>
      )}
      {error && <p className="inline-error" role="alert">{t(error)}</p>}
      <p role="status" aria-atomic="true" className="calendar-link-done">{done}</p>
    </section>
  );
}
