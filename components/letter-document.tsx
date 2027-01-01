"use client";
import { usePreferences } from "@/components/preferences";
import type { Profile } from "@/lib/career/types";
import { prepareLetterForExport, type LetterHeaderOptions } from "@/lib/career/letter-header";
import { translate, type Locale } from "@/lib/i18n";

export function LetterDocument({
  profile,
  text,
  theme,
  className,
  language,
  headerOptions,
}: {
  profile: Profile;
  text: string;
  theme: string;
  className: string;
  /** Language of the letter's headings; defaults to the interface language. */
  language?: Locale;
  /** Unified contact visibility options shared with Word export. */
  headerOptions?: LetterHeaderOptions;
}) {
  const { locale: uiLocale } = usePreferences();
  const locale = language ?? uiLocale;
  const t = (value: string) => translate(locale, value);
  const prepared = prepareLetterForExport(text, profile, headerOptions);

  return (
    <article className={"letter-paper " + className + " " + theme} lang={locale}>
      <header className="letter-paper-header">
        <div>
          <div className="resume-kicker">{t("MOTIVATION LETTER")}</div>
          {prepared.senderName && <strong dir="auto">{prepared.senderName}</strong>}
        </div>
        {prepared.contactParts.length > 0 && (
          <div>{prepared.contactParts.join(" · ")}</div>
        )}
      </header>
      <div className="letter-paper-body">
        {prepared.bodyParagraphs.map((paragraph, index) => (
          <p dir="auto" className={index === 0 ? "letter-first-line" : ""} key={index}>{paragraph}</p>
        ))}
      </div>
    </article>
  );
}
