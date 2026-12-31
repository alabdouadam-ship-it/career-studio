"use client";
import { usePreferences } from "@/components/preferences";
import type { Profile } from "@/lib/career/types";
import { translate, type Locale } from "@/lib/i18n";
export function LetterDocument({
  profile,
  text,
  theme,
  className,
  language,
}: {
  profile: Profile;
  text: string;
  theme: string;
  className: string;
  /** Language of the letter's headings; defaults to the interface language. */
  language?: Locale;
}) {
  const { locale: uiLocale } = usePreferences();
  const locale = language ?? uiLocale;
  const t = (value: string) => translate(locale, value);
  const paragraphs = text.split(/\n\s*\n/).map((line) => line.trim()).filter(Boolean);
  return (
    <article className={"letter-paper " + className + " " + theme} lang={locale}>
      <header className="letter-paper-header">
        <div>
          <div className="resume-kicker">{t("MOTIVATION LETTER")}</div>
          {profile.name.trim() && <strong dir="auto">{profile.name}</strong>}
        </div>
        <div>{[profile.email, profile.phone, profile.location].filter(Boolean).join(" · ")}</div>
      </header>
      <div className="letter-paper-body">
        {paragraphs.map((paragraph, index) => (
          <p dir="auto" className={index === 0 ? "letter-first-line" : ""} key={index}>{paragraph}</p>
        ))}
      </div>
    </article>
  );
}

