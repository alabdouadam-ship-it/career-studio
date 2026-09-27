// Account details supplied by Google through Supabase Auth. They describe the
// signed-in user and are used for display and to prefill an empty profile.
export type AccountIdentity = {
  fullName: string;
  givenName: string;
  familyName: string;
  email: string;
  /** Google profile picture; only https URLs on googleusercontent.com are accepted. */
  avatarUrl: string;
};

const clean = (value: unknown, max = 200) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

function safeAvatar(value: unknown) {
  const raw = clean(value, 2000);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    // Must match images.remotePatterns in next.config.ts.
    const trusted = url.protocol === "https:" && url.hostname.endsWith(".googleusercontent.com");
    return trusted ? url.toString() : "";
  } catch {
    return "";
  }
}

// Supabase stores Google's profile in user_metadata (name/full_name, picture/
// avatar_url, email). Given and family names are used when present; otherwise
// they are derived from the full name, which is a best effort.
export function accountFromClaims(claims: { email?: unknown; user_metadata?: unknown }): AccountIdentity {
  const meta = claims.user_metadata && typeof claims.user_metadata === "object"
    ? (claims.user_metadata as Record<string, unknown>)
    : {};
  const givenFromMeta = clean(meta.given_name) || clean(meta.first_name);
  const familyFromMeta = clean(meta.family_name) || clean(meta.last_name);
  const fullName = clean(meta.full_name) || clean(meta.name) || [givenFromMeta, familyFromMeta].filter(Boolean).join(" ");
  const [firstWord = "", ...rest] = fullName.split(" ");
  return {
    fullName,
    givenName: givenFromMeta || firstWord,
    familyName: familyFromMeta || (givenFromMeta ? "" : rest.join(" ")),
    email: clean(claims.email, 320) || clean(meta.email, 320),
    avatarUrl: safeAvatar(meta.avatar_url) || safeAvatar(meta.picture),
  };
}

export function accountInitials(account: AccountIdentity) {
  const letters = [account.givenName, account.familyName].filter(Boolean).map((part) => part[0]);
  return (letters.join("") || account.email[0] || "?").toLocaleUpperCase();
}
