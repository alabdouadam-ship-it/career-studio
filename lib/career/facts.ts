import type { CareerData } from "./types.ts";

/**
 * The career facts documents are generated from: sent to AI and fingerprinted
 * to flag outdated drafts. Every record has the same fields in the same order,
 * whether it was typed in a form, loaded from the database or recovered, and
 * bookkeeping (CV import link, "edited" flag, list position) is left out. So
 * the fingerprint only changes when the facts do. Imported raw text is not a
 * confirmed fact and is never included.
 */
export function careerFacts(data: CareerData) {
  const p = data.profile;
  // Skills of an experience are links to profile skills: spelled as in the profile, as when loaded.
  const skillNames = new Map(data.skills.map((skill) => [skill.name.toLocaleLowerCase(), skill.name]));
  return {
    profile: { name: p.name, title: p.title, email: p.email, phone: p.phone, location: p.location, website: p.website, linkedin: p.linkedin, summary: p.summary },
    experiences: data.experiences.filter(item=>item.showOnCv!==false).map((item) => ({
      id: item.id, role: item.role, company: item.company, location: item.location, startDate: item.startDate,
      // A current role has no end date (the database stores none).
      endDate: item.current ? "" : item.endDate, current: item.current, description: item.description,
      notes: item.notes ?? "", skills: (item.skills ?? []).map((name) => skillNames.get(name.toLocaleLowerCase()) ?? name),
    })),
    education: data.education.map((item) => ({
      id: item.id, qualification: item.qualification, institution: item.institution, location: item.location,
      startDate: item.startDate, endDate: item.endDate, details: item.details, notes: item.notes ?? "",
    })),
    skills: data.skills.map((item) => ({ id: item.id, name: item.name, category: item.category, notes: item.notes ?? "" })),
    credentials: data.credentials.map((item) => ({
      id: item.id, name: item.name, issuer: item.issuer, type: item.type, issueDate: item.issueDate,
      expiryDate: item.expiryDate, credentialId: item.credentialId, url: item.url, notes: item.notes ?? "",
    })),
    hobbies: data.hobbies.map((item) => ({
      id: item.id, name: item.name, kind: item.kind ?? "hobby", details: item.details, showOnCv: item.showOnCv, notes: item.notes ?? "",
    })),
  };
}

/**
 * The facts as fingerprinted before careerFacts was made canonical (records
 * as held in memory). Drafts saved with such a fingerprint are still
 * recognized as current until they are regenerated.
 */
export function legacyCareerFacts(data: CareerData) {
  return { profile: data.profile, experiences: data.experiences.filter(item=>item.showOnCv!==false), education: data.education, skills: data.skills, credentials: data.credentials, hobbies: data.hobbies };
}

export type MinimizedAiTask =
  | "analyze_job"
  | "rewrite_cv"
  | "generate_letter"
  | "prepare_interview"
  | "review_experience"
  | "name_application";

/**
 * Data-minimized payload sent to external AI providers (GDPR Art. 5(1)(c)):
 * never sends personal contact details (email, phone, website, LinkedIn) to LLMs.
 * Keeps `careerFacts()` unchanged for local draft fingerprint compatibility.
 */
export function minimizedCareerFacts(data: CareerData, task: MinimizedAiTask) {
  const full = careerFacts(data);
  const keepName = task === "generate_letter" || task === "rewrite_cv";
  return {
    ...full,
    profile: {
      ...(keepName ? { name: full.profile.name } : {}),
      title: full.profile.title,
      location: full.profile.location,
      summary: full.profile.summary,
    },
  };
}

const AI_PII_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const AI_PII_LINKEDIN_RE = /https?:\/\/(?:www\.)?linkedin\.com\/in\/[^\s"'<>),]+/gi;
// Explicit international (+33..., +1...) or national (06..., 07...) phone numbers (>= 9 digits);
// intentionally avoids years (2021-2024), ISO standards (ISO 27001), or metrics (75 ms, 40%).
const AI_PII_PHONE_RE = /(?<![\w/])(?:\+\d{1,3}[\s().-]?(?:\d[\s().-]?){7,13}\d|0[1-9](?:[\s().-]?\d){8,11})(?!\w)/g;
const STRIPPED_PROFILE_KEYS = new Set(["email", "phone", "website", "linkedin", "drivingLicense"]);

function scrubStringPii(value: string): string {
  return value
    .replace(AI_PII_EMAIL_RE, "[email]")
    .replace(AI_PII_LINKEDIN_RE, "[linkedin]")
    .replace(AI_PII_PHONE_RE, "[phone]");
}

function scrubJsonValue(value: unknown, insideProfile = false): unknown {
  if (typeof value === "string") return scrubStringPii(value);
  if (Array.isArray(value)) return value.map((item) => scrubJsonValue(item, false));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (insideProfile && STRIPPED_PROFILE_KEYS.has(key)) continue;
      out[key] = scrubJsonValue(entry, key === "profile");
    }
    return out;
  }
  return value;
}

/**
 * Server-side data minimization enforced at the AI API boundary (GDPR Art. 5(1)(c)):
 * removes structured personal contact fields and embedded emails/phones/LinkedIn URLs
 * before forwarding to external AI providers, while preserving `extract_profile`
 * (where the user explicitly asks to extract their own contact fields) and keeping
 * professional metrics, dates, skills, and standards intact.
 */
export function scrubPiiFromAiContext(context: string, task: string): string {
  if (!context || task === "extract_profile") return context;
  const trimmed = context.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      return JSON.stringify(scrubJsonValue(parsed));
    } catch {
      // Fall through to plain-text scrubbing if not valid JSON.
    }
  }
  return scrubStringPii(context);
}
