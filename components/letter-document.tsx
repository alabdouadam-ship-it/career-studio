"use client";
import { usePreferences } from "@/components/preferences";
import type { Profile } from "@/lib/career/types";
export function LetterDocument({
  profile,
  text,
  theme,
  className,
}: {
  profile: Profile;
  text: string;
  theme: string;
  className: string;
}) {
  const { t } = usePreferences();
  const paragraphs = text.split(/\n\s*\n/).map((line) => line.trim()).filter(Boolean);
  return (
    <article className={"letter-paper " + className + " " + theme}>
      <header className="letter-paper-header">
        <div>
          <div className="resume-kicker">{t("MOTIVATION LETTER")}</div>
          <strong>{profile.name || t("[Your name]")}</strong>
        </div>
        <div>{[profile.email, profile.phone, profile.location].filter(Boolean).join(" · ")}</div>
      </header>
      <div className="letter-paper-body">
        {paragraphs.map((paragraph, index) => (
          <p className={index === 0 ? "letter-first-line" : ""} key={index}>{paragraph}</p>
        ))}
      </div>
    </article>
  );
}

