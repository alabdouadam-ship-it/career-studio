import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { authorizePointsBatch } from "../lib/points/client.ts";
import { requestAI } from "../lib/ai/client.ts";
import { executePaidOperation, PointsError, type PointsRpcDb } from "../lib/points/paid-operation.ts";
import { formatGenerationFailureNotice } from "../lib/career/generation-feedback.ts";
import type { PointAction, Wallet } from "../lib/points/catalog.ts";

type LedgerOp = {
  id: string;
  userId: string;
  action: PointAction;
  hash: string;
  price: number;
  state: "running" | "succeeded" | "failed";
  claim: string;
  result?: unknown;
};

/**
 * In-memory ledger faithful to Postgres `points_reserve` / `points_finish` RPCs
 * (price validation P0003, balance check P0004, idempotent replay on succeeded,
 * reservation release on failure, atomic charge commit on success).
 */
function createServerHarness(initial: {
  userId: string;
  balance: number;
  prices: Partial<Record<PointAction, number>>;
  aiRunner: (task: "rewrite_cv" | "generate_letter") => Promise<{ text: string }>;
}) {
  let balance = initial.balance;
  let reserved = 0;
  const prices: Record<PointAction, number> = {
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
    ...initial.prices,
  };
  const ops = new Map<string, LedgerOp>();
  const aiCalls: Record<"rewrite_cv" | "generate_letter", number> = {
    rewrite_cv: 0,
    generate_letter: 0,
  };

  const db: PointsRpcDb = {
    async rpc(fn, params) {
      if (fn === "points_reserve") {
        const id = String(params.p_id);
        const userId = String(params.p_user);
        const action = params.p_action as PointAction;
        const hash = String(params.p_hash);
        const price = Number(params.p_price);
        const existing = ops.get(id);
        if (existing) {
          if (existing.state === "succeeded") {
            return { data: { state: "succeeded", result: existing.result }, error: null };
          }
          if (existing.state === "running") {
            return { data: null, error: { code: "P0002", message: "running" } };
          }
        }
        const serverPrice = prices[action];
        if (price !== serverPrice) {
          return { data: null, error: { code: "P0003", message: "price_changed" } };
        }
        if (balance - reserved < price) {
          return { data: null, error: { code: "P0004", message: "insufficient" } };
        }
        const claim = randomUUID();
        reserved += price;
        ops.set(id, { id, userId, action, hash, price, state: "running", claim });
        return { data: { state: "running", claim }, error: null };
      }

      if (fn === "points_finish") {
        const id = String(params.p_id);
        const claim = String(params.p_claim);
        const success = Boolean(params.p_success);
        const op = ops.get(id);
        if (!op || op.claim !== claim || op.state !== "running") {
          return { data: null, error: { code: "P0001", message: "invalid_claim" } };
        }
        reserved -= op.price;
        if (success) {
          balance -= op.price;
          op.state = "succeeded";
          op.result = params.p_result;
        } else {
          op.state = "failed";
        }
        return { data: { ok: true }, error: null };
      }

      return { data: null, error: { code: "42883", message: "unknown_rpc" } };
    },
  };

  function getWallet(): Wallet {
    return {
      userId: initial.userId,
      balance,
      reserved,
      welcomeSeen: true,
      welcomePoints: 100,
      enabled: true,
      admin: false,
      lots: [],
      history: [],
      prices,
      packs: [],
      policy: { welcome: 100, validity_days: 365 },
    };
  }

  async function handleFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = String(input);
    if (url.includes("/api/points/status")) {
      return new Response(JSON.stringify({ enabled: true }), { status: 200 });
    }
    if (url.includes("/api/points")) {
      return new Response(JSON.stringify(getWallet()), { status: 200 });
    }
    if (url.includes("/api/ai")) {
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      const parsed = JSON.parse(bodyStr) as { task: "rewrite_cv" | "generate_letter"; context: string };
      const req = new Request("https://careerstudio.botsify.app/api/ai", {
        method: "POST",
        headers: init?.headers,
        body: bodyStr,
      });
      const inputHash = createHash("sha256").update(bodyStr).digest("hex");
      try {
        const result = await executePaidOperation({
          userId: initial.userId,
          request: req,
          action: parsed.task,
          inputHash,
          enabled: true,
          db: () => db,
          run: async () => {
            aiCalls[parsed.task] += 1;
            return await initial.aiRunner(parsed.task);
          },
        });
        return new Response(
          JSON.stringify({ data: result, operationId: req.headers.get("x-points-operation") }),
          { status: 200 },
        );
      } catch (err) {
        if (err instanceof PointsError) {
          return new Response(JSON.stringify({ error: { code: err.code, message: err.code } }), {
            status: err.status,
          });
        }
        return new Response(
          JSON.stringify({ error: { code: "provider_error", message: err instanceof Error ? err.message : "AI error" } }),
          { status: 503 },
        );
      }
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }

  return {
    handleFetch,
    db,
    ops,
    aiCalls,
    getBalance: () => balance,
    getReserved: () => reserved,
    setPrice: (action: PointAction, price: number) => {
      prices[action] = price;
    },
    deductFromOtherTab: (amount: number) => {
      balance -= amount;
    },
  };
}

describe("Server-layer partial-generation integration (authorizePointsBatch -> requestAI -> executePaidOperation)", () => {
  it("keeps succeeded CV, releases failed Letter reservation, and retries Letter alone without re-charging CV", async () => {
    let letterShouldFail = true;
    const harness = createServerHarness({
      userId: "user-partial-1",
      balance: 100,
      prices: { rewrite_cv: 10, generate_letter: 10 },
      aiRunner: async (task) => {
        if (task === "generate_letter" && letterShouldFail) {
          throw new Error("HTTP 503 provider overloaded");
        }
        return { text: task === "rewrite_cv" ? '{"title":"QA Engineer"}' : '{"letterText":"Dear Hiring Team,"}' };
      },
    });

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = harness.handleFetch as typeof fetch;

      const cvReq = { task: "rewrite_cv" as const, context: '{"offer":"QA"}', language: "en" as const };
      const letterReq = { task: "generate_letter" as const, context: '{"offer":"QA"}', language: "en" as const };

      // 1. Atomic client pre-authorization for both docs
      const grants = await authorizePointsBatch(
        [
          { key: "cv", action: "rewrite_cv", fingerprint: JSON.stringify(cvReq), expectedPrice: 10 },
          { key: "letter", action: "generate_letter", fingerprint: JSON.stringify(letterReq), expectedPrice: 10 },
        ],
        "fr",
        { expectedUserId: "user-partial-1" },
      );
      const opCvId = grants.cv.headers["X-Points-Operation"];
      const opLetterId = grants.letter.headers["X-Points-Operation"];

      // 2. Parallel dispatch through real requestAI -> real executePaidOperation
      const [cvRes, letterRes] = await Promise.allSettled([
        requestAI(cvReq, undefined, "fr", undefined, { preAuthorized: grants.cv }),
        requestAI(letterReq, undefined, "fr", undefined, { preAuthorized: grants.letter }),
      ]);

      assert.equal(cvRes.status, "fulfilled");
      assert.equal(letterRes.status, "rejected");
      assert.equal(harness.ops.get(opCvId)?.state, "succeeded");
      assert.equal(harness.ops.get(opLetterId)?.state, "failed");
      assert.equal(harness.getBalance(), 90, "Only the succeeded CV (10 pts) may be charged");
      assert.equal(harness.getReserved(), 0, "Failed Letter reservation must be released");

      const notice = formatGenerationFailureNotice({
        doc: "letter",
        hadExisting: false,
        otherDocSucceeded: true,
        rawReason: letterRes.status === "rejected" ? String(letterRes.reason?.message ?? "") : "",
        locale: "fr",
      });
      assert.equal(notice.headline, "CV enregistré. Lettre non générée.");
      assert.equal(notice.retryAction, "generate_letter");

      // 3. Idempotent replay of succeeded CV operation returns cached result with 0 extra AI calls or charges
      const replayRes = await executePaidOperation<{ text: string }>({
        userId: "user-partial-1",
        request: new Request("https://careerstudio.botsify.app/api/ai", {
          method: "POST",
          headers: grants.cv.headers,
        }),
        action: "rewrite_cv",
        inputHash: "any",
        enabled: true,
        db: () => harness.db,
        run: async () => {
          throw new Error("AI must NOT be re-invoked on succeeded operation replay");
        },
      });
      assert.equal(replayRes.text, '{"title":"QA Engineer"}');
      assert.equal(harness.getBalance(), 90);
      assert.equal(harness.aiCalls.rewrite_cv, 1);

      // 4. Retry ONLY the failed Letter (provider now recovers) -> charges 10 once, CV untouched
      letterShouldFail = false;
      const retryGrants = await authorizePointsBatch(
        [{ key: "letter", action: "generate_letter", fingerprint: JSON.stringify(letterReq), expectedPrice: 10 }],
        "fr",
        { expectedUserId: "user-partial-1" },
      );
      const retryRes = await requestAI(letterReq, undefined, "fr", undefined, { preAuthorized: retryGrants.letter });
      assert.equal(retryRes.text, '{"letterText":"Dear Hiring Team,"}');
      assert.equal(harness.getBalance(), 80);
      assert.equal(harness.getReserved(), 0);
      assert.equal(harness.aiCalls.rewrite_cv, 1, "CV must never be re-run when retrying Letter");
      assert.equal(harness.aiCalls.generate_letter, 2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("handles mid-flight server P0003 price change on CV while keeping succeeded Letter, then retries CV at new price", async () => {
    const harness = createServerHarness({
      userId: "user-partial-2",
      balance: 100,
      prices: { rewrite_cv: 10, generate_letter: 10 },
      aiRunner: async (task) => ({ text: `${task}-ok` }),
    });

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = harness.handleFetch as typeof fetch;

      const cvReq = { task: "rewrite_cv" as const, context: '{"offer":"MidFlight"}', language: "en" as const };
      const letterReq = { task: "generate_letter" as const, context: '{"offer":"MidFlight"}', language: "en" as const };

      const grants = await authorizePointsBatch(
        [
          { key: "cv", action: "rewrite_cv", fingerprint: JSON.stringify(cvReq), expectedPrice: 10 },
          { key: "letter", action: "generate_letter", fingerprint: JSON.stringify(letterReq), expectedPrice: 10 },
        ],
        "en",
        { expectedUserId: "user-partial-2" },
      );

      // Server tariff for CV shifts from 10 -> 15 right after client pre-auth
      harness.setPrice("rewrite_cv", 15);

      const [cvRes, letterRes] = await Promise.allSettled([
        requestAI(cvReq, undefined, "en", undefined, { preAuthorized: grants.cv }),
        requestAI(letterReq, undefined, "en", undefined, { preAuthorized: grants.letter }),
      ]);

      assert.equal(letterRes.status, "fulfilled");
      assert.equal(cvRes.status, "rejected");
      assert.equal(harness.getBalance(), 90);
      assert.equal(harness.getReserved(), 0);
      assert.equal(harness.aiCalls.generate_letter, 1);
      assert.equal(harness.aiCalls.rewrite_cv, 0);

      // Retry CV alone at confirmed new price 15
      const cvRetryGrants = await authorizePointsBatch(
        [{ key: "cv", action: "rewrite_cv", fingerprint: JSON.stringify(cvReq), expectedPrice: 15 }],
        "en",
        { expectedUserId: "user-partial-2" },
      );
      const cvRetry = await requestAI(cvReq, undefined, "en", undefined, { preAuthorized: cvRetryGrants.cv });
      assert.equal(cvRetry.text, "rewrite_cv-ok");
      assert.equal(harness.getBalance(), 75);
      assert.equal(harness.aiCalls.generate_letter, 1);
      assert.equal(harness.aiCalls.rewrite_cv, 1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("handles mid-flight spend from another tab: CV succeeds, Letter rejected with P0004 insufficient points", async () => {
    const harness = createServerHarness({
      userId: "user-partial-3",
      balance: 20,
      prices: { rewrite_cv: 10, generate_letter: 10 },
      aiRunner: async (task) => ({ text: `${task}-ok` }),
    });

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = harness.handleFetch as typeof fetch;

      const cvReq = { task: "rewrite_cv" as const, context: '{"offer":"RaceTab"}', language: "en" as const };
      const letterReq = { task: "generate_letter" as const, context: '{"offer":"RaceTab"}', language: "en" as const };

      const grants = await authorizePointsBatch(
        [
          { key: "cv", action: "rewrite_cv", fingerprint: JSON.stringify(cvReq), expectedPrice: 10 },
          { key: "letter", action: "generate_letter", fingerprint: JSON.stringify(letterReq), expectedPrice: 10 },
        ],
        "en",
        { expectedUserId: "user-partial-3" },
      );

      // Another tab spends 5 pts after pre-check (leaving 15 pts -> enough for CV 10, not both 20)
      harness.deductFromOtherTab(5);

      const cvRes = await requestAI(cvReq, undefined, "en", undefined, { preAuthorized: grants.cv });
      assert.equal(cvRes.text, "rewrite_cv-ok");
      await assert.rejects(
        () => requestAI(letterReq, undefined, "en", undefined, { preAuthorized: grants.letter }),
        /Insufficient points/i,
      );
      assert.equal(harness.getBalance(), 5);
      assert.equal(harness.getReserved(), 0);
      assert.equal(harness.aiCalls.rewrite_cv, 1);
      assert.equal(harness.aiCalls.generate_letter, 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
