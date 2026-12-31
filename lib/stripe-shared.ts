import { createHmac, timingSafeEqual } from "node:crypto";

export type StripeMode = "live" | "test" | "off";

export function detectStripeMode(secretKey: string | null | undefined): StripeMode {
  const key = (secretKey ?? "").trim();
  if (!key) return "off";
  if (key.startsWith("sk_live_") || key.startsWith("rk_live_")) return "live";
  if (key.startsWith("sk_test_") || key.startsWith("rk_test_")) return "test";
  return "off";
}

/** Verifies Stripe's `Stripe-Signature` header (`t=...,v1=...`) using HMAC-SHA256 + constant-time comparison. */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  const cleanSecret = secret.trim();
  if (!header || !cleanSecret) return false;

  let timestamp = NaN;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === "t" && /^\d+$/.test(v)) timestamp = Number(v);
    else if (k === "v1" && /^[0-9a-fA-F]{64}$/.test(v)) signatures.push(v.toLowerCase());
  }

  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSec - timestamp) > toleranceSec) return false;

  const expected = createHmac("sha256", cleanSecret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");

  for (const sig of signatures) {
    const sigBuf = Buffer.from(sig, "hex");
    if (sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export function encodeStripeForm(params: Record<string, string | undefined>): string {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) form.append(k, v);
  }
  return form.toString();
}
