import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createWalletCache,
  StaleWalletResponseError,
  WalletUnauthorizedError,
} from "../lib/points/wallet-cache.ts";
import { clearAccountLocalCopies } from "../lib/career/local-clear.ts";
import { RECOVERY_KEY_PREFIX } from "../lib/recovery.ts";
import { executePaidOperation, type PointsRpcDb } from "../lib/points/paid-operation.ts";
import { runAI, type AIConfig } from "../lib/ai/engine.ts";
import { redactForLog } from "../lib/safe-log.ts";
import { makeWordDocument } from "../lib/word-export.ts";
import type { Wallet } from "../lib/points/catalog.ts";

function makeWallet(userId: string, balance: number): Wallet {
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
      analyze_job: 10,
      rewrite_cv: 10,
      generate_letter: 10,
      extract_profile: 25,
      prepare_interview: 10,
      interview_report: 5,
      structure_experience: 5,
      regenerate_experience: 3,
      review_experience: 3,
      contextualize_transcript: 0,
      transcribe: 1,
      recruiter_draft_job: 10,
      recruiter_match_cv: 10,
    },
    packs: [],
    policy: { welcome: 100, validity_days: 90, purchased_validity_days: 300 },
  };
}

function makeMemoryStorage(): Storage {
  const backing: Record<string, string> = {};
  return new Proxy(backing as unknown as Storage, {
    get(_target, prop) {
      if (prop === "length") return Object.keys(backing).length;
      if (prop === "clear") return () => { for (const k of Object.keys(backing)) delete backing[k]; };
      if (prop === "getItem") return (k: string) => (k in backing ? backing[k] : null);
      if (prop === "key") return (i: number) => Object.keys(backing)[i] ?? null;
      if (prop === "removeItem") return (k: string) => { delete backing[k]; };
      if (prop === "setItem") return (k: string, v: string) => { backing[k] = String(v); };
      return backing[String(prop)];
    },
    ownKeys() {
      return Object.keys(backing);
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === "string" && prop in backing) {
        return { enumerable: true, configurable: true, value: backing[prop] };
      }
      return undefined;
    },
  });
}

test("A5: two-tab account switch drops stale Account A responses, clears local recovery & voice, and isolates Account B", async () => {
  let resolveSlowA!: (val: { status: number; ok: boolean; json: () => Promise<Wallet> }) => void;
  let fetchCount = 0;

  const cache = createWalletCache(() => {
    fetchCount += 1;
    if (fetchCount === 1) {
      return new Promise((resolve) => {
        resolveSlowA = resolve;
      });
    }
    if (fetchCount === 2) {
      return Promise.resolve({
        status: 200,
        ok: true,
        json: async () => makeWallet("user-b", 200),
      });
    }
    return Promise.resolve({
      status: 401,
      ok: false,
      json: async () => makeWallet("expired", 0),
    });
  });

  // 1. Account A starts a slow wallet fetch (Tab 1)
  const pendingA = cache.fetchLatest();

  // 2. Account A signs out (Tab 2) -> clear() advances epoch & wipes local recovery + voice
  const storage = makeMemoryStorage();
  storage.setItem(`${RECOVERY_KEY_PREFIX}profile:user-a`, JSON.stringify({ owner: "user-a", savedAt: Date.now(), data: { name: "Alice Secret" } }));
  storage.setItem(`${RECOVERY_KEY_PREFIX}profile:user-b`, JSON.stringify({ owner: "user-b", savedAt: Date.now(), data: { name: "Bob Clean" } }));
  const clearedVoiceOwners: string[] = [];
  let broadcastCount = 0;

  const clearRes = await clearAccountLocalCopies({
    ownerId: "user-a",
    storage,
    clearVoice: async (ownerId) => { clearedVoiceOwners.push(ownerId); },
    broadcast: () => { broadcastCount += 1; },
  });
  cache.clear();

  assert.equal(clearRes.ok, true);
  assert.deepEqual(clearedVoiceOwners, ["user-a"]);
  assert.equal(broadcastCount, 1);
  assert.equal(storage.getItem(`${RECOVERY_KEY_PREFIX}profile:user-a`), null, "Account A recovery draft must be wiped");
  assert.ok(storage.getItem(`${RECOVERY_KEY_PREFIX}profile:user-b`), "Account B recovery draft must remain untouched");

  // 3. Account B signs in and loads wallet
  const walletB = await cache.fetchLatest();
  assert.equal(walletB.userId, "user-b");
  assert.equal(walletB.balance, 200);

  // 4. Delayed Account A response arrives AFTER Account B is active -> MUST be rejected as stale
  resolveSlowA({
    status: 200,
    ok: true,
    json: async () => makeWallet("user-a", 9999),
  });
  await assert.rejects(() => pendingA, StaleWalletResponseError);
  assert.equal(cache.getCached()?.userId, "user-b", "Account A delayed response must never overwrite Account B");
  assert.equal(cache.getCached()?.balance, 200);

  // 5. Session expiry (HTTP 401) immediately clears cached wallet and emits unauthorized
  const events: string[] = [];
  const unsub = cache.subscribe((ev) => events.push(ev.kind));
  await assert.rejects(() => cache.fetchLatest(true), WalletUnauthorizedError);
  unsub();
  assert.equal(cache.getCached(), null);
  assert.ok(events.includes("unauthorized"));
});

test("A7: primary failover, all-providers-down reservation release, offline Word export, and secret/PII log redaction", async () => {
  // 1. Primary provider fails (503) -> automatic failover to fallback model succeeds
  const cfg: AIConfig = {
    provider: "gemini",
    model: "primary-model",
    fallbackModels: ["fallback-model"],
    apiKey: "sk-test-secret-key",
    maxTokens: 512,
    timeoutMs: 5000,
  };
  let calls = 0;
  const failoverOut = await runAI(
    { task: "name_application", context: '{"offer":"QA Engineer"}' },
    cfg,
    async () => {
      calls += 1;
      if (calls === 1) return Response.json({ error: { message: "unavailable" } }, { status: 503 });
      return Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"name":"QA Engineer"}' }] } }],
      });
    },
    async () => {},
  );
  assert.equal(calls, 2);
  assert.match(failoverOut.text, /QA Engineer/);

  // 2. All providers down -> executePaidOperation releases points reservation (balance restored, reserved = 0)
  let balance = 50;
  let reserved = 0;
  let finishedSuccess: boolean | null = null;
  const opId = randomUUID();
  const db: PointsRpcDb = {
    async rpc(fn, params) {
      if (fn === "points_reserve") {
        reserved += Number(params.p_price);
        return { data: { state: "reserved", claim: "claim-1" }, error: null };
      }
      if (fn === "points_finish") {
        reserved -= 10;
        finishedSuccess = Boolean(params.p_success);
        if (finishedSuccess) balance -= 10;
        return { data: { ok: true }, error: null };
      }
      return { data: null, error: { code: "42883", message: "unknown" } };
    },
  };

  await assert.rejects(() =>
    executePaidOperation({
      userId: "user-resilience",
      request: new Request("https://careerstudio.botsify.app/api/ai", {
        method: "POST",
        headers: { "x-points-operation": opId, "x-points-price": "10" },
      }),
      action: "rewrite_cv",
      inputHash: "hash-all-down",
      enabled: true,
      db: () => db,
      run: async () => {
        throw new Error("All AI providers unavailable");
      },
    }),
  );
  assert.equal(finishedSuccess, false, "Reservation must be released when all providers fail");
  assert.equal(balance, 50, "Balance must remain untouched when all providers fail");
  assert.equal(reserved, 0, "Reserved points must return to 0");

  // 3. Offline Word export works with zero AI providers
  const docxBlob = await makeWordDocument(
    [
      { text: "Alice Synthetic — QA Engineer", kind: "title" },
      { text: "Summary", kind: "heading" },
      { text: "Manual summary preserved offline.", kind: "bullet" },
    ],
    "en",
  );
  const docx = Buffer.from(await docxBlob.arrayBuffer());
  assert.ok(docx.byteLength > 2000, "Offline Word export must produce valid DOCX bytes");

  // 4. Log redaction strips bearer tokens, share tokens, API keys, emails, and phones
  const sensitive =
    "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig | key=sk_test_1234567890abcdef | token=https://careerstudio.botsify.app/cv/" +
    "a".repeat(64) +
    " | email=alice@example.test | phone=+33 6 12 34 56 78";
  const safe = redactForLog(sensitive);
  assert.doesNotMatch(safe, /eyJhbGciOi/);
  assert.doesNotMatch(safe, /sk_test_1234567890abcdef/);
  assert.doesNotMatch(safe, /alice@example\.test/);
  assert.doesNotMatch(safe, /12 34 56 78/);
});
