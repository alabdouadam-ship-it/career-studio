"use client";
import { descriptionBlocks } from "@/lib/career/description-blocks";
import {effectiveCvLayout,type CvLayout} from "@/lib/career/cv-layout";
import type { ReactNode, CSSProperties } from "react";
import { Car, Mail, Phone, MapPin, Link as LinkIcon, BookOpen } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { QrCode } from "@/components/qr-code";
import { linkedinHref, shortLink, toHref } from "@/lib/links";
import { sortByRecent } from "@/lib/career/chronology";
import { normalizeCvDate } from "@/lib/career/date-format";
import { translateGeneralSkillLabel } from "@/lib/career/skill-labels";
import { stripInvisibleControlChars } from "@/lib/text-safe";
import { translate, type Locale } from "@/lib/i18n";
import type { Profile, Experience, Education, Skill, Credential, Hobby } from "@/lib/career/types";
import type { TailoredCv } from "@/lib/ai/schemas";

const UNSAFE_SCHEME = /^\s*(?:javascript|data|file|vbscript):/i;
const HAS_RTL = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const ARABIC_INDIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/;
const NUMERIC_RANGE_SPLIT = /(\b\d{1,4}\s*[–—-]\s*\d{1,4}\b)/g;

function clean(value: string): string {
  return stripInvisibleControlChars(value);
}

function renderBidiSafeText(raw: string): ReactNode {
  const text = clean(raw);
  if (!HAS_RTL.test(text)) return text;
  const parts = text.split(NUMERIC_RANGE_SPLIT);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? <bdi dir="ltr" key={idx}>{part}</bdi> : part,
  );
}

function renderPhoneValue(raw: string): ReactNode {
  const value = clean(raw);
  if (!ARABIC_INDIC_DIGITS.test(value)) return value;
  const tokens = value.split(/(\s+)/);
  return tokens.map((token, idx) =>
    /\S/.test(token) ? <bdi key={idx}>{token}</bdi> : token,
  );
}

const SKILL_CATEGORY_EN: Record<string, string> = {
  "compétences fonctionnelles": "Functional Skills",
  "competences fonctionnelles": "Functional Skills",
  "méthodologie": "Methodology",
  "methodologie": "Methodology",
  "méthodologies": "Methodologies",
  "langages": "Languages & Technologies",
  "base de données": "Databases",
  "bases de données": "Databases",
  "outils en plus": "Additional Tools",
  "outils": "Tools",
  "environnement de développement": "Development Environments",
  "systèmes d’exploitation": "Operating Systems",
  "systèmes d'exploitation": "Operating Systems",
  "domaines": "Industry Domains",
  "langues": "Spoken Languages",
  "gestion de projet": "Project Management",
  "management": "Leadership & Management",
  "savoir-être": "Soft Skills",
  "savoir-etre": "Soft Skills",
  "cloud": "Cloud & Infrastructure",
  "devops": "DevOps & CI/CD",
  "frameworks": "Frameworks & Libraries",
  "certifications": "Certifications",
};

function localizeDrivingLicense(value: string, locale: Locale): string {
  const trimmed = value.trim();
  const lower = trimmed.toLocaleLowerCase();
  if (locale === "en") {
    if (lower === "oui") return "Yes";
    if (lower === "non") return "No";
  } else if (locale === "fr") {
    if (lower === "yes") return "Oui";
    if (lower === "no") return "Non";
  }
  return trimmed;
}

function localizeSkillCategory(category: string, locale: Locale): string {
  if (locale !== "en") return category;
  return SKILL_CATEGORY_EN[category.trim().toLocaleLowerCase()] ?? category;
}

function humanDate(start: string, end: string, current?: boolean, locale: Locale = "fr") {
  const left = normalizeCvDate(start, locale);
  const right = current ? (locale === "fr" ? "Aujourd’hui" : "Present") : normalizeCvDate(end, locale);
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
  cvLayout,
}: {
  cvLayout?: CvLayout;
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
  /** Job-specific wording and selection; translated role wording is document-specific; dates and employers come from the profile. */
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
  const hasExcludedExperiences = experiences.some(item=>item.showOnCv===false);
  experiences = experiences.filter(item=>item.showOnCv!==false);
  if (hasExcludedExperiences) includeImportedText=false;
  const ats = cvLayout?.mode === "ats";
  cvLayout = effectiveCvLayout(cvLayout);
  const accentClass = "document-theme-" + (ats ? "mono" : theme);
  if (tailored) {
    const byId = new Map(experiences.map((item) => [item.id, item]));
    const skillsByName = new Map(skills.map((item) => [item.name.toLocaleLowerCase(), item]));
    profile = { ...profile, title: tailored.title || profile.title, summary: tailored.summary || profile.summary };
    experiences = tailored.experiences.flatMap((entry) => {
      const base = byId.get(entry.id);
      return base ? [{ ...base, role: entry.role?.trim() || base.role, description: entry.description || base.description }] : [];
    });
    if (tailored.experienceOrder === "recent") experiences = sortByRecent(experiences);
    skills = tailored.skills.flatMap((name) => skillsByName.get(name.toLocaleLowerCase()) ?? []);
  }
  // Web links show a short label and stay clickable in the saved PDF.
  const safeWebsite = UNSAFE_SCHEME.test(profile.website) ? "" : clean(profile.website);
  const safeLinkedin = UNSAFE_SCHEME.test(profile.linkedin) ? "" : clean(profile.linkedin);
  const websiteHref = toHref(safeWebsite);
  const linkedin = linkedinHref(safeLinkedin);
  const contacts = [
    profile.email && { icon: <Mail size={13} />, value: clean(profile.email), ltr: true },
    profile.phone && { icon: <Phone size={13} />, value: clean(profile.phone), ltr: true, isPhone: true },
    profile.location && { icon: <MapPin size={13} />, value: clean(profile.location) },
    safeWebsite && { icon: <LinkIcon size={13} />, value: websiteHref ? shortLink(websiteHref) : safeWebsite, href: websiteHref, ltr: true },
    safeLinkedin && { icon: <LinkIcon size={13} />, value: linkedin ? shortLink(linkedin) : safeLinkedin, href: linkedin, ltr: true },
    profile.drivingLicense?.trim() && { icon: <Car size={13}/>, value: t("Driving licence")+" : "+localizeDrivingLicense(clean(profile.drivingLicense), locale) },
  ].filter(Boolean) as Array<{ icon: ReactNode; value: string; href?: string | null; ltr?: boolean; isPhone?: boolean }>;
  const defaultSkillsHeading = t("Skills");
  const hasNamedCategory = skills.some((skill) => {
    const c = clean(skill.category).trim();
    return Boolean(c) && c.toLocaleLowerCase() !== defaultSkillsHeading.toLocaleLowerCase();
  });
  const categorizedSkills = new Map<string, string[]>();
  const uncategorizedSkills: string[] = [];
  for (const skill of skills) {
    const rawCategory = clean(skill.category).trim();
    const isGeneric = !rawCategory || rawCategory.toLocaleLowerCase() === defaultSkillsHeading.toLocaleLowerCase();
    const skillName = translateGeneralSkillLabel(clean(skill.name), locale);
    if (isGeneric) {
      uncategorizedSkills.push(skillName);
    } else {
      const category = localizeSkillCategory(rawCategory, locale);
      categorizedSkills.set(category, [...(categorizedSkills.get(category) ?? []), skillName]);
    }
  }
  if (uncategorizedSkills.length > 0) {
    categorizedSkills.set(hasNamedCategory ? t("Other skills") : defaultSkillsHeading, uncategorizedSkills);
  }

  const normalizedSummary = clean(profile.summary).replace(/\n{3,}/g, "\n\n");
  const summarySection = <>
          {normalizedSummary.trim() && (
            <section className="resume-section resume-summary">
              <h2>{t("Profile")}</h2>
              <p dir="auto">{renderBidiSafeText(normalizedSummary)}</p>
            </section>
          )}
  </>;
  const secondarySections = <>
          {categorizedSkills.size > 0 && (
            <section className="resume-section">
              <h2>{t("Skills")}</h2>
              {[...categorizedSkills.entries()].map(([category, names]) => (
                <div className="resume-skill-group" key={category}>
                  {category !== defaultSkillsHeading && <strong dir="auto">{category}</strong>}
                  {ats ? <p dir="auto">{names.join(" ; ")}</p> : <ul className="resume-compact-skills">{names.map((name,index)=><li dir="auto" key={index}>{name}{index < names.length - 1 && <span className="visually-hidden"> ; </span>}</li>)}</ul>}
                </div>
              ))}
            </section>
          )}
          {credentials.length > 0 && (
            <section className="resume-section">
              <h2>{t("Certificates")}</h2>
              {credentials.map((item) => (
                <div className="resume-small-entry" key={item.id}>
                  <strong dir="auto">{clean(item.name)}</strong>
                  <span dir="auto">{[clean(item.issuer), normalizeCvDate(clean(item.issueDate), locale)].filter(Boolean).join(" · ")}</span>
                </div>
              ))}
            </section>
          )}
          {hobbies.some((item) => item.showOnCv) && (
            <section className="resume-section">
              <h2>{t("Hobbies & interests")}</h2>
              {hobbies.filter((item) => item.showOnCv).map((item) => (
                <div className="resume-small-entry" key={item.id}>
                  <strong dir="auto">{clean(item.name)}</strong>
                  {item.details && <span dir="auto">{renderBidiSafeText(item.details)}</span>}
                </div>
              ))}
            </section>
          )}
  </>;
  const mainSections = <>
          {experiences.length > 0 && (
            <section className="resume-section">
              <h2>{ats ? (locale === "fr" ? "Expériences professionnelles" : "Professional experience") : t("Experience")}</h2>
              {experiences.map((item) => (
                <div className="resume-entry" key={item.id}>
                  <div className="resume-entry-heading">
                    <div dir="auto"><h3 className="resume-role-title">{clean(item.role)}</h3>{item.company&&<strong className="resume-company">{clean(item.company)}</strong>}{item.location&&<span className="resume-location">{clean(item.location)}</span>}</div>
                    <small dir="ltr" className="resume-ltr-isolate">{humanDate(clean(item.startDate), clean(item.endDate), item.current, locale)}</small>
                  </div>
                  {!formatDescriptions ? (item.description && <p dir="auto">{renderBidiSafeText(item.description)}</p>) : descriptionBlocks(clean(item.description)).map((block, index) => block.kind === "list" ? <ul className="resume-description-list" key={index}>{block.lines.map((line, i) => <li dir="auto" key={i}>{renderBidiSafeText(line)}</li>)}</ul> : <p dir="auto" key={index}>{renderBidiSafeText(block.lines.join("\n"))}</p>)}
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
                    <div dir="auto"><h3 className="resume-role-title">{clean(item.qualification)}</h3>{item.institution&&<strong className="resume-company">{clean(item.institution)}</strong>}{item.location&&<span className="resume-location">{clean(item.location)}</span>}</div>
                    <small dir="ltr" className="resume-ltr-isolate">{humanDate(clean(item.startDate), clean(item.endDate), false, locale)}</small>
                  </div>
                  {item.details && <p dir="auto">{renderBidiSafeText(item.details)}</p>}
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
  </>;

  return (
    <article data-ats={ats ? "true" : undefined} data-custom-layout={cvLayout?"true":undefined} style={cvLayout?{"--cv-font":{arial:"Arial, Helvetica, sans-serif",georgia:"Georgia, serif",verdana:"Verdana, sans-serif",times:'"Times New Roman", serif'}[cvLayout.font],"--cv-size":cvLayout.size+"pt","--cv-name":cvLayout.heading+"pt","--cv-line":cvLayout.lineHeight,"--cv-gap":{compact:"12px",normal:"22px",airy:"30px"}[cvLayout.spacing],"--cv-margin":{narrow:"12mm",normal:"18mm",wide:"22mm"}[cvLayout.margin],"--cv-bg":{white:"#ffffff",ivory:"#fffdf5",slate:"#f3f6fa"}[cvLayout.background],"--cv-align":cvLayout.alignment} as CSSProperties:undefined} className={"resume-paper " + accentClass + " resume-structure-" + (ats ? "single" : structure)} lang={locale}>
      <header className="resume-header">
        <div className="resume-identity">
          {clean(profile.name).trim() && <h1 dir="auto">{clean(profile.name)}</h1>}
          {clean(profile.title).trim() && <div dir="auto" className="resume-title">{clean(profile.title)}</div>}
        </div>
        {!ats && linkedinQr && linkedin && (
          <a className="resume-qr" href={linkedin} rel="noreferrer" target="_blank">
            <QrCode label={t("QR code of my LinkedIn profile")} value={linkedin} />
            <small>LinkedIn</small>
          </a>
        )}
        {contacts.length > 0 && (
          <div className="resume-contact-list">
            {contacts.map((contact, index) => (
              <div key={index}>
                {!ats && contact.icon}
                {contact.href
                  ? <a dir="ltr" className="resume-ltr-isolate" href={contact.href} rel="noreferrer" target="_blank">{contact.value}</a>
                  : contact.ltr
                    ? <span dir="ltr" className="resume-ltr-isolate">{contact.isPhone ? renderPhoneValue(contact.value) : contact.value}</span>
                    : <span dir="auto">{contact.value}</span>}
              </div>
            ))}
          </div>
        )}
      </header>
      <div className="resume-body">
        {ats || structure === "single" ? <>{summarySection}{mainSections}{secondarySections}</> : <>
          <aside className="resume-aside">{summarySection}{secondarySections}</aside>
          <div className="resume-main">{mainSections}</div>
        </>}
      </div>
      {includeImportedText && importedText && (
        <section className="resume-section resume-original-text">
          <h2>{t("Additional details from imported CV")}</h2>
          <p dir="auto">{clean(importedText)}</p>
        </section>
      )}
    </article>
  );
}

