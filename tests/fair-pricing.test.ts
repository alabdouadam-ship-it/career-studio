import { test } from "node:test";
import assert from "node:assert/strict";
import {
  effectiveActionPrice,
  formatVoiceMinutes,
  packFreeVoiceMinutes,
  transcribeMinutesForSeconds,
  type PointAction,
  type Wallet,
} from "../lib/points/catalog.ts";
import { authorizePoints, ensureVoiceBalanceAvailable, pointsMessage } from "../lib/points/client.ts";
import { executePaidOperation, PointsError } from "../lib/points/paid-operation.ts";

function makeWallet(overrides: Partial<Wallet> = {}): Wallet {
  const prices: Record<PointAction, number> = {
    interview_report: 5,
    recruiter_draft_job: 10,
    recruiter_match_cv: 10,
    analyze_job: 10,
    rewrite_cv: 10,
    generate_letter: 10,
    extract_profile: 25,
    prepare_interview: 10,
    structure_experience: 5,
    regenerate_experience: 3,
    review_experience: 3,
    contextualize_transcript: 0,
    transcribe: 1,
  };
  return {
    userId: "user-fair-1",
    balance: 100,
    reserved: 0,
    welcomeSeen: true,
    welcomePoints: 100,
    enabled: true,
    admin: false,
    voiceFree: {
      welcomeSeconds: 7200,
      purchasedSeconds: 0,
      earnedSeconds: 0,
      spentPoints: 0,
      totalSeconds: 7200,
      usedSeconds: 0,
      remainingSeconds: 7200,
      pointsPerMinute: 2,
      paidPointsPerMinute: 1,
    },
    fairUse: {
      extractProfileUsed24h: 0,
      extractProfileLimit24h: 3,
      extractProfileUsed30d: 0,
      extractProfileLimit30d: 15,
      structureExperienceUsed30d: 0,
      structureExperienceLimit30d: 30,
      reviewExperienceUsed30d: 0,
      reviewExperienceLimit30d: 30,
      freeRegenerationsPerExperience: 3,
    },
    lots: [],
    history: [],
    prices,
    packs: [],
    policy: { welcome: 100, validity_days: 90, purchased_validity_days: 365 },
    ...overrides,
  };
}

test("packFreeVoiceMinutes awards 5 minutes per 10 points spent (1 min per 2 points) up to 300 min max", () => {
  assert.equal(packFreeVoiceMinutes(10), 5);
  assert.equal(packFreeVoiceMinutes(200), 100);
  assert.equal(packFreeVoiceMinutes(500), 250);
  assert.equal(packFreeVoiceMinutes(600), 300);
  assert.equal(packFreeVoiceMinutes(1100), 300);
  assert.equal(packFreeVoiceMinutes(0), 0);
});

test("formatVoiceMinutes displays hours and minutes cleanly for 2h welcome allowance", () => {
  assert.equal(formatVoiceMinutes(7200, "fr"), "2 h");
  assert.equal(formatVoiceMinutes(7200, "en"), "2 h");
  assert.equal(formatVoiceMinutes(5400, "fr"), "1 h 30 min");
  assert.equal(formatVoiceMinutes(2700, "fr"), "45 min");
  assert.equal(formatVoiceMinutes(0, "en"), "0 min");
});

test("transcribeMinutesForSeconds rounds up to whole minutes clamped between 1 and 5", () => {
  assert.equal(transcribeMinutesForSeconds(1), 1);
  assert.equal(transcribeMinutesForSeconds(60), 1);
  assert.equal(transcribeMinutesForSeconds(61), 2);
  assert.equal(transcribeMinutesForSeconds(180), 3);
  assert.equal(transcribeMinutesForSeconds(241), 5);
  assert.equal(transcribeMinutesForSeconds(360), 5);
});

test("effectiveActionPrice enforces free profile actions, 3 free regenerations then 3 pts, and 1 pt/min voice after free time", () => {
  const withFreeVoice = makeWallet();
  assert.equal(effectiveActionPrice("extract_profile", withFreeVoice), 0);
  assert.equal(effectiveActionPrice("structure_experience", withFreeVoice), 0);
  assert.equal(effectiveActionPrice("review_experience", withFreeVoice), 0);
  assert.equal(effectiveActionPrice("contextualize_transcript", withFreeVoice), 0);
  assert.equal(effectiveActionPrice("transcribe", withFreeVoice, { durationSeconds: 240 }), 0);

  // First 3 regenerations are free, 4th+ costs 3 pts
  assert.equal(effectiveActionPrice("regenerate_experience", withFreeVoice, { regenerationCount: 0 }), 0);
  assert.equal(effectiveActionPrice("regenerate_experience", withFreeVoice, { regenerationCount: 1 }), 0);
  assert.equal(effectiveActionPrice("regenerate_experience", withFreeVoice, { regenerationCount: 2 }), 0);
  assert.equal(effectiveActionPrice("regenerate_experience", withFreeVoice, { regenerationCount: 3 }), 3);
  assert.equal(effectiveActionPrice("regenerate_experience", withFreeVoice, { regenerationCount: 5 }), 3);

  // After free voice minutes are exhausted: 1 pt/min
  const noFreeVoice = makeWallet({
    voiceFree: { ...withFreeVoice.voiceFree!, remainingSeconds: 0, usedSeconds: 7200 },
  });
  assert.equal(effectiveActionPrice("transcribe", noFreeVoice, { durationSeconds: 30 }), 1);
  assert.equal(effectiveActionPrice("transcribe", noFreeVoice, { durationSeconds: 95 }), 2);
  assert.equal(effectiveActionPrice("transcribe", noFreeVoice, { durationSeconds: 250 }), 5);
});

test("authorizePoints and ensureVoiceBalanceAvailable block paid voice or 3rd regeneration when balance is insufficient", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const lowBalanceWallet = makeWallet({
      balance: 2,
      voiceFree: { ...makeWallet().voiceFree!, remainingSeconds: 0, usedSeconds: 7200 },
    });
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/points/status") return Response.json({ enabled: true });
      if (url === "/api/points") return Response.json(lowBalanceWallet);
      throw new Error("unexpected url " + url);
    }) as typeof fetch;

    // 2 points covers a 1-min recording (1 pt) and 2-min recording (2 pts)
    await ensureVoiceBalanceAvailable("fr", 60);
    await ensureVoiceBalanceAvailable("fr", 115);

    // 3-min recording needs 3 pts -> blocked before sending
    await assert.rejects(
      ensureVoiceBalanceAvailable("fr", 150),
      /solde de points est insuffisant/i,
    );

    // authorizePoints on 3-min transcribe -> blocked before sending
    await assert.rejects(
      authorizePoints("transcribe", "audio-fp-3min", "fr", undefined, { durationSeconds: 150 }),
      /solde de points est insuffisant/i,
    );

    // regenerate_experience try #1, #2, #3 succeed at 0 pts even with balance=2
    const regen1 = await authorizePoints("regenerate_experience", "regen-fp-1", "fr", undefined, { regenerationCount: 0 });
    assert.equal(regen1.headers["X-Points-Price"], "0");
    regen1.complete();

    const regen2 = await authorizePoints("regenerate_experience", "regen-fp-2", "fr", undefined, { regenerationCount: 1 });
    assert.equal(regen2.headers["X-Points-Price"], "0");
    regen2.complete();

    const regen3 = await authorizePoints("regenerate_experience", "regen-fp-3", "fr", undefined, { regenerationCount: 2 });
    assert.equal(regen3.headers["X-Points-Price"], "0");
    regen3.complete();

    // regenerate_experience try #4 needs 3 pts -> blocked because balance=2
    await assert.rejects(
      authorizePoints("regenerate_experience", "regen-fp-4", "fr", undefined, { regenerationCount: 3 }),
      /solde de points est insuffisant/i,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("executePaidOperation forwards p_units for multi-minute transcribe and maps P0006 to points_fair_use_limit", async () => {
  const seenParams: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const req = new Request("https://careerstudio.botsify.app/api/transcribe", {
    method: "POST",
    headers: {
      "x-points-operation": "11111111-1111-4111-8111-111111111111",
      "x-points-price": "3",
    },
  });

  const out = await executePaidOperation({
    userId: "u1",
    request: req,
    action: "transcribe",
    inputHash: "h1",
    units: 3,
    enabled: true,
    db: () => ({
      rpc: async (fn, params) => {
        seenParams.push({ fn, params });
        if (fn === "points_reserve") return { data: { state: "reserved", claim: "c1" }, error: null };
        return { data: null, error: null };
      },
    }),
    run: async () => ({ text: "ok" }),
  });
  assert.deepEqual(out, { text: "ok" });
  assert.equal(seenParams[0].fn, "points_reserve");
  assert.equal(seenParams[0].params.p_units, 3);
  assert.equal(seenParams[0].params.p_price, 3);

  // Fair-use limit P0006 maps to HTTP 429 points_fair_use_limit
  const fairReq = new Request("https://careerstudio.botsify.app/api/ai", {
    method: "POST",
    headers: {
      "x-points-operation": "22222222-2222-4222-8222-222222222222",
      "x-points-price": "0",
    },
  });
  await assert.rejects(
    executePaidOperation({
      userId: "u1",
      request: fairReq,
      action: "extract_profile",
      inputHash: "h2",
      enabled: true,
      db: () => ({
        rpc: async () => ({ data: null, error: { code: "P0006", message: "Fair-use limit reached" } }),
      }),
      run: async () => ({ text: "never" }),
    }),
    (err: unknown) => err instanceof PointsError && err.code === "points_fair_use_limit" && err.status === 429,
  );
  assert.match(pointsMessage("points_fair_use_limit", "fr"), /usage équitable/i);
  assert.match(pointsMessage("points_fair_use_limit", "en"), /fair-use/i);
  assert.match(pointsMessage("points_voice_limit_free", "fr"), /30 min\/jour.*Revenez demain/i);
  assert.match(pointsMessage("points_voice_limit_free", "en"), /30 min\/day.*come back tomorrow/i);
  assert.match(pointsMessage("points_voice_limit_safety", "fr"), /8 h.*pause/i);
  assert.match(pointsMessage("points_voice_limit_safety", "en"), /8-hour.*break/i);
});

test("extract_profile is free up to 3/day and 15/month, then 25 pts with balance check", async () => {
  const base = makeWallet({ balance: 20 });
  // Within both daily (0 < 3) and monthly (0 < 15) limits -> 0 pts
  assert.equal(effectiveActionPrice("extract_profile", base), 0);

  // Hit daily limit (3 in 24h) even though monthly is 3 < 15 -> 25 pts
  const hitDaily = makeWallet({
    balance: 20,
    fairUse: { ...base.fairUse!, extractProfileUsed24h: 3, extractProfileUsed30d: 3 },
  });
  assert.equal(effectiveActionPrice("extract_profile", hitDaily), 25);

  // Hit monthly limit (15 in 30d) even though daily is 0 < 3 -> 25 pts
  const hitMonthly = makeWallet({
    balance: 20,
    fairUse: { ...base.fairUse!, extractProfileUsed24h: 0, extractProfileUsed30d: 15 },
  });
  assert.equal(effectiveActionPrice("extract_profile", hitMonthly), 25);

  const originalFetch = globalThis.fetch;
  try {
    let currentWallet = hitDaily;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/points/status") return Response.json({ enabled: true });
      if (url === "/api/points") return Response.json(currentWallet);
      throw new Error("unexpected url " + url);
    }) as typeof fetch;

    // Over daily cap with balance=20 (<25) -> blocked before sending
    await assert.rejects(
      authorizePoints("extract_profile", "cv-over-daily-low", "fr"),
      /solde de points est insuffisant/i,
    );

    // Over daily cap with balance=30 (>=25) -> authorized at 25 pts
    currentWallet = { ...hitDaily, balance: 30 };
    const auth = await authorizePoints("extract_profile", "cv-over-daily-ok", "fr");
    assert.equal(auth.headers["X-Points-Price"], "25");
    auth.complete();

    // Within quota -> authorized at 0 pts even with balance=0
    currentWallet = { ...base, balance: 0 };
    const freeAuth = await authorizePoints("extract_profile", "cv-within-quota", "fr");
    assert.equal(freeAuth.headers["X-Points-Price"], "0");
    freeAuth.complete();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("structure_experience (30/30d -> 5 pts) and review_experience (30/30d -> 3 pts) transition cleanly to paid", async () => {
  const base = makeWallet({ balance: 4 });
  assert.equal(effectiveActionPrice("structure_experience", base), 0);
  assert.equal(effectiveActionPrice("review_experience", base), 0);

  const overStructure = makeWallet({
    balance: 4,
    fairUse: { ...base.fairUse!, structureExperienceUsed30d: 30 },
  });
  assert.equal(effectiveActionPrice("structure_experience", overStructure), 5);

  const overReview = makeWallet({
    balance: 2,
    fairUse: { ...base.fairUse!, reviewExperienceUsed30d: 30 },
  });
  assert.equal(effectiveActionPrice("review_experience", overReview), 3);

  const originalFetch = globalThis.fetch;
  try {
    let currentWallet = overStructure;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/points/status") return Response.json({ enabled: true });
      if (url === "/api/points") return Response.json(currentWallet);
      throw new Error("unexpected url " + url);
    }) as typeof fetch;

    // structure_experience over 30/month with balance=4 (<5) -> blocked
    await assert.rejects(
      authorizePoints("structure_experience", "struct-over-low", "fr"),
      /solde de points est insuffisant/i,
    );

    // structure_experience over 30/month with balance=10 (>=5) -> authorized at 5 pts
    currentWallet = { ...overStructure, balance: 10 };
    const structAuth = await authorizePoints("structure_experience", "struct-over-ok", "fr");
    assert.equal(structAuth.headers["X-Points-Price"], "5");
    structAuth.complete();

    // review_experience over 30/month with balance=2 (<3) -> blocked
    currentWallet = overReview;
    await assert.rejects(
      authorizePoints("review_experience", "review-over-low", "fr"),
      /solde de points est insuffisant/i,
    );

    // review_experience over 30/month with balance=5 (>=3) -> authorized at 3 pts
    currentWallet = { ...overReview, balance: 5 };
    const reviewAuth = await authorizePoints("review_experience", "review-over-ok", "fr");
    assert.equal(reviewAuth.headers["X-Points-Price"], "3");
    reviewAuth.complete();
  } finally {
    globalThis.fetch = originalFetch;
  }
});
