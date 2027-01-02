import {cvLayoutSchema,type CvLayout} from "./cv-layout.ts";
import { z } from "zod";
import { jobMatchSchema, tailoredCvSchema, type JobMatch, type TailoredCv } from "../ai/schemas.ts";
import { safeSlice } from "../text-safe.ts";

// A job application: the target job, the owner's instructions, the generated
// CV and letter, and the AI match report. *Key fields fingerprint the inputs
// each draft was generated from, so outdated drafts can be flagged.
export const CV_THEMES = ["cobalt", "ocean", "plum", "forest", "mono"] as const;
export const CV_STRUCTURES = ["single", "sidebar"] as const;
/** Languages a CV or letter can be written in, independent of the interface language. */
export const DOCUMENT_LANGUAGES = ["fr", "en"] as const;
export type DocumentLanguage = (typeof DOCUMENT_LANGUAGES)[number];
/** Each language's name written in that language, as shown in language choices. */
export const DOCUMENT_LANGUAGE_NAMES: Record<DocumentLanguage, string> = { fr: "Français", en: "English" };

export const MAX_APPLICATION_NAME = 120;

export type Application = {
  id: string;
  /** Typed by the user or suggested by AI; empty when unnamed. */
  name: string;
  jobTitle: string;
  company: string;
  jobOffer: string;
  cvInstructions: string;
  letterInstructions: string;
  includeCv: boolean;
  includeLetter: boolean;
  includeImportedText: boolean;
  cvLayout?: CvLayout;
  cvTheme: (typeof CV_THEMES)[number];
  cvStructure: (typeof CV_STRUCTURES)[number];
  /** Adds a QR code for the LinkedIn profile to the CV. */
  showLinkedinQr: boolean;
  /** Language the CV and letter are written in; the interface can use another one. */
  documentLanguage: DocumentLanguage;
  tailoredCv: TailoredCv | null;
  tailoredCvKey: string;
  letterText: string;
  letterGenerated: boolean;
  letterKey: string;
  /** Structured confirmation questions for the current letter version, kept outside letterText. */
  letterConfirmations?: string[];
  matchReport: JobMatch | null;
  matchKey: string;
};

export type ApplicationSummary = {
  id: string;
  name: string;
  jobTitle: string;
  company: string;
  city?: string;
  archived?: boolean;
  updatedAt: string;
  hasTarget?: boolean;
  hasDocuments?: boolean;
  hasCv?: boolean;
  hasLetter?: boolean;
};

/**
 * Conservatively extracts a city/location label from an offer excerpt or company line
 * (e.g. "Lieu : Lyon", "Location: Paris", "in Paris", "à Tours", "Télétravail").
 */
export function extractOfferCity(jobOffer: string, company = ""): string {
  const head = (jobOffer || "").slice(0, 600);
  const explicit = head.match(
    /(?:^|[\n\r|•·])\s*(?:lieu|localisation|ville|location|based in|basé(?:e)?\s+à)\s*[:\-–]\s*([^\n\r|,;()]{2,36})/i,
  );
  if (explicit?.[1]) {
    const cleaned = explicit[1].trim().replace(/[.]+$/, "");
    if (cleaned.length >= 2 && cleaned.length <= 36) return cleaned;
  }
  const inline = head.match(
    /\b(?:in|à)\s+(Paris|Lyon|Marseille|Toulouse|Nice|Nantes|Strasbourg|Montpellier|Bordeaux|Lille|Rennes|Tours|Grenoble|London|Brussels|Bruxelles|Geneva|Genève|Zurich|Berlin|Madrid|Amsterdam|Montreal|Montréal)\b/i,
  );
  if (inline?.[1]) return inline[1];
  if (/\b(?:full\s*remote|100\s*%\s*télétravail|télétravail\s+complet)\b/i.test(head)) return "Télétravail";
  const fromCompany = company.match(/[·\-–(]\s*([A-ZÀ-Ý][a-zà-ÿ'-]{2,24})\s*\)?$/);
  if (fromCompany?.[1]) return fromCompany[1];
  return "";
}

export function hasJobTarget(app: { jobTitle: string; company: string; jobOffer?: string; hasTarget?: boolean }) {
  return app.hasTarget ?? Boolean(app.jobTitle.trim() || app.company.trim() || app.jobOffer?.trim());
}

export function summaryOf(app: Application, updatedAt = "", archived?: boolean): ApplicationSummary {
  const city = extractOfferCity(app.jobOffer, app.company);
  return {
    id: app.id,
    name: app.name,
    jobTitle: app.jobTitle,
    company: app.company,
    ...(city ? { city } : {}),
    ...(archived !== undefined ? { archived } : {}),
    updatedAt,
    hasTarget: hasJobTarget(app),
    hasCv: Boolean(app.tailoredCv),
    hasLetter: app.letterGenerated,
    hasDocuments: Boolean(app.tailoredCv || app.letterGenerated),
  };
}

/** Create an independent draft: only the offer and its assessment come from the target. */
export function adaptDocumentsToOffer(source: Application, target: Application, id: string): Application {
  return {
    ...source, id, name: "",
    jobTitle: target.jobTitle, company: target.company, jobOffer: target.jobOffer,
    matchReport: target.matchReport, matchKey: target.matchKey,
    // Preserve generation fingerprints: the existing drafts must be flagged as
    // outdated when their offer changes, until the user regenerates them.
  };
}

/** Detach the target in a new dossier without discarding either document. */
export function documentsWithoutOffer(source: Application, id: string): Application {
  return { ...source, id, name: "", jobTitle: "", company: "", jobOffer: "", matchReport: null, matchKey: "" };
}

/** Name shown for an application: its name, else job title and company; empty when none. */
export function applicationLabel(app: { name: string; jobTitle: string; company: string }) {
  return app.name.trim() || [app.jobTitle.trim(), app.company.trim()].filter(Boolean).join(" — ");
}

/** Cleans a name typed by the user or returned by AI: one line, limited length. */
export function cleanApplicationName(value: string) {
  return safeSlice(value.replace(/\s+/g, " ").trim(), MAX_APPLICATION_NAME);
}

/** A blank application; its documents start in the given language (usually the interface language). */
export function emptyApplication(id: string, documentLanguage: DocumentLanguage = "fr"): Application {
  return {
    id, name: "", jobTitle: "", company: "", jobOffer: "", cvInstructions: "", letterInstructions: "",
    includeCv: true, includeLetter: true, includeImportedText: false, cvTheme: "cobalt", cvStructure: "single", showLinkedinQr: false, documentLanguage,
    tailoredCv: null, tailoredCvKey: "", letterText: "", letterGenerated: false, letterKey: "", letterConfirmations: [], matchReport: null, matchKey: "",
  };
}

/** Minimum job-offer length before enabling a paid AI fit analysis. */
export const MIN_ANALYZE_OFFER_CHARS = 30;

export function canAnalyzeJobOffer(jobOffer: string, profileReady: boolean, analyzing: boolean): boolean {
  return jobOffer.trim().length >= MIN_ANALYZE_OFFER_CHARS && profileReady && !analyzing;
}

/** An application is only stored once the user has entered or generated something. */
export function hasApplicationContent(app: Application) {
  return Boolean(app.cvLayout || app.name.trim() || app.jobTitle.trim() || app.company.trim() || app.jobOffer.trim() || app.cvInstructions.trim() || app.letterInstructions.trim() || app.letterText.trim() || app.tailoredCv || app.matchReport);
}

const str = z.preprocess((value) => (typeof value === "string" ? value : ""), z.string());
const oneOf = <T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.preprocess((value) => (values.includes(value as string) ? value : fallback), z.enum(values));
// Stored AI results are re-validated; anything unusable is dropped rather than shown.
const storedJson = <T extends z.ZodTypeAny>(schema: T) =>
  z.unknown().transform((value) => {
    if (value == null) return null;
    const parsed = schema.safeParse(value);
    return parsed.success ? (parsed.data as z.infer<T>) : null;
  });

const applicationRow = z.object({
  id: z.string(),
  name: str,
  job_title: str, company: str, job_offer: str, cv_instructions: str, letter_instructions: str,
  include_cv: z.preprocess((value) => value !== false, z.boolean()),
  include_letter: z.preprocess((value) => value !== false, z.boolean()),
  include_imported_text: z.preprocess((value) => value === true, z.boolean()),
  cv_layout: cvLayoutSchema.nullish().catch(undefined),
  cv_theme: oneOf(CV_THEMES, "cobalt"),
  cv_structure: oneOf(CV_STRUCTURES, "single"),
  show_linkedin_qr: z.preprocess((value) => value === true, z.boolean()),
  // Missing before its migration: French, the language documents used by default.
  document_language: oneOf(DOCUMENT_LANGUAGES, "fr"),
  tailored_cv: storedJson(tailoredCvSchema),
  tailored_cv_key: str,
  letter_text: str,
  letter_generated: z.preprocess((value) => value === true, z.boolean()),
  letter_key: str,
  letter_confirmations: z.preprocess(
    (value) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => safeSlice(item.trim(), 500)).slice(0, 10) : []),
    z.array(z.string()),
  ),
  match_report: storedJson(jobMatchSchema),
  match_key: str,
});

export const APPLICATION_COLUMNS =
  "id, name, job_title, company, job_offer, cv_instructions, letter_instructions, include_cv, include_letter, include_imported_text, cv_theme, cv_structure, tailored_cv, tailored_cv_key, letter_text, letter_generated, letter_key, letter_confirmations, match_report, match_key, show_linkedin_qr, document_language, cv_layout";

/**
 * Columns added by later migrations (name, show_linkedin_qr, document_language, cv_layout, letter_confirmations)
 * removed, so the workspace still loads when those migrations are not applied yet.
 */
export function legacyApplicationColumns(columns: string) {
  return columns.replace(/\bname, /, "").replace(/, show_linkedin_qr\b/, "").replace(/, document_language\b/, "").replace(/, cv_layout\b/, "").replace(/, letter_confirmations\b/, "").replace(/, archived\b/, "");
}

/** Removes one column from a select list, for a migration that is not applied yet. */
export function withoutColumn(columns: string, column: string) {
  return columns.split(", ").filter((name) => name !== column).join(", ");
}

/** Error codes returned when a column from a newer migration does not exist yet. */
export function isMissingColumn(error: { code?: string } | null | undefined) {
  return error?.code === "PGRST204" || error?.code === "42703";
}

export function applicationFromRow(row: unknown): Application | null {
  const parsed = applicationRow.safeParse(row);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id, name: r.name, jobTitle: r.job_title, company: r.company, jobOffer: r.job_offer,
    cvInstructions: r.cv_instructions, letterInstructions: r.letter_instructions,
    includeCv: r.include_cv, includeLetter: r.include_letter, includeImportedText: r.include_imported_text,
    cvTheme: r.cv_theme, ...(r.cv_layout ? { cvLayout: r.cv_layout } : {}), cvStructure: r.cv_structure, showLinkedinQr: r.show_linkedin_qr, documentLanguage: r.document_language,
    tailoredCv: r.tailored_cv, tailoredCvKey: r.tailored_cv_key,
    letterText: r.letter_text, letterGenerated: r.letter_generated, letterKey: r.letter_key, letterConfirmations: r.letter_confirmations,
    matchReport: r.match_report, matchKey: r.match_key,
  };
}

/** Deterministic JSON string independent of object key insertion order and omitted undefined keys. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",") + "]";
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter((k) => record[k] !== undefined).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(record[k])).join(",") + "}";
}

export function canonicalApplicationJson(app: Application): string {
  const normalized = app.letterConfirmations?.length
    ? app
    : { ...app, letterConfirmations: undefined };
  return canonicalJson(normalized);
}

export function summaryFromRow(row: unknown): ApplicationSummary | null {
  const parsed = z.object({ id: z.string(), name: str, job_title: str, company: str, job_offer: str, tailored_cv_key: str, cv_title: z.unknown().optional(), letter_generated: z.unknown(), updated_at: str, archived: z.unknown().optional() }).safeParse(row);
  if (!parsed.success) return null;
  const city = extractOfferCity(parsed.data.job_offer, parsed.data.company);
  const hasCv = parsed.data.cv_title === undefined ? Boolean(parsed.data.tailored_cv_key) : typeof parsed.data.cv_title === "string";
  const hasLetter = parsed.data.letter_generated === true;
  return {
    id: parsed.data.id,
    name: parsed.data.name,
    jobTitle: parsed.data.job_title,
    company: parsed.data.company,
    ...(city ? { city } : {}),
    ...(typeof parsed.data.archived === "boolean" ? { archived: parsed.data.archived } : {}),
    updatedAt: parsed.data.updated_at,
    hasTarget: Boolean(parsed.data.job_title.trim() || parsed.data.company.trim() || parsed.data.job_offer.trim()),
    hasCv,
    hasLetter,
    hasDocuments: Boolean(hasCv || hasLetter),
  };
}

export const APPLICATION_SUMMARY_COLUMNS = "id, name, job_title, company, job_offer, tailored_cv_key, cv_title:tailored_cv->>title, letter_generated, updated_at, archived";

// Input accepted by the save action; limits mirror the database constraints.
const key = z.string().max(64);
export const applicationInputSchema = z.object({
  id: z.string().uuid(),
  name: z.string().max(MAX_APPLICATION_NAME),
  jobTitle: z.string().max(300), company: z.string().max(300), jobOffer: z.string().max(60000),
  cvInstructions: z.string().max(3000), letterInstructions: z.string().max(3000),
  includeCv: z.boolean(), includeLetter: z.boolean(), includeImportedText: z.boolean(),
  cvLayout: cvLayoutSchema.optional(),
  cvTheme: z.enum(CV_THEMES), cvStructure: z.enum(CV_STRUCTURES), showLinkedinQr: z.boolean().default(false),
  // Saves queued or recovered before this field existed still parse.
  documentLanguage: z.enum(DOCUMENT_LANGUAGES).default("fr"),
  tailoredCv: tailoredCvSchema.nullable(), tailoredCvKey: key,
  letterText: z.string().max(30000), letterGenerated: z.boolean(), letterKey: key,
  letterConfirmations: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
  matchReport: jobMatchSchema.nullable(), matchKey: key,
});

export function applicationToRow(app: z.infer<typeof applicationInputSchema>) {
  return {
    id: app.id, name: app.name, job_title: app.jobTitle, company: app.company, job_offer: app.jobOffer,
    cv_instructions: app.cvInstructions, letter_instructions: app.letterInstructions,
    include_cv: app.includeCv, include_letter: app.includeLetter, include_imported_text: app.includeImportedText,
    cv_layout: app.cvLayout ?? null, cv_theme: app.cvTheme, cv_structure: app.cvStructure, show_linkedin_qr: app.showLinkedinQr, document_language: app.documentLanguage,
    tailored_cv: app.tailoredCv, tailored_cv_key: app.tailoredCvKey,
    letter_text: app.letterText, letter_generated: app.letterGenerated, letter_key: app.letterKey,
    letter_confirmations: app.letterConfirmations ?? [],
    match_report: app.matchReport, match_key: app.matchKey,
  };
}
