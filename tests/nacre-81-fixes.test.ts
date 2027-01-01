import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createWalletCache,
  StaleWalletResponseError,
  WalletUnauthorizedError,
} from "../lib/points/wallet-cache.ts";
import { authorizePoints, authorizePointsBatch, isValidActionPrice } from "../lib/points/client.ts";
import { inspectOfferInput } from "../lib/career/offer-sanity.ts";
import { MAX_AI_CONTEXT_CHARS, validateAIRequestsBatch } from "../lib/ai/client.ts";
import type { Wallet } from "../lib/points/catalog.ts";

function makeWallet(userId: string, balance = 100, prices?: Partial<Wallet["prices"]>): Wallet {
  return {
    userId,
    balance,
    reserved: 0,
    welcomeSeen: true,
    welcomePoints: 100,
    enabled: true,
    admin: false,
    lots: [],
    history: [],
    prices: {
      interview_report: 10,
      recruiter_draft_job: 10,
      recruiter_match_cv: 10,
      analyze_job: 10,
      rewrite_cv: 10,
      generate_letter: 10,
      extract_profile: 10,
      prepare_interview: 10,
      structure_experience: 5,
      regenerate_experience: 5,
      review_experience: 5,
      contextualize_transcript: 0,
      transcribe: 5,
      ...(prices ?? {}),
    },
    packs: [],
    policy: { welcome: 100, validity_days: 365 },
  };
}

describe("P1 — Mounted UI wallet state clears on active-session 401/403/500 and ignores stale A responses", () => {
  it("immediately wipes mounted data & disables pricing on active 401, 403, and 500, then recovers cleanly for User B", async () => {
    let nextResponse: { status: number; ok: boolean; wallet?: Wallet } = {
      status: 200,
      ok: true,
      wallet: makeWallet("user-A", 100, { rewrite_cv: 10 }),
    };

    const cache = createWalletCache(async () => ({
      status: nextResponse.status,
      ok: nextResponse.ok,
      json: async () => nextResponse.wallet ?? makeWallet("user-A"),
    }));

    // Simulate mounted useWallet + useWalletPricingReady subscriber state
    const uiState = {
      data: cache.getCached() as Wallet | null,
      error: false,
    };
    const currentData = () => uiState.data;
    const isReady = () => Boolean(uiState.data && !uiState.error && isValidActionPrice("rewrite_cv", uiState.data));

    const unsub = cache.subscribe((event) => {
      if (event.kind === "updated") {
        uiState.data = event.wallet;
        uiState.error = false;
      } else if (event.kind === "unauthorized") {
        uiState.data = null;
        uiState.error = true;
      } else {
        uiState.data = null;
        uiState.error = false;
      }
    });

    async function refreshMounted() {
      const reqEpoch = cache.getEpoch();
      try {
        const value = await cache.fetchLatest();
        if (cache.getEpoch() === reqEpoch) {
          uiState.data = value;
          uiState.error = false;
        }
      } catch (err) {
        if (err instanceof WalletUnauthorizedError) {
          uiState.data = null;
          uiState.error = true;
          return;
        }
        if (err instanceof StaleWalletResponseError || cache.getEpoch() !== reqEpoch) return;
        uiState.data = null;
        uiState.error = true;
      }
    }

    // 1. Load User A
    await refreshMounted();
    assert.equal(currentData()?.userId, "user-A");
    assert.equal(isReady(), true);
    assert.equal(uiState.error, false);

    // 2. Active session gets 401 -> MUST clear uiState.data, set error=true, ready=false (no permanent loading!)
    nextResponse = { status: 401, ok: false };
    await refreshMounted();
    assert.equal(cache.getCached(), null);
    assert.equal(currentData(), null);
    assert.equal(uiState.error, true);
    assert.equal(isReady(), false);

    // 3. Reload A, then active session gets 403 -> same immediate clear
    nextResponse = { status: 200, ok: true, wallet: makeWallet("user-A", 100) };
    await refreshMounted();
    assert.equal(currentData()?.userId, "user-A");
    nextResponse = { status: 403, ok: false };
    await refreshMounted();
    assert.equal(currentData(), null);
    assert.equal(uiState.error, true);
    assert.equal(isReady(), false);

    // 4. Reload A, then active session gets 500 -> ready=false, error=true, data cleared
    nextResponse = { status: 200, ok: true, wallet: makeWallet("user-A", 100) };
    await refreshMounted();
    nextResponse = { status: 500, ok: false };
    await refreshMounted();
    assert.equal(currentData(), null);
    assert.equal(uiState.error, true);
    assert.equal(isReady(), false);

    // 5. User B signs in and loads -> recovers cleanly
    nextResponse = { status: 200, ok: true, wallet: makeWallet("user-B", 250) };
    await refreshMounted();
    assert.equal(currentData()?.userId, "user-B");
    assert.equal(currentData()?.balance, 250);
    assert.equal(uiState.error, false);
    assert.equal(isReady(), true);

    unsub();
  });

  it("does NOT wipe User B when a slow User A response arrives late with 401, 403, or 200", async () => {
    for (const staleStatus of [401, 403, 200] as const) {
      let resolveStaleA!: (res: { status: number; ok: boolean; json: () => Promise<Wallet> }) => void;
      let callCount = 0;

      const cache = createWalletCache(async () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise((resolve) => {
            resolveStaleA = resolve;
          });
        }
        return {
          status: 200,
          ok: true,
          json: async () => makeWallet("user-B", 300),
        };
      });

      const events: string[] = [];
      const unsub = cache.subscribe((ev) => events.push(`${ev.kind}:${ev.wallet?.userId ?? "null"}`));

      const reqA = cache.fetchLatest();
      cache.clear();
      const walletB = await cache.fetchLatest();
      assert.equal(walletB.userId, "user-B");

      resolveStaleA({
        status: staleStatus,
        ok: staleStatus === 200,
        json: async () => makeWallet("user-A", 999),
      });
      await assert.rejects(() => reqA, StaleWalletResponseError);

      assert.equal(cache.getCached()?.userId, "user-B");
      assert.equal(cache.getCached()?.balance, 300);
      assert.ok(!events.includes("unauthorized:null"), `Stale ${staleStatus} from A must not emit unauthorized for B`);
      unsub();
    }
  });

  it("uses session-changed error message (not price-changed) when expectedUserId mismatches", async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("/api/points/status")) {
          return new Response(JSON.stringify({ enabled: true }), { status: 200 });
        }
        return new Response(JSON.stringify(makeWallet("user-B", 100)), { status: 200 });
      }) as typeof fetch;

      await assert.rejects(
        () => authorizePoints("rewrite_cv", "fp-sess-1", "en", undefined, { expectedPrice: 10, expectedUserId: "user-A" }),
        /session changed or expired/i,
      );
      await assert.rejects(
        () =>
          authorizePointsBatch(
            [{ key: "cv", action: "rewrite_cv", fingerprint: "fp-sess-2", expectedPrice: 10 }],
            "fr",
            { expectedUserId: "user-A" },
          ),
        /session a changé ou a expiré/i,
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("P2-A — Offer sanity requires an independent signal in the body text itself", () => {
  it("flags 'Welcome back. Here are your saved documents.' both with and without jobTitle='Software Engineer'", () => {
    assert.deepEqual(
      inspectOfferInput("Welcome back. Here are your saved documents.", "Software Engineer"),
      { suspicious: true, reason: "missing_offer_signals" },
    );
    assert.deepEqual(
      inspectOfferInput("Welcome back. Here are your saved documents."),
      { suspicious: true, reason: "missing_offer_signals" },
    );
    assert.deepEqual(
      inspectOfferInput("Tableau de bord | Mon profil | Mes candidatures | Assistance", "Software Engineer"),
      { suspicious: true, reason: "ui_dump" },
    );
    assert.deepEqual(
      inspectOfferInput("Recherche boulanger autonome pour notre boutique à Lyon, horaires du matin, envoyer votre CV."),
      { suspicious: false, reason: "ok" },
    );
  });
});

describe("P2 New — Pre-auth context length validation prevents orphan pending entries", () => {
  it("accepts 59,999 and 60,000 chars and rejects 60,001 chars in both orders BEFORE authorizePointsBatch", async () => {
    const exact59999 = "a".repeat(MAX_AI_CONTEXT_CHARS - 1);
    const exact60000 = "b".repeat(MAX_AI_CONTEXT_CHARS);
    const over60001 = "c".repeat(MAX_AI_CONTEXT_CHARS + 1);

    assert.doesNotThrow(() =>
      validateAIRequestsBatch(
        [
          { context: exact59999, language: "en" },
          { context: exact60000, language: "en" },
        ],
        "en",
      ),
    );

    assert.throws(
      () =>
        validateAIRequestsBatch(
          [
            { context: exact59999, language: "en" },
            { context: over60001, language: "en" },
          ],
          "en",
        ),
      /60,000/,
    );

    assert.throws(
      () =>
        validateAIRequestsBatch(
          [
            { context: over60001, language: "fr" },
            { context: exact59999, language: "fr" },
          ],
          "fr",
        ),
      /60 000|60,000/,
    );

    // Verify career-workspace.tsx runs validateAIRequestsBatch strictly BEFORE authorizePointsBatch
    const workspaceSrc = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
    const validateIdx = workspaceSrc.indexOf("validateAIRequestsBatch(");
    const authIdx = workspaceSrc.indexOf("authorizePointsBatch(");
    assert.ok(validateIdx > 0 && authIdx > 0 && validateIdx < authIdx);
  });
});
