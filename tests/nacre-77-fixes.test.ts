import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyEligibilityEvidence,
  extractOfferMandatoryCredentials,
} from "../lib/ai/eligibility.ts";
import {
  postCheckGeneratedCv,
  postCheckGeneratedLetter,
  postCheckJobMatch,
} from "../lib/ai/post-check.ts";
import { findUnsupportedFrequencyClaims } from "../lib/ai/content-guard.ts";
import {
  deliverDeletionAdminAlert,
  retryPendingDeletionAlerts,
  type DeletionAlertStore,
} from "../lib/privacy/deletion-alert.ts";
import { buildExportFileBase } from "../lib/career/export-filename.ts";
import { formatGenerationFailureNotice } from "../lib/career/generation-feedback.ts";
import { normalizeCvDate } from "../lib/career/date-format.ts";
import { translateGeneralSkillLabel } from "../lib/career/skill-labels.ts";
import { buildSharedCv, DEFAULT_SHARE_OPTIONS } from "../lib/career/sharing.ts";
import { makeWordDocument } from "../lib/word-export.ts";
import { prepareLetterForExport } from "../lib/career/letter-header.ts";
import { buildPrompt } from "../lib/ai/engine.ts";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("P1-01 — English credential extraction, 5-state classification, and confirmation preservation", () => {
  const cedarValeOffer =
    "Senior QA Engineer at Cedar Vale QA. ISTQB Foundation certification is required by 15 March 2028. Exam registration alone is not sufficient.";

  it("extracts ISTQB Foundation (not 'is') from English suffix-noun sentence", () => {
    const reqs = extractOfferMandatoryCredentials(cedarValeOffer);
    assert.equal(reqs.length, 1);
    assert.equal(reqs[0].name, "ISTQB Foundation");
    assert.equal(reqs[0].registrationInsufficient, true);
    assert.equal(reqs[0].deadline, "by 15 March 2028");
    assert.equal(reqs[0].deadlineIso, "2028-03-15");
  });

  it("never false-matches 'Paris' or 'Software engineer' as certified and preserves exact English confirmation", () => {
    const profileText = "Software engineer based in Paris, France. Experienced in C++, Python, and SQL.";
    const checked = postCheckGeneratedLetter({
      letterText: "Dear Hiring Team,\n\nI am applying for the Senior QA Engineer role at Cedar Vale QA.",
      confirmations: ["Do you already hold ISTQB Foundation certification before 15 March 2028?"],
      offer: cedarValeOffer,
      experiences: [],
      profileText,
      credentials: [],
      documentLanguage: "en",
    });

    assert.ok(checked.confirmations.length >= 1, "Must keep ISTQB confirmation");
    assert.ok(
      checked.confirmations.some((c) => /ISTQB Foundation/i.test(c) && /15 March 2028/i.test(c)),
      `Expected ISTQB Foundation + 15 March 2028 in confirmations, got: ${JSON.stringify(checked.confirmations)}`,
    );
  });

  it("injects exact English confirmation when model omits it and profile is empty", () => {
    const checked = postCheckGeneratedLetter({
      letterText: "Dear Hiring Team,\n\nI am interested in the QA role.",
      confirmations: [],
      offer: cedarValeOffer,
      experiences: [],
      profileText: "",
      credentials: [],
      documentLanguage: "en",
    });

    assert.ok(
      checked.confirmations.includes(
        "Will you hold ISTQB Foundation certification by 15 March 2028? Exam registration alone is insufficient.",
      ),
      `Unexpected confirmations: ${JSON.stringify(checked.confirmations)}`,
    );
  });

  it("classifies all 5 credential states accurately (undocumented, registration_only, negated, expired, training, valid certified)", () => {
    const req = extractOfferMandatoryCredentials(cedarValeOffer)[0];
    assert.ok(req);

    // 1. Undocumented
    assert.equal(
      classifyEligibilityEvidence({ profileText: "", credentialName: req.name, credentials: [] }),
      "undocumented",
    );

    // 2. Registration only
    assert.equal(
      classifyEligibilityEvidence({
        profileText: "Registered for the exam ISTQB Foundation in June 2027.",
        credentialName: req.name,
        credentials: [],
      }),
      "registration_only",
    );

    // 3. Negated
    assert.equal(
      classifyEligibilityEvidence({
        profileText: "I do not hold ISTQB Foundation yet.",
        credentialName: req.name,
        credentials: [],
      }),
      "negated",
    );

    // 4. Expired structured credential
    assert.equal(
      classifyEligibilityEvidence({
        profileText: "",
        credentialName: req.name,
        referenceDate: "2027-01-01",
        credentials: [
          {
            name: "ISTQB Foundation",
            issuer: "GASQ",
            issueDate: "2020-01-01",
            expiryDate: "2024-12-31",
            notes: "",
          },
        ],
      }),
      "expired",
    );

    // 5. Training/teaching mention does not count as holding certification
    assert.equal(
      classifyEligibilityEvidence({
        profileText: "I train candidates for ISTQB Foundation workshops.",
        credentialName: req.name,
        credentials: [],
      }),
      "undocumented",
    );

    // 6. Valid structured credential -> certified
    assert.equal(
      classifyEligibilityEvidence({
        profileText: "",
        credentialName: req.name,
        referenceDate: "2027-01-01",
        credentials: [
          {
            name: "ISTQB Foundation",
            issuer: "ISTQB",
            issueDate: "2025-05-01",
            expiryDate: "2030-05-01",
            notes: "Obtained",
          },
        ],
      }),
      "certified",
    );
  });

  it("scopes registrationInsufficient locally when two certifications appear in reversed order", () => {
    const offer =
      "AWS Solutions Architect certification is required. ISTQB Foundation certification is required by 15 March 2028. Exam registration alone is not sufficient.";
    const reqs = extractOfferMandatoryCredentials(offer);
    const aws = reqs.find((r) => /AWS Solutions Architect/i.test(r.name));
    const istqb = reqs.find((r) => /ISTQB Foundation/i.test(r.name));
    assert.ok(aws, "Should extract AWS Solutions Architect");
    assert.ok(istqb, "Should extract ISTQB Foundation");
    assert.equal(aws.registrationInsufficient, false, "AWS must NOT inherit ISTQB's registrationInsufficient flag");
    assert.equal(istqb.registrationInsufficient, true, "ISTQB must carry registrationInsufficient");
  });

  it("keeps jobMatch required check/gap and CV confirmation when ISTQB is missing", () => {
    const match = postCheckJobMatch({
      report: {
        score: 72,
        verdict: "prepare_then_apply",
        summary: "Good fit.",
        strengths: [{ point: "Testing", evidence: "QA experience" }],
        gaps: [],
        recommendation: "Apply.",
        scoreExplanation: "Matches most requirements.",
        checks: [],
      },
      offer: cedarValeOffer,
      profileText: "Software engineer in Paris.",
      credentials: [],
      locale: "en",
    });
    assert.ok(
      match.checks.some((c) => /ISTQB Foundation/i.test(c.point) && c.importance === "required") ||
        match.gaps.some((g) => /ISTQB Foundation/i.test(g.point)),
      `Expected ISTQB Foundation in checks or gaps, got: ${JSON.stringify({ checks: match.checks, gaps: match.gaps })}`,
    );

    const cv = postCheckGeneratedCv({
      cv: {
        title: "Senior QA Engineer",
        summary: "QA engineer in Paris.",
        experiences: [],
        skills: [],
        experienceOrder: "recent",
        confirmations: [],
      },
      offer: cedarValeOffer,
      experiences: [],
      profileText: "Software engineer in Paris.",
      credentials: [],
      documentLanguage: "en",
    });
    assert.ok(
      (cv.confirmations ?? []).some((w) => /ISTQB Foundation/i.test(w)),
      `Expected ISTQB Foundation in CV confirmations, got: ${JSON.stringify(cv.confirmations)}`,
    );
  });
});

describe("P1-02 — Clause-level and company-aware frequency guard", () => {
  it("flags 'Chez Alpha, je travaille quotidiennement avec SQL' when Alpha has monthly SQL and daily support", () => {
    const findings = findUnsupportedFrequencyClaims(
      "Chez Alpha, je travaille quotidiennement avec SQL.",
      [
        {
          role: "Développeur",
          company: "Alpha",
          description: "Requêtes SQL mensuelles. Assistance quotidienne.",
        },
      ],
    );
    assert.equal(findings.length, 1);
    assert.equal(findings[0].tool.toUpperCase(), "SQL");
  });

  it("flags cross-company daily SQL when Alpha has monthly SQL and Beta has daily SQL", () => {
    const findings = findUnsupportedFrequencyClaims(
      "Chez Alpha, j'utilisais SQL quotidiennement pour l'audit.",
      [
        { role: "Analyste", company: "Alpha", description: "Requêtes SQL mensuelles." },
        { role: "DBA", company: "Beta", description: "Administration SQL quotidienne." },
      ],
    );
    assert.equal(findings.length, 1);
    assert.equal(findings[0].tool.toUpperCase(), "SQL");
  });

  it("allows 'Chez Beta, j'utilisais SQL quotidiennement' when Beta actually has daily SQL", () => {
    const findings = findUnsupportedFrequencyClaims(
      "Chez Beta, j'utilisais SQL quotidiennement pour la production.",
      [
        { role: "Analyste", company: "Alpha", description: "Requêtes SQL mensuelles." },
        { role: "DBA", company: "Beta", description: "Administration SQL quotidienne." },
      ],
    );
    assert.equal(findings.length, 0);
  });

  it("softens unsupported frequency in letter AND keeps Word export cleanly formatted", async () => {
    const checked = postCheckGeneratedLetter({
      letterText: "Madame, Monsieur,\n\nChez Alpha, je travaille quotidiennement avec SQL.\n\nCordialement,\nCamille Synth",
      confirmations: [],
      offer: "Poste QA SQL.",
      experiences: [
        { role: "Ingénieur", company: "Alpha", description: "Requêtes SQL mensuelles. Assistance quotidienne." },
      ],
      profileText: "",
      documentLanguage: "fr",
    });
    assert.ok(!/quotidiennement/i.test(checked.letterText), `Expected daily claim softened: ${checked.letterText}`);

    const prepared = prepareLetterForExport(
      checked.letterText,
      { name: "Camille Synth", email: "camille@example.test", phone: "+33 6 00 00 00 00", location: "Tours" },
      { includeEmail: true, includePhone: false, includeLocation: true },
    );
    const blocks = [
      ...(prepared.senderName ? [{ kind: "title" as const, text: prepared.senderName }] : []),
      ...(prepared.contactParts.length ? [{ kind: "subtitle" as const, text: prepared.contactParts.join(" · ") }] : []),
      ...prepared.bodyParagraphs.map((text) => ({ text })),
    ];
    const blob = await makeWordDocument(blocks, "fr");
    assert.ok(blob.size > 1000, "Word export blob should be non-empty");
  });
});

describe("P1-03 — Durable outbox requirement, stateless finishRecorded, and reconciliation", () => {
  it("refuses to send and logs structured error when requireStore=true and store is unavailable", async () => {
    let sendCalls = 0;
    const loggedTags: string[] = [];
    const res = await deliverDeletionAdminAlert({
      action: "request",
      userId: "user-missing-store-1234",
      revision: 1,
      mode: "manual_only",
      scheduledFor: "2027-01-31T10:00:00Z",
      requireStore: true,
      store: undefined,
      logger: (tag) => {
        loggedTags.push(tag);
      },
      send: async () => {
        sendCalls += 1;
        return { ok: true, id: "msg-should-not-send" };
      },
    });
    assert.equal(sendCalls, 0);
    assert.equal(res.delivered, false);
    assert.equal(res.finishRecorded, false);
    assert.equal(res.skipped, "lease_unavailable");
    assert.ok(loggedTags.includes("PRIVACY_DELETION_ALERT_STORE_UNAVAILABLE"));
  });

  it("reports finishRecorded: false in stateless mode (when store is omitted and not required)", async () => {
    const res = await deliverDeletionAdminAlert({
      action: "request",
      userId: "user-stateless-1234",
      revision: 1,
      mode: "manual_only",
      scheduledFor: "2027-01-31T10:00:00Z",
      store: undefined,
      send: async () => ({ ok: true, id: "msg-1" }),
    });
    assert.equal(res.delivered, true);
    assert.equal(res.providerAccepted, true);
    assert.equal(res.finishRecorded, false);
  });

  it("reconciles missing outbox alerts during retryPendingDeletionAlerts", async () => {
    let reconciled = 0;
    const sentSubjects: string[] = [];
    const mockStore: DeletionAlertStore = {
      async recordPending() {},
      async markDelivered() {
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
        return "claimed";
      },
      async listPendingOrFailed() {
        return [
          {
            userId: "user-reconciled-1",
            revision: 2,
            action: "request",
            mode: "manual_only",
            scheduledFor: "2027-01-31T09:00:00Z",
            status: "pending",
            attempts: 0,
          },
        ];
      },
      async reconcileMissingAlerts() {
        reconciled += 1;
        return 1;
      },
    };

    const result = await retryPendingDeletionAlerts({
      store: mockStore,
      send: async (msg) => {
        sentSubjects.push(msg.subject);
        return { ok: true, id: "msg-reconciled" };
      },
    });
    assert.equal(reconciled, 1);
    assert.equal(result.checked, 1);
    assert.equal(result.delivered, 1);
    assert.equal(sentSubjects.length, 1);
  });
});

describe("P2-01 — Offer-scoped collision-resistant filenames for PDF and Word", () => {
  const fixedDate = "2027-01-01";

  it("falls back cleanly when company is empty and still scopes by applicationId", () => {
    const a = buildExportFileBase({
      mode: "cv",
      ownerName: "Camille Synth",
      company: "",
      applicationName: "QA Engineer",
      applicationId: "app-1111",
      role: "QA Engineer",
      locale: "en",
      date: fixedDate,
    });
    const b = buildExportFileBase({
      mode: "cv",
      ownerName: "Camille Synth",
      company: "",
      applicationName: "QA Engineer",
      applicationId: "app-2222",
      role: "QA Engineer",
      locale: "en",
      date: fixedDate,
    });
    assert.notEqual(a, b, "Different applications must not collide even with empty company");
    assert.ok(a.includes("2027-01-01"));
    assert.ok(b.includes("2027-01-01"));
  });

  it("distinguishes two roles at the same company and identical 36-char long prefixes", () => {
    const sameCompanyA = buildExportFileBase({
      mode: "letter",
      ownerName: "Camille Synth",
      company: "Cedar Vale",
      role: "QA Engineer",
      applicationId: "app-a",
      locale: "en",
      date: fixedDate,
      forDownload: true,
    });
    const sameCompanyB = buildExportFileBase({
      mode: "letter",
      ownerName: "Camille Synth",
      company: "Cedar Vale",
      role: "Release Manager",
      applicationId: "app-b",
      locale: "en",
      date: fixedDate,
      forDownload: true,
    });
    assert.notEqual(sameCompanyA, sameCompanyB);

    const prefix = "VeryLongEnterpriseCorporationGroupNameWith36PlusChars";
    const longA = buildExportFileBase({
      mode: "cv",
      ownerName: "Camille Synth",
      company: prefix + " Division Alpha",
      role: "Senior Quality Engineer",
      applicationId: "app-long-1",
      locale: "en",
      date: fixedDate,
      forDownload: true,
    });
    const longB = buildExportFileBase({
      mode: "cv",
      ownerName: "Camille Synth",
      company: prefix + " Division Beta",
      role: "Senior Quality Engineer",
      applicationId: "app-long-2",
      locale: "en",
      date: fixedDate,
      forDownload: true,
    });
    assert.notEqual(longA, longB, "Truncated long prefixes must keep distinct date + tag suffix");
    assert.ok(longA.includes("2027-01-01"));
    assert.ok(longB.includes("2027-01-01"));
  });
});

describe("P2-02 — State-aware generation failure notices and PointCost on empty letter tab", () => {
  it("never claims existing document is kept on brand-new partial generation failure", () => {
    const frNotice = formatGenerationFailureNotice({
      doc: "letter",
      hadExisting: false,
      otherDocSucceeded: true,
      rawReason: "Erreur réseau temporaire.",
      locale: "fr",
    });
    assert.equal(frNotice.headline, "CV enregistré. Lettre non générée.");
    assert.ok(!/existante|conservée/i.test(frNotice.headline));
    assert.equal(frNotice.retryAction, "generate_letter");
    assert.equal(frNotice.partial, true);

    const enNotice = formatGenerationFailureNotice({
      doc: "letter",
      hadExisting: false,
      otherDocSucceeded: true,
      rawReason: "Temporary timeout.",
      locale: "en",
    });
    assert.equal(enNotice.headline, "CV saved. Cover letter not generated.");
    assert.ok(!/existing|kept/i.test(enNotice.headline));
  });

  it("explains that existing version was kept only when hadExisting=true", () => {
    const notice = formatGenerationFailureNotice({
      doc: "cv",
      hadExisting: true,
      otherDocSucceeded: false,
      rawReason: "Timeout",
      locale: "en",
    });
    assert.ok(/existing version was kept/i.test(notice.headline));
    assert.equal(notice.retryAction, "rewrite_cv");
  });

  it("renders PointCost on the empty Letter tab 'Write with AI' button in career-workspace.tsx", () => {
    const src = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
    const emptyLetterIdx = src.indexOf('className="letter-empty"');
    assert.ok(emptyLetterIdx > 0);
    const snippet = src.slice(emptyLetterIdx, emptyLetterIdx + 900);
    assert.ok(
      snippet.includes('<PointCost action="generate_letter"'),
      "Empty letter tab CTA must display PointCost for generate_letter",
    );
  });
});

describe("P2-03 — English output quality: skill labels, date spacing, and prompt rules", () => {
  it("normalizes compact MonthYear dates (Jan2019 -> Jan 2019, May2016 -> May 2016)", () => {
    assert.equal(normalizeCvDate("Jan2019", "en"), "Jan 2019");
    assert.equal(normalizeCvDate("May2016", "en"), "May 2016");
    assert.equal(normalizeCvDate("Jan.2019", "en"), "Jan 2019");
    assert.equal(normalizeCvDate("Jan 2019", "en"), "Jan 2019");
  });

  it("translates generic French competency labels to English while preserving proper nouns/tech", () => {
    assert.equal(translateGeneralSkillLabel("Comptabilité", "en"), "Accounting");
    assert.equal(translateGeneralSkillLabel("Conduite de projet", "en"), "Project Management");
    assert.equal(translateGeneralSkillLabel("Estimation des charges", "en"), "Effort Estimation");
    assert.equal(translateGeneralSkillLabel("TypeScript", "en"), "TypeScript");
    assert.equal(translateGeneralSkillLabel("ISTQB Foundation", "en"), "ISTQB Foundation");
    assert.equal(translateGeneralSkillLabel("PostgreSQL", "en"), "PostgreSQL");
  });

  it("applies translated skill labels in buildSharedCv for English locale", () => {
    const shared = buildSharedCv(
      {
        profile: {
          name: "Camille Synth",
          title: "QA Engineer",
          summary: "QA",
          email: "camille@example.test",
          phone: "",
          location: "Tours",
          website: "",
          linkedin: "",
          drivingLicense: "",
        },
        experiences: [],
        education: [],
        skills: [
          { id: "1", name: "Comptabilité", category: "Compétences fonctionnelles" },
          { id: "2", name: "PostgreSQL", category: "Base de données" },
        ],
        credentials: [],
        hobbies: [],
        importedText: "",
        importedFileName: "",
        unassignedText: "",
      },
      DEFAULT_SHARE_OPTIONS,
      { locale: "en", theme: "cobalt", structure: "single", linkedinQr: false },
      null,
      "cv",
    );
    assert.deepEqual(
      shared.skills.map((s) => s.name),
      ["Accounting", "PostgreSQL"],
    );
  });

  it("bans Franglais 'evolutive maintenance', 'verified expertise', and ungrounded 'Technical Lead' in AI prompt", () => {
    const letterPrompt = buildPrompt({ task: "generate_letter", context: "{}", language: "en" });
    const cvPrompt = buildPrompt({ task: "rewrite_cv", context: "{}", language: "en" });
    assert.ok(letterPrompt.system.includes("evolutive maintenance"));
    assert.ok(letterPrompt.system.includes("verified expertise"));
    assert.ok(letterPrompt.system.includes("Technical Lead"));
    assert.ok(cvPrompt.system.includes("evolutive maintenance"));
  });
});
