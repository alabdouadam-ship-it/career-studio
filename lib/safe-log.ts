// Centralized log redaction so provider failures and operational diagnostics
// never persist emails, phone numbers, API keys, JWTs, or 64-hex share tokens.

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const SECRET_RE = /\b(?:Bearer\s+[A-Za-z0-9._~+/=-]{8,}|(?:sk|pk|rk|re|sb|mstrl)_[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,})\b/gi;
const SHARE_TOKEN_RE = /\b[a-f0-9]{64}\b/gi;
const PHONE_RE = /(?<!\w)(?:\+\d{1,3}[\s().-]?|0\d[\s().-]?)(?:\d[\s().-]?){7,13}\d(?!\w)/g;

/** Redacts sensitive personal or credential patterns and truncates to a safe operational length. */
export function redactForLog(input: string, maxLen = 220): string {
  if (!input) return "";
  const cleaned = input
    .replace(JWT_RE, "[REDACTED_JWT]")
    .replace(SECRET_RE, "[REDACTED_SECRET]")
    .replace(EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(SHARE_TOKEN_RE, "[REDACTED_TOKEN]")
    .replace(PHONE_RE, "[REDACTED_PHONE]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) + "…" : cleaned;
}

/** Formats a safe, redacted structured diagnostic payload without PII, tokens, or raw document text. */
export function formatSafeLogFields(fields: Record<string, unknown>, maxLen = 180): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || typeof value === "boolean" || typeof value === "number") {
      out[key] = value;
    } else if (value instanceof Error) {
      out[key] = redactForLog(`${value.name}: ${value.message}`, maxLen);
    } else if (typeof value === "string") {
      out[key] = redactForLog(value, maxLen);
    } else if (value !== undefined) {
      out[key] = redactForLog(String(value), maxLen);
    }
  }
  return out;
}

/** Emits a single-line redacted operational error log. */
export function safeLogError(tag: string, fields: Record<string, unknown>): void {
  console.error(`[${tag}]`, JSON.stringify(formatSafeLogFields(fields)));
}
