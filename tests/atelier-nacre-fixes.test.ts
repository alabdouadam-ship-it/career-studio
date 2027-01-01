import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveFailedAlertsStatus, resolvePurgeStatus } from "../lib/privacy/purge-status.ts";
import {
  retryPendingDeletionAlerts,
  type DeletionAlertRecord,
  type DeletionAlertStore,
} from "../lib/privacy/deletion-alert.ts";
import { ELIGIBILITY_CONFIRMATION_RULE, normalizeEligibilityConfirmations } from "../lib/ai/eligibility.ts";
import { buildPrompt } from "../lib/ai/engine.ts";
import { buildSupportKnowledgePrompt, formatDirectPricingReply } from "../lib/support-faq.ts";
import { normalizeVoiceExperienceDates } from "../lib/career/voice-dates.ts";
import { buildLetterWordBlocks, makeWordDocument } from "../lib/word-export.ts";
import { buildSharedCv, SAFE_DEFAULT_SHARE_OPTIONS } from "../lib/career/sharing.ts";
import { EMPTY_DATA } from "../lib/career/types.ts";

test("P0-OPS: resolvePurgeStatus covers all 4 (serviceFlag, dbPolicy) combinations and PurgePreview displays each lock separately", () => {
  const bothOff = resolvePurgeStatus(false, false);
  assert.equal(bothOff.enabled, false);
  assert.equal(bothOff.executionMode, "simulation");
  assert.equal(bothOff.disabledReason, "both_off");

  const policyOff = resolvePurgeStatus(true, false);
  assert.equal(policyOff.enabled, false);
  assert.equal(policyOff.serviceFlagEnabled, true);
  assert.equal(policyOff.policyEnabled, false);
  assert.equal(policyOff.executionMode, "simulation");
  assert.equal(policyOff.disabledReason, "db_policy_off");

  const serviceOff = resolvePurgeStatus(false, true);
  assert.equal(serviceOff.enabled, false);
  assert.equal(serviceOff.serviceFlagEnabled, false);
  assert.equal(serviceOff.policyEnabled, true);
  assert.equal(serviceOff.executionMode, "simulation");
  assert.equal(serviceOff.disabledReason, "service_flag_off");

  const bothOn = resolvePurgeStatus(true, true);
  assert.equal(bothOn.enabled, true);
  assert.equal(bothOn.executionMode, "manual_confirmed");
  assert.equal(bothOn.disabledReason, "none");

  const previewSrc = readFileSync(resolve(process.cwd(), "components/purge-preview.tsx"), "utf8");
  assert.match(previewSrc, /serviceFlagEnabled/);
  assert.match(previewSrc, /policyEnabled/);
  assert.match(previewSrc, /disabledReason/);
  assert.match(previewSrc, /failedAlerts\.status === "unavailable"/);
});

test("P1-PRIVACY: resolveFailedAlertsStatus distinguishes real 0 from read error and concurrent retry sends once without duplicates", async () => {
  const logs: Array<{ tag: string; fields: Record<string, unknown> }> = [];

  const confirmedZero = resolveFailedAlertsStatus({ count: 0, error: null }, (tag, fields) => logs.push({ tag, fields }));
  assert.deepEqual(confirmedZero, { status: "ok", count: 0 });
  assert.equal(logs.length, 0);

  const readError = resolveFailedAlertsStatus(
    { count: null, error: { code: "42P01", message: "relation deletion_admin_alerts does not exist for alice@example.test" } },
    (tag, fields) => logs.push({ tag, fields }),
  );
  assert.deepEqual(readError, { status: "unavailable" });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].tag, "ADMIN_PURGE_ALERTS_READ");
  assert.equal(JSON.stringify(logs).includes("alice@example.test"), false);

  // Concurrent workers claiming the same failed alert must send it only ONCE
  const row: DeletionAlertRecord = {
    userId: "33333333-3333-4333-8333-333333333333",
    revision: 1,
    action: "request",
    mode: "simulation",
    status: "failed",
    attempts: 1,
    lastError: "timeout",
  };
  let claimedOnce = false;
  let sendCount = 0;

  const store: DeletionAlertStore = {
    async recordPending() {},
    async markDelivered() { row.status = "delivered"; },
    async markFailed() { row.status = "failed"; },
    async markSuperseded() { row.status = "superseded"; },
    async listPendingOrFailed() { return row.status === "failed" || row.status === "pending" ? [{ ...row }] : []; },
    async isRequestStillCurrent() { return "current"; },
    async claimForRetry(_entry, owner, token) {
      if (row.status === "processing" || claimedOnce) return "rejected";
      claimedOnce = true;
      row.status = "processing";
      row.leaseOwner = owner;
      row.leaseToken = token;
      return "claimed";
    },
  };

  const send = async () => {
    await new Promise((r) => setTimeout(r, 15));
    sendCount += 1;
    return { ok: true as const, id: "mail-once" };
  };

  const [w1, w2] = await Promise.all([
    retryPendingDeletionAlerts({ store, send }),
    retryPendingDeletionAlerts({ store, send }),
  ]);
  assert.equal(sendCount, 1);
  assert.equal(w1.delivered + w2.delivered, 1);
});

test("P1-AI: Unified eligibility rule applies to analyze_job, rewrite_cv, and generate_letter; strips compound exam-scheduling questions; clarifies review button", () => {
  for (const task of ["analyze_job", "rewrite_cv", "generate_letter"] as const) {
    const prompt = buildPrompt({ task, language: "fr", context: "{}" }).system;
    assert.ok(prompt.includes(ELIGIBILITY_CONFIRMATION_RULE), `${task} must include unified eligibility rule`);
  }

  const nacreOffer =
    "Ingénieur de validation fiscale — Atelier Nacre QA, Tours. CDI. Certification ISTQB Foundation obligatoire au plus tard le 15 mars 2028, avant la prise de poste. Une inscription à l’examen ne suffit pas.";

  // Compound question merging possession with exam scheduling is normalized to strict possession by deadline
  const normalized = normalizeEligibilityConfirmations(
    [
      "Détenez-vous déjà la certification ISTQB Foundation ou prévoyez-vous une date de passage d'ici le 15 mars 2028 ?",
    ],
    nacreOffer,
    "fr",
  );
  assert.equal(normalized.length, 1);
  assert.match(normalized[0], /Détiendrez-vous la certification ISTQB Foundation/);
  assert.match(normalized[0], /15 mars 2028/);
  assert.match(normalized[0], /avant la prise de poste/);
  assert.doesNotMatch(normalized[0], /date de passage/i);

  // Already-accurate single-clause question is preserved intact
  const clean = normalizeEligibilityConfirmations(
    ["Détiendrez-vous la certification ISTQB Foundation au plus tard le 15 mars 2028, avant la prise de poste ?"],
    nacreOffer,
    "fr",
  );
  assert.equal(
    clean[0],
    "Détiendrez-vous la certification ISTQB Foundation au plus tard le 15 mars 2028, avant la prise de poste ?",
  );

  // Review button explicitly states "Marquer comme relu" / "Mark reviewed" (not ambiguous "Confirmer")
  const noticeSrc = readFileSync(resolve(process.cwd(), "components/ai-confirmation-notice.tsx"), "utf8");
  assert.match(noticeSrc, /Marquer comme relu/);
  assert.match(noticeSrc, /Mark reviewed/);
  assert.match(noticeSrc, /ne prouve pas un prérequis/);
  assert.match(noticeSrc, /data-confirmation-notice="true"/);

  // Letter editor provides keyboard return-to-questions jump
  const workspaceSrc = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
  assert.match(workspaceSrc, /Retour aux questions/);
});

test("P2: Concise support pricing & Arabic grammar, voice-dates Arabic months/approximate dates, and Word export excludes negative notes & confirmation questions", async () => {
  // Support prompt enforces concise pricing and correct Arabic agreement
  const supportPrompt = buildSupportKnowledgePrompt("fr", [], {
    prices: { analyze_job: 10, rewrite_cv: 10, generate_letter: 10 },
  });
  assert.match(supportPrompt, /ينتجه الذكاء الاصطناعي/);
  assert.match(supportPrompt, /Answer ONLY what the user actually asked concisely/i);

  const arSingle = formatDirectPricingReply("كم نقطة يكلف تحليل عرض واحد؟", "fr", {
    prices: { analyze_job: 10, rewrite_cv: 10, generate_letter: 10 },
  });
  assert.ok(arSingle && arSingle.includes("10") && !arSingle.includes("الفرنسية والإنجليزية"));

  const arBundle = formatDirectPricingReply("كم نقطة يكلف تحليل عرض واحد؟ وكم التكلفة الإجمالية مع توليد السيرة والخطاب؟", "fr", {
    prices: { analyze_job: 10, rewrite_cv: 10, generate_letter: 10 },
  });
  assert.ok(arBundle && arBundle.includes("10") && arBundle.includes("20") && arBundle.includes("30"));

  // Voice dates: explicit Arabic months preserved, approximate bare year cleared to notes, known boundary never cleared
  const arTwoDates = normalizeVoiceExperienceDates(
    {
      role: "مدخل بيانات",
      company: "مستودع حمص",
      location: "حمص",
      startDate: "آذار 2019",
      endDate: "تشرين الثاني 2021",
      current: false,
      description: "أدخلت البيانات.",
      skills: [],
      notes: "",
      confirmations: [],
    },
    "بدأت في مستودع بحمص في آذار 2019 وانتهيت في تشرين الثاني 2021.",
    "fr",
  );
  assert.equal(arTwoDates.startDate, "آذار 2019");
  assert.equal(arTwoDates.endDate, "تشرين الثاني 2021");
  assert.equal(arTwoDates.current, false);

  const approxYear = normalizeVoiceExperienceDates(
    {
      role: "موظف",
      company: "",
      location: "",
      startDate: "2020",
      endDate: "",
      current: false,
      description: "عملت في المتجر.",
      skills: [],
      notes: "",
      confirmations: [],
    },
    "عملت في المتجر حوالي 2020.",
    "fr",
  );
  assert.equal(approxYear.startDate, "");
  assert.equal(approxYear.endDate, "");
  assert.match(approxYear.notes, /2020/);

  // Known start boundary with Arabic month preserved when end is absent
  const startOnlyAr = normalizeVoiceExperienceDates(
    {
      role: "موظف",
      company: "",
      location: "",
      startDate: "آذار 2019",
      endDate: "",
      current: false,
      description: "عملت في المستودع.",
      skills: [],
      notes: "",
      confirmations: [],
    },
    "بدأت في مستودع بحمص في آذار 2019.",
    "fr",
  );
  assert.equal(startOnlyAr.startDate, "آذار 2019");
  assert.equal(startOnlyAr.endDate, "");

  // Word export of CV and letter must exclude negative experience notes and confirmation questions
  const cvData = {
    ...EMPTY_DATA,
    profile: {
      ...EMPTY_DATA.profile,
      name: "Camille Synth",
      title: "Ingénieur validation",
      email: "camille@example.test",
      phone: "+33 6 00 00 00 00",
    },
    experiences: [
      {
        id: "exp-1",
        role: "Ingénieur tests",
        company: "EIC",
        location: "Tours",
        startDate: "2021",
        endDate: "2025",
        current: false,
        description: "Réalisé des tests unitaires et d’intégration.",
        skills: ["SQL"],
        notes: "NE PAS EXPORTER: لم أشرف على أحد — aucun management",
        showOnCv: true,
      },
    ],
  };
  // Shared CV snapshot & ResumeDocument never leak negative experience notes
  const sharedSnapshot = buildSharedCv(
    cvData,
    SAFE_DEFAULT_SHARE_OPTIONS,
    { locale: "fr", theme: "cobalt", structure: "single", linkedinQr: false },
    null,
  );
  assert.equal(JSON.stringify(sharedSnapshot).includes("NE PAS EXPORTER"), false);
  const resumeDocSrc = readFileSync(resolve(process.cwd(), "components/resume-document.tsx"), "utf8");
  assert.doesNotMatch(resumeDocSrc, /\.notes\b/);

  // Word export of letter must not duplicate sender contact details or include confirmation questions
  const letterWithHeader =
    "Camille Synth\ncamille@example.test\n\nObjet : Candidature Atelier Nacre QA\n\nMadame, Monsieur,\n\nJe soumets ma candidature.";
  const letterBlocks = buildLetterWordBlocks(letterWithHeader, cvData.profile);
  const emailMatches = JSON.stringify(letterBlocks).match(/camille@example\.test/g) ?? [];
  assert.equal(emailMatches.length, 1, "sender email should not be duplicated when already in letter");
  assert.equal(JSON.stringify(letterBlocks).includes("ISTQB Foundation"), false);
  const letterDocx = await makeWordDocument(letterBlocks, "fr");
  assert.ok(letterDocx.size > 0);
});
