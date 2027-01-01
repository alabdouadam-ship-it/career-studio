import { safeSlice } from "../text-safe.ts";

export type ExportMode = "cv" | "letter" | "both";

function cleanSegment(value: string, max = 36): string {
  return safeSlice(
    value
      .replace(/[^\p{L}\p{N}\s_-]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
    max,
  );
}

/**
 * Builds an offer-scoped, date-stamped document title / filename base so exporting
 * two different applications for the same candidate never overwrites the previous file.
 */
export function buildExportFileBase(args: {
  mode: ExportMode;
  ownerName?: string;
  company?: string;
  applicationName?: string;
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

  const owner = cleanSegment(args.ownerName ?? "", 32);
  const target = cleanSegment(args.company || args.applicationName || args.role || "", 36);
  const stamp = (args.date ?? new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, "").slice(0, 10);

  const parts = [prefix, owner, target, stamp].filter(Boolean);
  const joined = args.forDownload
    ? parts
        .join("-")
        .replace(/[^\p{L}\p{N}_-]+/gu, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-|-$/g, "")
    : parts.join(" - ");

  return safeSlice(joined || "document", 100);
}
