"use client";
import { SharedDocuments } from "@/components/shared-documents";
import { PreferencesProvider } from "@/components/preferences";
import { translate } from "@/lib/i18n";
import type { SharedCv } from "@/lib/career/sharing";

export function SharedCvPage({ snapshot }: { snapshot: SharedCv }) {
  const t = (key: string) => translate(snapshot.locale, key);
  return <PreferencesProvider initialLocale={snapshot.locale} initialTheme="light">
    <div className="public-cv" lang={snapshot.locale}>
      <header className="public-cv-toolbar">
        <div><strong>{snapshot.profile.name || t("Shared documents")}</strong><p>{t(snapshot.documentMode === "cv" ? "A CV shared with you" : snapshot.documentMode === "letter" ? "A motivation letter shared with you" : "A CV and motivation letter shared with you")}</p></div>
        <button className="button button-primary" onClick={() => window.print()}>{t("Download PDF")}</button>
        <small>{t("In the print window, choose Save as PDF. The PDF uses this shared version.")}</small>
      </header>
      <div id="print-area" className="print-area public-print-area">
        <SharedDocuments snapshot={snapshot} />
      </div>
    </div>
  </PreferencesProvider>;
}
