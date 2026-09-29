import { confirmationMarkers } from "../ai/confirmations.ts";
import type { Profile } from "./types.ts";

export type ExportMode = "cv" | "letter" | "both";
export type ExportWarning = { id: string; message: string; action: "contact" | "cv" | "letter"; field?: string; pages?: number };
export function preExportWarnings(input: { mode: ExportMode; profile: Profile; cvOutdated: boolean; letterOutdated: boolean; cvPages: number | null; letterText: string; cvConfirmations?: string[] }): ExportWarning[] {
  const warnings: ExportWarning[] = [];
  for (const [field, message] of [["name", "Add your name before exporting."], ["email", "Your email address is missing."], ["phone", "Your phone number is missing."], ["location", "Your city or location is missing."]] as const) {
    if (!input.profile[field].trim()) warnings.push({ id: field, field, message, action: "contact" });
  }
  if (input.mode !== "letter") {
    if (input.cvConfirmations?.length) warnings.push({ id: "cv-confirmations", message: "Review the information AI asked you to confirm before exporting this CV.", action: "cv" });
    if (input.cvOutdated) warnings.push({ id: "cv-outdated", message: "Your profile, job details, or instructions changed after this CV was generated.", action: "cv" });
    if (input.cvPages === null) warnings.push({ id: "length-unavailable", message: "CV length could not be measured. Check the print preview before saving.", action: "cv" });
    else if (input.cvPages > 2) warnings.push({ id: "cv-length", message: "Your CV exceeds the suggested two A4 pages.", action: "cv", pages: input.cvPages });
  }
  if (input.mode !== "cv") {
    if (confirmationMarkers(input.letterText).length) warnings.push({ id: "letter-confirmations", message: "Your letter still contains information to confirm. Resolve the marked questions before sending it.", action: "letter" });
    if (input.letterOutdated) warnings.push({ id: "letter-outdated", message: "Your profile, job details, or instructions changed after this letter was generated.", action: "letter" });
    if (input.letterText.trim().split(/\s+/u).filter(Boolean).length > 450) warnings.push({ id: "letter-length", message: "Your letter exceeds the suggested 450 words.", action: "letter" });
  }
  return warnings;
}
export function estimatedA4Pages(height: number, pageHeight: number): number | null {
  if (!Number.isFinite(height) || !Number.isFinite(pageHeight) || height <= 0 || pageHeight <= 0) return null;
  // One pixel tolerance prevents rounding a precisely full page up.
  return Math.max(1, Math.ceil((height - 1) / pageHeight));
}
