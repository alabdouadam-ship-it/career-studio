import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  deliverDeletionAdminAlert,
  retryPendingDeletionAlerts,
  type DeletionAlertRecord,
  type DeletionAlertStore,
  type LeaseClaimOutcome,
} from "../lib/privacy/deletion-alert.ts";
import { preserveSummaryComparators } from "../lib/ai/content-guard.ts";
import { classifyEligibilityEvidence } from "../lib/ai/eligibility.ts";
import { postCheckGeneratedCv, postCheckGeneratedLetter, postCheckJobMatch } from "../lib/ai/post-check.ts";
import { prepareLetterForExport } from "../lib/career/letter-header.ts";
import { buildLetterWordBlocks, makeWordDocument } from "../lib/word-export.ts";
import { buildExportFileBase } from "../lib/career/export-filename.ts";

test("P1-01: Direct deliverDeletionAdminAlert NEVER sends when lease claim is rejected or unavailable, and separates providerAccepted from finishRecorded", async () => {
  const userId = "88888888-8888-4888-8888-888888888888";

  // 1. Explicit lease rejection -> 0 sends, 0 markDelivered calls, delivered: false
  let sendCalls = 0;
  let markDeliveredCalls = 0;
  const rejectedStore: DeletionAlertStore = {
    async recordPending() {},
    async claimForRetry() { return "rejected"; },
    async markDelivered() { markDeliveredCalls += 1; return true; },
    async markFailed() { return true; },
    async markSuperseded() { return true; },
    async listPendingOrFailed() { return []; },
    async isRequestStillCurrent() { return "current"; },
  };
  const rejectedRes = await deliverDeletionAdminAlert({
    action: "request",
    userId,
    revision: 1,
    mode: "simulation",
    store: rejectedStore,
    send: async () => { sendCalls += 1; return { ok: true, id: "should-never-send" }; },
  });
  assert.equal(sendCalls, 0);
  assert.equal(markDeliveredCalls, 0);
  assert.equal(rejectedRes.delivered, false);
  assert.equal(rejectedRes.skipped, "lease_rejected");

  // 2. RPC outage ("unavailable") -> 0 sends, logged redacted, row stays retryable
  const logs: Array<{ tag: string; fields: Record<string, unknown> }> = [];
  const unavailableStore: DeletionAlertStore = {
    ...rejectedStore,
    async claimForRetry() { return "unavailable"; },
  };
  const unavailRes = await deliverDeletionAdminAlert({
    action: "request",
    userId,
    revision: 1,
    mode: "simulation",
    store: unavailableStore,
    logger: (tag, fields) => logs.push({ tag, fields }),
    send: async () => { sendCalls += 1; return { ok: true, id: "should-never-send" }; },
  });
  assert.equal(sendCalls, 0);
  assert.equal(unavailRes.delivered, false);
  assert.equal(unavailRes.skipped, "lease_unavailable");
  assert.equal(logs.some((l) => l.tag === "PRIVACY_DELETION_ALERT_LEASE_UNAVAILABLE"), true);

  // 3. Refused finish after ownership transferred -> providerAccepted: true, finishRecorded: false, delivered: false!
  let finishSends = 0;
  const finishRefusedStore: DeletionAlertStore = {
    ...rejectedStore,
    async claimForRetry() { return "claimed"; },
    async markDelivered() { return false; },
  };
  const finishRefusedRes = await deliverDeletionAdminAlert({
    action: "request",
    userId,
    revision: 1,
    mode: "simulation",
    store: finishRefusedStore,
    logger: (tag, fields) => logs.push({ tag, fields }),
    send: async () => { finishSends += 1; return { ok: true, id: "provider-ok" }; },
  });
  assert.equal(finishSends, 1);
  assert.equal(finishRefusedRes.providerAccepted, true);
  assert.equal(finishRefusedRes.finishRecorded, false);
  assert.equal(finishRefusedRes.delivered, false);
  assert.equal(logs.some((l) => l.tag === "PRIVACY_DELETION_ALERT_FINISH_FAILED"), true);

  // 4. Direct request + periodic worker racing on the SAME row -> loser gets "rejected" (0 sends)
  const row: DeletionAlertRecord = {
    userId,
    revision: 2,
    action: "request",
    mode: "simulation",
    status: "pending",
    attempts: 0,
    leaseToken: null,
  };
  let raceSends = 0;
  let release!: () => void;
  const barrier = new Promise<void>((r) => { release = r; });

  const raceStore: DeletionAlertStore = {
    async recordPending() {},
    async claimForRetry(_entry, owner, token): Promise<LeaseClaimOutcome> {
      if (row.status === "pending" || row.status === "failed") {
        row.status = "processing";
        row.leaseOwner = owner;
        row.leaseToken = token;
        return "claimed";
      }
      return "rejected";
    },
    async markDelivered(entry) {
      if (row.status !== "processing" || row.leaseToken !== entry.leaseToken) return false;
      row.status = "delivered";
      return true;
    },
    async markFailed() { return true; },
    async markSuperseded() { return true; },
    async listPendingOrFailed() { return row.status === "pending" || row.status === "failed" ? [{ ...row }] : []; },
    async isRequestStillCurrent() { return "current"; },
  };

  const raceSend = async () => {
    raceSends += 1;
    await barrier;
    return { ok: true as const, id: "race-ok" };
  };

  const directPromise = deliverDeletionAdminAlert({
    action: "request",
    userId,
    revision: 2,
    mode: "simulation",
    store: raceStore,
    send: raceSend,
  });
  const periodicPromise = retryPendingDeletionAlerts({
    store: raceStore,
    send: raceSend,
    workerOwner: "periodic-worker",
  });
  await new Promise((r) => setTimeout(r, 20));
  release();
  const [directRes, periodicRes] = await Promise.all([directPromise, periodicPromise]);
  assert.equal(raceSends, 1);
  assert.equal((directRes.delivered ? 1 : 0) + periodicRes.delivered, 1);

  // 5. Stateless mode (no store) still sends cleanly
  const noStoreRes = await deliverDeletionAdminAlert({
    action: "request",
    userId,
    revision: 3,
    mode: "simulation",
    send: async () => ({ ok: true, id: "stateless-ok" }),
  });
  assert.equal(noStoreRes.delivered, true);
});

test("P1-02: preserveSummaryComparators binds to unit family and document language, never corrupts budgets, and is idempotent", () => {
  const experiences = [
    { description: "Logiciel utilisé par plus de 70 000 utilisateurs en production." },
    { description: "Budget de 70 000 euros géré sur l’exercice annuel." },
  ];

  // FR -> EN translates comparator cleanly for matching unit family ("users")
  const enResult = preserveSummaryComparators("Serving 70,000 users in production.", experiences, "en");
  assert.equal(enResult, "Serving more than 70,000 users in production.");

  // Financial budget with same number (70 000) but DIFFERENT unit ("euros") MUST NOT be corrupted!
  const budgetResult = preserveSummaryComparators("Budget de 70 000 euros géré avec rigueur.", experiences, "fr");
  assert.equal(budgetResult, "Budget de 70 000 euros géré avec rigueur.");

  // EN -> FR translates "more than 500 clients" to "plus de 500 clients"
  const frFromEn = preserveSummaryComparators(
    "Accompagnement de 500 clients.",
    [{ description: "Supported more than 500 customers across Europe." }],
    "fr",
  );
  assert.equal(frFromEn, "Accompagnement de plus de 500 clients.");

  // Idempotent when applied twice
  assert.equal(preserveSummaryComparators(enResult, experiences, "en"), enResult);

  // Ambiguous same-unit (exact + comparator in experiences) leaves summary untouched
  const ambiguous = preserveSummaryComparators(
    "Plateforme pour 70 000 utilisateurs.",
    [
      { description: "Plus de 70 000 utilisateurs actifs." },
      { description: "Exactement 70 000 utilisateurs inscrits." },
    ],
    "fr",
  );
  assert.equal(ambiguous, "Plateforme pour 70 000 utilisateurs.");
});

test("P1-03: Product post-check pipeline strips unsupported cross-role SQL daily claims, accepts supported ones, and reconciles 4-state eligibility across reversed multi-cert offers", () => {
  const expSupportDaily = [
    { role: "Support", company: "OrgA", description: "Support technique quotidien auprès des développeurs." },
    { role: "Ingénieur", company: "EIC", description: "Tests unitaires et requêtes SQL sur le calcul IR et IFI." },
  ];

  // Unsupported daily SQL claim is stripped without inventing a replacement, and flagged in confirmations
  const checkedBad = postCheckGeneratedLetter({
    letterText: "Tours, le 1 janvier 2027\n\nCette expérience m'a conduit à manipuler quotidiennement des requêtes SQL.",
    confirmations: [],
    offer: "",
    experiences: expSupportDaily,
    profileText: "",
    documentLanguage: "fr",
  });
  assert.equal(checkedBad.strippedFrequencyClaims.length, 1);
  assert.doesNotMatch(checkedBad.letterText, /quotidiennement/i);
  assert.match(checkedBad.letterText, /1er janvier 2027/);
  assert.ok(checkedBad.confirmations.some((q) => /SQL/i.test(q)));

  // Supported daily SQL claim passes untouched
  const expSqlDaily = [
    { role: "Ingénieur", company: "EIC", description: "Manipulation quotidienne de requêtes SQL sur le calcul IR et IFI." },
  ];
  const checkedGood = postCheckGeneratedLetter({
    letterText: "Cette expérience m'a conduit à manipuler quotidiennement des requêtes SQL.",
    confirmations: [],
    offer: "",
    experiences: expSqlDaily,
    profileText: "",
    documentLanguage: "fr",
  });
  assert.equal(checkedGood.strippedFrequencyClaims.length, 0);
  assert.match(checkedGood.letterText, /quotidiennement/i);

  // 4-state eligibility classification: certified vs registration_only vs negated vs undocumented
  assert.equal(classifyEligibilityEvidence({ profileText: "Je n'ai pas la certification ISTQB Foundation.", credentialName: "ISTQB Foundation" }), "negated");
  assert.equal(classifyEligibilityEvidence({ profileText: "I do not hold ISTQB Foundation.", credentialName: "ISTQB Foundation" }), "negated");
  assert.equal(classifyEligibilityEvidence({ profileText: "Certification RGPD Niveau 2 obtenue en 2026.", credentialName: "RGPD Niveau 2" }), "certified");
  assert.equal(classifyEligibilityEvidence({ profileText: "Inscrit à l'examen ISTQB Foundation.", credentialName: "ISTQB Foundation" }), "registration_only");

  // Reversed-order 2-certification offer (RGPD first = certified; ISTQB second = registration_only)
  const reversedOffer =
    "La certification RGPD Niveau 2 est obligatoire au plus tard le 1er septembre 2028. La certification ISTQB Foundation est obligatoire au plus tard le 15 mars 2028. Une inscription à l’examen ne suffit pas.";
  const mixedProfile =
    "Certification RGPD Niveau 2 obtenue en 2026.\nISTQB Foundation : inscrit à l’examen.";

  const matchChecked = postCheckJobMatch({
    report: {
      score: 80,
      verdict: "prepare_then_apply",
      summary: "Profil technique aligné.",
      strengths: [],
      gaps: [],
      recommendation: "Vérifier ISTQB.",
      scoreExplanation: "",
      checks: [],
    },
    offer: reversedOffer,
    profileText: mixedProfile,
    locale: "fr",
  });
  assert.equal(matchChecked.checks.some((c) => /ISTQB Foundation/i.test(c.point) && c.importance === "required"), true);
  assert.equal(matchChecked.checks.some((c) => /RGPD Niveau 2/i.test(c.point)), false);

  const cvChecked = postCheckGeneratedCv({
    cv: { title: "Ingénieur", summary: "Plus de 70 000 utilisateurs.", experiences: [], skills: [], confirmations: [] },
    offer: reversedOffer,
    experiences: [],
    profileText: mixedProfile,
    documentLanguage: "fr",
  });
  assert.equal((cvChecked.confirmations ?? []).some((q) => /ISTQB Foundation/i.test(q) && /15 mars 2028/i.test(q)), true);
  assert.equal((cvChecked.confirmations ?? []).some((q) => /RGPD Niveau 2/i.test(q)), false);

  // Verify career-workspace.tsx wires all 3 product post-checks
  const workspaceSrc = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
  assert.match(workspaceSrc, /postCheckGeneratedLetter/);
  assert.match(workspaceSrc, /postCheckGeneratedCv/);
  assert.match(workspaceSrc, /postCheckJobMatch/);
});

test("P2-01 & P2-02: Unified PDF/Word letter header eliminates name/city duplication, honors exclusions, and generates distinct offer-scoped filenames", async () => {
  const profile = {
    name: "Camille Synth",
    email: "camille@example.test",
    phone: "+33 6 12 34 56 78",
    location: "Tours, France",
  };

  // Full embedded sender header + date with city + closing signature
  const letter =
    "Camille Synth\nTours, France\ncamille@example.test\n\nTours, le 1er janvier 2027\n\nNacre Horizon — Paris\n\nObjet : Candidature\n\nMadame, Monsieur,\n\nCorps de la lettre.\n\nCordialement,\nCamille Synth";

  const prepared = prepareLetterForExport(letter, profile, {
    includeEmail: true,
    includePhone: false,
    includeLocation: true,
  });
  assert.equal(prepared.senderName, "Camille Synth");
  assert.deepEqual(prepared.contactParts, ["camille@example.test", "Tours, France"]);
  // Top sender block stripped; date line ("Tours, le 1er janvier 2027"), employer line ("Nacre Horizon — Paris"), and signature preserved!
  assert.match(prepared.bodyParagraphs[0], /^Tours, le 1er janvier 2027/);
  assert.ok(prepared.bodyParagraphs.some((p) => p.includes("Nacre Horizon — Paris")));
  assert.ok(prepared.bodyParagraphs[prepared.bodyParagraphs.length - 1].includes("Camille Synth"));

  // Word blocks built from the exact same unified model have 1 top name + 1 signature = 2 total, 0 phones!
  const wordBlocks = buildLetterWordBlocks(letter, profile, {
    includeEmail: true,
    includePhone: false,
    includeLocation: true,
  });
  const serialized = JSON.stringify(wordBlocks);
  assert.equal((serialized.match(/Camille Synth/g) ?? []).length, 2);
  assert.equal((serialized.match(/camille@example\.test/g) ?? []).length, 1);
  assert.equal(serialized.includes("+33 6 12 34 56 78"), false);
  const docx = await makeWordDocument(wordBlocks, "fr");
  assert.ok(docx.size > 0);

  // Distinct filenames for two different offers for the same candidate
  const name1 = buildExportFileBase({
    mode: "both",
    ownerName: "Camille Synth",
    company: "Atelier Nacre",
    locale: "fr",
    date: "2027-01-01",
    forDownload: true,
  });
  const name2 = buildExportFileBase({
    mode: "both",
    ownerName: "Camille Synth",
    company: "Nacre Horizon",
    locale: "fr",
    date: "2027-01-01",
    forDownload: true,
  });
  assert.notEqual(name1, name2);
  assert.match(name1, /Atelier-Nacre.*2027-01-01/);
  assert.match(name2, /Nacre-Horizon.*2027-01-01/);

  // CSS anti-orphan & compact skills print rules present
  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
  assert.match(css, /\.resume-section h2[\s\S]*?break-after:\s*avoid;/);
  assert.match(css, /\.resume-skill-group[\s\S]*?break-inside:\s*avoid;/);
});
