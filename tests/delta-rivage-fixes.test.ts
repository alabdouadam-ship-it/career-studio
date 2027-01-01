import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normalizeVoiceExperienceDates } from "../lib/career/voice-dates.ts";
import { buildPrompt } from "../lib/ai/engine.ts";
import {
  deliverDeletionAdminAlert,
  retryPendingDeletionAlerts,
  type DeletionAlertRecord,
  type DeletionAlertStore,
} from "../lib/privacy/deletion-alert.ts";
import { buildSupportKnowledgePrompt } from "../lib/support-faq.ts";
import { applicationFromRow, applicationToRow, emptyApplication } from "../lib/career/applications.ts";
import { buildLetterWordBlocks, makeWordDocument } from "../lib/word-export.ts";
import { EMPTY_DATA } from "../lib/career/types.ts";
import { buildSharedCv, SAFE_DEFAULT_SHARE_OPTIONS, SHARE_PRESETS } from "../lib/career/sharing.ts";
import { clearAccountLocalCopies } from "../lib/career/local-clear.ts";

function baseDraft(overrides: Partial<Parameters<typeof normalizeVoiceExperienceDates>[0]> = {}) {
  return {
    role: "Employé de librairie",
    company: "Librairie Alep",
    location: "Alep",
    startDate: "2020",
    endDate: "",
    current: false,
    description: "Aidé les clients à trouver des livres.",
    skills: [],
    notes: "",
    confirmations: [],
    ...overrides,
  };
}

test("P1-AI-1: normalizeVoiceExperienceDates enforces bare-year, start-only, end-only, same-year, and Arabic B control across AR/FR/EN", () => {
  // Arabic B control input (explicitly forbids start/end dates)
  const arB = normalizeVoiceExperienceDates(
    baseDraft({ startDate: "2020", endDate: "", current: true }),
    "كنت موظف بمحل كتب في حلب خلال 2020، لكن ما بعرف إن كنت بدأت قبلها أو خلصت بعدها. لا تحط تاريخ بداية ولا نهاية. ساعدت الزباين يلاقوا الكتب.",
    "fr",
  );
  assert.equal(arB.startDate, "");
  assert.equal(arB.endDate, "");
  assert.equal(arB.current, false);
  assert.match(arB.notes, /2020/);
  assert.ok((arB.confirmations ?? []).length >= 1);

  // Bare working year in Arabic, French, English -> both empty, year preserved in notes
  for (const transcript of [
    "عملت خلال 2020 في متجر كتب",
    "J'ai travaillé pendant 2020 dans une librairie.",
    "I worked during 2020 at a bookshop.",
  ]) {
    const res = normalizeVoiceExperienceDates(baseDraft({ startDate: "2020", endDate: "2020", current: false }), transcript, "fr");
    assert.equal(res.startDate, "", transcript);
    assert.equal(res.endDate, "", transcript);
    assert.equal(res.current, false, transcript);
    assert.match(res.notes, /2020/, transcript);
  }

  // Start-only in Arabic, French, English -> startDate kept, endDate empty, current false
  for (const transcript of [
    "بدأت عام 2020 في شركة تقنية",
    "J'ai commencé en 2020 chez Acme.",
    "I started in 2020 at Acme.",
  ]) {
    const res = normalizeVoiceExperienceDates(baseDraft({ startDate: "2020", endDate: "2021", current: true }), transcript, "fr");
    assert.equal(res.startDate, "2020", transcript);
    assert.equal(res.endDate, "", transcript);
    assert.equal(res.current, false, transcript);
  }

  // End-only in Arabic, French, English -> startDate empty, endDate kept, current false
  for (const transcript of [
    "انتهيت عام 2020 من العمل هناك",
    "J'ai terminé en 2020.",
    "I finished in 2020.",
  ]) {
    const res = normalizeVoiceExperienceDates(baseDraft({ startDate: "2020", endDate: "2020", current: false }), transcript, "fr");
    assert.equal(res.startDate, "", transcript);
    assert.equal(res.endDate, "2020", transcript);
    assert.equal(res.current, false, transcript);
  }

  // Explicit started and ended in same year -> both kept, current false
  for (const transcript of [
    "بدأت وانتهيت عام 2020 في المشروع",
    "J'ai commencé et terminé en 2020.",
    "I started and ended in 2020.",
  ]) {
    const res = normalizeVoiceExperienceDates(baseDraft({ startDate: "2020", endDate: "2020", current: true }), transcript, "fr");
    assert.equal(res.startDate, "2020", transcript);
    assert.equal(res.endDate, "2020", transcript);
    assert.equal(res.current, false, transcript);
  }

  // Month uncertainty strips invented month
  const uncertainMonth = normalizeVoiceExperienceDates(
    baseDraft({ startDate: "mars 2022", endDate: "", current: false }),
    "بدأت سنة 2022، مش متذكر الشهر",
    "fr",
  );
  assert.equal(uncertainMonth.startDate, "2022");
  assert.equal(uncertainMonth.endDate, "");
  assert.equal(uncertainMonth.current, false);
});

test("P1-AI-2: Prompts enforce single-experience frequency binding, ban guarantee verbs, and preserve exact offer deadlines", () => {
  const letterPrompt = buildPrompt({ task: "generate_letter", language: "fr", context: "{}" }).system;
  assert.match(letterPrompt, /NEVER transfer a frequency, scope, or tool from one role/i);
  assert.match(letterPrompt, /Never use guarantee verbs/i);
  assert.match(letterPrompt, /NEVER soften it into merely 'starting the process'/i);

  const analyzePrompt = buildPrompt({ task: "analyze_job", language: "fr", context: "{}" }).system;
  assert.match(analyzePrompt, /never soften a mandatory deadline into merely starting the process/i);

  const workspaceSrc = readFileSync(resolve(process.cwd(), "components/career-workspace.tsx"), "utf8");
  assert.match(workspaceSrc, /Exigence de l’offre/);
  assert.match(workspaceSrc, /Rappel Career Studio/);
  assert.doesNotMatch(workspaceSrc, /à confirmer avant de postuler\)/);
});

test("P1-UX: Support chat aligns scroll to top of latest assistant reply, respects user scroll-up, and collapses quick prompts after first question", () => {
  const supportSrc = readFileSync(resolve(process.cwd(), "components/support-help-center.tsx"), "utf8");
  assert.match(supportSrc, /latestAssistantRef/);
  assert.match(supportSrc, /userScrolledUpRef/);
  assert.match(supportSrc, /latestAssistantRef\.current\.offsetTop/);
  assert.match(supportSrc, /<details className="help-starter-details">/);
  assert.doesNotMatch(supportSrc, /messagesEndRef/);

  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
  assert.match(css, /\.help-chat-messages\s*\{[^}]*position:\s*relative;/);
  assert.match(css, /\.help-starter-details\s*\{/);
});

function createMemoryAlertStore(activeState: Map<string, { revision: number; cancelled: boolean }>) {
  const rows = new Map<string, DeletionAlertRecord>();
  const key = (e: { userId: string; revision: number; action: string }) => `${e.userId}:${e.revision}:${e.action}`;
  const store: DeletionAlertStore = {
    async recordPending(entry) {
      if (entry.action === "cancel") {
        for (const [k, row] of rows) {
          if (row.userId === entry.userId && row.revision < entry.revision && (row.status === "pending" || row.status === "failed")) {
            rows.set(k, { ...row, status: "superseded" });
          }
        }
      }
      rows.set(key(entry), { ...entry, status: "pending", attempts: 0, lastError: null });
    },
    async markDelivered(entry) {
      const k = key(entry);
      const cur = rows.get(k);
      if (cur) rows.set(k, { ...cur, status: "delivered", attempts: entry.attempts, lastError: null });
    },
    async markFailed(entry) {
      const k = key(entry);
      const cur = rows.get(k);
      if (cur) rows.set(k, { ...cur, status: "failed", attempts: entry.attempts, lastError: entry.reason });
    },
    async markSuperseded(entry) {
      const k = key(entry);
      const cur = rows.get(k);
      if (cur) rows.set(k, { ...cur, status: "superseded" });
    },
    async listPendingOrFailed(limit) {
      return Array.from(rows.values())
        .filter((r) => r.status === "pending" || r.status === "failed")
        .slice(0, limit);
    },
    async isRequestStillCurrent(entry) {
      const state = activeState.get(entry.userId);
      if (!state || state.revision !== entry.revision) return "stale";
      if (entry.action === "request" && state.cancelled) return "stale";
      return "current";
    },
  };
  return { store, rows };
}

test("P1-SEC: Deletion alert counts actual attempts (1 for config error, 2 for transient), persists outbox, retries safely, supersedes cancelled alerts, and logs no PII", async () => {
  const activeState = new Map<string, { revision: number; cancelled: boolean }>([
    ["user-1111-secret-uuid", { revision: 1, cancelled: false }],
  ]);
  const { store, rows } = createMemoryAlertStore(activeState);
  const logs: Array<{ tag: string; fields: Record<string, unknown> }> = [];

  // 1. Config error stops after 1 attempt and reports attempts: 1
  const configRes = await deliverDeletionAdminAlert({
    action: "request",
    userId: "user-1111-secret-uuid",
    revision: 1,
    mode: "simulation",
    send: async () => ({ ok: false, reason: "resend_not_configured" }),
    store,
    logger: (tag, fields) => logs.push({ tag, fields }),
  });
  assert.equal(configRes.delivered, false);
  assert.equal(configRes.attempts, 1);
  assert.equal(rows.get("user-1111-secret-uuid:1:request")?.status, "failed");
  assert.equal(rows.get("user-1111-secret-uuid:1:request")?.attempts, 1);
  // Log must not contain email or full userId
  const serializedLogs = JSON.stringify(logs);
  assert.equal(serializedLogs.includes("user-1111-secret-uuid"), false);

  // 2. Transient error on attempt 1 then success on attempt 2 -> attempts: 2, status: delivered
  let calls = 0;
  activeState.set("user-2222-secret-uuid", { revision: 1, cancelled: false });
  const transientRes = await deliverDeletionAdminAlert({
    action: "request",
    userId: "user-2222-secret-uuid",
    revision: 1,
    mode: "simulation",
    send: async () => {
      calls += 1;
      return calls === 1 ? { ok: false, reason: "timeout" } : { ok: true, id: "mail-ok" };
    },
    store,
    logger: (tag, fields) => logs.push({ tag, fields }),
  });
  assert.equal(transientRes.delivered, true);
  assert.equal(transientRes.attempts, 2);
  assert.equal(rows.get("user-2222-secret-uuid:1:request")?.status, "delivered");

  // 3. Cancel supersedes stale failed request alert so retry never sends it as active
  activeState.set("user-1111-secret-uuid", { revision: 2, cancelled: true });
  let retriedPayloads = 0;
  const retryResult = await retryPendingDeletionAlerts({
    store,
    send: async () => {
      retriedPayloads += 1;
      return { ok: true, id: "should-not-send" };
    },
  });
  assert.equal(retryResult.superseded, 1);
  assert.equal(retryResult.delivered, 0);
  assert.equal(retriedPayloads, 0);
  assert.equal(rows.get("user-1111-secret-uuid:1:request")?.status, "superseded");
});

test("P2: Letter confirmations stay isolated between applications and never leak into Word export; support live pricing, clean import copy, and readable history buttons", async () => {
  const appA = emptyApplication("11111111-1111-4111-8111-111111111111", "fr");
  const appB = emptyApplication("22222222-2222-4222-8222-222222222222", "fr");
  appA.letterText = "Madame, Monsieur,\n\nCandidature Delta Rivage QA.";
  appA.letterConfirmations = ["Détiendrez-vous la certification ISTQB Foundation avant la signature du contrat ?"];
  appB.letterText = "Madame, Monsieur,\n\nCandidature Optique Boréale.";
  appB.letterConfirmations = ["Disposez-vous de la certification NVIDIA DLI ?"];

  const restoredA = applicationFromRow(applicationToRow(appA));
  const restoredB = applicationFromRow(applicationToRow(appB));
  assert.deepEqual(restoredA?.letterConfirmations, appA.letterConfirmations);
  assert.deepEqual(restoredB?.letterConfirmations, appB.letterConfirmations);
  assert.notDeepEqual(restoredA?.letterConfirmations, restoredB?.letterConfirmations);

  // Word export of letter must never include letterConfirmations questions
  const letterBlocks = buildLetterWordBlocks(appA.letterText, { name: "Camille Synth" });
  const serializedBlocks = JSON.stringify(letterBlocks);
  assert.equal(serializedBlocks.includes("ISTQB Foundation"), false);
  const docxBlob = await makeWordDocument(letterBlocks, "fr");
  assert.ok(docxBlob.size > 0);
  const docxBytes = Buffer.from(await docxBlob.arrayBuffer()).toString("latin1");
  assert.equal(docxBytes.includes("ISTQB Foundation"), false);

  // Support live pricing prompt includes verified price without PII
  const prompt = buildSupportKnowledgePrompt("fr", [], {
    prices: { analyze_job: 10, rewrite_cv: 10, generate_letter: 10 },
    freeVoiceMinutes: 30,
  });
  assert.match(prompt, /analyze_job\): 10 points/);
  assert.match(prompt, /Free voice minutes currently available: 30 min/);

  // Import panel has no raw DB column names
  const importSrc = readFileSync(resolve(process.cwd(), "components/cv-imports-panel.tsx"), "utf8");
  assert.equal(importSrc.includes("extracted_text"), false);
  assert.equal(importSrc.includes("unassigned_text"), false);

  // Share minimal preset & safe default
  assert.deepEqual(SAFE_DEFAULT_SHARE_OPTIONS, SHARE_PRESETS.minimal);
  const shared = buildSharedCv(
    { ...EMPTY_DATA, profile: { ...EMPTY_DATA.profile, name: "Camille", email: "c@example.test", phone: "+33600000000", location: "Tours" } },
    SAFE_DEFAULT_SHARE_OPTIONS,
    { locale: "fr", theme: "cobalt", structure: "single", linkedinQr: false },
    null,
  );
  assert.equal(shared.profile.email, "");
  assert.equal(shared.profile.phone, "");
  assert.equal(shared.profile.location, "");

  // Partial local storage failure reports draftsCleared vs voiceCleared accurately
  const mem = new Map<string, string>();
  const mockStorage = {
    get length() { return mem.size; },
    clear() { mem.clear(); },
    getItem(k: string) { return mem.get(k) ?? null; },
    key(i: number) { return Array.from(mem.keys())[i] ?? null; },
    removeItem(k: string) { mem.delete(k); },
    setItem(k: string, v: string) { mem.set(k, v); },
  } as Storage;
  const partialClear = await clearAccountLocalCopies({
    ownerId: "owner-1",
    storage: mockStorage,
    clearVoice: async () => { throw new Error("indexeddb_blocked"); },
  });
  assert.equal(partialClear.draftsCleared, true);
  assert.equal(partialClear.voiceCleared, false);
  assert.equal(partialClear.ok, false);

  // History buttons CSS >= 13px and 44px touch target + jump link in AiConfirmationNotice
  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
  assert.match(css, /\.history-open-primary\s*\{[^}]*font-size:\s*13px/);
  assert.match(css, /\.history-open-primary\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.history-actions\s+\.button\s*\{[^}]*font-size:\s*13px/);
  assert.match(css, /\.application-next-action\s+\.button\s*\{[^}]*min-height:\s*44px/);

  const noticeSrc = readFileSync(resolve(process.cwd(), "components/ai-confirmation-notice.tsx"), "utf8");
  assert.match(noticeSrc, /onJumpToEditor/);
});
