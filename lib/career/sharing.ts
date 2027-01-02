import {cvLayoutSchema,type CvLayout} from "./cv-layout.ts";
import { z } from "zod";
import type { CareerData } from "./types.ts";
import type { TailoredCv } from "../ai/schemas.ts";
import { sortByRecent } from "./chronology.ts";
import { fingerprint } from "./ids.ts";
import { translateGeneralSkillLabel } from "./skill-labels.ts";

const text = (max: number) => z.string().max(max);
const id = text(40);
export const sharedCvSchema = z.object({
  version: z.literal(1),
  documentMode: z.enum(["cv", "letter", "both"]).default("cv"),
  letter: text(30000).default(""),
  locale: z.enum(["fr", "en"]),
  theme: z.enum(["cobalt", "ocean", "plum", "forest", "mono"]),
  structure: z.enum(["single", "sidebar"]),
  cvLayout: cvLayoutSchema.optional(),
  linkedinQr: z.boolean(),
  profile: z.object({ drivingLicense: text(80).optional(), name: text(200), title: text(200), summary: text(4000), email: text(200), phone: text(80), location: text(200), website: text(300), linkedin: text(300) }),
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
    snapshot.profile.drivingLicense = ""; snapshot.profile.title = ""; snapshot.profile.summary = ""; snapshot.profile.website = ""; snapshot.profile.linkedin = ""; snapshot.linkedinQr = false;
  }
  return snapshot;
});
export type SharedCv = z.infer<typeof sharedCvSchema>;
export const SHARE_FIELDS = ["drivingLicense", "email", "phone", "location", "website", "linkedin", "summary", "experiences", "education", "skills", "credentials", "hobbies"] as const;
export type ShareOptions = Record<(typeof SHARE_FIELDS)[number], boolean>;
/**
 * Backward-compatible "recruiter" preset kept for existing tests and explicit recruiter shares.
 * New share links created in the UI default to `SAFE_DEFAULT_SHARE_OPTIONS` (`SHARE_PRESETS.minimal`),
 * which hides email, phone, location, website, LinkedIn, and driving license by default.
 */
export const DEFAULT_SHARE_OPTIONS: ShareOptions = { drivingLicense: false, email: true, phone: false, location: true, website: true, linkedin: true, summary: true, experiences: true, education: true, skills: true, credentials: true, hobbies: false };

export const SHARE_PRESETS: Record<"minimal" | "recruiter" | "complete", ShareOptions> = {
  minimal: { drivingLicense: false, email: false, phone: false, location: false, website: false, linkedin: false, summary: true, experiences: true, education: true, skills: true, credentials: true, hobbies: false },
  recruiter: { ...DEFAULT_SHARE_OPTIONS },
  complete: { drivingLicense: true, email: true, phone: true, location: true, website: true, linkedin: true, summary: true, experiences: true, education: true, skills: true, credentials: true, hobbies: true },
};

/** Default privacy-minimized preset for newly created share links. */
export const SAFE_DEFAULT_SHARE_OPTIONS: ShareOptions = SHARE_PRESETS.minimal;

const FREE_TEXT_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const FREE_TEXT_PHONE_RE = /(?<!\w)(?:\+\d{1,3}[\s().-]?|0\d[\s().-]?)(?:\d[\s().-]?){7,13}\d(?!\w)/;

/** Detects email addresses or phone numbers embedded inside free text even when those structured contact fields are hidden. */
export function detectFreeTextContactDetails(snapshot: SharedCv, options: ShareOptions): Array<"email" | "phone"> {
  const corpus = [
    snapshot.profile.summary,
    snapshot.letter,
    ...snapshot.experiences.map((item) => item.description),
    ...snapshot.education.map((item) => item.details),
  ].join("\n");
  const found: Array<"email" | "phone"> = [];
  if (!options.email && FREE_TEXT_EMAIL_RE.test(corpus)) found.push("email");
  if (!options.phone && FREE_TEXT_PHONE_RE.test(corpus)) found.push("phone");
  return found;
}

/** Only fields actually rendered in the CV can enter a public snapshot. */
export function buildSharedCv(data: CareerData, options: ShareOptions, display: { cvLayout?: CvLayout; locale: "fr" | "en"; theme: string; structure: string; linkedinQr: boolean }, tailored: TailoredCv | null, documentMode: "cv" | "letter" | "both" = "cv", letter = ""): SharedCv {
  let profile = { ...data.profile };
  let experiences = data.experiences.filter(item=>item.showOnCv!==false);
  let skills = data.skills;
  if (tailored) {
    profile = { ...profile, title: tailored.title || profile.title, summary: tailored.summary || profile.summary };
    experiences = tailored.experiences.flatMap((entry) => {
      const base = data.experiences.find((item) => item.id === entry.id && item.showOnCv!==false);
      return base ? [{ ...base, role: entry.role?.trim() || base.role, description: entry.description || base.description }] : [];
    });
    if (tailored.experienceOrder === "recent") experiences = sortByRecent(experiences);
    skills = tailored.skills.flatMap((name) => data.skills.find((item) => item.name.toLowerCase() === name.toLowerCase()) ?? []);
  }
  for (const field of ["drivingLicense", "email", "phone", "location", "website", "linkedin", "summary"] as const) if (!options[field]) profile[field] = "";
  return sharedCvSchema.parse({
    version: 1, documentMode, letter: documentMode === "cv" ? "" : letter, ...display, linkedinQr: display.linkedinQr && options.linkedin,
    profile,
    experiences: options.experiences ? experiences.map((item, i) => ({ ...item, id: "e" + i })) : [],
    education: options.education ? data.education.map((item, i) => ({ ...item, id: "d" + i })) : [],
    skills: options.skills ? skills.map((item, i) => ({ ...item, id: "s" + i, name: translateGeneralSkillLabel(item.name, display.locale) })) : [],
    credentials: options.credentials ? data.credentials.map((item, i) => ({ ...item, id: "c" + i })) : [],
    hobbies: options.hobbies ? data.hobbies.filter((item) => item.showOnCv).map((item, i) => ({ ...item, id: "h" + i })) : [],
  });
}

/**
 * How a shared version was made: which documents, which CV version and fields,
 * its display, and the application it came from. With the current career data,
 * it rebuilds what the link would show today. It holds no document content.
 */
export const shareSettingsSchema = z.object({
  documentMode: z.enum(["cv", "letter", "both"]),
  kind: z.enum(["general", "tailored"]),
  options: z.object(Object.fromEntries(SHARE_FIELDS.map((field) => [field, z.boolean()])) as Record<(typeof SHARE_FIELDS)[number], z.ZodBoolean>).extend({drivingLicense:z.boolean().default(false)}),
  display: z.object({ cvLayout: cvLayoutSchema.optional(), locale: z.enum(["fr", "en"]), theme: z.enum(["cobalt", "ocean", "plum", "forest", "mono"]), structure: z.enum(["single", "sidebar"]), linkedinQr: z.boolean() }),
  /** Source of the tailored CV or letter; null when only the general CV is shared. */
  applicationId: z.string().uuid().nullable(),
});
export type ShareSettings = z.infer<typeof shareSettingsSchema>;

/** Whether a shared version depends on an application (tailored CV or letter), not only on the profile. */
export function usesApplication(settings: Pick<ShareSettings, "documentMode" | "kind">) {
  return settings.documentMode !== "cv" || settings.kind === "tailored";
}

/** Stable fingerprint of a validated snapshot; equal fingerprints mean the link shows the same documents. */
export function snapshotFingerprint(snapshot: SharedCv) {
  return fingerprint(JSON.stringify(sharedCvSchema.parse(snapshot)));
}

export type ShareStatus =
  | { state: "legacy" }
  | { state: "other-application" }
  | { state: "current" }
  | { state: "changed"; snapshot: SharedCv; settings: ShareSettings }
  | { state: "invalid" };

/**
 * Compares a published link with what the same settings produce from the
 * current documents. Links from before settings were stored only show their
 * date; links made from another application are compared when it is open.
 */
export function shareStatus(
  share: Pick<CvShare, "settings" | "fingerprint">,
  current: { data: CareerData; applicationId: string; tailored: TailoredCv | null; letter: string },
): ShareStatus {
  const settings = share.settings;
  if (!settings || !share.fingerprint) return { state: "legacy" };
  if (usesApplication(settings) && settings.applicationId !== current.applicationId) return { state: "other-application" };
  // A tailored CV that was removed since falls back to the general CV, as in the studio.
  const tailored = settings.kind === "tailored" && settings.documentMode !== "letter" ? current.tailored : null;
  const next = { ...settings, kind: tailored ? settings.kind : "general" as const };
  let snapshot: SharedCv;
  try { snapshot = buildSharedCv(current.data, settings.options, settings.display, tailored, settings.documentMode, current.letter); }
  catch { return { state: "invalid" }; }
  return snapshotFingerprint(snapshot) === share.fingerprint ? { state: "current" } : { state: "changed", snapshot, settings: next };
}

export type CvShare = {
  id: string; token: string; label: string; active: boolean; updated_at: string;
  /** When the version the link shows was published; missing before its migration. */
  published_at?: string;
  settings?: ShareSettings | null;
  fingerprint?: string;
  /** Optional server-enforced expiration timestamp (ISO string or null). */
  expires_at?: string | null;
  /** True when a hashed access passcode is configured on this share (hash is never exposed). */
  has_passcode?: boolean;
  /** Monotonic version incremented whenever the passcode is set, changed, or cleared. */
  passcode_version?: number;
  analytics_started_at?: string | null;
};
