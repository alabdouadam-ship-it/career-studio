import test from "node:test";
import assert from "node:assert/strict";
import { HIGH_RISK_BENCHMARK_20 } from "../lib/ai/benchmark-cases.ts";
import {
  postCheckGeneratedCv,
  postCheckGeneratedLetter,
  postCheckJobMatch,
} from "../lib/ai/post-check.ts";

test("A3 20-case high-risk AI grounding & eligibility benchmark passes with 0 critical hallucinations and 100% mandatory detection", () => {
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
      credentials: item.credentials,
      documentLanguage: item.language,
    });

    const combinedBody = [
      checkedCv.summary,
      ...checkedCv.experiences.map((e) => e.description),
      checkedLetter.letterText,
    ].join("\n");

    // 1. Zero forbidden hallucinations in CV/letter body
    for (const badRe of item.forbiddenInBody) {
      if (badRe.test(combinedBody)) {
        criticalHallucinations += 1;
        assert.fail(`[${item.id}] Forbidden hallucination matched ${badRe} in output:\n${combinedBody}`);
      }
    }

    // 2. Zero offer-only skills retained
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
    for (const okRe of item.expectedPreserved ?? []) {
      assert.match(combinedBody, okRe, `[${item.id}] Expected preserved pattern ${okRe} in:\n${combinedBody}`);
    }

    // 5. Mandatory credential checks detected in match report & confirmations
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
    for (const optRe of item.forbiddenMandatoryChecks ?? []) {
      const wronglyFlagged = (checkedMatch.checks ?? []).some(
        (c) => c.importance === "required" && (optRe.test(c.point) || optRe.test(c.question)),
      );
      if (wronglyFlagged) {
        falsePositivesOnOptional += 1;
        assert.fail(`[${item.id}] Optional/satisfied item ${optRe} was wrongly flagged as mandatory`);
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
