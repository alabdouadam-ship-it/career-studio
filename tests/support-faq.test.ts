import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SUPPORT_FAQ_ITEMS,
  buildSupportKnowledgePrompt,
  matchSupportFaq,
  normalizeSupportText,
  searchFaq,
} from "../lib/support-faq.ts";

test("normalizeSupportText strips accents and punctuation cleanly", () => {
  assert.equal(normalizeSupportText("Validité des points — 365 jours !"), "validite des points 365 jours");
});

test("searchFaq filters by category and matches FR/EN queries", () => {
  assert.equal(searchFaq("", "all", "fr").length, SUPPORT_FAQ_ITEMS.length);

  const pointsOnly = searchFaq("", "points", "fr");
  assert.ok(pointsOnly.length >= 3);
  assert.ok(pointsOnly.every((item) => item.category === "points"));

  const stripeHits = searchFaq("paiement Stripe validité", "all", "fr");
  assert.ok(stripeHits.length >= 1);
  assert.equal(stripeHits[0]?.id, "packs-stripe");

  const voiceHits = searchFaq("free voice minutes", "all", "en");
  assert.ok(voiceHits.length >= 1);
  assert.equal(voiceHits[0]?.id, "voice-minutes");
});

test("matchSupportFaq finds confident matches and flags ticket escalation for issues", () => {
  const gdpr = matchSupportFaq("Comment supprimer mon compte RGPD ?", "fr");
  assert.equal(gdpr.confident, true);
  assert.equal(gdpr.best?.id, "privacy-gdpr");
  assert.equal(gdpr.suggestTicket, false);

  const refundBug = matchSupportFaq("J'ai eu une erreur et un double paiement, je veux un remboursement", "fr");
  assert.equal(refundBug.suggestTicket, true);
  assert.ok(refundBug.related.length >= 1);

  const unknown = matchSupportFaq("zzzzz qqqqq nonexistant", "en");
  assert.equal(unknown.confident, false);
  assert.equal(unknown.suggestTicket, true);
});

test("buildSupportKnowledgePrompt includes verified Career Studio facts", () => {
  const prompt = buildSupportKnowledgePrompt("fr", SUPPORT_FAQ_ITEMS.slice(0, 2));
  assert.match(prompt, /90 days/);
  assert.match(prompt, /365 days/);
  assert.match(prompt, /Stripe/);
  assert.match(prompt, /noreply@careerstudio\.botsify\.app/);
  assert.match(prompt, /Microsoft Edge/);
  assert.match(prompt, /under review/i);

  const extFaq = SUPPORT_FAQ_ITEMS.find((item) => item.id === "browser-extensions");
  assert.ok(extFaq);
  assert.match(extFaq.a.fr, /Microsoft Edge/);
  assert.match(extFaq.a.fr, /en cours de validation/);
  assert.match(extFaq.a.en, /Microsoft Edge/);
  assert.match(extFaq.a.en, /under store review/);
  assert.match(extFaq.action?.href ?? "", /microsoftedge\.microsoft\.com/);
});
