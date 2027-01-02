import type { Metadata } from "next";

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?<!\w)(?:\+\d{1,3}[\s().-]?|0\d[\s().-]?)(?:\d[\s().-]?){7,13}\d(?!\w)/g;

/** Removes accidental email addresses or phone numbers from social preview metadata. */
export function scrubSocialContacts(text: string): string {
  return text.replace(EMAIL_RE, "").replace(PHONE_RE, "").replace(/\s+/g, " ").trim();
}

/**
 * Builds social preview metadata using only the shared introduction (never private contacts or experience titles).
 * Supports a neutral preview option that hides candidate name and photo.
 */
export function publicationPreviewMetadata(body: {
  title: string;
  displayName: string;
  summary: string;
  neutralSocialPreview?: boolean;
}): Metadata {
  if (body.neutralSocialPreview) {
    const title = "Vitrine professionnelle · Career Studio";
    const description = "Consultez ce profil professionnel partagé sur Career Studio.";
    return {
      title: { absolute: title },
      description,
      robots: { index: false, follow: false },
      openGraph: { title, description, siteName: "Career Studio", type: "website" },
      twitter: { card: "summary", title, description },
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
    openGraph: { title, description, siteName: "Career Studio", type: "website" },
    twitter: { card: "summary", title, description },
  };
}
