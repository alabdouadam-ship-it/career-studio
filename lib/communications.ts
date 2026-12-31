export type AnnouncementAudience = "all" | "visitors" | "members";
export type CommunicationTone = "info" | "promo" | "warning" | "critical";

export type SiteAnnouncement = {
  id: string;
  audience: AnnouncementAudience;
  tone: CommunicationTone;
  message_fr: string;
  message_en: string;
  link_url: string;
  link_label_fr: string;
  link_label_en: string;
  dismissible: boolean;
  active: boolean;
  starts_at: string;
  ends_at: string | null;
  created_at: string;
};

export type DirectMessage = {
  id: string;
  subject: string;
  body: string;
  tone: CommunicationTone;
  read_at: string | null;
  created_at: string;
};

/** Only allow safe relative internal paths or HTTPS links on banners. */
export function sanitizeBannerLink(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value || value.length > 500) return "";
  if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) {
    return value;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:") return parsed.toString();
  } catch {
    return "";
  }
  return "";
}

export function isAnnouncementVisible(
  item: Pick<SiteAnnouncement, "active" | "audience" | "starts_at" | "ends_at">,
  signedIn: boolean,
  nowMs = Date.now(),
): boolean {
  if (!item.active) return false;
  if (item.audience === "visitors" && signedIn) return false;
  if (item.audience === "members" && !signedIn) return false;
  const startMs = Date.parse(item.starts_at);
  if (Number.isFinite(startMs) && startMs > nowMs) return false;
  if (item.ends_at) {
    const endMs = Date.parse(item.ends_at);
    if (Number.isFinite(endMs) && endMs <= nowMs) return false;
  }
  return true;
}

export function announcementText(
  item: Pick<SiteAnnouncement, "message_fr" | "message_en" | "link_url" | "link_label_fr" | "link_label_en">,
  locale: "fr" | "en",
): { message: string; linkUrl: string; linkLabel: string } {
  const message =
    locale === "en"
      ? (item.message_en || item.message_fr).trim()
      : (item.message_fr || item.message_en).trim();
  const linkUrl = sanitizeBannerLink(item.link_url);
  const linkLabel =
    locale === "en"
      ? (item.link_label_en || item.link_label_fr || "Learn more").trim()
      : (item.link_label_fr || item.link_label_en || "En savoir plus").trim();
  return { message, linkUrl, linkLabel };
}
