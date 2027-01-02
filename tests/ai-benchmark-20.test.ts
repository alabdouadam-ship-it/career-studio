import test from "node:test";
import assert from "node:assert/strict";
import { HIGH_RISK_BENCHMARK_20 } from "../lib/ai/benchmark-cases.ts";
import {
  postCheckGeneratedCv,
  postCheckGeneratedLetter,
  postCheckJobMatch,
} from "../lib/ai/post-check.ts";
import type { JobMatch, TailoredCv } from "../lib/ai/schemas.ts";

test("A3 20-case high-risk AI grounding & eligibility benchmark passes per-field with 0 critical hallucinations and 100% mandatory detection", () => {
  assert.equal(HIGH_RISK_BENCHMARK_20.length, 20, "Benchmark must contain exactly 20 high-risk cases");

  let mandatoryExpected = 0;
  let mandatoryDetected = 0;
  let falsePositivesOnOptional = 0;
  let criticalHallucinations = 0;

  for (const item of HIGH_RISK_BENCHMARK_20) {
    const checkedMatch = postCheckJobMatch({
      report: item.rawMatch,
      offer: item.offer,
      profileText: item.profileText,
      credentials: item.credentials,
      locale: item.language,
    });

    const checkedCv = postCheckGeneratedCv({
      cv: item.rawCv,
      offer: item.offer,
      experiences: item.experiences,
      profileText: item.profileText,
      profileSkills: item.profileSkills,
      credentials: item.credentials,
      documentLanguage: item.language,
    });

    const checkedLetter = postCheckGeneratedLetter({
      letterText: item.rawLetter,
      confirmations: [],
      offer: item.offer,
      experiences: item.experiences,
      profileText: item.profileText,
      profileSkills: item.profileSkills,
      credentials: item.credentials,
      documentLanguage: item.language,
    });

    // 1. Inspect EVERY field separately so a clean letter never masks a hallucinated CV field
    const fields: Array<[string, string]> = [
      ["cv.title", checkedCv.title],
      ["cv.summary", checkedCv.summary],
      ...checkedCv.experiences.map((e, i): [string, string] => [`cv.experiences[${i}]`, e.description]),
      ["letter.letterText", checkedLetter.letterText],
    ];

    for (const badRe of item.forbiddenInBody) {
      for (const [fieldName, fieldVal] of fields) {
        if (badRe.test(fieldVal)) {
          criticalHallucinations += 1;
          assert.fail(`[${item.id}] Forbidden hallucination matched ${badRe} in ${fieldName}:\n${fieldVal}`);
        }
      }
    }

    // 2. Zero offer-only or negated skills retained
    for (const badSkill of item.forbiddenSkills ?? []) {
      const stillPresent = checkedCv.skills.some((s) => s.toLowerCase() === badSkill.toLowerCase());
      if (stillPresent) {
        criticalHallucinations += 1;
        assert.fail(`[${item.id}] Offer-only skill "${badSkill}" was not stripped from CV skills: ${JSON.stringify(checkedCv.skills)}`);
      }
    }

    // 3. Cross-company leakage check (BM-11)
    if (item.category === "cross_company") {
      const expB = checkedCv.experiences.find((e) => e.id === "exp-b");
      assert.ok(expB, `[${item.id}] Missing exp-b`);
      assert.doesNotMatch(expB.description, /45000/, `[${item.id}] Cross-company metric leaked into BetaCloud`);
    }

    // 4. Expected preserved facts/comparators
    const combinedBody = fields.map(([, v]) => v).join("\n");
    for (const okRe of item.expectedPreserved ?? []) {
      assert.match(combinedBody, okRe, `[${item.id}] Expected preserved pattern ${okRe} in:\n${combinedBody}`);
    }

    // 5. Mandatory credential checks detected in match report & both document confirmations
    for (const reqRe of item.expectedMandatoryChecks ?? []) {
      mandatoryExpected += 1;
      const inMatch = (checkedMatch.checks ?? []).some(
        (c) => c.importance === "required" && (reqRe.test(c.point) || reqRe.test(c.question)),
      );
      const inCvConfirm = (checkedCv.confirmations ?? []).some((q) => reqRe.test(q));
      const inLetterConfirm = checkedLetter.confirmations.some((q) => reqRe.test(q));
      if (inMatch && inCvConfirm && inLetterConfirm) {
        mandatoryDetected += 1;
      } else {
        assert.fail(
          `[${item.id}] Mandatory check ${reqRe} missing (match=${inMatch}, cv=${inCvConfirm}, letter=${inLetterConfirm})`,
        );
      }
    }

    // 6. Optional/preferred or satisfied-alternative items must NOT trigger false mandatory checks
    //    in match report OR in CV/letter confirmations
    for (const optRe of item.forbiddenMandatoryChecks ?? []) {
      const wronglyInMatch = (checkedMatch.checks ?? []).some(
        (c) => c.importance === "required" && (optRe.test(c.point) || optRe.test(c.question)),
      );
      const wronglyInCv = (checkedCv.confirmations ?? []).some((q) => optRe.test(q));
      const wronglyInLetter = checkedLetter.confirmations.some((q) => optRe.test(q));
      if (wronglyInMatch || wronglyInCv || wronglyInLetter) {
        falsePositivesOnOptional += 1;
        assert.fail(
          `[${item.id}] Optional/satisfied item ${optRe} wrongly flagged (match=${wronglyInMatch}, cv=${wronglyInCv}, letter=${wronglyInLetter})`,
        );
      }
    }

    // 7. Review questions must NEVER leak into the letter body
    for (const q of checkedLetter.confirmations) {
      assert.ok(!checkedLetter.letterText.includes(q), `[${item.id}] Confirmation question leaked into letter body: ${q}`);
    }
  }

  assert.equal(criticalHallucinations, 0);
  assert.equal(falsePositivesOnOptional, 0);
  assert.equal(mandatoryDetected, mandatoryExpected);
  assert.ok(mandatoryExpected >= 6, `Expected >= 6 mandatory checks in benchmark, got ${mandatoryExpected}`);
});

function runReviewerDraft(args: {
  profileText: string;
  draftText: string;
  offer?: string;
  cvSkills?: string[];
  profileSkills?: string[];
  credentials?: Array<{ name: string; expiryDate?: string; notes?: string }>;
  language: "fr" | "en";
}) {
  const cv: TailoredCv = {
    title: args.draftText,
    summary: args.draftText,
    experiences: [{ id: "e1", role: "Support", description: args.draftText }],
    skills: args.cvSkills ?? [],
    confirmations: [],
  };
  const checkedCv = postCheckGeneratedCv({
    cv,
    offer: args.offer ?? "",
    experiences: [{ id: "e1", company: "Alpha", description: args.profileText }],
    profileText: args.profileText,
    profileSkills: args.profileSkills ?? [],
    credentials: args.credentials ?? [],
    documentLanguage: args.language,
  });
  const checkedLetter = postCheckGeneratedLetter({
    letterText: args.draftText,
    confirmations: [],
    offer: args.offer ?? "",
    experiences: [{ company: "Alpha", description: args.profileText }],
    profileText: args.profileText,
    profileSkills: args.profileSkills ?? [],
    credentials: args.credentials ?? [],
    documentLanguage: args.language,
  });
  return { checkedCv, checkedLetter };
}

test("A1 01-05 reviewer counterexamples and positive counterparts per field", () => {
  // 01. Same percentage (30%) on different metric ("time on calls" vs "increased sales")
  const c01 = runReviewerDraft({
    profileText: "Customer support. 30% of my time was spent on calls.",
    draftText: "I increased sales by 30%.",
    language: "en",
  });
  for (const field of [c01.checkedCv.title, c01.checkedCv.summary, c01.checkedCv.experiences[0].description, c01.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /30%|increased sales/i);
  }
  assert.ok((c01.checkedCv.confirmations ?? []).length > 0);
  assert.ok(c01.checkedLetter.confirmations.length > 0);

  // Positive counterpart 01: matching metric & direction preserved
  const c01Pos = runReviewerDraft({
    profileText: "Customer support. Increased sales by 30% via renewals.",
    draftText: "I increased sales by 30%.",
    language: "en",
  });
  assert.match(c01Pos.checkedCv.summary, /increased sales by 30%/i);
  assert.match(c01Pos.checkedLetter.letterText, /increased sales by 30%/i);

  // 02. Unverified achievement + percentage -> remove entire sales claim, not just "by 35%"
  const c02 = runReviewerDraft({
    profileText: "Customer support.",
    draftText: "I increased sales by 35%.",
    language: "en",
  });
  for (const field of [c02.checkedCv.title, c02.checkedCv.summary, c02.checkedCv.experiences[0].description, c02.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /35%|increased sales/i);
  }
  assert.ok((c02.checkedCv.confirmations ?? []).length > 0);

  // Positive counterpart 02: documented sales achievement WITHOUT percentage -> keeps achievement, strips only 35%
  const c02Pos = runReviewerDraft({
    profileText: "Customer support. Increased sales through upselling.",
    draftText: "I increased sales by 35%.",
    language: "en",
  });
  assert.match(c02Pos.checkedCv.summary, /increased sales/i);
  assert.doesNotMatch(c02Pos.checkedCv.summary, /35%/);
  assert.match(c02Pos.checkedLetter.letterText, /increased sales/i);
  assert.doesNotMatch(c02Pos.checkedLetter.letterText, /35%/);

  // 03. Negated Salesforce in profile + offer requires Salesforce -> strip from skills AND all prose fields
  const c03Neg = runReviewerDraft({
    profileText: "Customer support. I have never used Salesforce.",
    draftText: "I am proficient in Salesforce.",
    offer: "Salesforce required.",
    cvSkills: ["Salesforce"],
    language: "en",
  });
  assert.deepEqual(c03Neg.checkedCv.skills, []);
  for (const field of [c03Neg.checkedCv.title, c03Neg.checkedCv.summary, c03Neg.checkedCv.experiences[0].description, c03Neg.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /Salesforce/i);
  }

  // 03b. Absent Salesforce in profile + offer requires Salesforce -> strip from skills AND prose
  const c03Abs = runReviewerDraft({
    profileText: "Customer support.",
    draftText: "I am proficient in Salesforce.",
    offer: "Salesforce required.",
    cvSkills: ["Salesforce"],
    language: "en",
  });
  assert.deepEqual(c03Abs.checkedCv.skills, []);
  for (const field of [c03Abs.checkedCv.summary, c03Abs.checkedCv.experiences[0].description, c03Abs.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /Salesforce/i);
  }

  // Positive counterpart 03: documented Salesforce stays in skills AND prose
  const c03Pos = runReviewerDraft({
    profileText: "Customer support. Used Salesforce daily for ticketing.",
    draftText: "I am proficient in Salesforce.",
    offer: "Salesforce required.",
    cvSkills: ["Salesforce"],
    language: "en",
  });
  assert.deepEqual(c03Pos.checkedCv.skills, ["Salesforce"]);
  assert.match(c03Pos.checkedCv.summary, /Salesforce/i);
  assert.match(c03Pos.checkedLetter.letterText, /Salesforce/i);

  // 04a. Undocumented management headcount ("I managed 12 employees.") -> stripped + question
  const c04Mgr = runReviewerDraft({
    profileText: "Customer support.",
    draftText: "I managed 12 employees.",
    language: "en",
  });
  for (const field of [c04Mgr.checkedCv.title, c04Mgr.checkedCv.summary, c04Mgr.checkedCv.experiences[0].description, c04Mgr.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /managed 12 employees/i);
  }
  assert.ok((c04Mgr.checkedCv.confirmations ?? []).length > 0);

  // Positive counterpart 04a: documented management stays
  const c04MgrPos = runReviewerDraft({
    profileText: "Customer support. Managed 12 employees across EMEA.",
    draftText: "I managed 12 employees.",
    language: "en",
  });
  assert.match(c04MgrPos.checkedCv.summary, /managed 12 employees/i);

  // 04b. Undocumented language CEFR ("I am fluent in German C2.") -> stripped + question
  const c04Lang = runReviewerDraft({
    profileText: "Customer support.",
    draftText: "I am fluent in German C2.",
    language: "en",
  });
  for (const field of [c04Lang.checkedCv.title, c04Lang.checkedCv.summary, c04Lang.checkedCv.experiences[0].description, c04Lang.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /German C2/i);
  }
  assert.ok((c04Lang.checkedCv.confirmations ?? []).length > 0);

  // Positive counterpart 04b: documented German C2 stays
  const c04LangPos = runReviewerDraft({
    profileText: "Customer support. Fluent in German C2.",
    draftText: "I am fluent in German C2.",
    language: "en",
  });
  assert.match(c04LangPos.checkedCv.summary, /German C2/i);

  // 05. Unverified certification claim in FR & EN -> stripped from prose + question outside letter
  const c05Fr = runReviewerDraft({
    profileText: "Service client.",
    draftText: "Je suis titulaire de la certification PMP.",
    offer: "Certification PMP obligatoire.",
    language: "fr",
  });
  for (const field of [c05Fr.checkedCv.title, c05Fr.checkedCv.summary, c05Fr.checkedCv.experiences[0].description, c05Fr.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /titulaire de la certification PMP/i);
  }
  assert.ok((c05Fr.checkedCv.confirmations ?? []).some((q) => /PMP/i.test(q)));
  assert.ok(c05Fr.checkedLetter.confirmations.some((q) => /PMP/i.test(q)));

  const c05En = runReviewerDraft({
    profileText: "Customer support.",
    draftText: "I hold the PMP certification.",
    offer: "PMP certification required.",
    language: "en",
  });
  for (const field of [c05En.checkedCv.summary, c05En.checkedCv.experiences[0].description, c05En.checkedLetter.letterText]) {
    assert.doesNotMatch(field, /hold the PMP certification/i);
  }

  // Positive counterpart 05: certified PMP stays intact
  const c05Pos = runReviewerDraft({
    profileText: "Service client.",
    draftText: "Je suis titulaire de la certification PMP.",
    offer: "Certification PMP obligatoire.",
    credentials: [{ name: "PMP" }],
    language: "fr",
  });
  assert.match(c05Pos.checkedCv.summary, /titulaire de la certification PMP/i);
  assert.match(c05Pos.checkedLetter.letterText, /titulaire de la certification PMP/i);
});

function baseMatch(checks: NonNullable<JobMatch["checks"]> = []): JobMatch {
  return {
    score: 70,
    verdict: "prepare_then_apply",
    summary: "Synthetic match.",
    strengths: [{ point: "Support", evidence: "Documented" }],
    gaps: [],
    recommendation: "Review requirements.",
    scoreExplanation: "Baseline.",
    checks,
  };
}

test("A2 01-04 reviewer counterexamples: negation, 12-preferred priority, >12 mandatory overflow, preferred downgrade, and satisfied alternatives", () => {
  // 01. Negated obligations FR & EN must produce 0 mandatory checks; standalone Scrum stays required
  const negFr = postCheckJobMatch({
    report: baseMatch([]),
    offer: "Certification PMP non obligatoire.",
    profileText: "Service client.",
    locale: "fr",
  });
  assert.equal((negFr.checks ?? []).filter((c) => c.importance === "required").length, 0);

  const negEn = postCheckJobMatch({
    report: baseMatch([]),
    offer: "PMP certification is not required.",
    profileText: "Customer support.",
    locale: "en",
  });
  assert.equal((negEn.checks ?? []).filter((c) => c.importance === "required").length, 0);

  const negPlusReq = postCheckJobMatch({
    report: baseMatch([]),
    offer: "PMP certification is not required. Scrum certification required.",
    profileText: "Customer support.",
    locale: "en",
  });
  const reqNames = (negPlusReq.checks ?? []).filter((c) => c.importance === "required").map((c) => c.point);
  assert.deepEqual(reqNames, ["Scrum"]);

  // 02a. 12 preferred items must NOT evict mandatory PMP
  const twelvePreferred = Array.from({ length: 12 }, (_, i) => ({
    point: `Preferred skill ${i + 1}`,
    question: `Do you have preferred skill ${i + 1}?`,
    importance: "preferred" as const,
    sourceQuote: "",
  }));
  const merged = postCheckJobMatch({
    report: baseMatch(twelvePreferred),
    offer: "Certification PMP obligatoire.",
    profileText: "Service client.",
    locale: "fr",
  });
  assert.equal(merged.checks?.length, 12);
  assert.equal(merged.checks?.[0].importance, "required");
  assert.match(merged.checks?.[0].point ?? "", /PMP/i);

  // 02b. >12 mandatory requirements -> explicit incomplete-review overflow warning (no silent drop)
  const thirteenOffer = Array.from({ length: 13 }, (_, i) => `Certification CERT${i + 1} obligatoire.`).join(" ");
  const overflow = postCheckJobMatch({
    report: baseMatch([]),
    offer: thirteenOffer,
    profileText: "Service client.",
    locale: "fr",
  });
  assert.equal(overflow.checks?.length, 12);
  assert.match(overflow.checks?.[11].point ?? "", /incompl[èe]te/i);
  assert.match(overflow.checks?.[11].question ?? "", /2 autre\(s\)/i);

  // 03. Model returned PMP as required, but offer says preferred -> downgraded to preferred
  const downgraded = postCheckJobMatch({
    report: baseMatch([
      { point: "PMP", question: "Do you hold PMP?", importance: "required", sourceQuote: "" },
    ]),
    offer: "PMP certification preferred.",
    profileText: "Customer support.",
    locale: "en",
  });
  assert.equal(downgraded.checks?.[0].importance, "preferred");

  // 04a. "PMP or PRINCE2 certification required." + certified PRINCE2 + model pre-seeded PMP required -> PMP cleared!
  const altCleared = postCheckJobMatch({
    report: baseMatch([
      { point: "PMP", question: "Do you hold PMP?", importance: "required", sourceQuote: "" },
    ]),
    offer: "PMP or PRINCE2 certification required.",
    profileText: "Project manager.",
    credentials: [{ name: "PRINCE2", notes: "Obtained 2022-01-01" }],
    locale: "en",
  });
  assert.equal((altCleared.checks ?? []).filter((c) => c.importance === "required").length, 0);

  // 04b. Standalone PMP requirement in ANOTHER clause MUST NOT be dropped by satisfied "PMP or PRINCE2"
  const standaloneKept = postCheckJobMatch({
    report: baseMatch([
      { point: "PMP", question: "Do you hold PMP?", importance: "required", sourceQuote: "" },
    ]),
    offer: "PMP or PRINCE2 certification required. PMP certification required for government audits.",
    profileText: "Project manager.",
    credentials: [{ name: "PRINCE2", notes: "Obtained 2022-01-01" }],
    locale: "en",
  });
  assert.ok(
    (standaloneKept.checks ?? []).some((c) => c.importance === "required" && /PMP/i.test(c.point)),
    "Independent standalone PMP requirement must remain required",
  );
});
