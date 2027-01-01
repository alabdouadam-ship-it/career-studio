import { safeSlice } from "../text-safe.ts";

export type ExportMode = "cv" | "letter" | "both";

function cleanSegment(value: string, max = 32): string {
  return safeSlice(
    value
      .replace(/[^\p{L}\p{N}\s_-]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
    max,
  );
}

/** Deterministic 4-character non-sensitive tag to prevent collisions across similar/truncated offer names. */
function shortStableTag(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).padStart(4, "0").slice(-4);
}

/**
 * Builds an offer-scoped, date-stamped, collision-resistant document title / filename base
 * shared identically by PDF (`printDocumentTitle`) and Word (`.docx`) exports.
 * Reserves space for the date and a short non-sensitive application suffix BEFORE truncating
 * so two offers with empty company, same company + different role, or identical first 36 chars
 * always produce distinct names.
 */
export function buildExportFileBase(args: {
  mode: ExportMode;
  ownerName?: string;
  company?: string;
  applicationName?: string;
  applicationId?: string;
  role?: string;
  locale: "fr" | "en";
  date?: string;
  forDownload?: boolean;
}): string {
  const prefix =
    args.locale === "fr"
      ? args.mode === "letter"
        ? "Lettre"
        : args.mode === "both"
          ? "CV-et-Lettre"
          : "CV"
      : args.mode === "letter"
        ? "Letter"
        : args.mode === "both"
          ? "CV-and-Letter"
          : "CV";

  const owner = cleanSegment(args.ownerName ?? "", 24);
  const companyClean = cleanSegment(args.company ?? "", 24);
  const appNameClean = cleanSegment(args.applicationName ?? "", 28);
  const roleClean = cleanSegment(args.role ?? "", 24);

  // Build informative target segment combining company + distinct role/appName
  const targetParts: string[] = [];
  if (companyClean) targetParts.push(companyClean);
  const secondary = appNameClean || roleClean;
  if (secondary && (!companyClean || !secondary.toLowerCase().includes(companyClean.toLowerCase()))) {
    targetParts.push(secondary);
  } else if (!companyClean && secondary) {
    targetParts.push(secondary);
  }
  const target = cleanSegment(targetParts.join(" "), 32) || (args.locale === "fr" ? "Candidature" : "Application");

  const stamp = (args.date ?? new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, "").slice(0, 10);
  const tagSeed = [
    args.applicationId ?? "",
    args.company ?? "",
    args.applicationName ?? "",
    args.role ?? "",
  ].join("|");
  const tag = tagSeed.replace(/\|/g, "").trim() ? shortStableTag(tagSeed) : "";

  if (args.forDownload) {
    const reserved = [stamp, tag].filter(Boolean).join("-");
    const reservedLen = reserved ? reserved.length + 1 : 0;
    const headBudget = Math.max(24, 100 - reservedLen);
    const head = [prefix, owner, target]
      .filter(Boolean)
      .join("-")
      .replace(/[^\p{L}\p{N}_-]+/gu, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-|-$/g, "");
    const trimmedHead = safeSlice(head || "document", headBudget).replace(/-+$/, "");
    return [trimmedHead, reserved].filter(Boolean).join("-");
  }

  const reserved = [stamp, tag].filter(Boolean).join(" - ");
  const reservedLen = reserved ? reserved.length + 3 : 0;
  const headBudget = Math.max(24, 100 - reservedLen);
  const head = safeSlice([prefix, owner, target].filter(Boolean).join(" - "), headBudget).trim();
  return [head || "document", reserved].filter(Boolean).join(" - ");
}
