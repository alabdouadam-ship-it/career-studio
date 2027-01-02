import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const PASSCODE_PREFIX = "scrypt$";
const KEY_LEN = 32;

function sessionSecret(): string {
  const base =
    process.env.SHOWCASE_ANALYTICS_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "career-studio-dev-fallback-secret";
  return createHmac("sha256", base).update("career-studio:share-passcode-session:v1").digest("hex");
}

export function normalizePasscode(raw: string): string {
  return raw.trim();
}

export function isValidPasscodeInput(raw: string): boolean {
  const clean = normalizePasscode(raw);
  return clean.length >= 4 && clean.length <= 64;
}

/**
 * Hashes a share access passcode using scrypt with a random 16-byte salt.
 * Never stores plaintext passcodes.
 */
export function hashPasscode(raw: string): string {
  const clean = normalizePasscode(raw);
  if (!isValidPasscodeInput(clean)) {
    throw new Error("Invalid passcode length");
  }
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(clean, salt, KEY_LEN).toString("hex");
  return `${PASSCODE_PREFIX}${salt}$${derived}`;
}

/**
 * Constant-time verification of a candidate passcode against a stored scrypt hash.
 */
export function verifyPasscode(raw: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith(PASSCODE_PREFIX)) return false;
  const parts = storedHash.slice(PASSCODE_PREFIX.length).split("$");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== KEY_LEN * 2) return false;
  const clean = normalizePasscode(raw);
  if (!clean || clean.length > 64) return false;
  try {
    const derived = scryptSync(clean, salt, KEY_LEN);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function passcodeCookieName(token: string): string {
  return `cs_cv_unlock_${token.slice(0, 12)}`;
}

/**
 * Signs an HttpOnly cookie value bound to (shareId, passcodeVersion) with expiry.
 * Changing or clearing the passcode bumps passcodeVersion and immediately invalidates old cookies.
 */
export function signPasscodeSession(
  shareId: string,
  passcodeVersion: number,
  ttlSeconds = 60 * 60 * 12,
  nowMs = Date.now(),
): string {
  const exp = Math.floor(nowMs / 1000) + ttlSeconds;
  const payload = `${shareId}.${passcodeVersion}.${exp}`;
  const sig = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyPasscodeSession(
  cookieValue: string | undefined | null,
  shareId: string,
  passcodeVersion: number,
  nowMs = Date.now(),
): boolean {
  if (!cookieValue) return false;
  const parts = cookieValue.split(".");
  if (parts.length !== 4) return false;
  const [cShareId, cVersionRaw, cExpRaw, cSig] = parts;
  if (cShareId !== shareId) return false;
  if (Number(cVersionRaw) !== passcodeVersion) return false;
  const exp = Number(cExpRaw);
  if (!Number.isFinite(exp) || exp <= Math.floor(nowMs / 1000)) return false;
  const payload = `${cShareId}.${cVersionRaw}.${cExpRaw}`;
  const expectedSig = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  try {
    const a = Buffer.from(cSig);
    const b = Buffer.from(expectedSig);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
