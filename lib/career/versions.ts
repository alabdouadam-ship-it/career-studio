import { z } from "zod";

export const versionEntitySchema = z.enum(["career_profiles", "experiences", "applications"]);
export type VersionEntity = z.infer<typeof versionEntitySchema>;
export const versionSummarySchema = z.object({ id: z.string().uuid(), entity: versionEntitySchema, record_id: z.string().uuid(), label: z.string(), created_at: z.string() });
export type VersionSummary = z.infer<typeof versionSummarySchema>;
export const versionPreviewSchema = z.object({
  version: versionSummarySchema.extend({ snapshot: z.record(z.unknown()) }),
  current: z.record(z.unknown()), revision: z.string().regex(/^[a-f0-9]{32}$/),
});
export type VersionPreview = z.infer<typeof versionPreviewSchema>;
export const VERSION_LABELS: Record<VersionEntity, string> = { career_profiles: "Personal profile", experiences: "Experience description", applications: "Application documents" };

/** Human-readable fields, with internal generation fingerprints intentionally omitted. */
export function versionFields(snapshot: Record<string, unknown>): { label: string; text: string }[] {
  const labels: Record<string, string> = { driving_license: "Driving licence", name: "Name", title: "Professional title", email: "Email", phone: "Phone", location: "Location", website: "Website", linkedin: "LinkedIn", summary: "Profile", description: "Description", letter_text: "Motivation letter", cv_theme: "CV theme", cv_structure: "CV layout", show_linkedin_qr: "LinkedIn QR code", document_language: "Document language" };
  const fields = Object.entries(labels).filter(([key]) => key in snapshot).map(([key, label]) => ({ label, text: String(snapshot[key] ?? "") }));
  if (snapshot.cv_layout && typeof snapshot.cv_layout === "object") fields.push({label:"CV typography",text:Object.entries(snapshot.cv_layout).map(([key,value])=>`${key}: ${value}`).join(" · ")});
  const cv = snapshot.tailored_cv;
  if (cv && typeof cv === "object") {
    const value = cv as Record<string, unknown>;
    fields.unshift({ label: "Tailored CV", text: [value.title, value.summary,
      ...(Array.isArray(value.experiences) ? value.experiences.map((entry) => entry && typeof entry === "object" ? [(entry as Record<string, unknown>).role,(entry as Record<string, unknown>).description].filter(value=>typeof value==="string").join("\n") : "") : []),
      ...(Array.isArray(value.skills) ? value.skills : []),
    ].filter((item) => typeof item === "string").join("\n\n") });
  } else if ("tailored_cv" in snapshot) fields.unshift({ label: "Tailored CV", text: "" });
  return fields;
}
