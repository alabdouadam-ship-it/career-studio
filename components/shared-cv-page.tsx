"use client";
import { SharedDocuments } from "@/components/shared-documents";
import { PreferencesProvider } from "@/components/preferences";
import { useCalendarReady } from "@/components/use-calendar-clock";
import { translate } from "@/lib/i18n";
import type { SharedCv } from "@/lib/career/sharing";

export function SharedCvPage({ snapshot, publishedAt = null, token }: { snapshot: SharedCv; publishedAt?: string | null; token?:string }) {
  const t = (key: string) => translate(snapshot.locale, key);
  // Formatted in the visitor's time zone once in the browser, so the server render never disagrees.
  const ready = useCalendarReady();
  const date = publishedAt && !Number.isNaN(Date.parse(publishedAt)) ? new Date(publishedAt) : null;
  return <PreferencesProvider initialLocale={snapshot.locale} initialTheme="light">
    <div className="public-cv" lang={snapshot.locale}>
      <header className="public-cv-toolbar">
        <div>
          <strong>{snapshot.profile.name || t("Shared documents")}</strong>
          <p>{t(snapshot.documentMode === "cv" ? "A CV shared with you" : snapshot.documentMode === "letter" ? "A motivation letter shared with you" : "A CV and motivation letter shared with you")}</p>
          {date && <p className="public-cv-version">{t("Version of ")}<time dateTime={publishedAt ?? undefined}>{ready ? date.toLocaleDateString(snapshot.locale, { dateStyle: "long" }) : date.toISOString().slice(0, 10)}</time></p>}
        </div>
        <button className="button button-primary" onClick={() => window.print()}>{t("Download PDF")}</button>
        {token&&snapshot.documentMode!=="letter"&&<a className="button button-outline" href={"/exchanges?cv="+token}>{snapshot.locale==="fr"?"Inviter à postuler à une offre":"Invite to apply for a job"}</a>}<small>{t("In the print window, choose Save as PDF. The PDF uses this shared version.")}</small>
      </header>
      <div id="print-area" className="print-area public-print-area">
        <SharedDocuments snapshot={snapshot} />
      </div>
    </div>
  </PreferencesProvider>;
}
