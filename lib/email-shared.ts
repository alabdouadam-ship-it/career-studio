export const DEFAULT_FROM_EMAIL = "Career Studio <noreply@careerstudio.botsify.app>";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeEmails(input: string | string[]): string[] {
  const list = Array.isArray(input) ? input : [input];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const clean = (raw ?? "").trim().toLowerCase();
    if (!clean || clean.length > 254 || !EMAIL_RE.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function renderEmailHtml(args: {
  title: string;
  body: string;
  ctaUrl?: string;
  ctaLabel?: string;
  footer?: string;
}): string {
  const paragraphs = args.body
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.6;color:#1e293b;">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
    .join("");

  const safeCtaUrl =
    args.ctaUrl && /^https?:\/\//i.test(args.ctaUrl.trim()) ? escapeHtml(args.ctaUrl.trim()) : "";
  const ctaBlock =
    safeCtaUrl && args.ctaLabel?.trim()
      ? `<p style="margin:22px 0 6px;"><a href="${safeCtaUrl}" style="display:inline-block;padding:11px 20px;background:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">${escapeHtml(args.ctaLabel.trim())}</a></p>`
      : "";

  const footerText =
    args.footer?.trim() || "Career Studio · careerstudio.botsify.app";

  return [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif;">',
    '<div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">',
    '<div style="background:#065f46;color:#ffffff;padding:18px 24px;font-size:17px;font-weight:700;">Career Studio</div>',
    `<div style="padding:24px;"><h1 style="margin:0 0 16px;font-size:19px;line-height:1.35;color:#0f172a;">${escapeHtml(args.title)}</h1>${paragraphs}${ctaBlock}</div>`,
    `<div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">${escapeHtml(footerText)}</div>`,
    "</div></body></html>",
  ].join("");
}
