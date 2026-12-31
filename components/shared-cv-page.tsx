"use client";
import Link from "next/link";
import { SharedDocuments } from "@/components/shared-documents";
import { PreferencesProvider } from "@/components/preferences";
import { useCalendarReady } from "@/components/use-calendar-clock";
import { translate } from "@/lib/i18n";
import type { SharedCv } from "@/lib/career/sharing";

export function SharedCvPage({ snapshot, publishedAt = null }: { snapshot: SharedCv; publishedAt?: string | null; token?: string }) {
  const t = (key: string) => translate(snapshot.locale, key);
  // Formatted in the visitor's time zone once in the browser, so the server render never disagrees.
  const ready = useCalendarReady();
  const date = publishedAt && !Number.isNaN(Date.parse(publishedAt)) ? new Date(publishedAt) : null;
  const fr = snapshot.locale === "fr";
  return <PreferencesProvider initialLocale={snapshot.locale} initialTheme="light">
    <div className="public-cv" lang={snapshot.locale}>
      <header className="public-cv-toolbar">
        <div>
          <strong>{snapshot.profile.name || t("Shared documents")}</strong>
          <p>{t(snapshot.documentMode === "cv" ? "A CV shared with you" : snapshot.documentMode === "letter" ? "A motivation letter shared with you" : "A CV and motivation letter shared with you")}</p>
          {date && <p className="public-cv-version">{t("Version of ")}<time dateTime={publishedAt ?? undefined}>{ready ? date.toLocaleDateString(snapshot.locale, { dateStyle: "long" }) : date.toISOString().slice(0, 10)}</time></p>}
        </div>
        <button className="button button-primary" onClick={() => window.print()}>{t("Download PDF")}</button>
        <small>{t("In the print window, choose Save as PDF. The PDF uses this shared version.")}</small>
      </header>
      <div id="print-area" className="print-area public-print-area">
        <SharedDocuments snapshot={snapshot} />
      </div>
      <footer className="public-cv-footer no-print">
        <span>{fr ? "CV créé avec Career Studio" : "CV created with Career Studio"}</span>
        <span aria-hidden="true">·</span>
        <Link href="/">{fr ? "Créer le mien gratuitement →" : "Create mine for free →"}</Link>
      </footer>
    </div>
  </PreferencesProvider>;
}
