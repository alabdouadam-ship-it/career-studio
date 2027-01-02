export type SharingFeatureFlags = {
  showcaseAnalyticsEnabled: boolean;
  showcaseThemesEnabled: boolean;
  showcaseShortUrlEnabled: boolean;
  shareExpiryEnabled: boolean;
  sharePasscodeEnabled: boolean;
};

export const DEFAULT_CLIENT_SHARING_FLAGS: SharingFeatureFlags = {
  showcaseAnalyticsEnabled: false,
  showcaseThemesEnabled: true,
  showcaseShortUrlEnabled: true,
  shareExpiryEnabled: true,
  sharePasscodeEnabled: true,
};

/**
 * Server-side feature flags for Partage & Vitrine v1.
 * P2 features default to enabled and can be disabled individually via Cloud Run env vars ("false").
 * Analytics defaults to disabled unless SHOWCASE_ANALYTICS_ENABLED="true".
 */
export function getSharingFeatureFlags(
  env: Record<string, string | undefined> = process.env,
): SharingFeatureFlags {
  return {
    showcaseAnalyticsEnabled: env.SHOWCASE_ANALYTICS_ENABLED === "true",
    showcaseThemesEnabled: env.SHOWCASE_THEMES_ENABLED !== "false",
    showcaseShortUrlEnabled: env.SHOWCASE_SHORT_URL_ENABLED !== "false",
    shareExpiryEnabled: env.SHARE_EXPIRY_ENABLED !== "false",
    sharePasscodeEnabled: env.SHARE_PASSCODE_ENABLED !== "false",
  };
}
