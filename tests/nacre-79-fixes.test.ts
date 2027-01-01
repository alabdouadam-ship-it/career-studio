import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  authorizePoints,
  isValidActionPrice,
  verifyExpectedPrices,
} from "../lib/points/client.ts";
import {
  createSupabaseDeletionAlertStore,
  retryPendingDeletionAlerts,
  type DeletionAlertRecord,
  type DeletionAlertStore,
} from "../lib/privacy/deletion-alert.ts";
import { inspectOfferInput } from "../lib/career/offer-sanity.ts";
import { polishEnglishWording } from "../lib/ai/content-guard.ts";
import { postCheckGeneratedLetter } from "../lib/ai/post-check.ts";
import { formatGenerationFailureNotice } from "../lib/career/generation-feedback.ts";

function makeWallet(overrides?: {
  userId?: string;
  balance?: number;
  enabled?: boolean;
  prices?: Partial<Record<string, number>>;
}) {
  return {
    userId: overrides?.userId ?? "user-price-test-1",
    balance: overrides?.balance ?? 100,
    reserved: 0,
    welcomeSeen: true,
    welcomePoints: 100,
    enabled: overrides?.enabled ?? true,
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
      ...(overrides?.prices ?? {}),
    },
    packs: [],
    policy: { welcome: 100, validity_days: 365 },
  };
}

describe("P1-01 — Displayed-price binding, action price validation, and session-scoped cache", () => {
  it("validates per-action prices strictly (rejecting missing/NaN/negative)", () => {
    const valid = makeWallet();
    assert.equal(isValidActionPrice("generate_letter", valid), true);
    assert.equal(isValidActionPrice("generate_letter", null), false);

    const disabled = makeWallet({ enabled: false, prices: { generate_letter: -1 } });
    assert.equal(isValidActionPrice("generate_letter", disabled), true);

    const missing = makeWallet({ prices: { generate_letter: undefined as unknown as number } });
    assert.equal(isValidActionPrice("generate_letter", missing), false);

    const negative = makeWallet({ prices: { generate_letter: -5 } });
    assert.equal(isValidActionPrice("generate_letter", negative), false);
  });

  it("blocks authorizePoints on 10 -> 15 and 15 -> 10 price changes before creating a pending op, then succeeds once confirmed", async () => {
    const origFetch = globalThis.fetch;
    let currentLetterPrice = 15;
    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("/api/points/status")) {
          return new Response(JSON.stringify({ enabled: true }), { status: 200 });
        }
        return new Response(JSON.stringify(makeWallet({ prices: { generate_letter: currentLetterPrice } })), {
          status: 200,
        });
      }) as typeof fetch;

      // 10 -> 15 rejected BEFORE authorization
      await assert.rejects(
        () => authorizePoints("generate_letter", "fp-10-to-15", "fr", undefined, { expectedPrice: 10 }),
        /10 → 15/,
      );

      // 15 -> 10 rejected BEFORE authorization
      currentLetterPrice = 10;
      await assert.rejects(
        () => authorizePoints("generate_letter", "fp-15-to-10", "en", undefined, { expectedPrice: 15 }),
        /15 → 10/,
      );

      // Once user clicks again with matching displayed price (10), authorization succeeds and locks operation ID
      const auth1 = await authorizePoints("generate_letter", "fp-confirmed-10", "en", undefined, {
        expectedPrice: 10,
      });
      assert.equal(auth1.headers["X-Points-Price"], "10");
      assert.ok(auth1.headers["X-Points-Operation"]);

      // Resuming the exact same pending operation preserves its ID and price even if tariff later shifts
      currentLetterPrice = 20;
      const resumed = await authorizePoints("generate_letter", "fp-confirmed-10", "en", undefined, {
        expectedPrice: 10,
      });
      assert.equal(resumed.headers["X-Points-Operation"], auth1.headers["X-Points-Operation"]);
      assert.equal(resumed.headers["X-Points-Price"], "10");
      resumed.complete();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("blocks two-document generation when ONLY one of the two documents changed price", async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("/api/points/status")) {
          return new Response(JSON.stringify({ enabled: true }), { status: 200 });
        }
        return new Response(JSON.stringify(makeWallet({ prices: { rewrite_cv: 10, generate_letter: 15 } })), {
          status: 200,
        });
      }) as typeof fetch;

      await assert.rejects(
        () =>
          verifyExpectedPrices(
            [
              { action: "rewrite_cv", expectedPrice: 10 },
              { action: "generate_letter", expectedPrice: 10 },
            ],
            "en",
          ),
        /10 → 15/,
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("scopes wallet cache by userId and clears cache on sign-out", () => {
    const walletSrc = readFileSync(resolve(process.cwd(), "components/points-wallet.tsx"), "utf8");
    assert.ok(walletSrc.includes("let cachedWallet: { userId: string; wallet: Wallet } | null = null;"));
    assert.ok(walletSrc.includes("export function clearWalletCache()"));

    const workspaceSrc = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
    assert.ok(workspaceSrc.includes("clearWalletCache();"));
    assert.ok(workspaceSrc.includes("verifyExpectedPrices("));
    assert.ok(workspaceSrc.includes("pricing.isActionReady("));
  });
});

describe("P1-02 — Explicit failure propagation when listPendingOrFailed fails", () => {
  it("throws on DB error in createSupabaseDeletionAlertStore.listPendingOrFailed and returns listFailed=true with 0 sends", async () => {
    const fakeDb = {
      from: () => ({
        select: () => ({
          or: () => ({
            order: () => ({
              limit: async () => ({ data: null, error: { message: "timeout for admin@example.test" } }),
            }),
          }),
        }),
      }),
      rpc: async () => ({ data: 0, error: null }),
    };
    const store = createSupabaseDeletionAlertStore(fakeDb);
    let sendCalls = 0;
    const logs: Array<{ tag: string; fields: Record<string, unknown> }> = [];

    const res = await retryPendingDeletionAlerts({
      store,
      includeReconcile: false,
      logger: (tag, fields) => logs.push({ tag, fields }),
      send: async () => {
        sendCalls += 1;
        return { ok: true, id: "never" };
      },
    });
    assert.equal(res.listFailed, true);
    assert.equal(res.unavailable, 1);
    assert.equal(res.checked, 0);
    assert.equal(sendCalls, 0);
    assert.ok(logs.some((l) => l.tag === "PRIVACY_DELETION_ALERT_LIST_ERROR"));
    assert.equal(JSON.stringify(logs).includes("admin@example.test"), false);
  });

  it("distinguishes clean empty queue from partial success with unavailable rows", async () => {
    const emptyStore: DeletionAlertStore = {
      async recordPending() {},
      async markDelivered() { return true; },
      async markFailed() { return true; },
      async markSuperseded() { return true; },
      async isRequestStillCurrent() { return "current"; },
      async claimForRetry() { return "claimed"; },
      async listPendingOrFailed() { return []; },
    };
    const emptyRes = await retryPendingDeletionAlerts({
      store: emptyStore,
      includeReconcile: false,
      send: async () => ({ ok: true, id: "none" }),
    });
    assert.equal(emptyRes.listFailed, false);
    assert.equal(emptyRes.unavailable, 0);
    assert.equal(emptyRes.checked, 0);

    const rows: DeletionAlertRecord[] = [
      { userId: "u1-11111111", revision: 1, action: "request", mode: "enabled", status: "pending", attempts: 0 },
      { userId: "u2-22222222", revision: 1, action: "request", mode: "enabled", status: "pending", attempts: 0 },
    ];
    const partialStore: DeletionAlertStore = {
      ...emptyStore,
      async listPendingOrFailed() { return rows; },
      async isRequestStillCurrent(entry) {
        return entry.userId === "u1-11111111" ? "current" : "unavailable";
      },
    };
    const partialRes = await retryPendingDeletionAlerts({
      store: partialStore,
      includeReconcile: false,
      send: async () => ({ ok: true, id: "ok-1" }),
      logger: () => {},
    });
    assert.equal(partialRes.listFailed, false);
    assert.equal(partialRes.delivered, 1);
    assert.equal(partialRes.unavailable, 1);
    assert.equal(partialRes.checked, 2);
  });
});

describe("P2-01 & P2-02 — Audit state completion and explicit backfill vs send separation", () => {
  it("PurgePreview resolves auditState on success/error and separates backfill from manual send with confirmation", () => {
    const previewSrc = readFileSync(resolve(process.cwd(), "components/purge-preview.tsx"), "utf8");
    assert.ok(previewSrc.includes("auditRequestedRef"));
    assert.ok(previewSrc.includes("setAuditState("));
    assert.ok(previewSrc.includes("lastSuccessAt"));
    assert.ok(previewSrc.includes("listFailed"));
    assert.ok(previewSrc.includes("data.alertHealth.pendingOrFailed + data.alertHealth.expiredProcessing"));

    const routeSrc = readFileSync(resolve(process.cwd(), "app/api/admin/purge/retry-alerts/route.ts"), "utf8");
    assert.ok(routeSrc.includes("includeReconcile: false"));
    assert.ok(routeSrc.includes("result.listFailed"));
  });
});

describe("P2-03 — Pre-charge sanity check for non-job-offer inputs", () => {
  it("flags dashboard UI text dumps and non-offer text while allowing real FR and EN job ads", () => {
    const uiDump = "Tableau de bord\nMes points\nMon profil\nExporter en PDF\nParamètres\nDéconnexion";
    assert.deepEqual(inspectOfferInput(uiDump), { suspicious: true, reason: "ui_dump" });

    const randomNotes = "Bonjour, voici une liste de courses pour demain matin : pain, lait, café, pommes.";
    assert.deepEqual(inspectOfferInput(randomNotes), { suspicious: true, reason: "missing_offer_signals" });

    const enOffer =
      "Cedar Vale QA is hiring a Software Test Engineer in Paris to verify tax calculations and write SQL checks.";
    assert.deepEqual(inspectOfferInput(enOffer), { suspicious: false, reason: "ok" });

    const frOffer =
      "Nous recrutons un ingénieur validation logicielle (CDI) pour concevoir des tests de régression et contrôler nos calculs métier.";
    assert.deepEqual(inspectOfferInput(frOffer), { suspicious: false, reason: "ok" });
  });
});

describe("Section 4 — English prose polish, single-employer attribution, and simulated partial generation", () => {
  it("polishes 'Orange par Ausy', 'During my mission with', and 'I supervised data quality criteria'", () => {
    const polished = polishEnglishWording(
      "During my mission with Orange par Ausy, I supervised data quality criteria.",
    );
    assert.equal(
      polished,
      "While working with Orange through Ausy, I worked with teams to define data quality criteria.",
    );
  });

  it("attributes single-employer tools cleanly when softening 'Across these projects, I consistently used Git and Jira.'", () => {
    const experiences = [
      { role: "Engineer", company: "EIC", description: "Developed tax software." },
      { role: "Support", company: "Soletanche Bachy", description: "Used Git and Jira on customer incidents." },
    ];
    const checked = postCheckGeneratedLetter({
      letterText: "Dear Team,\n\nAcross these projects, I consistently used Git and Jira to track issues.\n\nRegards,\nCamille",
      confirmations: [],
      offer: "QA Engineer",
      experiences,
      profileText: "",
      documentLanguage: "en",
    });
    assert.ok(checked.letterText.includes("At Soletanche Bachy, I used Git and Jira to track issues."));
    assert.ok(checked.confirmations.some((c) => /Git/i.test(c) && /Jira/i.test(c)));
  });

  it("simulates partial 2-doc generation failure (CV succeeds, Letter fails -> saved CV + honest notice + single-doc retry)", async () => {
    let balance = 100;
    const saved = { cv: null as string | null, letter: null as string | null };

    const mockRun = async (doc: "cv" | "letter", shouldFail: boolean) => {
      if (shouldFail) throw new Error("HTTP 503 provider timeout");
      balance -= 10;
      return `${doc}-generated`;
    };

    const [cvRes, letterRes] = await Promise.allSettled([mockRun("cv", false), mockRun("letter", true)]);
    if (cvRes.status === "fulfilled") saved.cv = cvRes.value;
    if (letterRes.status === "fulfilled") saved.letter = letterRes.value;

    assert.equal(saved.cv, "cv-generated");
    assert.equal(saved.letter, null);
    assert.equal(balance, 90); // Only succeeded doc charged!

    const notice = formatGenerationFailureNotice({
      doc: "letter",
      hadExisting: false,
      otherDocSucceeded: true,
      rawReason: letterRes.status === "rejected" ? letterRes.reason.message : "",
      locale: "fr",
    });
    assert.equal(notice.headline, "CV enregistré. Lettre non générée.");
    assert.equal(notice.retryAction, "generate_letter");

    // Retry ONLY the missing letter -> succeeds and charges 10 once
    saved.letter = await mockRun("letter", false);
    assert.equal(saved.letter, "letter-generated");
    assert.equal(balance, 80);
  });
});
