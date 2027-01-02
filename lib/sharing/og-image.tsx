import { ImageResponse } from "next/og";
import { scrubSocialContacts } from "@/lib/publication-preview-metadata";

export const SHOWCASE_OG_SIZE = { width: 1200, height: 630 };

/**
 * Generates a crisp 1200×630 PNG OpenGraph card for LinkedIn and social previews.
 * Strictly scrubs email/phone and supports a neutral mode without candidate name or location.
 */
export function renderShowcaseOgImage(body: {
  title: string;
  displayName: string;
  location?: string;
  summary?: string;
  neutralSocialPreview?: boolean;
}) {
  const neutral = Boolean(body.neutralSocialPreview);
  const title = neutral
    ? "Vitrine professionnelle"
    : scrubSocialContacts(body.title).slice(0, 90) || "Vitrine professionnelle";
  const displayName = neutral ? "" : scrubSocialContacts(body.displayName).slice(0, 70);
  const location = neutral ? "" : scrubSocialContacts(body.location ?? "").slice(0, 60);
  const rawSummary = neutral
    ? "Consultez ce profil professionnel partagé sur Career Studio."
    : scrubSocialContacts(body.summary ?? "");
  const summary =
    rawSummary.length > 170 ? `${rawSummary.slice(0, 167).trimEnd()}…` : rawSummary;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "linear-gradient(135deg, #0d3b2e 0%, #145343 52%, #1b6b56 100%)",
          padding: "56px 64px",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "10px 20px",
              borderRadius: "999px",
              background: "rgba(255, 255, 255, 0.14)",
              border: "1px solid rgba(255, 255, 255, 0.24)",
              fontSize: "22px",
              fontWeight: 700,
              letterSpacing: "0.02em",
            }}
          >
            <span>Career Studio</span>
          </div>
          <span style={{ fontSize: "20px", opacity: 0.85 }}>
            Vitrine professionnelle
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            background: "#ffffff",
            color: "#0f172a",
            borderRadius: "24px",
            padding: "44px 48px",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.24)",
          }}
        >
          {displayName && (
            <div style={{ display: "flex", alignItems: "center", gap: "14px", fontSize: "26px", color: "#145343", fontWeight: 700 }}>
              <span>{displayName}</span>
              {location && <span style={{ color: "#64748b", fontWeight: 500 }}>· {location}</span>}
            </div>
          )}
          <div style={{ fontSize: "48px", fontWeight: 800, lineHeight: 1.15, color: "#0f172a" }}>
            {title}
          </div>
          {summary && (
            <div style={{ fontSize: "24px", lineHeight: 1.45, color: "#334155" }}>
              {summary}
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "20px", opacity: 0.9 }}>
          <span>careerstudio.botsify.app</span>
          <span>Accès direct sans compte</span>
        </div>
      </div>
    ),
    {
      ...SHOWCASE_OG_SIZE,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
