"use client";
import { useState } from "react";
import { calendarFile } from "@/lib/calendar/ical";
import { usePreferences } from "./preferences";

export function CalendarDownload({ id, title, start, end, day, revision }: Parameters<typeof calendarFile>[0]) {
  const { locale } = usePreferences(); const fr = locale === "fr";
  const [status, setStatus] = useState("");
  function download() {
    try {
      const file = calendarFile({ id, title, start, end, day, revision });
      const url = URL.createObjectURL(new Blob([file], { type: "text/calendar;charset=utf-8" }));
      const a = document.createElement("a"); a.href = url; a.download = "career-studio.ics"; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(fr ? "Fichier préparé. Ouvrez-le dans votre calendrier. Après un déplacement ou une annulation, mettez aussi à jour cette copie : elle n’est pas synchronisée. Configurez vos alertes dans votre calendrier." : "File prepared. Open it in your calendar. After rescheduling or cancellation, update this copy too: it is not synced. Configure alerts in your calendar.");
    } catch { setStatus(fr ? "Export impossible : vérifiez les dates." : "Could not export: check the dates."); }
  }
  return <div><button type="button" className="button button-outline small-button" onClick={download}>{fr ? "Ajouter à mon calendrier (.ics)" : "Add to my calendar (.ics)"}</button><p className="field-help">{fr ? "Copie à importer, sans synchronisation automatique." : "Importable copy, no automatic sync."}</p>{status && <p className="field-help" role="status">{status}</p>}</div>;
}
