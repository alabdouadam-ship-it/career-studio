"use client";
import { descriptionBlocks } from "@/lib/career/description-blocks";
import {effectiveCvLayout,type CvLayout} from "@/lib/career/cv-layout";
import type { ReactNode, CSSProperties } from "react";
import { Car, Mail, Phone, MapPin, Link as LinkIcon, BookOpen } from "lucide-react";
import { usePreferences } from "@/components/preferences";
import { QrCode } from "@/components/qr-code";
import { linkedinHref, shortLink, toHref } from "@/lib/links";
import { sortByRecent } from "@/lib/career/chronology";
import { translate, type Locale } from "@/lib/i18n";
import type { Profile, Experience, Education, Skill, Credential, Hobby } from "@/lib/career/types";
import type { TailoredCv } from "@/lib/ai/schemas";
const FR_TO_EN_MONTHS: Array<[RegExp, string]> = [
  [/\bjanvier\b|\bjanv\.?|\bjan\./gi, "Jan"],
  [/\bf[ée]vrier\b|\bf[ée]vr\.?|\bf[ée]v\./gi, "Feb"],
  [/\bmars\b/gi, "Mar"],
  [/\bavril\b|\bavr\.?/gi, "Apr"],
  [/\bmai\.?/gi, "May"],
  [/\bjuin\b/gi, "Jun"],
  [/\bjuillet\b|\bjuil\.?/gi, "Jul"],
  [/\bao[ûu]t\b/gi, "Aug"],
  [/\bseptembre\b|\bsept\.?/gi, "Sep"],
  [/\boctobre\b|\boct\./gi, "Oct"],
  [/\bnovembre\b|\bnov\./gi, "Nov"],
  [/\bd[ée]cembre\b|\bd[ée]c\.?/gi, "Dec"],
];

const EN_TO_FR_MONTHS: Array<[RegExp, string]> = [
  [/\bjanuary\b/gi, "Janv."],
  [/\bfebruary\b|\bfeb\b/gi, "Févr."],
  [/\bmarch\b/gi, "Mars"],
  [/\bapril\b|\bapr\b/gi, "Avr."],
  [/\bmay\b/gi, "Mai"],
  [/\bjune\b|\bjun\b/gi, "Juin"],
  [/\bjuly\b|\bjul\b/gi, "Juil."],
  [/\baugust\b|\baug\b/gi, "Août"],
  [/\bseptember\b/gi, "Sept."],
  [/\boctober\b/gi, "Oct."],
  [/\bnovember\b/gi, "Nov."],
  [/\bdecember\b|\bdec\b/gi, "Déc."],
];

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

function localizeDatePart(value: string, locale: Locale): string {
  let out = value.trim();
  if (!out) return out;
  const rules = locale === "en" ? FR_TO_EN_MONTHS : EN_TO_FR_MONTHS;
  for (const [pattern, replacement] of rules) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/([A-Za-zÀ-ÿ])\.(\d{4})/g, "$1 $2");
}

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
  const left = localizeDatePart(start, locale);
  const right = current ? (locale === "fr" ? "Aujourd’hui" : "Present") : localizeDatePart(end, locale);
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
  const websiteHref = toHref(profile.website);
  const linkedin = linkedinHref(profile.linkedin);
  const contacts = [
    profile.email && { icon: <Mail size={13} />, value: profile.email },
    profile.phone && { icon: <Phone size={13} />, value: profile.phone },
    profile.location && { icon: <MapPin size={13} />, value: profile.location },
    profile.website && { icon: <LinkIcon size={13} />, value: websiteHref ? shortLink(websiteHref) : profile.website, href: websiteHref },
    profile.linkedin && { icon: <LinkIcon size={13} />, value: linkedin ? shortLink(linkedin) : profile.linkedin, href: linkedin },
    profile.drivingLicense?.trim() && { icon: <Car size={13}/>, value: t("Driving licence")+" : "+localizeDrivingLicense(profile.drivingLicense, locale) },
  ].filter(Boolean) as Array<{ icon: ReactNode; value: string; href?: string | null }>;
  const categorizedSkills = new Map<string, string[]>();
  for (const skill of skills) {
    const rawCategory = skill.category || t("Skills");
    const category = localizeSkillCategory(rawCategory, locale);
    categorizedSkills.set(category, [...(categorizedSkills.get(category) ?? []), skill.name]);
  }

  const summarySection = <>
          {profile.summary && (
            <section className="resume-section resume-summary">
              <h2>{t("Profile")}</h2>
              <p>{profile.summary}</p>
            </section>
          )}
  </>;
  const secondarySections = <>
          {categorizedSkills.size > 0 && (
            <section className="resume-section">
              <h2>{t("Skills")}</h2>
              {[...categorizedSkills.entries()].map(([category, names]) => (
                <div className="resume-skill-group" key={category}>
                  {category !== t("Skills") && <strong>{category}</strong>}
                  {ats ? <p>{names.join(" ; ")}</p> : <ul className="resume-compact-skills">{names.map((name,index)=><li key={index}>{name}</li>)}</ul>}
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
                  <span>{[item.issuer, localizeDatePart(item.issueDate, locale)].filter(Boolean).join(" · ")}</span>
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
  </>;
  const mainSections = <>
          {experiences.length > 0 && (
            <section className="resume-section">
              <h2>{ats ? (locale === "fr" ? "Expériences professionnelles" : "Professional experience") : t("Experience")}</h2>
              {experiences.map((item) => (
                <div className="resume-entry" key={item.id}>
                  <div className="resume-entry-heading">
                    <div dir="auto"><h3 className="resume-role-title">{item.role}</h3>{item.company&&<strong className="resume-company">{item.company}</strong>}{item.location&&<span className="resume-location">{item.location}</span>}</div>
                    <small>{humanDate(item.startDate, item.endDate, item.current, locale)}</small>
                  </div>
                  {!formatDescriptions ? (item.description && <p dir="auto">{item.description}</p>) : descriptionBlocks(item.description).map((block, index) => block.kind === "list" ? <ul className="resume-description-list" key={index}>{block.lines.map((line, i) => <li dir="auto" key={i}>{line}</li>)}</ul> : <p dir="auto" key={index}>{block.lines.join("\n")}</p>)}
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
                    <div dir="auto"><h3 className="resume-role-title">{item.qualification}</h3>{item.institution&&<strong className="resume-company">{item.institution}</strong>}{item.location&&<span className="resume-location">{item.location}</span>}</div>
                    <small>{humanDate(item.startDate, item.endDate, false, locale)}</small>
                  </div>
                  {item.details && <p dir="auto">{item.details}</p>}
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
          <div className="resume-kicker">{t("CURRICULUM VITAE")}</div>
          {profile.name.trim() && <h1 dir="auto">{profile.name}</h1>}
          {profile.title.trim() && <div dir="auto" className="resume-title">{profile.title}</div>}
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
                  ? <a href={contact.href} rel="noreferrer" target="_blank">{contact.value}</a>
                  : <span>{contact.value}</span>}
              </div>
            ))}
          </div>
        )}
      </header>
      <div className="resume-body">
        {ats ? <>{summarySection}{mainSections}{secondarySections}</> : <>
          <aside className="resume-aside">{summarySection}{secondarySections}</aside>
          <div className="resume-main">{mainSections}</div>
        </>}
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

