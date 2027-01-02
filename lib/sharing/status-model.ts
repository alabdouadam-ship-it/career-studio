export type DocumentLinkState = "active" | "expired" | "disabled" | "unavailable";

export type DocumentSourceState =
  | "up_to_date"
  | "unpublished_changes"
  | "other_application"
  | "source_missing"
  | "legacy"
  | "invalid";

export type ShowcaseLinkState =
  | "private_draft"
  | "live"
  | "live_unpublished_changes"
  | "offline";

export type ShowcaseTemplate = "classic" | "modern" | "minimal";
export type ShowcaseAccent = "forest" | "cobalt" | "slate" | "burgundy" | "amber";

export type ShowcaseAppearance = {
  template: ShowcaseTemplate;
  accent: ShowcaseAccent;
};

export const SHOWCASE_TEMPLATES: readonly ShowcaseTemplate[] = ["classic", "modern", "minimal"] as const;
export const SHOWCASE_ACCENTS: readonly ShowcaseAccent[] = ["forest", "cobalt", "slate", "burgundy", "amber"] as const;

export const DEFAULT_SHOWCASE_APPEARANCE: ShowcaseAppearance = {
  template: "classic",
  accent: "forest",
};

export const SHOWCASE_ACCENT_TOKENS: Record<
  ShowcaseAccent,
  { hex: string; softBg: string; border: string; labelFr: string; labelEn: string }
> = {
  forest: { hex: "#145343", softBg: "#edf6f3", border: "#b8d7cd", labelFr: "Forêt (défaut)", labelEn: "Forest (default)" },
  cobalt: { hex: "#1d4ed8", softBg: "#eff4ff", border: "#bfd4ff", labelFr: "Cobalt", labelEn: "Cobalt" },
  slate: { hex: "#334155", softBg: "#f1f5f9", border: "#cbd5e1", labelFr: "Ardoise", labelEn: "Slate" },
  burgundy: { hex: "#881337", softBg: "#fdf2f5", border: "#f5c2d1", labelFr: "Bordeaux", labelEn: "Burgundy" },
  amber: { hex: "#92400e", softBg: "#fef7ec", border: "#f3d5a5", labelFr: "Ambre", labelEn: "Amber" },
};

/**
 * Computes the canonical server/UI state of a shared document link.
 * Precedence: fetch failure -> unavailable; inactive -> disabled; past expiry -> expired; else active.
 * Expired links are never automatically reactivated.
 */
export function resolveDocumentLinkState(input: {
  active: boolean;
  expiresAt?: string | null;
  loadFailed?: boolean;
  now?: number;
}): DocumentLinkState {
  if (input.loadFailed) return "unavailable";
  if (!input.active) return "disabled";
  if (input.expiresAt) {
    const expiryMs = Date.parse(input.expiresAt);
    if (Number.isFinite(expiryMs) && expiryMs <= (input.now ?? Date.now())) {
      return "expired";
    }
  }
  return "active";
}

/**
 * Resolves the source-dossier status of a document share.
 */
export function resolveDocumentSourceState(input: {
  baseState: "legacy" | "other-application" | "current" | "changed" | "invalid";
  applicationId: string | null | undefined;
  knownApplicationIds: ReadonlySet<string>;
}): DocumentSourceState {
  if (input.applicationId && !input.knownApplicationIds.has(input.applicationId)) {
    return "source_missing";
  }
  switch (input.baseState) {
    case "current":
      return "up_to_date";
    case "changed":
      return "unpublished_changes";
    case "other-application":
      return "other_application";
    case "invalid":
      return "invalid";
    default:
      return "legacy";
  }
}

/**
 * Only display the missing-source reassurance when the link itself is confirmed active.
 */
export function shouldShowMissingSourceReassurance(
  linkState: DocumentLinkState,
  sourceState: DocumentSourceState,
): boolean {
  return linkState === "active" && sourceState === "source_missing";
}

/**
 * Computes the canonical state of the candidate's professional showcase.
 */
export function resolveShowcaseState(input: {
  hasRow: boolean;
  active: boolean;
  externalEnabled: boolean;
  hasUnpublishedChanges: boolean;
}): ShowcaseLinkState {
  if (!input.hasRow) return "private_draft";
  if (!input.active || !input.externalEnabled) return "offline";
  return input.hasUnpublishedChanges ? "live_unpublished_changes" : "live";
}

export type ShowcasePrimaryAction = {
  id: "publish" | "share" | "update" | "republish";
  labelFr: string;
  labelEn: string;
};

/**
 * Maps each showcase state to a single clear primary CTA.
 */
export function showcasePrimaryAction(state: ShowcaseLinkState): ShowcasePrimaryAction {
  switch (state) {
    case "private_draft":
      return { id: "publish", labelFr: "Publier ma vitrine", labelEn: "Publish my showcase" };
    case "live":
      return { id: "share", labelFr: "Partager ma vitrine", labelEn: "Share my showcase" };
    case "live_unpublished_changes":
      return { id: "update", labelFr: "Mettre à jour la vitrine", labelEn: "Update showcase" };
    case "offline":
      return { id: "republish", labelFr: "Remettre en ligne", labelEn: "Put back online" };
  }
}

/**
 * LinkedIn sharing is strictly limited to a public live showcase (never documents, drafts, offline, or passcode-protected pages).
 */
export function canShareToLinkedIn(target: {
  kind: "document" | "showcase";
  state: DocumentLinkState | ShowcaseLinkState;
  passcodeProtected?: boolean;
}): boolean {
  if (target.kind !== "showcase") return false;
  if (target.passcodeProtected) return false;
  return target.state === "live" || target.state === "live_unpublished_changes";
}

export function documentModeLabel(mode: "cv" | "letter" | "both", locale: "fr" | "en"): string {
  if (mode === "both") return locale === "fr" ? "CV + lettre" : "CV + letter";
  if (mode === "letter") return locale === "fr" ? "Lettre" : "Cover letter";
  return "CV";
}

/**
 * Resolves a human-meaningful title for a shared document row without exposing internal notes to visitors.
 * Priority: explicit custom label (when not generic/candidate-name-only) OR Job title · Company,
 * falling back to Document type · Publication date.
 */
export function formatDocumentShareTitle(input: {
  label: string;
  candidateName?: string;
  documentMode: "cv" | "letter" | "both";
  publishedAt?: string;
  application?: { jobTitle?: string; company?: string; name?: string } | null;
  locale: "fr" | "en";
}): string {
  const jobTitle = input.application?.jobTitle?.trim() || "";
  const company = input.application?.company?.trim() || "";
  const jobCompany = [jobTitle, company].filter(Boolean).join(" · ");
  const cleanLabel = input.label.trim();
  const cleanCandidate = (input.candidateName ?? "").trim().toLowerCase();
  const isGenericLabel =
    !cleanLabel ||
    cleanLabel.toLowerCase() === "cv" ||
    (cleanCandidate !== "" && cleanLabel.toLowerCase() === cleanCandidate);

  if (jobCompany) {
    if (!isGenericLabel && cleanLabel.toLowerCase() !== jobCompany.toLowerCase()) {
      return `${jobCompany} — ${cleanLabel}`;
    }
    return jobCompany;
  }

  if (!isGenericLabel) return cleanLabel;

  const mode = documentModeLabel(input.documentMode, input.locale);
  if (input.publishedAt && Number.isFinite(Date.parse(input.publishedAt))) {
    const formatted = new Date(input.publishedAt).toLocaleDateString(input.locale === "fr" ? "fr-FR" : "en-GB", {
      day: "numeric",
      month: "short",
    });
    return `${mode} · ${formatted}`;
  }
  return mode;
}

export const RESERVED_SHOWCASE_ALIASES = new Set([
  "admin",
  "administrator",
  "api",
  "app",
  "assets",
  "auth",
  "billing",
  "blog",
  "book",
  "booking",
  "calendar",
  "candidate",
  "candidat",
  "career",
  "career-studio",
  "careerstudio",
  "contact",
  "cv",
  "dashboard",
  "docs",
  "download",
  "downloads",
  "edit",
  "error",
  "export",
  "faq",
  "health",
  "help",
  "home",
  "inbox",
  "index",
  "jobs",
  "legal",
  "link",
  "links",
  "login",
  "logout",
  "mail",
  "me",
  "new",
  "null",
  "offer",
  "offers",
  "offre",
  "offres",
  "p",
  "partage",
  "points",
  "preview",
  "pricing",
  "privacy",
  "profil",
  "profile",
  "public",
  "qr",
  "recruiter",
  "recruteur",
  "register",
  "robots",
  "root",
  "search",
  "security",
  "settings",
  "share",
  "sharing",
  "showcase",
  "signin",
  "signout",
  "signup",
  "sitemap",
  "static",
  "status",
  "studio",
  "support",
  "system",
  "terms",
  "test",
  "undefined",
  "user",
  "users",
  "v",
  "vitrine",
  "webhook",
  "www",
]);

const ALIAS_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export function normalizeShowcaseAlias(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateShowcaseAlias(
  raw: string,
): { ok: true; alias: string } | { ok: false; reason: "too_short" | "too_long" | "invalid_chars" | "reserved" } {
  const alias = normalizeShowcaseAlias(raw);
  if (alias.length < 3) return { ok: false, reason: "too_short" };
  if (alias.length > 40) return { ok: false, reason: "too_long" };
  if (alias.includes("--") || !ALIAS_RE.test(alias)) return { ok: false, reason: "invalid_chars" };
  if (RESERVED_SHOWCASE_ALIASES.has(alias)) return { ok: false, reason: "reserved" };
  return { ok: true, alias };
}
