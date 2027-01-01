import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createSupabaseDeletionAlertStore,
  reconcileDeletionAlertsOnly,
  retryPendingDeletionAlerts,
  type DeletionAlertRecord,
  type DeletionAlertStore,
} from "../lib/privacy/deletion-alert.ts";
import { resolveAlertHealthStatus } from "../lib/privacy/purge-status.ts";
import {
  findUnsupportedCrossProjectClaims,
  findUnsupportedFrequencyClaims,
  polishEnglishWording,
} from "../lib/ai/content-guard.ts";
import {
  postCheckGeneratedCv,
  postCheckGeneratedLetter,
  postCheckJobMatch,
} from "../lib/ai/post-check.ts";
import { formatGenerationFailureNotice } from "../lib/career/generation-feedback.ts";

describe("P1-01 — Transactional outbox, non-silent reconciliation errors, and admin alert UI", () => {
  it("never converts reconcile RPC errors into a silent 0", async () => {
    const fakeDb = {
      from: () => ({}),
      rpc: async () => ({ data: null, error: { message: "connection refused for secret@example.test" } }),
    };
    const store = createSupabaseDeletionAlertStore(fakeDb);
    const logs: Array<{ tag: string; fields: Record<string, unknown> }> = [];

    const onlyRes = await reconcileDeletionAlertsOnly({
      store,
      limit: 25,
      logger: (tag, fields) => logs.push({ tag, fields }),
    });
    assert.equal(onlyRes.ok, false);
    assert.equal(onlyRes.reconciled, 0);
    assert.ok(logs.some((l) => l.tag === "PRIVACY_DELETION_ALERT_RECONCILE_ERROR"));
    assert.equal(JSON.stringify(logs).includes("secret@example.test"), false);

    let sendCalls = 0;
    const retryRes = await retryPendingDeletionAlerts({
      store: {
        ...store,
        async listPendingOrFailed() {
          return [];
        },
      },
      send: async () => {
        sendCalls += 1;
        return { ok: true, id: "x" };
      },
      logger: (tag, fields) => logs.push({ tag, fields }),
    });
    assert.equal(retryRes.reconcileFailed, true);
    assert.equal(retryRes.unavailable, 1);
    assert.equal(sendCalls, 0);
  });

  it("resolveAlertHealthStatus separates pending/failed, expired processing, and missing alerts, and rejects read errors", () => {
    const expiredOnly = resolveAlertHealthStatus({
      data: {
        pending_or_failed: 0,
        expired_processing: 1,
        missing_alerts: 0,
        missing_active: 0,
        missing_cancellations: 0,
      },
      error: null,
    });
    assert.equal(expiredOnly.status, "ok");
    if (expiredOnly.status === "ok") {
      assert.equal(expiredOnly.pendingOrFailed, 0);
      assert.equal(expiredOnly.expiredProcessing, 1);
      assert.equal(expiredOnly.missingAlerts, 0);
      assert.equal(expiredOnly.actionableTotal, 1);
    }

    const err = resolveAlertHealthStatus({ data: null, error: { code: "57P01", message: "db down" } }, () => {});
    assert.deepEqual(err, { status: "unavailable" });
  });

  it("two concurrent workers send once and a repeat run with no work sends nothing", async () => {
    let claimed = false;
    let delivered = false;
    let sendCalls = 0;
    const row: DeletionAlertRecord = {
      userId: "88888888-8888-4888-8888-888888888888",
      revision: 1,
      action: "request",
      mode: "enabled",
      status: "pending",
      attempts: 0,
    };
    const store: DeletionAlertStore = {
      async recordPending() {},
      async markDelivered() {
        delivered = true;
        return true;
      },
      async markFailed() {
        return true;
      },
      async markSuperseded() {
        return true;
      },
      async isRequestStillCurrent() {
        return "current";
      },
      async claimForRetry() {
        if (claimed || delivered) return "rejected";
        claimed = true;
        return "claimed";
      },
      async listPendingOrFailed() {
        return delivered ? [] : [row];
      },
      async reconcileMissingAlerts() {
        return { ok: true, reconciled: 0 };
      },
    };

    const [a, b] = await Promise.all([
      retryPendingDeletionAlerts({
        store,
        send: async () => {
          sendCalls += 1;
          return { ok: true, id: "msg-once" };
        },
      }),
      retryPendingDeletionAlerts({
        store,
        send: async () => {
          sendCalls += 1;
          return { ok: true, id: "msg-dup" };
        },
      }),
    ]);
    assert.equal(sendCalls, 1);
    assert.equal(a.delivered + b.delivered, 1);

    const repeat = await retryPendingDeletionAlerts({
      store,
      send: async () => {
        sendCalls += 1;
        return { ok: true, id: "msg-never" };
      },
    });
    assert.equal(sendCalls, 1);
    assert.equal(repeat.checked, 0);
    assert.equal(repeat.delivered, 0);
  });

  it("PurgePreview always renders read-only audit button even at 0 and separates backfill-without-sending from retry", () => {
    const src = readFileSync(resolve(process.cwd(), "components/purge-preview.tsx"), "utf8");
    assert.ok(src.includes("Audit alert queue (no send)"));
    assert.ok(src.includes("Backfill missing (no send)"));
    assert.ok(src.includes('mode: "reconcile_only"'));
    assert.ok(src.includes("expiredProcessing"));
    assert.ok(src.includes("missingAlerts"));
  });
});

describe("P1-02 — Paragraph-scoped frequency guard across separated sentences and ambiguous sources", () => {
  const experiences = [
    { role: "QA", company: "Alpha", description: "Requêtes SQL mensuelles. Assistance quotidienne." },
    { role: "Analyst", company: "Beta", description: "Daily SQL queries." },
  ];
  const reversedExperiences = [...experiences].reverse();

  it("flags two-sentence attribution 'I worked at Alpha. I used SQL daily.' in both company orders", () => {
    for (const exps of [experiences, reversedExperiences]) {
      const findings = findUnsupportedFrequencyClaims("I worked at Alpha. I used SQL daily.", exps);
      assert.equal(findings.length, 1);
      assert.equal(findings[0].tool.toUpperCase(), "SQL");

      const checked = postCheckGeneratedLetter({
        letterText: "Dear Team,\n\nI worked at Alpha. I used SQL daily.\n\nBest,\nCamille",
        confirmations: [],
        offer: "QA Engineer",
        experiences: exps,
        profileText: "",
        documentLanguage: "en",
      });
      assert.ok(!/\bdaily\b/i.test(checked.letterText), `Expected 'daily' stripped: ${checked.letterText}`);
      assert.ok(checked.confirmations.some((c) => /SQL/i.test(c)));
    }
  });

  it("allows daily SQL when the paragraph switches to Beta", () => {
    const text = "I worked at Alpha on monthly reports.\n\nAt Beta, I managed dashboards. I used SQL daily.";
    const findings = findUnsupportedFrequencyClaims(text, experiences);
    assert.equal(findings.length, 0);
  });

  it("flags completely unattributed ambiguous text when Alpha is monthly and Beta is daily", () => {
    const findings = findUnsupportedFrequencyClaims("I used SQL daily for data verification.", experiences);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].tool.toUpperCase(), "SQL");
  });
});

describe("P2-01 — Localized deadlineIso and merging missing constraints into existing questions", () => {
  const enOffer =
    "ISTQB Foundation certification is required by 15 March 2028. Exam registration alone is not sufficient.";
  const frOffer =
    "La certification ISTQB Foundation est obligatoire au plus tard le 15 mars 2028. Une simple inscription à l’examen ne suffit pas.";

  const exactFr =
    "Détiendrez-vous la certification ISTQB Foundation au plus tard le 15 mars 2028 ? Une simple inscription à l’examen ne suffit pas.";
  const exactEn =
    "Will you hold ISTQB Foundation certification by 15 March 2028? Exam registration alone is insufficient.";

  it("produces exact localized FR and EN questions across both offer languages and upgrades incomplete existing questions", () => {
    // 1. EN offer -> FR analysis (previously mixed "by 15 March 2028" into FR!)
    const matchFr = postCheckJobMatch({
      report: {
        score: 75,
        verdict: "prepare_then_apply",
        summary: "Good fit.",
        strengths: [{ point: "Testing", evidence: "QA" }],
        gaps: [],
        recommendation: "Verify ISTQB.",
        scoreExplanation: "ISTQB missing.",
        checks: [],
      },
      offer: enOffer,
      profileText: "Software engineer in Tours.",
      credentials: [],
      locale: "fr",
    });
    assert.ok(
      matchFr.checks.some((c) => c.question === exactFr),
      `Expected exact FR check question, got: ${JSON.stringify(matchFr.checks)}`,
    );

    // 2. EN offer -> EN letter WITH incomplete model question (missing "Exam registration alone is insufficient.")
    const letterEn = postCheckGeneratedLetter({
      letterText: "Dear Hiring Team,\n\nI am applying for the QA role.",
      confirmations: ["Will you hold the ISTQB Foundation certification by 15 March 2028?"],
      offer: enOffer,
      experiences: [],
      profileText: "Software engineer in Tours.",
      credentials: [],
      documentLanguage: "en",
    });
    assert.deepEqual(letterEn.confirmations, [exactEn]);
    assert.ok(!letterEn.letterText.includes("ISTQB"), "Must never inject confirmation into letterText");

    // 3. FR offer -> EN CV (missing question)
    const cvEn = postCheckGeneratedCv({
      cv: {
        title: "QA Engineer",
        summary: "QA engineer.",
        experiences: [],
        skills: [],
        experienceOrder: "recent",
        confirmations: [],
      },
      offer: frOffer,
      experiences: [],
      profileText: "",
      credentials: [],
      documentLanguage: "en",
    });
    assert.deepEqual(cvEn.confirmations, [exactEn]);

    // 4. FR offer -> FR letter WITH incomplete question
    const letterFr = postCheckGeneratedLetter({
      letterText: "Madame, Monsieur,\n\nJe candidate au poste.",
      confirmations: ["Avez-vous la certification ISTQB Foundation ?"],
      offer: frOffer,
      experiences: [],
      profileText: "",
      documentLanguage: "fr",
    });
    assert.deepEqual(letterFr.confirmations, [exactFr]);
  });
});

describe("P2-02 — Natural English wording polish and single-employer tool generalization guard", () => {
  const multiCompanyExperiences = [
    { role: "Engineer", company: "EIC", description: "Developed tax software used by more than 70,000 people." },
    { role: "Developer", company: "Dentsu", description: "Converted SQL reports into Python scripts." },
    { role: "Support", company: "Soletanche Bachy", description: "Used Git and Jira while investigating customer issues." },
  ];

  it("flags and softens 'Across these projects, I consistently used Git and Jira' when Git/Jira only appear in one role", () => {
    const findings = findUnsupportedCrossProjectClaims(
      "Across these projects, I consistently used Git and Jira to track defects.",
      multiCompanyExperiences,
    );
    assert.equal(findings.length, 1);
    assert.deepEqual(findings[0].tools.sort(), ["Git", "Jira"]);

    const checked = postCheckGeneratedLetter({
      letterText: "Dear Team,\n\nAcross these projects, I consistently used Git and Jira to track defects.\n\nRegards,\nCamille",
      confirmations: [],
      offer: "QA Engineer",
      experiences: multiCompanyExperiences,
      profileText: "",
      documentLanguage: "en",
    });
    assert.ok(!/across these projects/i.test(checked.letterText));
    assert.ok(!/consistently/i.test(checked.letterText));
    assert.ok(checked.confirmations.some((c) => /Git/i.test(c) && /Jira/i.test(c)));
  });

  it("polishes 'confirmed experience', 'a solution utilized by', and 'call detail records collection' in EN outputs", () => {
    const polished = polishEnglishWording(
      "I bring confirmed experience on a solution utilized by 70,000 people and call detail records collection.",
    );
    assert.ok(!/confirmed experience/i.test(polished));
    assert.ok(polished.includes("software used by 70,000 people"));
    assert.ok(polished.includes("the collection of call detail records"));
  });
});

describe("P2-03 — Pricing load gate on paid buttons and partial failure notices", () => {
  it("gates paid AI buttons on useWalletPricingReady and caches wallet in points-wallet.tsx", () => {
    const walletSrc = readFileSync(resolve(process.cwd(), "components/points-wallet.tsx"), "utf8");
    assert.ok(walletSrc.includes("let cachedWallet: Wallet | null = null;"));
    assert.ok(walletSrc.includes("export function useWalletPricingReady()"));

    const workspaceSrc = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
    assert.ok(workspaceSrc.includes("const pricing = useWalletPricingReady();"));
    assert.ok(workspaceSrc.includes("const paidActionBlocked = !pricing.ready;"));
    const emptyLetterIdx = workspaceSrc.indexOf('className="letter-empty"');
    const emptyLetterSnippet = workspaceSrc.slice(emptyLetterIdx, emptyLetterIdx + 950);
    assert.ok(emptyLetterSnippet.includes("paidActionBlocked"));
    assert.ok(emptyLetterSnippet.includes('<PointCost action="generate_letter"'));
  });

  it("handles all 3 partial/update failure notice states accurately", () => {
    const cvOkLetterFail = formatGenerationFailureNotice({
      doc: "letter",
      hadExisting: false,
      otherDocSucceeded: true,
      rawReason: "503",
      locale: "fr",
    });
    assert.equal(cvOkLetterFail.headline, "CV enregistré. Lettre non générée.");
    assert.equal(cvOkLetterFail.retryAction, "generate_letter");

    const letterOkCvFail = formatGenerationFailureNotice({
      doc: "cv",
      hadExisting: false,
      otherDocSucceeded: true,
      rawReason: "503",
      locale: "fr",
    });
    assert.equal(letterOkCvFail.headline, "Lettre enregistrée. CV non généré.");
    assert.equal(letterOkCvFail.retryAction, "rewrite_cv");

    const updateExistingFail = formatGenerationFailureNotice({
      doc: "letter",
      hadExisting: true,
      otherDocSucceeded: false,
      rawReason: "503",
      locale: "fr",
    });
    assert.ok(/version existante est conservée/i.test(updateExistingFail.headline));
  });
});
