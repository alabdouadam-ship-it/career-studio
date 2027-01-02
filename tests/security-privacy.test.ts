import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { minimizedCareerFacts, scrubPiiFromAiContext } from "../lib/career/facts.ts";
import { formatSafeLogFields, redactForLog } from "../lib/safe-log.ts";
import { buildSharedCv, detectFreeTextContactDetails, SHARE_PRESETS } from "../lib/career/sharing.ts";
import { EMPTY_DATA } from "../lib/career/types.ts";
import { deliverDeletionAdminAlert } from "../lib/privacy/deletion-alert.ts";
import { clearAccountLocalCopies } from "../lib/career/local-clear.ts";
import { RECOVERY_KEY_PREFIX } from "../lib/recovery.ts";
import { runAI, type AIConfig } from "../lib/ai/engine.ts";

test("SEC-02 minimizedCareerFacts strips personal contact PII for AI tasks", () => {
  const synthetic = {
    ...EMPTY_DATA,
    profile: {
      ...EMPTY_DATA.profile,
      name: "Alice Synthetic",
      title: "Project Manager",
      email: "alice.synthetic@example.test",
      phone: "+33 6 11 22 33 44",
      location: "Lyon, France",
      website: "https://alice-personal.example.test",
      linkedin: "https://linkedin.com/in/alice-synthetic",
      summary: "8 years leading B2B delivery.",
    },
    experiences: [
      {
        id: "e1",
        role: "Delivery Lead",
        company: "Atelier Quartz",
        location: "Lyon",
        startDate: "2020",
        endDate: "2024",
        current: false,
        description: "Led 6 engineers.",
        notes: "",
        skills: ["Agile"],
      },
    ],
  };

  for (const task of ["analyze_job", "rewrite_cv", "generate_letter", "prepare_interview", "review_experience", "name_application"] as const) {
    const serialized = JSON.stringify(minimizedCareerFacts(synthetic, task));
    assert.ok(!serialized.includes("alice.synthetic@example.test"), `${task} must not include email`);
    assert.ok(!serialized.includes("+33 6 11 22 33 44"), `${task} must not include phone`);
    assert.ok(!serialized.includes("alice-personal.example.test"), `${task} must not include website`);
    assert.ok(!serialized.includes("linkedin.com/in/alice-synthetic"), `${task} must not include linkedin`);
    assert.ok(serialized.includes("Delivery Lead"), `${task} keeps professional experience`);
  }

  assert.ok(!JSON.stringify(minimizedCareerFacts(synthetic, "analyze_job")).includes("Alice Synthetic"));
  assert.ok(JSON.stringify(minimizedCareerFacts(synthetic, "generate_letter")).includes("Alice Synthetic"));
});

test("P1-D scrubPiiFromAiContext enforces server-side scrubbing across primary & fallback providers while preserving metrics and extract_profile", async () => {
  const rawPayload = JSON.stringify({
    profile: {
      name: "Sami Synthetic",
      email: "sami@example.test",
      phone: "+33 6 98 76 54 32",
      website: "https://sami.example.test",
      linkedin: "https://www.linkedin.com/in/sami-synth",
      summary: "مهندس برمجيات (sami@example.test / 06 98 76 54 32). Contact: https://linkedin.com/in/sami-synth. Reduced runtime from > 1 s to 75 ms (-40%) in 2021-2024.",
    },
    experiences: [
      {
        id: "e1",
        role: "Ingénieur C++",
        description: "Portage Fortran vers C++11/14, norme ISO 27001, contact direct +33 6 98 76 54 32.",
      },
    ],
  });

  const scrubbed = scrubPiiFromAiContext(rawPayload, "analyze_job");
  assert.ok(!scrubbed.includes("sami@example.test"));
  assert.ok(!scrubbed.includes("98 76 54 32"));
  assert.ok(!scrubbed.includes("linkedin.com/in/sami-synth"));
  assert.ok(!scrubbed.includes("https://sami.example.test"));
  assert.ok(scrubbed.includes("75 ms"));
  assert.ok(scrubbed.includes("-40%"));
  assert.ok(scrubbed.includes("2021-2024"));
  assert.ok(scrubbed.includes("C++11/14"));
  assert.ok(scrubbed.includes("ISO 27001"));

  // extract_profile keeps user-supplied CV text intact by design
  assert.equal(scrubPiiFromAiContext(rawPayload, "extract_profile"), rawPayload);

  // Verify mock provider transport receives scrubbed payload on both primary (429) and fallback models
  const sentPayloads: string[] = [];
  const cfg: AIConfig = {
    provider: "gemini",
    model: "primary-model",
    fallbackModels: ["fallback-model"],
    apiKey: "fake-key",
    maxTokens: 1024,
    timeoutMs: 5000,
  };
  let calls = 0;
  await runAI(
    { task: "name_application", context: scrubbed },
    cfg,
    async (_url, init) => {
      calls += 1;
      sentPayloads.push(String(init?.body ?? ""));
      if (calls === 1) return Response.json({ error: { status: "RESOURCE_EXHAUSTED" } }, { status: 429 });
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"name":"Ingénieur C++"}' }] } }] });
    },
    async () => {},
  );
  assert.equal(sentPayloads.length, 2);
  for (const body of sentPayloads) {
    assert.ok(!body.includes("sami@example.test"));
    assert.ok(!body.includes("98 76 54 32"));
    assert.ok(!body.includes("linkedin.com/in/sami-synth"));
    assert.ok(body.includes("75 ms"));
  }
});

test("SEC-07 / P1-F redactForLog and formatSafeLogFields strip nested, multi-line secrets & PII", () => {
  const shareToken = "a".repeat(64);
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc1234567890xyz";
  const raw = `Line1: Provider error for alice@example.test\nLine2: phone +33 6 12 34 56 78\nLine3: Authorization: Bearer secretToken12345 key sk_test_1234567890abcdef AIzaSyDummyKeyValue1234567890 jwt ${jwt} token ${shareToken}`;
  const redacted = redactForLog(raw, 400);
  assert.ok(!redacted.includes("alice@example.test"));
  assert.ok(!redacted.includes("12 34 56 78"));
  assert.ok(!redacted.includes("secretToken12345"));
  assert.ok(!redacted.includes("sk_test_1234567890abcdef"));
  assert.ok(!redacted.includes("AIzaSyDummyKeyValue1234567890"));
  assert.ok(!redacted.includes(jwt));
  assert.ok(!redacted.includes(shareToken));
  assert.match(redacted, /\[REDACTED_EMAIL\]/);
  assert.match(redacted, /\[REDACTED_SECRET\]/);
  assert.match(redacted, /\[REDACTED_JWT\]/);
  assert.match(redacted, /\[REDACTED_TOKEN\]/);
  assert.match(redacted, /\[REDACTED_PHONE\]/);

  const nestedErr = new Error("Multi-line\nfailure for bob@example.test with Bearer tok_secret_987654321");
  const fields = formatSafeLogFields({ code: "provider_error", detail: nestedErr, count: 2 });
  assert.equal(fields.code, "provider_error");
  assert.equal(fields.count, 2);
  assert.ok(typeof fields.detail === "string" && !fields.detail.includes("bob@example.test") && !fields.detail.includes("tok_secret_987654321"));
});

test("P1-A deliverDeletionAdminAlert retries transient failures, logs redacted diagnostics, and targets /admin/purge", async () => {
  // 1. Immediate success
  const sent: Array<{ ctaPath: string; body: string }> = [];
  const ok = await deliverDeletionAdminAlert({
    action: "request",
    userId: "22222222-2222-4222-8222-222222222222",
    revision: 1,
    mode: "simulation",
    scheduledFor: "2027-02-01T00:00:00Z",
    send: async (p) => {
      sent.push({ ctaPath: p.ctaPath, body: p.body });
      return { ok: true, id: "msg-1" };
    },
  });
  assert.equal(ok.delivered, true);
  assert.equal(ok.attempts, 1);
  assert.equal(sent[0].ctaPath, "/admin/purge");

  // 2. Transient failure then retry succeeds
  let attempt = 0;
  const recovered = await deliverDeletionAdminAlert({
    action: "cancel",
    userId: "22222222-2222-4222-8222-222222222222",
    revision: 2,
    mode: "simulation",
    send: async () => {
      attempt += 1;
      if (attempt === 1) return { ok: false, reason: "http_503" };
      return { ok: true, id: "msg-2" };
    },
  });
  assert.equal(recovered.delivered, true);
  assert.equal(recovered.attempts, 2);

  // 3. Persistent failure logs safe fields without throwing
  const logged: Array<{ tag: string; fields: Record<string, unknown> }> = [];
  const failed = await deliverDeletionAdminAlert({
    action: "request",
    userId: "33333333-3333-4333-8333-333333333333",
    revision: 1,
    mode: "simulation",
    send: async () => {
      throw new Error("Upstream error for secret@example.test");
    },
    logger: (tag, fields) => logged.push({ tag, fields }),
  });
  assert.equal(failed.delivered, false);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].tag, "PRIVACY_DELETION_NOTIFY");
  assert.equal(logged[0].fields.userRef, "33333333");
});

test("P1-B clearAccountLocalCopies reports separate store outcomes, broadcasts across tabs, and isolates other accounts", async () => {
  function makeStorage(initial: Record<string, string>, failRemove = false): Storage {
    const map = new Map(Object.entries(initial));
    return {
      get length() { return map.size; },
      clear() { map.clear(); },
      getItem(k: string) { return map.has(k) ? map.get(k)! : null; },
      key(i: number) { return Array.from(map.keys())[i] ?? null; },
      removeItem(k: string) {
        if (failRemove) throw new Error("Quota/Storage blocked");
        map.delete(k);
      },
      setItem(k: string, v: string) { map.set(k, v); },
      [Symbol.iterator]() { return map.keys(); },
    } as unknown as Storage;
  }

  // Wrap keys via Proxy so Object.keys(storage) works like browser localStorage
  function browserLikeStorage(initial: Record<string, string>, failRemove = false): Storage {
    const base = makeStorage(initial, failRemove);
    return new Proxy(base, {
      ownKeys() {
        const keys: string[] = [];
        for (let i = 0; i < base.length; i += 1) {
          const k = base.key(i);
          if (k) keys.push(k);
        }
        return keys;
      },
      getOwnPropertyDescriptor(_target, prop) {
        if (typeof prop === "string" && base.getItem(prop) !== null) {
          return { enumerable: true, configurable: true, value: base.getItem(prop) };
        }
        return undefined;
      },
    });
  }

  const keyOwnerA = `${RECOVERY_KEY_PREFIX}draft-a`;
  const keyOwnerB = `${RECOVERY_KEY_PREFIX}draft-b`;
  const storage = browserLikeStorage({
    [keyOwnerA]: JSON.stringify({ id: "draft-a", owner: "owner-A", kind: "career", updatedAt: Date.now(), data: {} }),
    [keyOwnerB]: JSON.stringify({ id: "draft-b", owner: "owner-B", kind: "career", updatedAt: Date.now(), data: {} }),
  });

  let broadcasted = 0;
  const full = await clearAccountLocalCopies({
    ownerId: "owner-A",
    storage,
    clearVoice: async () => {},
    broadcast: () => { broadcasted += 1; },
  });
  assert.deepEqual(full, { draftsCleared: true, voiceCleared: true, ok: true });
  assert.equal(broadcasted, 1);
  assert.equal(storage.getItem(keyOwnerA), null, "owner-A draft removed");
  assert.ok(storage.getItem(keyOwnerB) !== null, "owner-B draft untouched");

  // Single-store failure (IndexedDB voice fails) -> partial, NEVER ok:true
  const partialVoice = await clearAccountLocalCopies({
    ownerId: "owner-A",
    storage,
    clearVoice: async () => { throw new Error("IDB blocked"); },
    broadcast: () => { broadcasted += 1; },
  });
  assert.deepEqual(partialVoice, { draftsCleared: true, voiceCleared: false, ok: false });

  // Single-store failure (localStorage remove fails) -> partial, NEVER ok:true
  const brokenStorage = browserLikeStorage(
    { [keyOwnerA]: JSON.stringify({ id: "draft-a", owner: "owner-A", kind: "career", updatedAt: Date.now(), data: {} }) },
    true,
  );
  const partialDrafts = await clearAccountLocalCopies({
    ownerId: "owner-A",
    storage: brokenStorage,
    clearVoice: async () => {},
  });
  assert.deepEqual(partialDrafts, { draftsCleared: false, voiceCleared: true, ok: false });
});

test("SEC-05 & SEC-06 / P2-C SHARE_PRESETS minimal omits contact & location fields and CvSharing defaults to minimal", () => {
  const data = {
    ...EMPTY_DATA,
    profile: {
      ...EMPTY_DATA.profile,
      name: "Alice Synthetic",
      email: "alice@example.test",
      phone: "+33 6 12 34 56 78",
      location: "Paris",
      website: "https://example.test",
      linkedin: "https://linkedin.com/in/alice",
      summary: "Contact me directly at alice@example.test or +33 6 12 34 56 78 for missions.",
    },
  };
  const snap = buildSharedCv(
    data,
    SHARE_PRESETS.minimal,
    { locale: "fr", theme: "cobalt", structure: "single", linkedinQr: true },
    null,
    "cv",
    "",
  );
  assert.equal(snap.profile.email, "");
  assert.equal(snap.profile.phone, "");
  assert.equal(snap.profile.location, "");
  assert.equal(snap.profile.website, "");
  assert.equal(snap.profile.linkedin, "");
  assert.equal(snap.linkedinQr, false);
  assert.deepEqual(detectFreeTextContactDetails(snap, SHARE_PRESETS.minimal), ["email", "phone"]);

  const cvSharingSrc = readFileSync(new URL("../components/cv-sharing.tsx", import.meta.url), "utf8");
  assert.match(cvSharingSrc, /useState\(SHARE_PRESETS\.minimal\)/);
  assert.match(cvSharingSrc, /Champs qui seront publiés/);
});

test("P0-B next.config.ts defines exact security header values and deletion route uses deliverDeletionAdminAlert", () => {
  const nextConfig = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
  assert.match(nextConfig, /key:\s*"X-Content-Type-Options",\s*value:\s*"nosniff"/);
  assert.match(nextConfig, /key:\s*"X-Frame-Options",\s*value:\s*"DENY"/);
  assert.match(nextConfig, /key:\s*"Referrer-Policy",\s*value:\s*"strict-origin-when-cross-origin"/);
  assert.match(nextConfig, /key:\s*"Permissions-Policy",\s*value:\s*"camera=\(\), geolocation=\(\), microphone=\(self\)"/);
  assert.match(nextConfig, /key:\s*"Strict-Transport-Security",\s*value:\s*"max-age=31536000; includeSubDomains"/);
  assert.match(nextConfig, /key:\s*"Content-Security-Policy"[\s\S]*?frame-ancestors 'none'[\s\S]*?object-src 'none'/);

  const deletionRoute = readFileSync(new URL("../app/api/privacy/deletion/route.ts", import.meta.url), "utf8");
  assert.match(deletionRoute, /deliverDeletionAdminAlert/);
  assert.match(deletionRoute, /ACCOUNT_PURGE_ENABLED === "true"/);
});

test("B0-01/B0-02/B0-04 privacy policy names Mistral AI, fixes domain typo, enforces L221-28 checkout waiver, and gates simulation banner", () => {
  const privacyPage = readFileSync(new URL("../app/privacy/page.tsx", import.meta.url), "utf8");
  assert.match(privacyPage, /Mistral AI/);
  assert.match(privacyPage, /Google Gemini/);
  assert.doesNotMatch(privacyPage, /OpenAI, Anthropic \(Claude\) ou DeepSeek/);
  assert.match(privacyPage, /30 jours/);

  const defaultsSrc = readFileSync(new URL("../lib/privacy-defaults.ts", import.meta.url), "utf8");
  assert.match(defaultsSrc, /https:\/\/careerstudio\.botsify\.app/);
  assert.doesNotMatch(defaultsSrc, /boostify/);
  assert.match(defaultsSrc, /Mistral AI/);

  const termsPage = readFileSync(new URL("../app/terms/page.tsx", import.meta.url), "utf8");
  assert.match(termsPage, /L221-18/);
  assert.match(termsPage, /L221-28/);

  const checkoutRoute = readFileSync(new URL("../app/api/stripe/checkout/route.ts", import.meta.url), "utf8");
  assert.match(checkoutRoute, /termsAccepted:\s*z\.literal\(true\)/);
  assert.match(checkoutRoute, /terms_version_changed/);
  assert.match(checkoutRoute, /withdrawal_waiver_required/);

  const stripeLib = readFileSync(new URL("../lib/stripe.ts", import.meta.url), "utf8");
  assert.match(stripeLib, /metadata\[withdrawal_waiver_accepted\]/);
  assert.match(stripeLib, /metadata\[withdrawal_waiver_accepted_at\]/);

  const walletSrc = readFileSync(new URL("../components/points-wallet.tsx", import.meta.url), "utf8");
  assert.match(walletSrc, /termsAccepted:\s*true/);
  assert.match(walletSrc, /withdrawalWaiverAccepted:/);

  const termsConfigSrc = readFileSync(new URL("../lib/legal/terms-config.ts", import.meta.url), "utf8");
  assert.match(termsConfigSrc, /L221-28/);

  const deletionUi = readFileSync(new URL("../components/account-deletion.tsx", import.meta.url), "utf8");
  assert.match(deletionUi, /state && state\.mode !== "enabled"/);
  assert.match(deletionUi, /state\?\.mode === "enabled"/);
  assert.doesNotMatch(deletionUi, /politique finalis[ée]e|final policy/i);
});
