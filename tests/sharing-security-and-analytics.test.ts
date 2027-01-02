import test from "node:test";
import assert from "node:assert/strict";
import { hashPasscode, signPasscodeSession, verifyPasscode, verifyPasscodeSession } from "../lib/sharing/passcode.ts";
import {
  buildDailySeries,
  shouldSkipAudienceTracking,
  signAudienceTicket,
  verifyAudienceTicket,
} from "../lib/sharing/analytics-ticket.ts";
import { buildLinkedInShareUrl, defaultLinkedInMessage, showcaseHasWorkExamples } from "../lib/sharing/linkedin.ts";
import { publicationPreviewMetadata } from "../lib/publication-preview-metadata.ts";

test("CS-07 passcode scrypt hashing and version-bound session invalidation", () => {
  const hash = hashPasscode("Secret-2027!");
  assert.ok(hash.startsWith("scrypt$"));
  assert.ok(!hash.includes("Secret-2027!"));
  assert.equal(verifyPasscode("Secret-2027!", hash), true);
  assert.equal(verifyPasscode("wrong-code", hash), false);

  const shareId = "11111111-1111-4111-8111-111111111111";
  const now = Date.parse("2027-06-15T12:00:00Z");
  const cookie = signPasscodeSession(shareId, 1, 3600, now);
  assert.equal(verifyPasscodeSession(cookie, shareId, 1, now + 1000), true);
  // Changing passcode increments version -> immediately invalidates old cookie.
  assert.equal(verifyPasscodeSession(cookie, shareId, 2, now + 1000), false);
  // Expired cookie rejected.
  assert.equal(verifyPasscodeSession(cookie, shareId, 1, now + 4000_000), false);
});

test("CS-06 audience ticket signing, bot/DNT/GPC exclusion, and Europe/Paris daily series", () => {
  const targetId = "22222222-2222-4222-8222-222222222222";
  const now = Date.parse("2027-06-15T12:00:00Z");
  const { ticket } = signAudienceTicket("shared_cv", targetId, now);
  const verified = verifyAudienceTicket(ticket, "shared_cv", now + 60_000);
  assert.ok(verified);
  assert.equal(verified.targetId, targetId);
  assert.equal(verifyAudienceTicket(ticket, "showcase", now + 60_000), null);
  assert.equal(verifyAudienceTicket(ticket, "shared_cv", now + 20 * 60_000), null);

  assert.equal(shouldSkipAudienceTracking(new Headers({ "user-agent": "Mozilla/5.0", dnt: "1" })), true);
  assert.equal(shouldSkipAudienceTracking(new Headers({ "user-agent": "Mozilla/5.0", "sec-gpc": "1" })), true);
  assert.equal(shouldSkipAudienceTracking(new Headers({ "user-agent": "LinkedInBot/1.0" })), true);
  assert.equal(shouldSkipAudienceTracking(new Headers({ "user-agent": "Mozilla/5.0 Safari/605.1.15" })), false);

  const series = buildDailySeries(
    [
      { day: "2027-06-15", event: "view", count: 4 },
      { day: "2027-06-15", event: "message", count: 2 },
      { day: "2027-06-14", event: "pdf", count: 1 },
    ],
    7,
    "2027-05-01T00:00:00Z",
    new Date(now),
  );
  assert.equal(series.days.length, 7);
  assert.equal(series.totals.views, 4);
  assert.equal(series.totals.contactClicks, 2);
  assert.equal(series.totals.pdfClicks, 1);
  assert.equal(series.previousPeriodComparable, true);
});

test("CS-04 LinkedIn share URL is single-encoded and message omits work examples when absent", () => {
  const url = "https://careerstudio.botsify.app/p/abcdef1234";
  const shareUrl = buildLinkedInShareUrl(url);
  assert.equal(shareUrl, "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fcareerstudio.botsify.app%2Fp%2Fabcdef1234");
  assert.equal(showcaseHasWorkExamples([{ heading: "Compétences", text: "SQL" }]), false);
  assert.equal(showcaseHasWorkExamples([{ heading: "Expériences", text: "", items: [{ heading: "Dev", text: "Built API" }] }]), true);
  assert.ok(!defaultLinkedInMessage("fr", false).includes("exemples de mon travail"));
  assert.ok(defaultLinkedInMessage("fr", true).includes("exemples de mon travail"));
  assert.ok(!defaultLinkedInMessage("en", false).includes("selected work"));
});

test("CS-04 OG metadata scrubs email/phone and supports neutral preview without name", () => {
  const scrubbed = publicationPreviewMetadata({
    title: "Ingénieur QA",
    displayName: "Alice",
    summary: "Contactez-moi sur alice@example.com ou au +33 6 12 34 56 78 pour discuter.",
  });
  assert.ok(!JSON.stringify(scrubbed).includes("alice@example.com"));
  assert.ok(!JSON.stringify(scrubbed).includes("06 12 34") && !JSON.stringify(scrubbed).includes("+33 6 12 34 56 78"));

  const neutral = publicationPreviewMetadata(
    {
      title: "Ingénieur QA",
      displayName: "Alice Martin",
      summary: "Mon résumé",
      neutralSocialPreview: true,
    },
    {
      pagePath: "/p/abcdef",
      ogImagePath: "/p/abcdef/opengraph-image",
      siteUrl: "https://careerstudio.botsify.app",
    },
  );
  assert.ok(!JSON.stringify(neutral).includes("Alice Martin"));
  assert.equal(neutral.openGraph?.title, "Vitrine professionnelle · Career Studio");
  assert.equal(neutral.openGraph?.url, "https://careerstudio.botsify.app/p/abcdef");
  assert.ok(JSON.stringify(neutral.openGraph?.images).includes("https://careerstudio.botsify.app/p/abcdef/opengraph-image"));
  assert.equal((neutral.twitter as { card?: string })?.card, "summary_large_image");
});

test("shared-cv-audience queries shared_cvs exclusively via RLS-authenticated session client", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("app/api/shared-cv-audience/route.ts", "utf8");
  assert.doesNotMatch(src, /admin\s*\.from\(\s*["']shared_cvs["']\s*\)/);
  assert.match(src, /db\s*\.from\(\s*["']shared_cvs["']\s*\)/);
  assert.match(src, /sessionClient\s*\.from\(\s*["']shared_cvs["']\s*\)/);
});
