"use client";
import { descriptionBlocks } from "@/lib/career/description-blocks";
import type { ReactNode } from "react";
import { Mail, Phone, MapPin, Link as LinkIcon, BookOpen } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { QrCode } from "@/components/qr-code";
import { linkedinHref, shortLink, toHref } from "@/lib/links";
import { sortByRecent } from "@/lib/career/chronology";
import { translate, type Locale } from "@/lib/i18n";
import type { Profile, Experience, Education, Skill, Credential, Hobby } from "@/lib/career/types";
import type { TailoredCv } from "@/lib/ai/schemas";
function humanDate(start: string, end: string, current?: boolean, locale: Locale = "fr") {
  const left = start.trim();
  const right = current ? (locale === "fr" ? "Aujourd’hui" : "Present") : end.trim();
  if (left && right) return left + " — " + right;
  return left || right;
}

export function ResumeDocument({
  profile,
  experiences,
  education,
  skills,
  credentials,
  hobbies,
  includeImportedText,
  importedText,
  theme,
  structure,
  linkedinQr,
  tailored,
  language,
  showGuidance = false,
  formatDescriptions = true,
}: {
  profile: Profile;
  experiences: Experience[];
  education: Education[];
  skills: Skill[];
  credentials: Credential[];
  hobbies: Hobby[];
  includeImportedText: boolean;
  importedText: string;
  theme: string;
  structure: string;
  /** Show a QR code for the LinkedIn profile next to the contact details. */
  linkedinQr?: boolean;
  /** Job-specific wording and selection; dates, roles, and employers still come from the profile. */
  tailored?: TailoredCv | null;
  /** Language of the document's headings and dates; defaults to the interface language. */
  language?: Locale;
  showGuidance?: boolean;
  /** Published snapshots retain their original description layout. */
  formatDescriptions?: boolean;
}) {
  const { t: ui, locale: uiLocale } = usePreferences();
  const locale = language ?? uiLocale;
  // Document text follows the document language; guidance for the owner follows the interface.
  const t = (text: string) => translate(locale, text);
  const accentClass = "document-theme-" + theme;
  if (tailored) {
    const byId = new Map(experiences.map((item) => [item.id, item]));
    const skillsByName = new Map(skills.map((item) => [item.name.toLocaleLowerCase(), item]));
    profile = { ...profile, title: tailored.title || profile.title, summary: tailored.summary || profile.summary };
    experiences = tailored.experiences.flatMap((entry) => {
      const base = byId.get(entry.id);
      return base ? [{ ...base, description: entry.description || base.description }] : [];
    });
    if (tailored.experienceOrder === "recent") experiences = sortByRecent(experiences);
    skills = tailored.skills.flatMap((name) => skillsByName.get(name.toLocaleLowerCase()) ?? []);
  }
  // Web links show a short label and stay clickable in the saved PDF.
  const websiteHref = toHref(profile.website);
  const linkedin = linkedinHref(profile.linkedin);
  const contacts = [
    profile.email && { icon: <Mail size={13} />, value: profile.email },
    profile.phone && { icon: <Phone size={13} />, value: profile.phone },
    profile.location && { icon: <MapPin size={13} />, value: profile.location },
    profile.website && { icon: <LinkIcon size={13} />, value: websiteHref ? shortLink(websiteHref) : profile.website, href: websiteHref },
    profile.linkedin && { icon: <LinkIcon size={13} />, value: linkedin ? shortLink(linkedin) : profile.linkedin, href: linkedin },
  ].filter(Boolean) as Array<{ icon: ReactNode; value: string; href?: string | null }>;
  const categorizedSkills = new Map<string, string[]>();
  for (const skill of skills) {
    const category = skill.category || t("Skills");
    categorizedSkills.set(category, [...(categorizedSkills.get(category) ?? []), skill.name]);
  }

  return (
    <article className={"resume-paper " + accentClass + " resume-structure-" + structure} lang={locale}>
      <header className="resume-header">
        <div className="resume-identity">
          <div className="resume-kicker">{t("CURRICULUM VITAE")}</div>
          {profile.name.trim() && <h1>{profile.name}</h1>}
          {profile.title.trim() && <div className="resume-title">{profile.title}</div>}
        </div>
        {linkedinQr && linkedin && (
          <a className="resume-qr" href={linkedin} rel="noreferrer" target="_blank">
            <QrCode label={t("QR code of my LinkedIn profile")} value={linkedin} />
            <small>LinkedIn</small>
          </a>
        )}
        {contacts.length > 0 && (
          <div className="resume-contact-list">
            {contacts.map((contact, index) => (
              <div key={index}>
                {contact.icon}
                {contact.href
                  ? <a href={contact.href} rel="noreferrer" target="_blank">{contact.value}</a>
                  : <span>{contact.value}</span>}
              </div>
            ))}
          </div>
        )}
      </header>
      <div className="resume-body">
        <aside className="resume-aside">
          {profile.summary && (
            <section className="resume-section resume-summary">
              <h2>{t("Profile")}</h2>
              <p>{profile.summary}</p>
            </section>
          )}
          {categorizedSkills.size > 0 && (
            <section className="resume-section">
              <h2>{t("Skills")}</h2>
              {[...categorizedSkills.entries()].map(([category, names]) => (
                <div className="resume-skill-group" key={category}>
                  {category !== t("Skills") && <strong>{category}</strong>}
                  <p>{names.join(" · ")}</p>
                </div>
              ))}
            </section>
          )}
          {credentials.length > 0 && (
            <section className="resume-section">
              <h2>{t("Certificates")}</h2>
              {credentials.map((item) => (
                <div className="resume-small-entry" key={item.id}>
                  <strong>{item.name}</strong>
                  <span>{[item.issuer, item.issueDate].filter(Boolean).join(" · ")}</span>
                </div>
              ))}
            </section>
          )}
          {hobbies.some((item) => item.showOnCv) && (
            <section className="resume-section">
              <h2>{t("Hobbies & interests")}</h2>
              {hobbies.filter((item) => item.showOnCv).map((item) => (
                <div className="resume-small-entry" key={item.id}>
                  <strong>{item.name}</strong>
                  {item.details && <span>{item.details}</span>}
                </div>
              ))}
            </section>
          )}
        </aside>
        <div className="resume-main">
          {experiences.length > 0 && (
            <section className="resume-section">
              <h2>{t("Experience")}</h2>
              {experiences.map((item) => (
                <div className="resume-entry" key={item.id}>
                  <div className="resume-entry-heading">
                    <div><strong>{item.role}</strong><span>{[item.company, item.location].filter(Boolean).join(" · ")}</span></div>
                    <small>{humanDate(item.startDate, item.endDate, item.current, locale)}</small>
                  </div>
                  {!formatDescriptions ? (item.description && <p>{item.description}</p>) : descriptionBlocks(item.description).map((block, index) => block.kind === "list" ? <ul className="resume-description-list" key={index}>{block.lines.map((line, i) => <li key={i}>{line}</li>)}</ul> : <p key={index}>{block.lines.join("\n")}</p>)}
                </div>
              ))}
            </section>
          )}
          {education.length > 0 && (
            <section className="resume-section">
              <h2>{t("Education")}</h2>
              {education.map((item) => (
                <div className="resume-entry" key={item.id}>
                  <div className="resume-entry-heading">
                    <div><strong>{item.qualification}</strong><span>{[item.institution, item.location].filter(Boolean).join(" · ")}</span></div>
                    <small>{humanDate(item.startDate, item.endDate, false, locale)}</small>
                  </div>
                  {item.details && <p>{item.details}</p>}
                </div>
              ))}
            </section>
          )}
          {showGuidance && !experiences.length && !education.length && !profile.summary && !skills.length && !credentials.length && !hobbies.some((item) => item.showOnCv) && (
            <div className="resume-empty-body" lang={uiLocale}>
              <BookOpen size={22} />
              <strong>{ui("Your profile sections will appear here")}</strong>
              <span>{ui("Add experience, education, skills, or import a CV.")}</span>
            </div>
          )}
        </div>
      </div>
      {includeImportedText && importedText && (
        <section className="resume-section resume-original-text">
          <h2>{t("Additional details from imported CV")}</h2>
          <p>{importedText}</p>
        </section>
      )}
    </article>
  );
}

