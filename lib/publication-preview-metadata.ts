import type { Metadata } from "next";

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?<!\w)(?:\+\d{1,3}[\s().-]?|0\d[\s().-]?)(?:\d[\s().-]?){7,13}\d(?!\w)/g;

/** Removes accidental email addresses or phone numbers from social preview metadata. */
export function scrubSocialContacts(text: string): string {
  return text.replace(EMAIL_RE, "").replace(PHONE_RE, "").replace(/\s+/g, " ").trim();
}

function resolveSiteBase(explicit?: string): string {
  const raw = explicit || process.env.SITE_URL || "https://careerstudio.botsify.app";
  return raw.trim().replace(/\/$/, "");
}

/**
 * Builds social preview metadata using only the shared introduction (never private contacts or experience titles).
 * Supports a neutral preview option that hides candidate name and photo, plus absolute og:image & og:url for LinkedIn.
 */
export function publicationPreviewMetadata(
  body: {
    title: string;
    displayName: string;
    summary: string;
    neutralSocialPreview?: boolean;
  },
  options?: {
    pagePath?: string;
    ogImagePath?: string;
    siteUrl?: string;
  },
): Metadata {
  const base = resolveSiteBase(options?.siteUrl);
  const pageUrl = options?.pagePath ? `${base}${options.pagePath}` : undefined;
  const ogImageUrl = options?.ogImagePath ? `${base}${options.ogImagePath}` : undefined;

  if (body.neutralSocialPreview) {
    const title = "Vitrine professionnelle · Career Studio";
    const description = "Consultez ce profil professionnel partagé sur Career Studio.";
    return {
      title: { absolute: title },
      description,
      robots: { index: false, follow: false },
      openGraph: {
        title,
        description,
        siteName: "Career Studio",
        type: "website",
        ...(pageUrl ? { url: pageUrl } : {}),
        ...(ogImageUrl ? { images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }] } : {}),
      },
      twitter: {
        card: ogImageUrl ? "summary_large_image" : "summary",
        title,
        description,
        ...(ogImageUrl ? { images: [ogImageUrl] } : {}),
      },
    };
  }
  const title = scrubSocialContacts(body.title);
  const summary = scrubSocialContacts(body.summary);
  const introduction = summary || [scrubSocialContacts(body.displayName), title].filter(Boolean).join(" — ");
  const description = introduction.length > 300 ? introduction.slice(0, 297).trimEnd() + "…" : introduction;
  return {
    title: { absolute: title },
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      siteName: "Career Studio",
      type: "website",
      ...(pageUrl ? { url: pageUrl } : {}),
      ...(ogImageUrl ? { images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }] } : {}),
    },
    twitter: {
      card: ogImageUrl ? "summary_large_image" : "summary",
      title,
      description,
      ...(ogImageUrl ? { images: [ogImageUrl] } : {}),
    },
  };
}
