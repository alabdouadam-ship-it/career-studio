import { z } from "zod";
import type { CareerData } from "./types.ts";
import type { TailoredCv } from "../ai/schemas.ts";
import { sortByRecent } from "./chronology.ts";

const text = (max: number) => z.string().max(max);
const id = text(40);
export const sharedCvSchema = z.object({
  version: z.literal(1),
  documentMode: z.enum(["cv", "letter", "both"]).default("cv"),
  letter: text(30000).default(""),
  locale: z.enum(["fr", "en"]),
  theme: z.enum(["cobalt", "ocean", "plum", "forest", "mono"]),
  structure: z.enum(["single", "sidebar"]),
  linkedinQr: z.boolean(),
  profile: z.object({ name: text(200), title: text(200), summary: text(4000), email: text(200), phone: text(80), location: text(200), website: text(300), linkedin: text(300) }),
  experiences: z.array(z.object({ id, role: text(200), company: text(200), location: text(200), startDate: text(60), endDate: text(60), current: z.boolean(), description: text(6000) })).max(200),
  education: z.array(z.object({ id, qualification: text(300), institution: text(200), location: text(200), startDate: text(60), endDate: text(60), details: text(3000) })).max(200),
  skills: z.array(z.object({ id, name: text(120), category: text(80) })).max(500),
  credentials: z.array(z.object({ id, name: text(300), issuer: text(200), issueDate: text(60) })).max(200),
  hobbies: z.array(z.object({ id, name: text(200), details: text(2000), showOnCv: z.literal(true) })).max(200),
}).superRefine((snapshot, ctx) => {
  if (snapshot.documentMode !== "cv" && !snapshot.letter.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["letter"], message: "A letter is required." });
}).transform((snapshot) => {
  if (snapshot.documentMode === "cv") snapshot.letter = "";
  if (snapshot.documentMode === "letter") {
    snapshot.experiences = []; snapshot.education = []; snapshot.skills = []; snapshot.credentials = []; snapshot.hobbies = [];
    snapshot.profile.title = ""; snapshot.profile.summary = ""; snapshot.profile.website = ""; snapshot.profile.linkedin = ""; snapshot.linkedinQr = false;
  }
  return snapshot;
});
export type SharedCv = z.infer<typeof sharedCvSchema>;
export const SHARE_FIELDS = ["email", "phone", "location", "website", "linkedin", "summary", "experiences", "education", "skills", "credentials", "hobbies"] as const;
export type ShareOptions = Record<(typeof SHARE_FIELDS)[number], boolean>;
export const DEFAULT_SHARE_OPTIONS: ShareOptions = { email: true, phone: false, location: true, website: true, linkedin: true, summary: true, experiences: true, education: true, skills: true, credentials: true, hobbies: false };

/** Only fields actually rendered in the CV can enter a public snapshot. */
export function buildSharedCv(data: CareerData, options: ShareOptions, display: { locale: "fr" | "en"; theme: string; structure: string; linkedinQr: boolean }, tailored: TailoredCv | null, documentMode: "cv" | "letter" | "both" = "cv", letter = ""): SharedCv {
  let profile = { ...data.profile };
  let experiences = data.experiences;
  let skills = data.skills;
  if (tailored) {
    profile = { ...profile, title: tailored.title || profile.title, summary: tailored.summary || profile.summary };
    experiences = tailored.experiences.flatMap((entry) => {
      const base = data.experiences.find((item) => item.id === entry.id);
      return base ? [{ ...base, description: entry.description || base.description }] : [];
    });
    if (tailored.experienceOrder === "recent") experiences = sortByRecent(experiences);
    skills = tailored.skills.flatMap((name) => data.skills.find((item) => item.name.toLowerCase() === name.toLowerCase()) ?? []);
  }
  for (const field of ["email", "phone", "location", "website", "linkedin", "summary"] as const) if (!options[field]) profile[field] = "";
  return sharedCvSchema.parse({
    version: 1, documentMode, letter: documentMode === "cv" ? "" : letter, ...display, linkedinQr: display.linkedinQr && options.linkedin,
    profile,
    experiences: options.experiences ? experiences.map((item, i) => ({ ...item, id: "e" + i })) : [],
    education: options.education ? data.education.map((item, i) => ({ ...item, id: "d" + i })) : [],
    skills: options.skills ? skills.map((item, i) => ({ ...item, id: "s" + i })) : [],
    credentials: options.credentials ? data.credentials.map((item, i) => ({ ...item, id: "c" + i })) : [],
    hobbies: options.hobbies ? data.hobbies.filter((item) => item.showOnCv).map((item, i) => ({ ...item, id: "h" + i })) : [],
  });
}
export type CvShare = { id: string; token: string; label: string; active: boolean; updated_at: string };
