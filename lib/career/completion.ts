import type { CareerData, Profile } from "./types.ts";

// Concrete next steps for the profile, instead of a generic fraction. Only
// what a CV needs is suggested: certificates and hobbies are optional and
// never make the profile look incomplete.

export type PromptSection = "profile" | "experience" | "education" | "skill";

export type ProfilePrompt = {
  /** Stable key for lists. */
  id: string;
  section: PromptSection;
  /** English source text, translated by the interface; subject is appended after it. */
  message: string;
  /** The record concerned, e.g. "Developer · Acme". */
  subject?: string;
  /** Record to open; none opens the section (profile) or a new record. */
  recordId?: string;
  /** Form field to focus. */
  field?: string;
};

const PROFILE_FIELDS: Array<{ field: keyof Profile; message: string }> = [
  { field: "name", message: "Add your full name" },
  { field: "email", message: "Add an email address employers can use" },
  { field: "title", message: "Add a professional title" },
  { field: "summary", message: "Write a short professional summary" },
];

export function profilePrompts(data: CareerData): ProfilePrompt[] {
  const prompts: ProfilePrompt[] = [];
  for (const { field, message } of PROFILE_FIELDS) {
    if (!data.profile[field]?.trim()) prompts.push({ id: "profile:" + field, section: "profile", message, field });
  }

  if (!data.experiences.length) {
    prompts.push({ id: "experience:new", section: "experience", message: "Add your most recent job or internship", field: "role" });
  }
  for (const item of data.experiences) {
    const subject = [item.role, item.company].map((part) => part.trim()).filter(Boolean).join(" · ") || undefined;
    const add = (field: string, message: string) =>
      prompts.push({ id: `experience:${item.id}:${field}`, section: "experience", message, subject, recordId: item.id, field });
    if (!item.role.trim()) add("role", "Add a job title to this experience");
    if (!item.company.trim()) add("company", "Add an employer to this experience");
    if (!item.startDate.trim() && !item.endDate.trim() && !item.current) add("startDate", "Add dates to this experience");
    if (!item.description.trim()) add("description", "Describe what you did in this experience");
  }

  if (!data.education.length) {
    prompts.push({ id: "education:new", section: "education", message: "Add your highest diploma or training", field: "qualification" });
  }
  for (const item of data.education) {
    const subject = item.qualification.trim() || undefined;
    if (!item.institution.trim()) {
      prompts.push({ id: `education:${item.id}:institution`, section: "education", message: "Add the school to this qualification", subject, recordId: item.id, field: "institution" });
    }
  }

  if (!data.skills.length) {
    prompts.push({ id: "skill:new", section: "skill", message: "Add a few skills to use in your CVs", field: "name" });
  }
  return prompts;
}

export type ProfileCompletionItem = {
  key: "contact" | "summary" | "experience" | "education" | "skills";
  section: PromptSection;
  done: boolean;
  labelFr: string;
  labelEn: string;
  prompt: ProfilePrompt | null;
};

export type ProfileReadinessWarning = {
  id: string;
  section: PromptSection;
  recordId?: string;
  field?: string;
  fr: string;
  en: string;
};

export type ProfileCompletionSummary = {
  percent: number;
  doneCount: number;
  totalCount: number;
  items: ProfileCompletionItem[];
  firstMissingPrompt: ProfilePrompt | null;
  readinessWarnings: ProfileReadinessWarning[];
};

function parseYearMonth(raw: string): number | null {
  const trimmed = raw.trim();
  const ym = trimmed.match(/^(\d{4})-(\d{2})/);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    if (year >= 1950 && year <= 2100 && month >= 1 && month <= 12) return year * 12 + (month - 1);
  }
  const y = trimmed.match(/^(\d{4})$/);
  if (y) {
    const year = Number(y[1]);
    if (year >= 1950 && year <= 2100) return year * 12;
  }
  return null;
}

/**
 * PROF-01: Computes essential profile completion (0-100%) across the 5 core CV pillars
 * without penalizing optional fields (certificates, hobbies, website, driving licence),
 * plus practical readiness checks for applying.
 */
export function computeProfileCompletion(data: CareerData): ProfileCompletionSummary {
  const prompts = profilePrompts(data);
  const firstPromptFor = (section: PromptSection, fields?: string[]): ProfilePrompt | null => {
    if (fields?.length) {
      const exact = prompts.find((p) => p.section === section && p.field && fields.includes(p.field));
      if (exact) return exact;
    }
    return prompts.find((p) => p.section === section) ?? null;
  };

  const hasContact = Boolean(data.profile.name.trim() && data.profile.email.trim());
  const hasSummary = Boolean(data.profile.title.trim() && data.profile.summary.trim());
  const hasExperience = data.experiences.some((e) => Boolean(e.role.trim() && e.company.trim() && e.description.trim()));
  const hasEducation = data.education.some((e) => Boolean(e.qualification.trim() && e.institution.trim()));
  const hasSkills = data.skills.length > 0;

  const items: ProfileCompletionItem[] = [
    {
      key: "contact",
      section: "profile",
      done: hasContact,
      labelFr: "Coordonnées",
      labelEn: "Contact details",
      prompt: hasContact ? null : firstPromptFor("profile", ["name", "email"]),
    },
    {
      key: "summary",
      section: "profile",
      done: hasSummary,
      labelFr: "Présentation professionnelle",
      labelEn: "Professional summary",
      prompt: hasSummary ? null : firstPromptFor("profile", ["title", "summary"]),
    },
    {
      key: "experience",
      section: "experience",
      done: hasExperience,
      labelFr: "Expériences",
      labelEn: "Experience",
      prompt: hasExperience ? null : firstPromptFor("experience"),
    },
    {
      key: "education",
      section: "education",
      done: hasEducation,
      labelFr: "Formation",
      labelEn: "Education",
      prompt: hasEducation ? null : firstPromptFor("education"),
    },
    {
      key: "skills",
      section: "skill",
      done: hasSkills,
      labelFr: "Compétences",
      labelEn: "Skills",
      prompt: hasSkills ? null : firstPromptFor("skill"),
    },
  ];

  const doneCount = items.filter((item) => item.done).length;
  const percent = Math.round((doneCount / items.length) * 100);
  const firstMissingPrompt = items.find((item) => !item.done)?.prompt ?? prompts[0] ?? null;

  const readinessWarnings: ProfileReadinessWarning[] = [];
  if (data.profile.summary.trim().length < 20) {
    readinessWarnings.push({
      id: "summary-missing",
      section: "profile",
      field: "summary",
      fr: "Ajoutez un court résumé professionnel (2 à 3 lignes) pour renforcer vos CV.",
      en: "Add a short professional summary (2–3 lines) to strengthen your CVs.",
    });
  }

  const parsedRanges: Array<{ id: string; label: string; start: number; end: number }> = [];
  for (const exp of data.experiences) {
    const label = [exp.role.trim(), exp.company.trim()].filter(Boolean).join(" · ") || "Expérience";
    if (!exp.startDate.trim() && !exp.endDate.trim() && !exp.current) {
      readinessWarnings.push({
        id: `exp-dates-missing:${exp.id}`,
        section: "experience",
        recordId: exp.id,
        field: "startDate",
        fr: `Dates manquantes pour « ${label} ».`,
        en: `Missing dates for “${label}”.`,
      });
    }
    if (!exp.description.trim()) {
      readinessWarnings.push({
        id: `exp-desc-missing:${exp.id}`,
        section: "experience",
        recordId: exp.id,
        field: "description",
        fr: `Description manquante pour « ${label} ».`,
        en: `Missing description for “${label}”.`,
      });
    }
    const startYm = parseYearMonth(exp.startDate);
    const endYm = exp.current ? null : parseYearMonth(exp.endDate);
    if (startYm !== null && endYm !== null) {
      if (startYm > endYm) {
        readinessWarnings.push({
          id: `exp-dates-order:${exp.id}`,
          section: "experience",
          recordId: exp.id,
          field: "endDate",
          fr: `Date de fin antérieure à la date de début pour « ${label} ».`,
          en: `End date is earlier than start date for “${label}”.`,
        });
      } else {
        parsedRanges.push({ id: exp.id, label, start: startYm, end: endYm });
      }
    }
  }

  // Flag clear overlaps (> 2 months) between two non-current dated experiences
  for (let i = 0; i < parsedRanges.length; i += 1) {
    for (let j = i + 1; j < parsedRanges.length; j += 1) {
      const a = parsedRanges[i];
      const b = parsedRanges[j];
      const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
      if (overlap > 2) {
        readinessWarnings.push({
          id: `exp-overlap:${a.id}:${b.id}`,
          section: "experience",
          recordId: a.id,
          field: "startDate",
          fr: `Vérification facultative : périodes simultanées entre « ${a.label} » et « ${b.label} ».`,
          en: `Optional check: overlapping dates between “${a.label}” and “${b.label}”.`,
        });
        break;
      }
    }
  }

  if (data.skills.length > 0 && data.skills.length < 3) {
    readinessWarnings.push({
      id: "skills-few",
      section: "skill",
      field: "name",
      fr: "Ajoutez au moins 3 compétences clés pour améliorer le ciblage des offres.",
      en: "Add at least 3 key skills to improve job offer matching.",
    });
  }

  return {
    percent,
    doneCount,
    totalCount: items.length,
    items,
    firstMissingPrompt,
    readinessWarnings: readinessWarnings.slice(0, 5),
  };
}
