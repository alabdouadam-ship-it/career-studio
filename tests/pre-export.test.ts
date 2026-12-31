import { test } from "node:test";
import assert from "node:assert/strict";
import { estimatedA4Pages, preExportWarnings } from "../lib/career/pre-export.ts";
import { EMPTY_PROFILE } from "../lib/career/types.ts";

const profile = { ...EMPTY_PROFILE, name: "Ada", email: "ada@example.com", phone: "+33 1 23 45 67 89", location: "Paris" };
const base = { mode: "both" as const, profile, cvOutdated: false, letterOutdated: false, cvPages: 1, letterText: "Madame, Monsieur" };
const ids = (input: Parameters<typeof preExportWarnings>[0]) => preExportWarnings(input).map((warning) => warning.id);

test("a complete, current, short export has no warnings", () => {
  assert.deepEqual(ids(base), []);
});

test("missing contact details point to the profile field", () => {
  const warnings = preExportWarnings({ ...base, profile: { ...profile, phone: " ", location: "" } });
  assert.deepEqual(warnings.map(({ id, action, field }) => [id, action, field]), [["phone", "contact", "phone"], ["location", "contact", "location"]]);
});

test("outdated documents and length are checked only for the documents exported", () => {
  const long = "mot ".repeat(451);
  const input = { ...base, cvOutdated: true, letterOutdated: true, cvPages: 3, letterText: long };
  assert.deepEqual(ids(input), ["cv-outdated", "cv-length", "letter-outdated", "letter-length"]);
  assert.deepEqual(ids({ ...input, mode: "cv" }), ["cv-outdated", "cv-length"]);
  assert.deepEqual(ids({ ...input, mode: "letter" }), ["letter-outdated", "letter-length"]);
  assert.equal(preExportWarnings(input).find((warning) => warning.id === "cv-length")?.pages, 3);
  assert.deepEqual(ids({ ...base, cvPages: 2, letterText: "mot ".repeat(450) }), []);
  assert.deepEqual(ids({ ...base, mode: "cv", cvPages: null }), ["length-unavailable"]);
});

test("the letter must mention the selected offer's company, ignoring legal forms, case and accents", () => {
  const letter = "Madame, Monsieur,\n\nJe souhaite rejoindre L’Oréal en tant que data engineer.";
  assert.deepEqual(ids({ ...base, letterText: letter, company: "L'Oréal SA" }), []);
  assert.deepEqual(ids({ ...base, letterText: letter, company: "Acme SAS" }), ["letter-company-missing"]);
  const missing = preExportWarnings({ ...base, letterText: letter, company: "  Acme SAS " }).find((warning) => warning.id === "letter-company-missing");
  assert.equal(missing?.action, "letter");
  assert.deepEqual(missing?.detail, { label: "Company of the offer: ", value: "Acme SAS" });
  // Part of a longer word is not a mention.
  assert.deepEqual(ids({ ...base, letterText: "Je travaille chez Acmetech.", company: "Acme" }), ["letter-company-missing"]);
  assert.deepEqual(ids({ ...base, mode: "cv", letterText: letter, company: "Acme" }), [], "only checked when the letter is exported");
});

test("a letter kept after changing the offer is flagged when it names another application's company", () => {
  const letter = "Je vous présente ma candidature au poste de développeur au sein de Globex.";
  const warnings = preExportWarnings({ ...base, letterText: letter, company: "Initech", otherCompanies: ["Globex Corp", "Umbrella", "globex"] });
  assert.deepEqual(warnings.map((warning) => warning.id), ["letter-other-company", "letter-company-missing"]);
  assert.deepEqual(warnings[0].detail, { label: "Mentioned: ", value: "Globex Corp" });
  // The same company under another legal form, a longer name of the current company, or a past employer is not reported.
  assert.deepEqual(ids({ ...base, letterText: "Je souhaite rejoindre Initech France.", company: "Initech France", otherCompanies: ["Initech SAS", "Initech"] }), []);
  assert.deepEqual(ids({ ...base, letterText: "Chez Globex, j’ai dirigé une équipe. Je souhaite rejoindre Initech.", company: "Initech", otherCompanies: ["Globex"], employers: ["Globex Corporation"] }), []);
  // Very short names are too ambiguous to report.
  assert.deepEqual(ids({ ...base, letterText: "Je souhaite rejoindre Initech, IA incluse.", company: "Initech", otherCompanies: ["IA"] }), []);
});

test("placeholders left in the letter are reported once each", () => {
  const warnings = preExportWarnings({ ...base, letterText: "[Votre nom]\n\nCandidature chez [Entreprise] pour le poste de [Poste]. [Votre nom]" });
  assert.deepEqual(warnings.map((warning) => warning.id), ["letter-placeholders"]);
  assert.equal(warnings[0].detail?.value, "[Votre nom], [Entreprise], [Poste]");
  assert.deepEqual(ids({ ...base, letterText: "Application to [Company] for [Position]. [Your name]" }), ["letter-placeholders"]);
  assert.deepEqual(ids({ ...base, letterText: "Dear team, [à confirmer : 5 ans]" }), ["letter-confirmations"], "confirmation markers keep their own warning");
});

test("page estimates round up, with a pixel of tolerance for a full page", () => {
  assert.equal(estimatedA4Pages(1123, 1123), 1);
  assert.equal(estimatedA4Pages(1124, 1123), 1);
  assert.equal(estimatedA4Pages(1125, 1123), 2);
  assert.equal(estimatedA4Pages(3000, 1123), 3);
  assert.equal(estimatedA4Pages(0, 1123), null);
  assert.equal(estimatedA4Pages(500, 0), null);
});


test("sharing respects hidden contact fields without skipping visible missing details", () => {
  const warnings = ids({ ...base, profile: { ...profile, phone: "", email: "" }, hiddenContactFields: ["phone"], checkCvLength: false, cvPages: null });
  assert.deepEqual(warnings, ["email"]);
});

test("confirmation details remain available in the final review", () => {
  const warnings = preExportWarnings({ ...base, cvConfirmations: ["Confirm team size", "Confirm dates"] });
  assert.equal(warnings.find(w => w.id === "cv-confirmations")?.detail?.value, "Confirm team size · Confirm dates");
});

test("parenthetical notes in offer company name do not trigger a false missing-company warning", () => {
  assert.deepEqual(
    ids({ ...base, letterText: "Je souhaite rejoindre Atelier Boréal pour ce poste.", company: "Atelier Boréal (test fictif)" }),
    [],
  );
  assert.deepEqual(
    ids({ ...base, letterText: "Je souhaite rejoindre une autre équipe.", company: "Atelier Boréal (test fictif)" }),
    ["letter-company-missing"],
  );
});

test("preExportWarnings flags invalid email, invalid/inverted dates, and incomplete entries without false positives", () => {
  assert.deepEqual(ids({ ...base, profile: { ...profile, email: "abc" } }), ["email-invalid"]);
  assert.deepEqual(
    ids({
      ...base,
      experiences: [
        { role: "Dev", company: "Acme", startDate: "2024-13", endDate: "2023", current: false },
        { role: "", company: "", startDate: "", endDate: "", current: false },
      ],
      education: [{ qualification: "Master", institution: "Univ", startDate: "2022", endDate: "2020" }],
    }),
    ["cv-dates", "cv-incomplete-entries"],
  );
  assert.deepEqual(
    ids({
      ...base,
      experiences: [{ role: "Dev", company: "Acme", startDate: "2021-03", endDate: "2024-06", current: false }],
      education: [{ qualification: "Master", institution: "Univ", startDate: "2018", endDate: "2020" }],
    }),
    [],
  );
});

test("preExportWarnings flags emoji in CV header name or title without flagging accented or Arabic names", () => {
  assert.deepEqual(ids({ ...base, mode: "cv", profile: { ...profile, name: "Élodie 👩‍💻" } }), ["cv-emoji"]);
  assert.deepEqual(ids({ ...base, mode: "both", profile: { ...profile, title: "⚠️ Lead Dev" } }), ["cv-emoji"]);
  assert.deepEqual(ids({ ...base, mode: "letter", profile: { ...profile, name: "Élodie 👩‍💻" } }), []);
  assert.deepEqual(ids({ ...base, mode: "cv", profile: { ...profile, name: "أحمد العبدو", title: "Ingénieur Réseau" } }), []);
});
