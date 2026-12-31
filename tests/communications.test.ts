import test from "node:test";
import assert from "node:assert/strict";
import { announcementText, isAnnouncementVisible, sanitizeBannerLink } from "../lib/communications.ts";

test("sanitizeBannerLink allows relative paths and https URLs, rejects unsafe schemes", () => {
  assert.equal(sanitizeBannerLink("/points"), "/points");
  assert.equal(sanitizeBannerLink("/login#connexion"), "/login#connexion");
  assert.equal(sanitizeBannerLink("https://careerstudio.app/news"), "https://careerstudio.app/news");
  assert.equal(sanitizeBannerLink("javascript:alert(1)"), "");
  assert.equal(sanitizeBannerLink("//evil.example"), "");
  assert.equal(sanitizeBannerLink("http://insecure.example"), "");
});

test("isAnnouncementVisible enforces audience, active flag, and date windows", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  const base = { active: true, starts_at: "2026-12-30T10:00:00Z", ends_at: "2026-12-31T10:00:00Z" };
  assert.equal(isAnnouncementVisible({ ...base, audience: "all" }, false, now), true);
  assert.equal(isAnnouncementVisible({ ...base, audience: "all" }, true, now), true);
  assert.equal(isAnnouncementVisible({ ...base, audience: "visitors" }, false, now), true);
  assert.equal(isAnnouncementVisible({ ...base, audience: "visitors" }, true, now), false);
  assert.equal(isAnnouncementVisible({ ...base, audience: "members" }, false, now), false);
  assert.equal(isAnnouncementVisible({ ...base, audience: "members" }, true, now), true);
  assert.equal(isAnnouncementVisible({ ...base, audience: "all", active: false }, true, now), false);
  assert.equal(isAnnouncementVisible({ ...base, audience: "all", ends_at: "2026-12-30T11:00:00Z" }, true, now), false);
});

test("announcementText falls back cleanly when English text is omitted", () => {
  const out = announcementText(
    {
      message_fr: "Maintenance prévue dimanche à 22h.",
      message_en: "",
      link_url: "/points",
      link_label_fr: "Voir les tarifs",
      link_label_en: "",
    },
    "en",
  );
  assert.equal(out.message, "Maintenance prévue dimanche à 22h.");
  assert.equal(out.linkUrl, "/points");
  assert.equal(out.linkLabel, "Voir les tarifs");
});
