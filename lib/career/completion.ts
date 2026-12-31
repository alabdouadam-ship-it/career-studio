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
