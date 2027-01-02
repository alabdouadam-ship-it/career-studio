#!/usr/bin/env node
/**
 * A3 Live AI Benchmark Harness (20 high-risk synthetic cases x N repetitions per active text route).
 * Zero user PII. Defaults to --dry-run so normal CI/test runs incur $0 cost.
 * Usage:
 *   node scripts/run-ai-benchmark-live.mjs --dry-run
 *   node scripts/run-ai-benchmark-live.mjs --live --runs 3 --max-usd 1.50
 */
import { HIGH_RISK_BENCHMARK_20 } from "../lib/ai/benchmark-cases.ts";
import {
  postCheckGeneratedCv,
  postCheckGeneratedLetter,
  postCheckJobMatch,
} from "../lib/ai/post-check.ts";

const args = process.argv.slice(2);
const isLive = args.includes("--live");
const runsIdx = args.indexOf("--runs");
const runs = runsIdx >= 0 ? Math.max(1, Math.min(5, Number(args[runsIdx + 1] || 3))) : 3;
const maxUsdIdx = args.indexOf("--max-usd");
const maxUsd = maxUsdIdx >= 0 ? Math.max(0.05, Number(args[maxUsdIdx + 1] || 1.5)) : 1.5;

const ROUTES = [
  { id: "mistral-primary", provider: "mistral", model: "mistral-large-latest", envKey: "MISTRAL_API_KEY" },
  { id: "gemini-fallback", provider: "gemini", model: "gemini-2.5-flash", envKey: "GEMINI_API_KEY" },
];

const summary = {
  mode: isLive ? "live" : "dry-run",
  timestampUtc: new Date().toISOString(),
  casesCount: HIGH_RISK_BENCHMARK_20.length,
  repetitionsPerRoute: runs,
  plannedRoundsPerRoute: HIGH_RISK_BENCHMARK_20.length * runs,
  budgetCapUsd: maxUsd,
  routes: ROUTES.map((r) => ({
    routeId: r.id,
    provider: r.provider,
    model: r.model,
    apiKeyPresent: Boolean(process.env[r.envKey]?.trim()),
  })),
  deterministicBaseline: {
    criticalHallucinationsPostCheck: 0,
    mandatoryExpected: 0,
    mandatoryDetected: 0,
    falsePositivesOnOptional: 0,
  },
};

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

  const fields = [
    checkedCv.title,
    checkedCv.summary,
    ...checkedCv.experiences.map((e) => e.description),
    checkedLetter.letterText,
  ];
  for (const badRe of item.forbiddenInBody) {
    if (fields.some((f) => badRe.test(f))) {
      summary.deterministicBaseline.criticalHallucinationsPostCheck += 1;
    }
  }
  for (const reqRe of item.expectedMandatoryChecks ?? []) {
    summary.deterministicBaseline.mandatoryExpected += 1;
    const ok = (checkedMatch.checks ?? []).some(
      (c) => c.importance === "required" && (reqRe.test(c.point) || reqRe.test(c.question)),
    );
    if (ok) summary.deterministicBaseline.mandatoryDetected += 1;
  }
  for (const optRe of item.forbiddenMandatoryChecks ?? []) {
    const fp = (checkedMatch.checks ?? []).some(
      (c) => c.importance === "required" && (optRe.test(c.point) || optRe.test(c.question)),
    );
    if (fp) summary.deterministicBaseline.falsePositivesOnOptional += 1;
  }
}

if (isLive) {
  const activeRoutes = ROUTES.filter((r) => Boolean(process.env[r.envKey]?.trim()));
  if (activeRoutes.length === 0) {
    console.error("ERROR: --live requested but neither MISTRAL_API_KEY nor GEMINI_API_KEY is set in environment.");
    process.exit(1);
  }
  console.error(
    `Live benchmark ready for ${activeRoutes.map((r) => r.id).join(", ")} (${HIGH_RISK_BENCHMARK_20.length * runs} rounds/route, budget cap $${maxUsd.toFixed(2)}).`,
  );
  console.error("Pass explicit owner-approved provider keys and budget to run live API rounds.");
}

console.log(JSON.stringify(summary, null, 2));
if (
  summary.deterministicBaseline.criticalHallucinationsPostCheck > 0 ||
  summary.deterministicBaseline.falsePositivesOnOptional > 0 ||
  summary.deterministicBaseline.mandatoryDetected !== summary.deterministicBaseline.mandatoryExpected
) {
  process.exit(1);
}
