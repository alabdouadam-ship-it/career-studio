import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  deliverDeletionAdminAlert,
  retryPendingDeletionAlerts,
  type DeletionAlertRecord,
  type DeletionAlertStore,
  type RequestCurrentness,
} from "../lib/privacy/deletion-alert.ts";
import { buildLetterWordBlocks, detectLetterHeaderPresence, makeWordDocument } from "../lib/word-export.ts";
import {
  findUnsupportedFrequencyClaims,
  formatFrenchOrdinalDate,
  preserveSummaryComparators,
} from "../lib/ai/content-guard.ts";
import { classifyEligibilityEvidence, normalizeEligibilityConfirmations } from "../lib/ai/eligibility.ts";
import { formatDirectPricingReply, isPurePricingQuestion } from "../lib/support-faq.ts";

/**
 * Real-semantics in-memory store mirroring the Postgres RPCs:
 * - claimForRetry only succeeds from pending/failed or expired processing lease -> sets processing + leaseToken.
 * - finish (markDelivered/markFailed) requires matching leaseToken when row is processing (fencing!).
 * - recordPending never resets an active processing lease or delivered row.
 */
function createLeasedAlertStore(args: {
  getCurrentness: (entry: { userId: string; revision: number; action: "request" | "cancel" }) => RequestCurrentness;
}) {
  const rows = new Map<string, DeletionAlertRecord & { leaseExpiresAtMs?: number | null }>();
  const key = (e: { userId: string; revision: number; action: string }) => `${e.userId}:${e.revision}:${e.action}`;

  const store: DeletionAlertStore = {
    async recordPending(entry) {
      if (entry.action === "cancel") {
        for (const [k, r] of rows) {
          if (r.userId === entry.userId && r.revision < entry.revision && ["pending", "failed", "processing"].includes(r.status)) {
            rows.set(k, { ...r, status: "superseded", leaseOwner: null, leaseToken: null, leaseExpiresAtMs: null });
          }
        }
      }
      const k = key(entry);
      const existing = rows.get(k);
      if (existing && (existing.status === "processing" || existing.status === "delivered")) {
        return;
      }
      rows.set(k, { ...entry, status: "pending", attempts: existing?.attempts ?? 0, lastError: null });
    },
    async claimForRetry(entry, owner, leaseToken, leaseSeconds = 120) {
      const k = key(entry);
      const row = rows.get(k);
      if (!row) return "rejected";
      const now = Date.now();
      const expired = row.status === "processing" && (!row.leaseExpiresAtMs || row.leaseExpiresAtMs < now);
      if (row.status === "pending" || row.status === "failed" || expired) {
        rows.set(k, {
          ...row,
          status: "processing",
          leaseOwner: owner,
          leaseToken,
          leaseExpiresAtMs: now + leaseSeconds * 1000,
        });
        return "claimed";
      }
      return "rejected";
    },
    async markDelivered(entry) {
      const k = key(entry);
      const row = rows.get(k);
      if (!row) return false;
      if (entry.leaseToken && (row.status !== "processing" || row.leaseToken !== entry.leaseToken)) {
        return false;
      }
      rows.set(k, {
        ...row,
        status: "delivered",
        attempts: entry.attempts,
        lastError: null,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAtMs: null,
      });
      return true;
    },
    async markFailed(entry) {
      const k = key(entry);
      const row = rows.get(k);
      if (!row) return false;
      if (entry.leaseToken && (row.status !== "processing" || row.leaseToken !== entry.leaseToken)) {
        return false;
      }
      rows.set(k, {
        ...row,
        status: "failed",
        attempts: entry.attempts,
        lastError: entry.reason,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAtMs: null,
      });
      return true;
    },
    async markSuperseded(entry) {
      const k = key(entry);
      const row = rows.get(k);
      if (!row) return false;
      rows.set(k, { ...row, status: "superseded", leaseOwner: null, leaseToken: null, leaseExpiresAtMs: null });
      return true;
    },
    async listPendingOrFailed(limit) {
      const now = Date.now();
      return Array.from(rows.values())
        .filter((r) => r.status === "pending" || r.status === "failed" || (r.status === "processing" && (!r.leaseExpiresAtMs || r.leaseExpiresAtMs < now)))
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },
    async isRequestStillCurrent(entry) {
      return args.getCurrentness(entry);
    },
  };

  return { store, rows };
}

test("P1-OUTBOX: Concurrent barrier workers with real lease semantics send once, fence stale writers, and never supersede on transient read error", async () => {
  let readAttempts = 0;
  let forceUnavailable = true;
  const { store, rows } = createLeasedAlertStore({
    getCurrentness: () => {
      readAttempts += 1;
      return forceUnavailable ? "unavailable" : "current";
    },
  });

  const userId = "66666666-6666-4666-8666-666666666666";
  await store.recordPending({ userId, revision: 1, action: "request", mode: "simulation" });
  await store.markFailed({ userId, revision: 1, action: "request", attempts: 1, reason: "timeout" });

  // 1. Transient read error ("unavailable") MUST NOT supersede the alert!
  const logs: Array<{ tag: string; fields: Record<string, unknown> }> = [];
  const firstRun = await retryPendingDeletionAlerts({
    store,
    send: async () => ({ ok: true, id: "should-not-send-yet" }),
    logger: (tag, fields) => logs.push({ tag, fields }),
  });
  assert.equal(firstRun.unavailable, 1);
  assert.equal(firstRun.superseded, 0);
  assert.equal(rows.get(`${userId}:1:request`)?.status, "failed");
  assert.equal(logs[0]?.tag, "PRIVACY_DELETION_ALERT_CHECK");

  // 2. DB recovers ("current"): 2 concurrent workers race with a barrier before send -> ONLY 1 claims & sends!
  forceUnavailable = false;
  let releaseBarrier!: () => void;
  const barrier = new Promise<void>((r) => { releaseBarrier = r; });
  let sendCalls = 0;
  const seenIdempotencyKeys: string[] = [];

  const send = async (payload: { idempotencyKey: string }) => {
    sendCalls += 1;
    seenIdempotencyKeys.push(payload.idempotencyKey);
    await barrier;
    return { ok: true as const, id: "mail-1" };
  };

  const p1 = retryPendingDeletionAlerts({ store, send, workerOwner: "w1" });
  const p2 = retryPendingDeletionAlerts({ store, send, workerOwner: "w2" });
  // Give both workers time to race on claimForRetry before releasing barrier
  await new Promise((r) => setTimeout(r, 20));
  releaseBarrier();

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(sendCalls, 1, "Only one concurrent worker may send");
  assert.equal(r1.delivered + r2.delivered, 1);
  assert.equal(rows.get(`${userId}:1:request`)?.status, "delivered");
  assert.equal(seenIdempotencyKeys[0], `deletion-alert:${userId}:1:request`);
  assert.ok(readAttempts >= 2);

  // 3. Stale worker fencing: cannot overwrite a delivered row or active newer lease
  const staleOverwrite = await store.markFailed({
    userId,
    revision: 1,
    action: "request",
    attempts: 2,
    reason: "stale_error",
    leaseToken: "00000000-0000-4000-8000-000000000000",
  });
  assert.equal(staleOverwrite, false);
  assert.equal(rows.get(`${userId}:1:request`)?.status, "delivered");

  // Verify lib/email.ts forwards Idempotency-Key header
  const emailSrc = readFileSync(resolve(process.cwd(), "lib/email.ts"), "utf8");
  assert.match(emailSrc, /Idempotency-Key/);
});

test("P1-WORD: buildLetterWordBlocks handles partial headers (name-only, email-only, full, and explicit opt-out) without duplication", async () => {
  const profile = {
    name: "Camille Synth",
    email: "camille@example.test",
    phone: "+33 6 12 34 56 78",
    location: "Tours, France",
  };

  // Case 1: Name-only embedded letter (exact Atelier Nacre 75 bug!) -> email, phone, location added ONCE, name NOT duplicated
  const nameOnlyLetter =
    "Camille Synth\n\nTours, le 1er janvier 2027\n\nObjet : Candidature\n\nMadame, Monsieur,\n\nJe soumets ma candidature.";
  const presence1 = detectLetterHeaderPresence(nameOnlyLetter, profile);
  assert.equal(presence1.hasName, true);
  assert.equal(presence1.hasEmail, false);
  assert.equal(presence1.hasPhone, false);
  assert.deepEqual(presence1.missingContactFields, ["email", "phone", "location"]);

  const blocks1 = buildLetterWordBlocks(nameOnlyLetter, profile);
  const text1 = JSON.stringify(blocks1);
  assert.equal((text1.match(/Camille Synth/g) ?? []).length, 1);
  assert.equal((text1.match(/camille@example\.test/g) ?? []).length, 1);
  assert.equal((text1.match(/\+33 6 12 34 56 78/g) ?? []).length, 1);
  const docx1 = await makeWordDocument(blocks1, "fr");
  assert.ok(docx1.size > 0);

  // Case 2: Email-only embedded letter -> name & phone added ONCE, email NOT duplicated
  const emailOnlyLetter =
    "camille@example.test\n\nObjet : Candidature\n\nMadame, Monsieur,\n\nCorps de la lettre.";
  const blocks2 = buildLetterWordBlocks(emailOnlyLetter, profile);
  const text2 = JSON.stringify(blocks2);
  assert.equal((text2.match(/Camille Synth/g) ?? []).length, 1);
  assert.equal((text2.match(/camille@example\.test/g) ?? []).length, 1);
  assert.equal((text2.match(/\+33 6 12 34 56 78/g) ?? []).length, 1);

  // Case 3: Complete embedded header -> zero duplicates
  const fullHeaderLetter =
    "Camille Synth\ncamille@example.test · +33 6 12 34 56 78 · Tours, France\n\nObjet : Candidature\n\nMadame, Monsieur,\n\nCorps.";
  const blocks3 = buildLetterWordBlocks(fullHeaderLetter, profile);
  const text3 = JSON.stringify(blocks3);
  assert.equal((text3.match(/Camille Synth/g) ?? []).length, 1);
  assert.equal((text3.match(/camille@example\.test/g) ?? []).length, 1);
  assert.equal((text3.match(/\+33 6 12 34 56 78/g) ?? []).length, 1);

  // Case 4: User explicitly opts out of adding missing email/phone/location -> excluded fields stay ABSENT
  const blocks4 = buildLetterWordBlocks(nameOnlyLetter, profile, {
    includeEmail: false,
    includePhone: false,
    includeLocation: false,
  });
  const text4 = JSON.stringify(blocks4);
  assert.equal(text4.includes("camille@example.test"), false);
  assert.equal(text4.includes("+33 6 12 34 56 78"), false);
});

test("P1-CONTENT: 3 synthetic eligibility cases (FR/EN), multi-deadline matching, French 1er date, comparator preservation, and frequency audit", () => {
  // 3 synthetic cases in FR & EN
  assert.equal(
    classifyEligibilityEvidence({
      profileText: "Certifications : ISTQB Foundation obtenue en 2025.",
      credentialName: "ISTQB Foundation",
      registrationInsufficient: true,
    }),
    "certified",
  );
  assert.equal(
    classifyEligibilityEvidence({
      profileText: "ISTQB Foundation — inscrit à l’examen prévu en février 2028.",
      credentialName: "ISTQB Foundation",
      registrationInsufficient: true,
    }),
    "registration_only",
  );
  assert.equal(
    classifyEligibilityEvidence({
      profileText: "Expérience en SQL et tests unitaires sur DR.",
      credentialName: "ISTQB Foundation",
      registrationInsufficient: true,
    }),
    "undocumented",
  );
  assert.equal(
    classifyEligibilityEvidence({
      profileText: "ISTQB Foundation — registered for the exam in Q1 2028.",
      credentialName: "ISTQB Foundation",
      registrationInsufficient: true,
    }),
    "registration_only",
  );

  // Multi-certification, multi-deadline offer: each question keeps its OWN deadline!
  const multiOffer =
    "Certification ISTQB Foundation obligatoire au plus tard le 15 mars 2028, avant la prise de poste. Une inscription à l’examen ne suffit pas. Habilitation RGPD Niveau 2 obligatoire au plus tard le 1er septembre 2028.";
  const multiNormalized = normalizeEligibilityConfirmations(
    [
      "Détenez-vous déjà la certification ISTQB Foundation ou prévoyez-vous une date de passage ?",
      "Détenez-vous déjà l’habilitation RGPD Niveau 2 ou prévoyez-vous une date de passage ?",
    ],
    multiOffer,
    "fr",
  );
  assert.match(multiNormalized[0], /15 mars 2028/);
  assert.doesNotMatch(multiNormalized[0], /septembre 2028/);
  assert.match(multiNormalized[1], /1er septembre 2028/);
  assert.doesNotMatch(multiNormalized[1], /15 mars 2028/);

  // French 1er ordinal date formatting
  assert.equal(formatFrenchOrdinalDate("Tours, le 1 janvier 2027"), "Tours, le 1er janvier 2027");
  assert.equal(formatFrenchOrdinalDate("au plus tard le 15 mars 2028"), "au plus tard le 15 mars 2028");

  // Comparator preservation in CV summary
  const restoredSummary = preserveSummaryComparators(
    "Développeur ayant conçu un logiciel utilisé par 70 000 personnes.",
    [{ description: "Logiciel DR utilisé par plus de 70 000 personnes pour le calcul de l’IR et de l’IFI." }],
    "fr",
  );
  assert.match(restoredSummary, /plus de 70 000/);

  // Frequency cross-role audit: flags SQL + quotidiennement when daily belongs only to support role, passes when swapped
  const experiencesSupportDaily = [
    { role: "Support", company: "OrgA", description: "Support technique quotidien auprès des développeurs." },
    { role: "Ingénieur", company: "EIC", description: "Tests unitaires et requêtes SQL sur le calcul IR/IFI." },
  ];
  const badLetter = "Cette expérience chez EIC m’a conduit à manipuler quotidiennement des requêtes SQL approfondies.";
  const flagged = findUnsupportedFrequencyClaims(badLetter, experiencesSupportDaily);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].tool, "SQL");

  const experiencesSqlDaily = [
    { role: "Support", company: "OrgA", description: "Support technique auprès des développeurs." },
    { role: "Ingénieur", company: "EIC", description: "Manipulation quotidienne de requêtes SQL sur le calcul IR/IFI." },
  ];
  assert.equal(findUnsupportedFrequencyClaims(badLetter, experiencesSqlDaily).length, 0);
});

test("P2-SUPPORT: Pure pricing questions get ultra-concise account-accurate replies with zero unrelated disclaimers", () => {
  assert.equal(isPurePricingQuestion("كم نقطة يكلف تحليل عرض واحد؟"), true);
  assert.equal(isPurePricingQuestion("كم نقطة يكلف تحليل عرض واحد؟ وكم التكلفة الإجمالية مع توليد السيرة والخطاب؟"), true);
  assert.equal(isPurePricingQuestion("هل تضمنون عدم اختلاق أرقام؟ وكم نقطة يكلف التحليل؟"), false);

  const bundle = formatDirectPricingReply(
    "كم نقطة يكلف تحليل عرض واحد؟ وكم التكلفة الإجمالية مع توليد السيرة والخطاب؟",
    "fr",
    { prices: { analyze_job: 10, rewrite_cv: 10, generate_letter: 10 } },
  );
  assert.equal(bundle, "يكلف تحليل العرض 10 نقاط، وإعداد السيرة والخطاب معًا 20 نقطة، بإجمالي 30 نقطة حسب سعر حسابك الحالي.");

  const single = formatDirectPricingReply(
    "كم نقطة يكلف تحليل عرض واحد؟",
    "fr",
    { prices: { analyze_job: 10 } },
  );
  assert.equal(single, "تحليل عرض واحد يكلف 10 نقاط حسب سعر حسابك الحالي.");
});

// Keep deliverDeletionAdminAlert imported/tested directly with idempotencyKey
test("P1-OUTBOX: deliverDeletionAdminAlert attaches stable idempotencyKey to payload", async () => {
  let capturedKey = "";
  const res = await deliverDeletionAdminAlert({
    action: "request",
    userId: "77777777-7777-4777-8777-777777777777",
    revision: 4,
    mode: "simulation",
    send: async (payload) => {
      capturedKey = payload.idempotencyKey;
      return { ok: true, id: "ok" };
    },
  });
  assert.equal(res.delivered, true);
  assert.equal(capturedKey, "deletion-alert:77777777-7777-4777-8777-777777777777:4:request");
});
