"use client";
import { useState } from "react";
import { Calendar, Download, ExternalLink } from "lucide-react";
import { calendarFile, googleCalendarUrl } from "@/lib/calendar/ical";
import { usePreferences } from "./preferences";

export function CalendarDownload({
  id,
  title,
  start,
  end,
  day,
  revision,
  location,
}: Parameters<typeof calendarFile>[0]) {
  const { locale } = usePreferences();
  const fr = locale === "fr";
  const [status, setStatus] = useState("");

  function download() {
    try {
      const file = calendarFile({ id, title, start, end, day, revision, location });
      const url = URL.createObjectURL(new Blob([file], { type: "text/calendar;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "career-studio-entretien.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(
        fr
          ? "Fichier .ics prêt (Apple Calendar / Outlook). Si l’entretien est déplacé ou annulé, mettez à jour cette copie manuellement."
          : ".ics file ready (Apple Calendar / Outlook). If the interview is moved or cancelled, update this copy manually.",
      );
    } catch {
      setStatus(fr ? "Export impossible : vérifiez les dates." : "Could not export: check the dates.");
    }
  }

  let gcalHref: string | null = null;
  if (!day && end) {
    try {
      gcalHref = googleCalendarUrl({ title, start, end, location });
    } catch {
      gcalHref = null;
    }
  }

  return (
    <div className="interview-calendar-export">
      <div className="interviews-row-actions">
        <button type="button" className="button button-outline small-button" onClick={download}>
          <Download size={14} aria-hidden="true" />
          {fr ? "Télécharger .ics (Apple / Outlook)" : "Download .ics (Apple / Outlook)"}
        </button>
        {gcalHref && (
          <a className="button button-outline small-button" href={gcalHref} target="_blank" rel="noopener noreferrer">
            <Calendar size={14} aria-hidden="true" />
            Google Agenda
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
      </div>
      <p className="field-help">
        {fr
          ? "Seuls le titre, la date, la durée et le lieu public sont transmis — jamais vos notes privées ni votre préparation. Copie ponctuelle sans synchronisation automatique."
          : "Only title, date, duration, and public location are exported — never private notes or AI prep. One-way copy without automatic sync."}
      </p>
      {status && (
        <p className="field-help" role="status">
          {status}
        </p>
      )}
    </div>
  );
}
