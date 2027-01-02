"use client";
import { useState } from "react";
import Link from "next/link";
import { SharedDocuments } from "@/components/shared-documents";
import { SharedCvBeacon } from "@/components/shared-cv-beacon";
import { PreferencesProvider } from "@/components/preferences";
import { useCalendarReady } from "@/components/use-calendar-clock";
import { translate } from "@/lib/i18n";
import type { SharedCv } from "@/lib/career/sharing";

export function SharedCvPage({
  snapshot,
  publishedAt = null,
  analyticsTicket = null,
}: {
  snapshot: SharedCv;
  publishedAt?: string | null;
  token?: string;
  analyticsTicket?: string | null;
}) {
  const t = (key: string) => translate(snapshot.locale, key);
  const ready = useCalendarReady();
  const date = publishedAt && !Number.isNaN(Date.parse(publishedAt)) ? new Date(publishedAt) : null;
  const fr = snapshot.locale === "fr";
  const [activeDoc, setActiveDoc] = useState<"all" | "cv" | "letter">("all");

  return (
    <PreferencesProvider initialLocale={snapshot.locale} initialTheme="light">
      <div className="public-cv" lang={snapshot.locale}>
        <SharedCvBeacon ticket={analyticsTicket} />
        <header className="public-cv-toolbar no-print">
          <div>
            <strong>{snapshot.profile.name || t("Shared documents")}</strong>
            <p>
              {t(
                snapshot.documentMode === "cv"
                  ? "A CV shared with you"
                  : snapshot.documentMode === "letter"
                    ? "A motivation letter shared with you"
                    : "A CV and motivation letter shared with you",
              )}
            </p>
            {date && (
              <p className="public-cv-version">
                {t("Version of ")}
                <time dateTime={publishedAt ?? undefined}>
                  {ready ? date.toLocaleDateString(snapshot.locale, { dateStyle: "long" }) : date.toISOString().slice(0, 10)}
                </time>
              </p>
            )}
          </div>
          {snapshot.documentMode === "both" && (
            <div className="public-doc-switcher" role="group" aria-label={fr ? "Affichage des documents" : "Document view"}>
              <button
                type="button"
                className={"button small-button " + (activeDoc === "all" ? "button-primary" : "button-outline")}
                aria-pressed={activeDoc === "all"}
                onClick={() => setActiveDoc("all")}
              >
                {fr ? "CV + Lettre" : "CV + Letter"}
              </button>
              <button
                type="button"
                className={"button small-button " + (activeDoc === "cv" ? "button-primary" : "button-outline")}
                aria-pressed={activeDoc === "cv"}
                onClick={() => setActiveDoc("cv")}
              >
                CV
              </button>
              <button
                type="button"
                className={"button small-button " + (activeDoc === "letter" ? "button-primary" : "button-outline")}
                aria-pressed={activeDoc === "letter"}
                onClick={() => setActiveDoc("letter")}
              >
                {fr ? "Lettre" : "Letter"}
              </button>
            </div>
          )}
          <div className="public-cv-download-group">
            <button
              type="button"
              className="button button-primary"
              data-shared-cv-event="pdf"
              onClick={() => window.print()}
            >
              {t("Download PDF")}
            </button>
            <small>{t("In the print window, choose Save as PDF. The PDF uses this shared version.")}</small>
          </div>
        </header>
        <div
          id="print-area"
          className={
            "print-area public-print-area" +
            (activeDoc === "cv" ? " public-focus-cv" : activeDoc === "letter" ? " public-focus-letter" : "")
          }
        >
          <SharedDocuments snapshot={snapshot} />
        </div>
        <footer className="public-cv-footer no-print">
          <span>{fr ? "CV créé avec Career Studio" : "CV created with Career Studio"}</span>
          <span aria-hidden="true">·</span>
          <Link href="/">{fr ? "Créer le mien gratuitement →" : "Create mine for free →"}</Link>
        </footer>
      </div>
    </PreferencesProvider>
  );
}
