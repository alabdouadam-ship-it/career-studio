import { z } from "zod";
import { safeSlice } from "../text-safe.ts";

// Structured AI results. The server validates model output with these schemas
// before returning it, and the browser parses it again for typing. Models often
// emit null, numbers, or overly long strings, so fields are normalized leniently
// instead of rejecting the whole result.
const text = (max: number) =>
  z.preprocess(
    (value) =>
      value == null ? "" : typeof value === "number" ? String(value) : typeof value === "string" ? safeSlice(value.trim(), max) : value,
    z.string(),
  );
const flag = z.preprocess((value) => value === true || value === "true", z.boolean());
const list = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.preprocess((value) => (Array.isArray(value) ? value.slice(0, max) : []), z.array(item));

const optionalList = <T extends z.ZodTypeAny>(item:T,max:number) =>
  z.preprocess(value=>value==null?[]:Array.isArray(value)?value.slice(0,max):value,z.array(item));

export const extractedProfileSchema = z.object({
  profile: z.preprocess((value) => value ?? {}, z.object({
    name: text(200), title: text(200), email: text(200), phone: text(80),
    location: text(200), website: text(300), linkedin: text(300), summary: text(4000),
  })),
  // "notes" on every record: CV text that explains this item but fits no other field.
  experiences: list(z.object({
    role: text(200), company: text(200), location: text(200),
    startDate: text(60), endDate: text(60), current: flag, description: text(6000),
    skills: list(text(120), 60), notes: text(4000),
  }), 80),
  education: list(z.object({
    qualification: text(300), institution: text(200), location: text(200),
    startDate: text(60), endDate: text(60), details: text(3000), notes: text(4000),
  }), 60),
  skills: list(z.object({ name: text(120), category: text(80), notes: text(2000) }), 300),
  credentials: list(z.object({
    name: text(300), issuer: text(200), type: text(80), issueDate: text(60),
    expiryDate: text(60), credentialId: text(120), url: text(500), notes: text(4000),
  }), 80),
  hobbies: list(z.object({
    kind: z.preprocess((value) => (["interest", "hobby", "habit"].includes(value as string) ? value : "hobby"), z.enum(["hobby", "interest", "habit"])),
    name: text(200), details: text(2000), notes: text(2000),
  }), 60),
  // CV text that could not be attached to any record.
  unassignedText: text(20000),
});
export type ExtractedProfile = z.infer<typeof extractedProfileSchema>;

export const EXPERIENCE_ORDERS = ["relevance", "recent"] as const;
export type ExperienceOrder = (typeof EXPERIENCE_ORDERS)[number];

export const tailoredCvSchema = z.object({
  confirmations: optionalList(z.string().trim().min(1).max(500),10).optional(),
  title: text(200),
  summary: text(3000),
  experiences: list(z.object({ id: text(100), role: text(200).optional(), description: text(6000) }), 80),
  skills: list(text(120), 300),
  // Chosen by the user, not the AI: "relevance" keeps the order above (the AI's,
  // then manual moves); "recent" lists experiences by date, most recent first.
  experienceOrder: z.enum(EXPERIENCE_ORDERS).optional().catch(undefined),
});
export type TailoredCv = z.infer<typeof tailoredCvSchema>;

// One experience proposed from a spoken description; the user reviews it before saving.
export const voiceExperienceSchema = z.object({
  confirmations: optionalList(z.string().trim().min(1).max(500),10).optional(),
  role: text(200), company: text(200), location: text(200),
  startDate: text(60), endDate: text(60), current: flag, description: text(6000),
  skills: list(text(120), 60), notes: text(4000),
});
export type VoiceExperience = z.infer<typeof voiceExperienceSchema>;

export const experienceReviewSchema = z.object({
  assessment: z.enum(["well_detailed", "needs_detail", "too_general"]),
  explanation: z.string().trim().min(1).max(1500),
  strengths: optionalList(text(500),5),
  improvements: optionalList(text(500),5),
  questions: optionalList(text(500),3),
  description: z.string().trim().max(6000),
});
export type ExperienceReview = z.infer<typeof experienceReviewSchema>;

// A reviewable suggestion, never an automatic replacement of the source text.
export const contextualTranscriptSchema = z.object({
  text: z.string().trim().min(1).max(20000),
  corrections: optionalList(z.object({
    original: z.string().min(1).max(300),
    replacement: z.string().min(1).max(300),
    reason: z.string().max(500),
  }),60),
  uncertainties: optionalList(z.object({
    text: z.string().min(1).max(300),
    question: z.string().min(1).max(500),
  }),30),
});
export type ContextualTranscript = z.infer<typeof contextualTranscriptSchema>;

// Short name for a job application, suggested from its job title, company, and offer.
export const applicationNameSchema = z.object({
  name: z.preprocess(
    (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().replace(/^["'«]+|["'»]+$/g, "").slice(0, 120) : value),
    z.string().min(1),
  ),
});

export const MATCH_VERDICTS = ["apply", "prepare_then_apply", "not_recommended"] as const;

// AI assessment of how a profile fits a job offer. The score is assessed fit
// (0-100), never a hiring probability.
export const jobMatchSchema = z.object({
  score: z.preprocess(
    (value) => (typeof value === "string" ? Number(value.match(/\d+(?:\.\d+)?/)?.[0] ?? Number.NaN) : value),
    z.number().finite().min(0).max(100).transform(Math.round),
  ),
  verdict: z.preprocess((value) => (typeof value === "string" ? value.trim().toLowerCase() : value), z.enum(MATCH_VERDICTS)),
  summary: text(1500),
  strengths: list(z.object({ point: text(300), evidence: text(600) }), 20),
  gaps: list(z.object({
    point: text(300),
    importance: z.preprocess((value) => (value === "required" ? "required" : "preferred"), z.enum(["required", "preferred"])),
    advice: text(600),
  }), 20),
  recommendation: text(2000),
  scoreExplanation: text(1500).optional().default(""),
  checks: z.array(z.object({
    point: text(300),
    question: text(600),
    importance: z.preprocess((value) => (value === "required" ? "required" : "preferred"), z.enum(["required", "preferred"])).optional().default("preferred"),
    sourceQuote: text(300).optional().default(""),
  })).max(12).optional().default([]),
});
export type JobMatch = z.infer<typeof jobMatchSchema>;

// Accepts a bare JSON object, optionally wrapped in a Markdown code fence or
// surrounded by a short preamble, and returns the parsed value or undefined.
export function parseJSONObject(raw: string): unknown {
  const unfenced = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try { return JSON.parse(unfenced.slice(start, end + 1)); } catch { return undefined; }
}

export const generatedLetterSchema = z.object({
  letterText: z.string().trim().min(1).max(30000),
  confirmations: optionalList(z.string().trim().min(1).max(500), 10).optional().default([]),
});
export type GeneratedLetter = z.infer<typeof generatedLetterSchema>;

export function parseGeneratedLetter(raw: string): GeneratedLetter | null {
  const parsed = parseJSONObject(raw);
  if (!parsed) return null;
  const result = generatedLetterSchema.safeParse(parsed);
  return result.success ? result.data : null;
}

export const interviewPreparationSchema = z.object({
  introduction: z.string().trim().min(1).max(2000),
  questions: z.array(z.object({ question: z.string().min(1).max(500), evidence: z.string().max(1500), guidance: z.string().min(1).max(1500) })).min(1).max(8),
  askRecruiter: z.array(z.string().min(1).max(500)).max(6),
  confirmations: z.array(z.string().min(1).max(500)).max(8),
});
export type InterviewPreparation = z.infer<typeof interviewPreparationSchema>;
