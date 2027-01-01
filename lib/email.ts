import "server-only";
import { getRuntimeSecret } from "./runtime-secrets";
import { DEFAULT_FROM_EMAIL, normalizeEmails, renderEmailHtml } from "./email-shared";

export type EmailResult = { ok: true; id: string } | { ok: false; reason: string };

export function buildSiteUrl(path?: string): string | undefined {
  const base = process.env.SITE_URL?.trim().replace(/\/$/, "");
  if (!base) return undefined;
  if (!path) return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function sendEmail(args: {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  idempotencyKey?: string;
}): Promise<EmailResult> {
  const apiKey = await getRuntimeSecret("RESEND_API_KEY");
  if (!apiKey) return { ok: false, reason: "resend_not_configured" };

  const recipients = normalizeEmails(args.to);
  if (recipients.length === 0) return { ok: false, reason: "no_recipients" };

  const from = process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL;
  const payload: Record<string, unknown> = {
    from,
    to: recipients,
    subject: args.subject.trim().slice(0, 200),
    text: args.text,
  };
  if (args.html) payload.html = args.html;
  if (args.replyTo?.trim()) payload.reply_to = args.replyTo.trim();

  try {
    const reqHeaders: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };
    if (args.idempotencyKey?.trim()) {
      reqHeaders["Idempotency-Key"] = args.idempotencyKey.trim().slice(0, 256);
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) {
      return { ok: false, reason: `http_${res.status}` };
    }
    const data = (await res.json().catch(() => null)) as { id?: unknown } | null;
    return { ok: true, id: typeof data?.id === "string" ? data.id : "sent" };
  } catch {
    return { ok: false, reason: "network_error" };
  }
}

export async function notifyAdminEmail(args: {
  subject: string;
  body: string;
  ctaPath?: string;
  ctaLabel?: string;
  idempotencyKey?: string;
}): Promise<EmailResult> {
  const adminEmail = process.env.ADMIN_ALERT_EMAIL?.trim() || "";
  if (!adminEmail) return { ok: false, reason: "admin_email_not_configured" };

  const ctaUrl = args.ctaPath ? buildSiteUrl(args.ctaPath) : undefined;
  const html = renderEmailHtml({
    title: args.subject,
    body: args.body,
    ctaUrl,
    ctaLabel: args.ctaLabel,
  });
  return sendEmail({
    to: adminEmail,
    subject: args.subject,
    text: ctaUrl ? `${args.body}\n\n${ctaUrl}` : args.body,
    html,
    idempotencyKey: args.idempotencyKey,
  });
}
