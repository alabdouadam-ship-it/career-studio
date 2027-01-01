export type LetterHeaderOptions = {
  includeName?: boolean;
  includeEmail?: boolean;
  includePhone?: boolean;
  includeLocation?: boolean;
};

export type LetterHeaderPresence = {
  hasName: boolean;
  hasEmail: boolean;
  hasPhone: boolean;
  hasLocation: boolean;
  missingContactFields: Array<"email" | "phone" | "location">;
};

export type PreparedLetterExport = {
  /** Unified top header sender name (empty when excluded or absent). */
  senderName: string;
  /** Unified top header contact parts (email / phone / location) respecting user opt-out. */
  contactParts: string[];
  /** Body paragraphs with redundant top sender-header lines removed (keeps date, recipient, subject, body, and closing signature intact). */
  bodyParagraphs: string[];
  /** Profile contact fields that the user excluded from the header yet still appear verbatim inside the user-written letter text. */
  embeddedExcludedFields: Array<"email" | "phone" | "location">;
};

const LANDMARK_LINE_RE =
  /^(?:objet\s*:|subject\s*:|madame\b|monsieur\b|dear\b|bonjour\b|cordialement\b|bien\s+cordialement\b|sinc[èe]rement\b|sincerely\b|best\s+regards\b|kind\s+regards\b|le\s+\d{1,2}(?:er)?\s+[a-zà-ÿ]+\s+\d{4}|(?:[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'\-\s]{1,40},\s*)?(?:le\s+)?\d{1,2}(?:er)?\s+(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre|january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{4})/i;

const INLINE_LANDMARK_RE =
  /(?=(?:Objet\s*:|Subject\s*:|Madame,\s*Monsieur,|Dear\s+Hiring|Je\s+vous\s+prie\s+d[’']agr[ée]er|Cordialement,|Bien\s+cordialement,|Sincerely,|Best\s+regards,))/g;

function normalizeText(value: string): string {
  return value.replace(/\r\n?/g, "\n").trim();
}

function splitParagraphs(normalized: string): string[] {
  let paragraphs = normalized
    .split(/\n[ \t]*\n+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (paragraphs.length === 1 && normalized.length > 180) {
    if (normalized.includes("\n")) {
      const grouped: string[] = [];
      let current: string[] = [];
      for (const rawLine of normalized.split("\n")) {
        const line = rawLine.trim();
        if (!line) {
          if (current.length) {
            grouped.push(current.join("\n"));
            current = [];
          }
          continue;
        }
        if (current.length && LANDMARK_LINE_RE.test(line)) {
          grouped.push(current.join("\n"));
          current = [line];
        } else {
          current.push(line);
        }
      }
      if (current.length) grouped.push(current.join("\n"));
      if (grouped.length > 1) paragraphs = grouped;
    } else {
      const segmented = normalized
        .split(INLINE_LANDMARK_RE)
        .map((part) => part.trim())
        .filter(Boolean);
      if (segmented.length > 1) paragraphs = segmented;
    }
  }
  return paragraphs;
}

/**
 * Checks each sender header field independently against the top lines of a letter draft
 * so a partial header (e.g. name only) never silently drops missing email/phone/location.
 */
export function detectLetterHeaderPresence(
  letterText: string,
  profile: { name?: string; email?: string; phone?: string; location?: string },
): LetterHeaderPresence {
  const normalized = normalizeText(letterText);
  const firstLines = normalized.split("\n").slice(0, 6).join("\n");
  const headLower = firstLines.slice(0, 400).toLowerCase();
  const shortHeadLower = normalized.split("\n").slice(0, 3).join("\n").slice(0, 220).toLowerCase();
  const headDigits = firstLines.slice(0, 400).replace(/\D+/g, "");

  const nameClean = (profile.name ?? "").trim();
  const emailClean = (profile.email ?? "").trim();
  const phoneClean = (profile.phone ?? "").trim();
  const phoneDigits = phoneClean.replace(/\D+/g, "");
  const locationClean = (profile.location ?? "").trim();

  const hasName = Boolean(nameClean.length >= 3 && shortHeadLower.includes(nameClean.toLowerCase()));
  const hasEmail = Boolean(emailClean.length >= 5 && headLower.includes(emailClean.toLowerCase()));
  const hasPhone = Boolean(phoneDigits.length >= 6 && headDigits.includes(phoneDigits));
  const hasLocation = Boolean(locationClean.length >= 2 && headLower.includes(locationClean.toLowerCase()));

  const missingContactFields: Array<"email" | "phone" | "location"> = [];
  if (emailClean && !hasEmail) missingContactFields.push("email");
  if (phoneClean && !hasPhone) missingContactFields.push("phone");
  if (locationClean && !hasLocation) missingContactFields.push("location");

  return { hasName, hasEmail, hasPhone, hasLocation, missingContactFields };
}

function isStandaloneSenderLine(
  line: string,
  profile: { name: string; email: string; phoneDigits: string; location: string },
): boolean {
  const trimmed = line.trim();
  if (!trimmed || LANDMARK_LINE_RE.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  const digits = trimmed.replace(/\D+/g, "");

  // Split composite header line on separators (·, |, -, ,) and check if ALL parts are sender identity/contact fields.
  const parts = trimmed
    .split(/\s*[·|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length > 1) {
    return parts.every((part) => isStandaloneSenderLine(part, profile));
  }

  if (profile.name.length >= 3 && lower === profile.name.toLowerCase()) return true;
  if (profile.email.length >= 5 && lower === profile.email.toLowerCase()) return true;
  if (profile.phoneDigits.length >= 6 && digits === profile.phoneDigits && trimmed.length <= 30) return true;
  // Exact standalone match only for location — never strip a date line ("Tours, le 1er janvier 2027") or employer address!
  if (profile.location.length >= 2) {
    const locLower = profile.location.toLowerCase();
    const cityOnly = locLower.split(",")[0]?.trim() ?? "";
    if (lower === locLower || (cityOnly.length >= 3 && lower === cityOnly)) return true;
  }
  return false;
}

/**
 * Unified sender-header model shared by BOTH PDF (`LetterDocument`) and Word (`buildLetterWordBlocks`).
 * - Emits ONE clean top sender header respecting `options` (no duplication between header and top of body).
 * - Preserves date lines, recipient blocks, subject line, body, and closing signature untouched.
 * - Explicitly reports `embeddedExcludedFields` if the user unchecked a field that is still typed inside the body.
 */
export function prepareLetterForExport(
  letterText: string,
  profile: { name?: string; email?: string; phone?: string; location?: string },
  options?: LetterHeaderOptions,
): PreparedLetterExport {
  const normalized = normalizeText(letterText);
  if (!normalized) {
    return { senderName: "", contactParts: [], bodyParagraphs: [], embeddedExcludedFields: [] };
  }

  const nameClean = (profile.name ?? "").trim();
  const emailClean = (profile.email ?? "").trim();
  const phoneClean = (profile.phone ?? "").trim();
  const phoneDigits = phoneClean.replace(/\D+/g, "");
  const locationClean = (profile.location ?? "").trim();

  const includeName = options?.includeName ?? true;
  const includeEmail = options?.includeEmail ?? true;
  const includePhone = options?.includePhone ?? true;
  const includeLocation = options?.includeLocation ?? true;

  const paragraphs = splitParagraphs(normalized);
  const cleanedParagraphs = [...paragraphs];

  // Inspect ONLY the very first paragraph (before date / recipient / Objet / greeting)
  // to strip redundant standalone sender lines so they appear once in the unified header.
  if (cleanedParagraphs.length > 0 && !LANDMARK_LINE_RE.test(cleanedParagraphs[0])) {
    const firstLines = cleanedParagraphs[0].split("\n");
    let stripCount = 0;
    for (const line of firstLines) {
      if (isStandaloneSenderLine(line, { name: nameClean, email: emailClean, phoneDigits, location: locationClean })) {
        stripCount += 1;
      } else {
        break;
      }
    }
    if (stripCount > 0) {
      const remaining = firstLines.slice(stripCount).join("\n").trim();
      if (remaining) {
        cleanedParagraphs[0] = remaining;
      } else {
        cleanedParagraphs.shift();
      }
    }
  }

  const senderName = includeName ? nameClean : "";
  const contactParts = [
    includeEmail ? emailClean : "",
    includePhone ? phoneClean : "",
    includeLocation ? locationClean : "",
  ].filter(Boolean);

  // Check if any field explicitly excluded by the user still appears in the remaining letter body
  const bodyJoined = cleanedParagraphs.join("\n");
  const bodyLower = bodyJoined.toLowerCase();
  const bodyDigits = bodyJoined.replace(/\D+/g, "");
  const embeddedExcludedFields: Array<"email" | "phone" | "location"> = [];
  if (!includeEmail && emailClean.length >= 5 && bodyLower.includes(emailClean.toLowerCase())) {
    embeddedExcludedFields.push("email");
  }
  if (!includePhone && phoneDigits.length >= 6 && bodyDigits.includes(phoneDigits)) {
    embeddedExcludedFields.push("phone");
  }
  if (!includeLocation && locationClean.length >= 2 && bodyLower.includes(locationClean.toLowerCase())) {
    embeddedExcludedFields.push("location");
  }

  return {
    senderName,
    contactParts,
    bodyParagraphs: cleanedParagraphs,
    embeddedExcludedFields,
  };
}
