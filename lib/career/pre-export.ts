import { confirmationMarkers } from "../ai/confirmations.ts";
import type { Profile } from "./types.ts";

export type ExportMode = "cv" | "letter" | "both";
/** `detail` shows raw values (names, placeholders) after a translated label. */
export type ExportWarning = { id: string; message: string; action: "contact" | "cv" | "letter"; field?: string; pages?: number; detail?: { label: string; value: string } };

// Legal forms ignored when comparing company names ("Acme SAS" is "Acme").
const LEGAL_FORMS = new Set(["sas", "sasu", "sa", "sarl", "eurl", "snc", "sca", "inc", "ltd", "llc", "llp", "plc", "gmbh", "ag", "bv", "nv", "srl", "spa", "corp", "co"]);
/** Lowercase words without accents or punctuation, so "L’Oréal" matches "l'oreal". */
function words(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
/** A company name reduced to what a letter would write; ignores parenthetical notes and legal forms. */
export function companyCore(name: string) {
  const stripped = words(name.replace(/\([^)]*\)/gu, " "));
  const all = stripped || words(name);
  const core = all.split(" ").filter((word) => !LEGAL_FORMS.has(word)).join(" ");
  return core || all;
}
const mentions = (text: string, core: string) => core.length > 1 && (" " + text + " ").includes(" " + core + " ");
const related = (a: string, b: string) => Boolean(a && b) && (a === b || mentions(a, b) || mentions(b, a));
// Placeholders left by templates or drafts; the recipient or signature was never filled in.
const PLACEHOLDERS = /\[(?:entreprise|company|poste|position|votre nom|your name|nom du recruteur|recipient)\]/giu;

/**
 * Recipient consistency of a letter with the selected offer: its company should
 * appear, companies of other applications should not (a letter kept after
 * changing the offer), and no placeholder should remain. Past employers from the
 * profile are legitimate mentions and are never reported.
 */
export function letterRecipientWarnings(input: { letterText: string; company: string; otherCompanies: string[]; employers: string[] }): ExportWarning[] {
  const text = words(input.letterText);
  if (!text) return [];
  const warnings: ExportWarning[] = [];
  const current = companyCore(input.company);
  const employers = input.employers.map(companyCore).filter(Boolean);
  const seen = new Set<string>();
  const others = input.otherCompanies.filter((name) => {
    const core = companyCore(name);
    if (core.length < 3 || seen.has(core) || related(core, current) || employers.some((employer) => related(core, employer))) return false;
    seen.add(core);
    return mentions(text, core);
  });
  if (others.length) warnings.push({ id: "letter-other-company", message: "Your letter mentions another company than the selected offer. Check the recipient, especially after changing the offer.", action: "letter", detail: { label: "Mentioned: ", value: others.slice(0, 3).map((name) => name.trim()).join(", ") } });
  if (current.length > 1 && !mentions(text, current)) warnings.push({ id: "letter-company-missing", message: "Your letter does not mention the company of the selected offer. Check the recipient.", action: "letter", detail: { label: "Company of the offer: ", value: input.company.trim() } });
  const placeholders = Array.from(new Set(Array.from(input.letterText.matchAll(PLACEHOLDERS), (match) => match[0])));
  if (placeholders.length) warnings.push({ id: "letter-placeholders", message: "Your letter still contains placeholders to replace.", action: "letter", detail: { label: "To replace: ", value: placeholders.join(", ") } });
  return warnings;
}

export function preExportWarnings(input: {
  mode: ExportMode; profile: Profile; cvOutdated: boolean; letterOutdated: boolean; cvPages: number | null; letterText: string; cvConfirmations?: string[];
  /** Company of the selected offer, companies of the owner's other applications, and past employers from the profile. */
  company?: string; otherCompanies?: string[]; employers?: string[];
  hiddenContactFields?: string[];
  checkCvLength?: boolean;
}): ExportWarning[] {
  const warnings: ExportWarning[] = [];
  for (const [field, message] of [["name", "Add your name before exporting."], ["email", "Your email address is missing."], ["phone", "Your phone number is missing."], ["location", "Your city or location is missing."]] as const) {
    if (!input.hiddenContactFields?.includes(field) && !input.profile[field].trim()) warnings.push({ id: field, field, message, action: "contact" });
  }
  if (input.mode !== "letter") {
    if (input.cvConfirmations?.length) warnings.push({ id: "cv-confirmations", message: "Review the information AI asked you to confirm before exporting this CV.", action: "cv", detail: { label: "Information to confirm: ", value: input.cvConfirmations.join(" · ") } });
    if (input.cvOutdated) warnings.push({ id: "cv-outdated", message: "Your profile, job details, or instructions changed after this CV was generated.", action: "cv" });
    if (input.checkCvLength !== false && input.cvPages === null) warnings.push({ id: "length-unavailable", message: "CV length could not be measured. Check the print preview before saving.", action: "cv" });
    else if (input.checkCvLength !== false && input.cvPages !== null && input.cvPages > 2) warnings.push({ id: "cv-length", message: "Your CV exceeds the suggested two A4 pages.", action: "cv", pages: input.cvPages });
  }
  if (input.mode !== "cv") {
    if (confirmationMarkers(input.letterText).length) warnings.push({ id: "letter-confirmations", message: "Your letter still contains information to confirm. Resolve the marked questions before sending it.", action: "letter", detail: { label: "Information to confirm: ", value: confirmationMarkers(input.letterText).join(" · ") } });
    if (input.letterOutdated) warnings.push({ id: "letter-outdated", message: "Your profile, job details, or instructions changed after this letter was generated.", action: "letter" });
    warnings.push(...letterRecipientWarnings({ letterText: input.letterText, company: input.company ?? "", otherCompanies: input.otherCompanies ?? [], employers: input.employers ?? [] }));
    if (input.letterText.trim().split(/\s+/u).filter(Boolean).length > 450) warnings.push({ id: "letter-length", message: "Your letter exceeds the suggested 450 words.", action: "letter" });
  }
  return warnings;
}
export function estimatedA4Pages(height: number, pageHeight: number): number | null {
  if (!Number.isFinite(height) || !Number.isFinite(pageHeight) || height <= 0 || pageHeight <= 0) return null;
  // One pixel tolerance prevents rounding a precisely full page up.
  return Math.max(1, Math.ceil((height - 1) / pageHeight));
}
