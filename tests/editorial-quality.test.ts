import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DOCUMENT_LANGUAGES, DOCUMENT_LANGUAGE_NAMES } from "../lib/career/applications.ts";
import { buildSupportKnowledgePrompt, SUPPORT_FAQ_ITEMS } from "../lib/support-faq.ts";
import { parseGeneratedLetter } from "../lib/ai/schemas.ts";
import { buildPrompt } from "../lib/ai/engine.ts";
import { preExportWarnings } from "../lib/career/pre-export.ts";
import { EMPTY_PROFILE } from "../lib/career/types.ts";
import { normalizeCvDate } from "../lib/career/date-format.ts";

test("P0-01: support knowledge prompt derives document languages from code and calibrates AI guarantees", () => {
  const expectedNames = DOCUMENT_LANGUAGES.map((code) => DOCUMENT_LANGUAGE_NAMES[code]);
  for (const locale of ["fr", "en"] as const) {
    const prompt = buildSupportKnowledgePrompt(locale, []);
    for (const langName of expectedNames) {
      assert.ok(prompt.includes(langName), `expected ${langName} in ${locale} support prompt`);
    }
    assert.match(prompt, /Do NOT claim that AI CV or cover letter generation supports Arabic/i);
    assert.match(prompt, /Never guarantee that AI output is error-free/i);
    assert.match(prompt, /always advise reviewing names, dates, numbers, qualifications, and achievements/i);
    assert.match(prompt, /cannot confirm/i);
    assert.match(prompt, /acknowledge the specific inaccurate point/i);
  }

  const truthfulnessFaq = SUPPORT_FAQ_ITEMS.find((item) => item.id === "ai-truthfulness");
  assert.ok(truthfulnessFaq);
  assert.doesNotMatch(truthfulnessFaq.a.fr, /^Non\./);
  assert.doesNotMatch(truthfulnessFaq.a.en, /^No\./);
  assert.match(truthfulnessFaq.a.fr, /vérifiez toujours/i);
  assert.match(truthfulnessFaq.a.en, /always review/i);

  const languagesFaq = SUPPORT_FAQ_ITEMS.find((item) => item.id === "supported-languages");
  assert.ok(languagesFaq);
  assert.match(languagesFaq.a.fr, /Français et English/);
  assert.match(languagesFaq.a.en, /Français and English/);
});

test("P0-02: generated cover letters separate confirmations from clean letterText while preserving legacy markers", () => {
  const structured = parseGeneratedLetter(
    JSON.stringify({
      letterText: "Madame, Monsieur,\n\nJe soumets ma candidature pour le poste.",
      confirmations: ["Confirmez-vous la disponibilité sous 30 jours ?"],
    }),
  );
  assert.ok(structured);
  assert.equal(structured.letterText, "Madame, Monsieur,\n\nJe soumets ma candidature pour le poste.");
  assert.deepEqual(structured.confirmations, ["Confirmez-vous la disponibilité sous 30 jours ?"]);

  const withoutConfirmations = parseGeneratedLetter(
    JSON.stringify({ letterText: "Dear Hiring Team,\n\nClean letter." }),
  );
  assert.ok(withoutConfirmations);
  assert.deepEqual(withoutConfirmations.confirmations, []);

  assert.equal(parseGeneratedLetter("plain text without json"), null);
  assert.equal(parseGeneratedLetter(JSON.stringify({ letterText: "   " })), null);

  const prompt = buildPrompt({ task: "generate_letter", language: "fr", context: "{}" }).system;
  assert.match(prompt, /"letterText": string, "confirmations": \[string\]/);
  assert.match(prompt, /Never place confirmation questions/i);
  assert.match(prompt, /neutral greeting/i);
  assert.match(prompt, /Never imply eligibility/i);

  const warnings = preExportWarnings({
    mode: "letter",
    profile: { ...EMPTY_PROFILE, name: "Camille Test", email: "camille@example.test", phone: "+33600000000", location: "Lyon" },
    cvOutdated: false,
    letterOutdated: false,
    cvPages: 1,
    letterText: "Madame, Monsieur,\n\n[À confirmer : date de disponibilité ?] Texte chez Exemple.",
    letterConfirmations: ["Confirmez-vous la certification demandée avant le 15 juin ?", "date de disponibilité ?"],
    company: "Exemple",
  });
  const confirmWarning = warnings.find((w) => w.id === "letter-confirmations");
  assert.ok(confirmWarning);
  assert.ok(confirmWarning.detail?.value.includes("certification demandée"));
  assert.ok(confirmWarning.detail?.value.includes("date de disponibilité ?"));
  assert.equal(
    confirmWarning.detail?.value.split(" · ").filter((item) => item === "date de disponibilité ?").length,
    1,
  );
});

test("P1-01, P1-02, P2-01: voice, review, and CV prompts enforce Arabic MSA, attribution, year-only uncertain dates, and distinct role fidelity", () => {
  const voicePrompt = buildPrompt({ task: "structure_experience", context: "{}" }).system;
  assert.match(voicePrompt, /Modern Standard Arabic/i);
  assert.match(voicePrompt, /record only the confirmed year/i);
  assert.match(voicePrompt, /team outcomes attributed to the team/i);
  assert.match(voicePrompt, /future targets or plans out of completed achievements/i);
  assert.match(voicePrompt, /أحيانًا/);

  const reviewPrompt = buildPrompt({ task: "review_experience", language: "fr", context: "{}" }).system;
  assert.match(reviewPrompt, /Modern Standard Arabic/i);
  assert.match(reviewPrompt, /frequency qualifiers/i);
  assert.match(reviewPrompt, /team outcomes attributed to the team/i);

  const cvPrompt = buildPrompt({ task: "rewrite_cv", language: "en", context: "{}" }).system;
  assert.match(cvPrompt, /treat each experience as a distinct factual source/i);
  assert.match(cvPrompt, /Spring vs Spring Boot/i);
  assert.match(cvPrompt, /singular vs plural/i);
  assert.match(cvPrompt, /Fortran to C\+\+/i);
  assert.match(cvPrompt, /verified before\/after facts/i);
});

test("P1-03: voice experience modal sets dir=\"auto\" on Arabic/mixed user content fields", () => {
  const source = readFileSync(resolve(process.cwd(), "components/voice-experience.tsx"), "utf8");
  assert.match(source, /<dd dir="auto">/);
  assert.match(source, /<textarea[\s\S]*?dir="auto"/);
  assert.match(source, /<p className="voice-original" dir="auto">/);
  assert.match(source, /<span dir="auto">\s*\{name\}/);
});

test("P2-02: normalizeCvDate never produces double dots and is idempotent across FR/EN inputs", () => {
  const samples = [
    ["Jan. 2010", "fr", "Janv. 2010"],
    ["Feb. 2021", "fr", "Févr. 2021"],
    ["Apr. 2022", "fr", "Avr. 2022"],
    ["Sept. 2020", "fr", "Sept. 2020"],
    ["Oct. 2023", "fr", "Oct. 2023"],
    ["Nov. 2024", "fr", "Nov. 2024"],
    ["Dec. 2019", "fr", "Déc. 2019"],
    ["Janv. 2010", "fr", "Janv. 2010"],
    ["Fév. 2018", "fr", "Févr. 2018"],
    ["Déc. 2019", "fr", "Déc. 2019"],
    ["Janv. 2010", "en", "Jan 2010"],
    ["Févr. 2021", "en", "Feb 2021"],
    ["2021-03", "fr", "Mars 2021"],
    ["2022", "fr", "2022"],
  ] as const;

  for (const [input, locale, expected] of samples) {
    const once = normalizeCvDate(input, locale);
    assert.equal(once, expected, `normalizeCvDate(${JSON.stringify(input)}, ${locale})`);
    assert.equal(once.includes(".."), false, `double dot in ${once}`);
    const twice = normalizeCvDate(once, locale);
    assert.equal(twice, once, `not idempotent for ${input} (${locale})`);
  }
});
