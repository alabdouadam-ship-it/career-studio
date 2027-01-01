import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createWalletCache, StaleWalletResponseError } from "../lib/points/wallet-cache.ts";
import { authorizePointsBatch } from "../lib/points/client.ts";
import { polishEnglishWording } from "../lib/ai/content-guard.ts";
import { inspectOfferInput } from "../lib/career/offer-sanity.ts";
import { RETRY_ALERTS_BATCH_LIMIT } from "../lib/privacy/purge-status.ts";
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

describe("P1-A — Epoch-fenced wallet cache prevents stale User A responses from overwriting User B", () => {
  it("discards a slow User A response arriving after clear() and User B load", async () => {
    let resolveA!: (w: Wallet) => void;
    let abortedA = false;
    let callNum = 0;

    const cache = createWalletCache(async (signal) => {
      callNum += 1;
      if (callNum === 1) {
        signal.addEventListener("abort", () => {
          abortedA = true;
        });
        return {
          status: 200,
          ok: true,
          json: () =>
            new Promise<Wallet>((resolve) => {
              resolveA = resolve;
            }),
        };
      }
      return {
        status: 200,
        ok: true,
        json: async () => makeWallet("user-B", 250),
      };
    });

    // 1. User A starts slow fetch
    const reqA = cache.fetchLatest();

    // 2. User A signs out -> epoch increments & A's signal is aborted
    cache.clear();
    assert.equal(abortedA, true);
    assert.equal(cache.getCached(), null);

    // 3. User B signs in and loads wallet B
    const walletB = await cache.fetchLatest();
    assert.equal(walletB.userId, "user-B");
    assert.equal(cache.getCached()?.userId, "user-B");

    // 4. Slow response for User A finally resolves -> MUST be rejected & discarded!
    resolveA(makeWallet("user-A", 999));
    await assert.rejects(() => reqA, StaleWalletResponseError);
    assert.equal(cache.getCached()?.userId, "user-B");
    assert.equal(cache.getCached()?.balance, 250);
  });
});

describe("P1-B — polishEnglishWording never fabricates responsibilities", () => {
  it("preserves 'I supervised data quality criteria established by the client and had no role in defining them.'", () => {
    const input =
      "I supervised data quality criteria established by the client and had no role in defining them.";
    const output = polishEnglishWording(input);
    assert.equal(output, input);
    assert.ok(!/worked with teams to define/i.test(output));
  });
});

describe("P2-A — Smarter UI-bar & non-tech short job-offer detection", () => {
  it("flags pipe-separated FR and EN navigation bars even when 'Skills' appears", () => {
    assert.deepEqual(
      inspectOfferInput("Tableau de bord | Mon profil | Mes candidatures | Assistance"),
      { suspicious: true, reason: "ui_dump" },
    );
    assert.deepEqual(
      inspectOfferInput("Dashboard | My profile | My applications | Settings | Logout | Help | Skills"),
      { suspicious: true, reason: "ui_dump" },
    );
  });

  it("accepts short non-tech job postings while still flagging shopping lists", () => {
    assert.deepEqual(
      inspectOfferInput(
        "Recherche boulanger autonome pour notre boutique à Lyon, horaires du matin, envoyer votre CV.",
      ),
      { suspicious: false, reason: "ok" },
    );
    assert.deepEqual(
      inspectOfferInput("Bonjour, voici une liste de courses pour demain matin : pain, lait, café, pommes."),
      { suspicious: true, reason: "missing_offer_signals" },
    );
  });
});

describe("P2-B — Explicit mode required on retry-alerts and batch cap (25) shown in confirm dialog", () => {
  it("enforces explicit mode and shared RETRY_ALERTS_BATCH_LIMIT=25 in route and PurgePreview", () => {
    assert.equal(RETRY_ALERTS_BATCH_LIMIT, 25);
    const routeSrc = readFileSync(resolve(process.cwd(), "app/api/admin/purge/retry-alerts/route.ts"), "utf8");
    assert.ok(routeSrc.includes("if (!raw.trim())"));
    assert.ok(routeSrc.includes('parsed?.mode !== "retry" && parsed?.mode !== "reconcile_only"'));
    assert.ok(routeSrc.includes("RETRY_ALERTS_BATCH_LIMIT"));

    const previewSrc = readFileSync(resolve(process.cwd(), "components/purge-preview.tsx"), "utf8");
    assert.ok(previewSrc.includes("Math.min(retryableCount, RETRY_ALERTS_BATCH_LIMIT)"));
    assert.ok(previewSrc.includes("RETRY_ALERTS_BATCH_LIMIT"));
  });
});

describe("P2-C — Atomic batch pre-authorization prevents partial dispatch when one doc's price shifts", () => {
  it("rejects BOTH docs before creating any grant when letter price shifts from 10 to 15 or combined balance is insufficient", async () => {
    const origFetch = globalThis.fetch;
    let walletResponse = makeWallet("user-batch-1", 100, { rewrite_cv: 10, generate_letter: 15 });
    let walletFetches = 0;

    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("/api/points/status")) {
          return new Response(JSON.stringify({ enabled: true }), { status: 200 });
        }
        walletFetches += 1;
        return new Response(JSON.stringify(walletResponse), { status: 200 });
      }) as typeof fetch;

      // 1. Letter shifted 10 -> 15 while CV stayed 10 -> rejects BOTH atomically
      await assert.rejects(
        () =>
          authorizePointsBatch(
            [
              { key: "cv", action: "rewrite_cv", fingerprint: "batch-fp-1", expectedPrice: 10 },
              { key: "letter", action: "generate_letter", fingerprint: "batch-fp-1", expectedPrice: 10 },
            ],
            "en",
            { expectedUserId: "user-batch-1" },
          ),
        /10 → 15/,
      );

      // 2. Balance 15 < combined 20 (10 + 10) -> rejects BOTH atomically
      walletResponse = makeWallet("user-batch-1", 15, { rewrite_cv: 10, generate_letter: 10 });
      await assert.rejects(
        () =>
          authorizePointsBatch(
            [
              { key: "cv", action: "rewrite_cv", fingerprint: "batch-fp-2", expectedPrice: 10 },
              { key: "letter", action: "generate_letter", fingerprint: "batch-fp-2", expectedPrice: 10 },
            ],
            "en",
            { expectedUserId: "user-batch-1" },
          ),
        /Insufficient points/i,
      );

      // 3. Matching prices & sufficient balance -> returns locked grants for BOTH in ONE wallet fetch
      walletResponse = makeWallet("user-batch-1", 100, { rewrite_cv: 10, generate_letter: 10 });
      const fetchesBefore = walletFetches;
      const grants = await authorizePointsBatch(
        [
          { key: "cv", action: "rewrite_cv", fingerprint: "batch-fp-3", expectedPrice: 10 },
          { key: "letter", action: "generate_letter", fingerprint: "batch-fp-3", expectedPrice: 10 },
        ],
        "en",
        { expectedUserId: "user-batch-1" },
      );
      assert.equal(walletFetches - fetchesBefore, 1, "Batch authorization must use a single wallet snapshot");
      assert.equal(grants.cv.headers["X-Points-Price"], "10");
      assert.equal(grants.letter.headers["X-Points-Price"], "10");
      assert.notEqual(grants.cv.headers["X-Points-Operation"], grants.letter.headers["X-Points-Operation"]);
      grants.cv.complete();
      grants.letter.complete();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
