import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applicationFromRow,
  applicationToRow,
  canonicalApplicationJson,
  emptyApplication,
  type Application,
} from "../lib/career/applications.ts";
import {
  classifyRemoteSync,
  decidePreExportAction,
  deriveWorkspaceSaveBannerState,
  getLetterLengthStatus,
  isSelfWorkspaceMessage,
  shouldOpenExportDialog,
  shouldSkipAutosave,
  summarizeApplicationConflictDiff,
} from "../lib/career/sync-policy.ts";
import { SaveQueue } from "../lib/save-queue.ts";
import { EMPTY_DATA } from "../lib/career/types.ts";
import {
  isRedundantApplicationRecovery,
  summarizeApplicationRecoveryPreview,
  summarizeCareerRecoveryPreview,
  usableApplicationEntries,
} from "../lib/career/recovered-work.ts";
import { readRecovery, removeRecovery, writeRecovery } from "../lib/recovery.ts";

const ID = "11111111-1111-4111-8111-111111111111";

function sampleApp(overrides: Partial<Application> = {}): Application {
  return {
    ...emptyApplication(ID, "fr"),
    jobTitle: "Lead Engineer",
    company: "Atelier Boréal",
    cvTheme: "cobalt",
    cvLayout: { mode: "ats", font: "arial", size: 11, heading: 24, lineHeight: 1.5, spacing: "compact", margin: "normal", background: "white", alignment: "left" },
    cvStructure: "single",
    letterGenerated: true,
    letterText: "Madame, Monsieur,\n\n[Destinataire]\n\nJe souhaite postuler.",
    tailoredCv: {
      title: "Lead Engineer",
      summary: "Expérience confirmée.",
      experiences: [{ id: "exp-1", description: "Pilotage RAG." }],
      skills: ["C#", ".NET", "SQL"],
      experienceOrder: "recent",
    },
    ...overrides,
  };
}

test("canonicalApplicationJson ignores key insertion order and omitted undefined fields", () => {
  const appA = sampleApp();
  // Simulate row deserialization where cvLayout and cvTheme or nested keys appear in a different order.
  const roundTripped = applicationFromRow(applicationToRow(appA));
  assert.ok(roundTripped);
  const reordered: Application = {
    matchKey: appA.matchKey,
    matchReport: appA.matchReport,
    letterKey: appA.letterKey,
    letterGenerated: appA.letterGenerated,
    letterText: appA.letterText,
    tailoredCvKey: appA.tailoredCvKey,
    tailoredCv: appA.tailoredCv
      ? {
          experienceOrder: appA.tailoredCv.experienceOrder,
          skills: [...appA.tailoredCv.skills],
          experiences: appA.tailoredCv.experiences.map((e) => ({ description: e.description, id: e.id })),
          summary: appA.tailoredCv.summary,
          title: appA.tailoredCv.title,
        }
      : null,
    documentLanguage: appA.documentLanguage,
    showLinkedinQr: appA.showLinkedinQr,
    cvStructure: appA.cvStructure,
    cvLayout: { alignment: "left", background: "white", margin: "normal", spacing: "compact", lineHeight: 1.5, heading: 24, size: 11, mode: "ats", font: "arial" },
    cvTheme: appA.cvTheme,
    includeImportedText: appA.includeImportedText,
    includeLetter: appA.includeLetter,
    includeCv: appA.includeCv,
    letterInstructions: appA.letterInstructions,
    cvInstructions: appA.cvInstructions,
    jobOffer: appA.jobOffer,
    company: appA.company,
    jobTitle: appA.jobTitle,
    name: appA.name,
    id: appA.id,
  };

  assert.equal(canonicalApplicationJson(appA), canonicalApplicationJson(roundTripped));
  assert.equal(canonicalApplicationJson(appA), canonicalApplicationJson(reordered));

  const withoutLayout = { ...emptyApplication(ID, "fr") };
  const withUndefinedLayout = { ...emptyApplication(ID, "fr"), cvLayout: undefined };
  assert.equal(canonicalApplicationJson(withoutLayout), canonicalApplicationJson(withUndefinedLayout));

  // A 1-char letter edit or 1-skill change must produce a distinct canonical snapshot.
  const editedLetter = sampleApp({ letterText: appA.letterText + "!" });
  const editedSkills = sampleApp({
    tailoredCv: { ...appA.tailoredCv!, skills: ["C#", ".NET"] },
  });
  assert.notEqual(canonicalApplicationJson(appA), canonicalApplicationJson(editedLetter));
  assert.notEqual(canonicalApplicationJson(appA), canonicalApplicationJson(editedSkills));
});

test("shouldSkipAutosave skips exact loaded snapshot but never swallows a subsequent user edit", () => {
  const initial = canonicalApplicationJson(sampleApp());
  const edited = canonicalApplicationJson(sampleApp({ letterText: "Edited once" }));

  // Normal load: effect runs with the exact loaded snapshot -> skip & clear.
  assert.deepEqual(
    shouldSkipAutosave({
      currentCanonical: initial,
      lastQueuedCanonical: initial,
      skipSnapshot: initial,
      hasActiveConflict: false,
    }),
    { skip: true, clearSkip: true },
  );

  // Bug 1 regression: an identical reload armed skipSnapshot, React skipped effect,
  // and then the user made their first edit -> MUST NOT skip saving the edit.
  assert.deepEqual(
    shouldSkipAutosave({
      currentCanonical: edited,
      lastQueuedCanonical: initial,
      skipSnapshot: initial,
      hasActiveConflict: false,
    }),
    { skip: false, clearSkip: true },
  );

  // Active conflict pauses autosave until the user explicitly chooses a version.
  assert.deepEqual(
    shouldSkipAutosave({
      currentCanonical: edited,
      lastQueuedCanonical: initial,
      skipSnapshot: null,
      hasActiveConflict: true,
    }),
    { skip: true, clearSkip: false },
  );
});

test("isSelfWorkspaceMessage filters out self-originating broadcasts", () => {
  assert.equal(isSelfWorkspaceMessage({ sourceTabId: "tab-a", ts: 1 }, "tab-a"), true);
  assert.equal(isSelfWorkspaceMessage(JSON.stringify({ sourceTabId: "tab-a", ts: 1 }), "tab-a"), true);
  assert.equal(isSelfWorkspaceMessage({ sourceTabId: "tab-b", ts: 1 }, "tab-a"), false);
  assert.equal(isSelfWorkspaceMessage(JSON.stringify({ sourceTabId: "tab-b", ts: 1 }), "tab-a"), false);
  assert.equal(isSelfWorkspaceMessage("updated", "tab-a"), false);
});

test("classifyRemoteSync avoids false conflicts on identical content and tracks real conflicts", () => {
  const v1 = canonicalApplicationJson(sampleApp({ letterText: "Version 1" }));
  const v2 = canonicalApplicationJson(sampleApp({ letterText: "Version 2" }));
  const v3 = canonicalApplicationJson(sampleApp({ letterText: "Version 3" }));

  // Bug 3 regression: identical canonical content never triggers a conflict even if queue is busy.
  assert.equal(
    classifyRemoteSync({
      localCanonical: v1,
      lastSavedCanonical: v1,
      isQueueBusy: true,
      hasActiveConflict: false,
      remoteCanonical: v1,
      remoteUpdatedAt: "2026-12-31T12:00:01Z",
    }),
    "update_version_only",
  );

  // Clean tab auto-reloads newer remote content.
  assert.equal(
    classifyRemoteSync({
      localCanonical: v1,
      lastSavedCanonical: v1,
      isQueueBusy: false,
      hasActiveConflict: false,
      remoteCanonical: v2,
      remoteUpdatedAt: "2026-12-31T12:00:02Z",
    }),
    "auto_reload",
  );

  // Dirty tab with unsaved local edit vs different remote content -> conflict.
  assert.equal(
    classifyRemoteSync({
      localCanonical: v2,
      lastSavedCanonical: v1,
      isQueueBusy: false,
      hasActiveConflict: false,
      remoteCanonical: v3,
      remoteUpdatedAt: "2026-12-31T12:00:03Z",
    }),
    "conflict",
  );

  // Active conflict + a 3rd edit arrives -> refresh_conflict.
  assert.equal(
    classifyRemoteSync({
      localCanonical: v2,
      lastSavedCanonical: v1,
      isQueueBusy: false,
      hasActiveConflict: true,
      activeConflictUpdatedAt: "2026-12-31T12:00:02Z",
      remoteCanonical: v3,
      remoteUpdatedAt: "2026-12-31T12:00:03Z",
    }),
    "refresh_conflict",
  );

  // Active conflict clears if remote converges back to local content.
  assert.equal(
    classifyRemoteSync({
      localCanonical: v2,
      lastSavedCanonical: v1,
      isQueueBusy: false,
      hasActiveConflict: true,
      activeConflictUpdatedAt: "2026-12-31T12:00:02Z",
      remoteCanonical: v2,
      remoteUpdatedAt: "2026-12-31T12:00:04Z",
    }),
    "clear_conflict",
  );
});

test("decidePreExportAction blocks during conflict and flushes unsaved local edits", () => {
  assert.equal(decidePreExportAction({ hasActiveConflict: true, isDirtyOrBusy: false }), "block_conflict");
  assert.equal(decidePreExportAction({ hasActiveConflict: true, isDirtyOrBusy: true }), "block_conflict");
  assert.equal(decidePreExportAction({ hasActiveConflict: false, isDirtyOrBusy: true }), "flush_local_first");
  assert.equal(decidePreExportAction({ hasActiveConflict: false, isDirtyOrBusy: false }), "check_remote_freshness");
});

test("summarizeApplicationConflictDiff reveals exact CV skill names even when counts are equal", () => {
  const local = sampleApp({
    tailoredCv: {
      title: "Lead Engineer",
      summary: "Expérience confirmée.",
      experiences: [{ id: "exp-1", description: "Pilotage RAG." }],
      skills: ["C#", ".NET", "clustering"],
      experienceOrder: "recent",
    },
  });
  const remote = sampleApp({
    tailoredCv: {
      title: "Lead Engineer",
      summary: "Expérience confirmée.",
      experiences: [{ id: "exp-1", description: "Pilotage RAG." }],
      skills: ["C#", ".NET", "Recherche d'information"],
      experienceOrder: "recent",
    },
  });

  const diff = summarizeApplicationConflictDiff(local, remote);
  assert.equal(diff.skills.localCount, 3);
  assert.equal(diff.skills.remoteCount, 3);
  assert.deepEqual(diff.skills.onlyInLocal, ["clustering"]);
  assert.deepEqual(diff.skills.onlyInRemote, ["Recherche d'information"]);
  assert.equal(diff.skills.orderChanged, false);
  assert.equal(diff.letter.changed, false);

  const reorderedRemote = sampleApp({
    tailoredCv: { ...local.tailoredCv!, skills: ["clustering", "C#", ".NET"] },
  });
  const orderDiff = summarizeApplicationConflictDiff(local, reorderedRemote);
  assert.deepEqual(orderDiff.skills.onlyInLocal, []);
  assert.deepEqual(orderDiff.skills.onlyInRemote, []);
  assert.equal(orderDiff.skills.orderChanged, true);
});

test("summarizeApplicationConflictDiff isolates a 1-char change at the end of a long letter", () => {
  const base = "Bonjour,\n\n" + "Texte professionnel détaillé. ".repeat(65) + "Cordialement.";
  const local = sampleApp({ letterText: base + "!" });
  const remote = sampleApp({ letterText: base });

  const diff = summarizeApplicationConflictDiff(local, remote);
  assert.equal(diff.letter.changed, true);
  assert.equal(diff.letter.firstDiffIndex, base.length);
  assert.ok(diff.letter.localExcerpt);
  assert.ok(diff.letter.remoteExcerpt);
  assert.equal(diff.letter.localExcerpt.hasMoreBefore, true);
  assert.equal(diff.letter.localExcerpt.changed, "!");
  assert.equal(diff.letter.remoteExcerpt.changed, "");
});

test("summarizeApplicationConflictDiff reports changed CV experiences, title, summary, and other fields", () => {
  const local = sampleApp({
    company: "Atelier Boréal",
    tailoredCv: {
      title: "Staff Engineer",
      summary: "Expérience confirmée en IA.",
      experiences: [
        { id: "exp-1", description: "Pilotage RAG." },
        { id: "exp-2", description: "Architecture cloud." },
      ],
      skills: ["C#"],
      experienceOrder: "relevance",
    },
  });
  const remote = sampleApp({
    company: "Atelier Boréal SA",
    tailoredCv: {
      title: "Lead Engineer",
      summary: "Expérience confirmée.",
      experiences: [
        { id: "exp-1", description: "Pilotage RAG." },
        { id: "exp-2", description: "Architecture cloud et sécurité." },
      ],
      skills: ["C#"],
      experienceOrder: "recent",
    },
  });

  const diff = summarizeApplicationConflictDiff(local, remote);
  assert.deepEqual(diff.cv.titleDiff, { local: "Staff Engineer", remote: "Lead Engineer" });
  assert.ok(diff.cv.summaryDiff);
  assert.deepEqual(diff.cv.orderDiff, { local: "relevance", remote: "recent" });
  assert.equal(diff.cv.experienceDiffs.length, 1);
  assert.equal(diff.cv.experienceDiffs[0].id, "exp-2");
  assert.deepEqual(diff.otherFields, ["company"]);
});

test("shouldOpenExportDialog prevents silent export when pre-export account save fails", () => {
  assert.equal(shouldOpenExportDialog({ warningsCount: 0, localSaveFailed: false }), false);
  assert.equal(shouldOpenExportDialog({ warningsCount: 1, localSaveFailed: false }), true);
  assert.equal(shouldOpenExportDialog({ warningsCount: 0, localSaveFailed: true }), true);
});

test("save rejection keeps error state, journals recovery, explains local export, and clears on discard", async () => {
  const journalSnapshots: unknown[][] = [];
  const statuses: Array<{ state: "saved" | "saving" | "error"; rejected: number }> = [];
  const queue = new SaveQueue<{ kind: "save"; app: Application }>(
    async () => ({
      ok: false,
      error: "Some information is invalid or too long.",
      retryable: false,
    }),
    (status) => {
      statuses.push({ state: status.state, rejected: status.rejected.length });
    },
  );
  queue.setJournal((entries) => {
    journalSnapshots.push([...entries]);
  });

  const oversized = sampleApp({ letterText: "x".repeat(31000) });
  queue.save(
    { kind: "save", app: oversized },
    { key: "application:" + oversized.id, label: "Application · Oversized" },
  );
  await queue.flush();

  assert.equal(queue.status.state, "error");
  assert.equal(queue.status.rejected.length, 1);
  assert.equal(queue.hasUnsaved, true);
  assert.equal(queue.recoverable.length, 1);
  assert.ok(journalSnapshots.at(-1)?.length === 1);

  const rejectedUi = deriveWorkspaceSaveBannerState({
    hasConflict: false,
    rejectedCount: queue.status.rejected.length,
    queueState: queue.status.state,
    queueError: queue.status.error,
    hasRestoredLocalDraft: false,
    openApplicationRejectedReason: queue.status.rejected[0]?.reason,
  });
  assert.equal(rejectedUi.topbarState, "error");
  assert.equal(rejectedUi.showRejectedBanner, true);
  assert.equal(rejectedUi.showRestoredBanner, false);
  assert.equal(rejectedUi.rejectedReason, "Some information is invalid or too long.");

  // Pre-export must open dialog and warn that export is local-only when save fails.
  assert.equal(shouldOpenExportDialog({ warningsCount: 0, localSaveFailed: true }), true);

  // After reload + resuming the local draft, the banner identifies local recovery + rejection.
  const resumedRejectedUi = deriveWorkspaceSaveBannerState({
    hasConflict: false,
    rejectedCount: queue.status.rejected.length,
    queueState: queue.status.state,
    queueError: queue.status.error,
    hasRestoredLocalDraft: true,
    openApplicationRejectedReason: queue.status.rejected[0]?.reason,
  });
  assert.equal(resumedRejectedUi.topbarState, "error");
  assert.equal(resumedRejectedUi.showRestoredBanner, true);
  assert.equal(resumedRejectedUi.restoredBannerMode, "rejected");

  // Discarding rejected edits clears queue, recovery journal, and UI banners.
  queue.discardRejected();
  assert.equal(queue.status.state, "saved");
  assert.equal(queue.status.rejected.length, 0);
  assert.equal(queue.recoverable.length, 0);
  const cleanUi = deriveWorkspaceSaveBannerState({
    hasConflict: false,
    rejectedCount: 0,
    queueState: "saved",
    queueError: "",
    hasRestoredLocalDraft: false,
  });
  assert.equal(cleanUi.topbarState, "saved");
  assert.equal(cleanUi.showRestoredBanner, false);
  assert.equal(cleanUi.showRejectedBanner, false);
});

test("deriveWorkspaceSaveBannerState tracks restored-draft saving to saved and conflict precedence", () => {
  const saving = deriveWorkspaceSaveBannerState({
    hasConflict: false,
    rejectedCount: 0,
    queueState: "saving",
    queueError: "",
    hasRestoredLocalDraft: true,
  });
  assert.equal(saving.topbarState, "saving");
  assert.equal(saving.showRestoredBanner, true);
  assert.equal(saving.restoredBannerMode, "saving");

  const saved = deriveWorkspaceSaveBannerState({
    hasConflict: false,
    rejectedCount: 0,
    queueState: "saved",
    queueError: "",
    hasRestoredLocalDraft: true,
  });
  assert.equal(saved.topbarState, "saved");
  assert.equal(saved.showRestoredBanner, true);
  assert.equal(saved.restoredBannerMode, "saved");

  const conflict = deriveWorkspaceSaveBannerState({
    hasConflict: true,
    rejectedCount: 0,
    queueState: "saved",
    queueError: "",
    hasRestoredLocalDraft: false,
  });
  assert.equal(conflict.topbarState, "error");
  assert.equal(conflict.topbarLabel, "Conflict to resolve");

  const retryable = deriveWorkspaceSaveBannerState({
    hasConflict: false,
    rejectedCount: 0,
    queueState: "error",
    queueError: "Your changes could not be saved. Please try again.",
    hasRestoredLocalDraft: false,
    openApplicationRetryableError: "Your changes could not be saved. Please try again.",
  });
  assert.equal(retryable.showRetryableBanner, true);
  assert.equal(retryable.retryableError, "Your changes could not be saved. Please try again.");
});

test("SaveQueue supersede replaces a stuck retryable failure for the same application key", async () => {
  const sent: string[] = [];
  const queue = new SaveQueue<{ kind: "save"; app: Application }>(async (op) => {
    sent.push(op.app.letterText);
    if (op.app.letterText.length > 30000) {
      return { ok: false, error: "Your changes could not be saved. Please try again.", retryable: true };
    }
    return { ok: true };
  });

  const oversized = sampleApp({ letterText: "z".repeat(35000) });
  queue.save({ kind: "save", app: oversized }, { key: "application:" + ID, supersede: true });
  await queue.flush();
  assert.equal(queue.status.state, "error");
  assert.equal(queue.status.retryable, true);

  // User edits back to a valid letter -> must supersede the stuck oversized head and succeed.
  const fixed = sampleApp({ letterText: "Valid letter text" });
  queue.saveDebounced("application:" + ID, { kind: "save", app: fixed }, { delay: 5, supersede: true });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queue.flush();

  assert.equal(queue.status.state, "saved");
  assert.equal(queue.status.error, "");
  assert.equal(queue.recoverable.length, 0);
  assert.deepEqual(sent, [oversized.letterText, "Valid letter text"]);
});

test("SaveQueue dropKey clears stuck entries only for the targeted key", async () => {
  const queue = new SaveQueue<string>(async () => ({
    ok: false,
    error: "Temporary failure",
    retryable: true,
  }));
  queue.save("app-a-broken", { key: "application:a", supersede: true });
  queue.save("app-b-pending", { key: "application:b", supersede: true });
  await queue.flush();
  assert.equal(queue.status.state, "error");

  queue.dropKey("application:a");
  assert.deepEqual(queue.recoverable.map((e) => e.changes), ["app-b-pending"]);
  assert.equal(queue.status.retryable, false);
});

test("usableApplicationEntries recovers over-length letter drafts while rejecting invalid themes", () => {
  const overLength = sampleApp({ letterText: "a".repeat(35000) });
  const invalidTheme = { ...sampleApp(), cvTheme: "neon" };
  const result = usableApplicationEntries([
    { changes: { kind: "save", app: overLength }, meta: { key: "application:" + ID, label: "QA4" } },
    { changes: { kind: "save", app: invalidTheme }, meta: {} },
  ]);
  assert.equal(result.entries.length, 1);
  assert.equal(result.skipped, 1);
  assert.equal(
    result.entries[0].changes.kind === "save" ? result.entries[0].changes.app.letterText.length : 0,
    35000,
  );
});

test("removing one recovery entry leaves sibling recovery entries intact for other tabs", () => {
  const map = new Map<string, string>();
  const storage = {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  } as Storage;
  const storageProxy = new Proxy(storage, {
    ownKeys: () => Array.from(map.keys()),
    getOwnPropertyDescriptor: (_t, prop) => (typeof prop === "string" && map.has(prop) ? { configurable: true, enumerable: true, value: map.get(prop) } : undefined),
  });

  writeRecovery(storageProxy, { id: "rec-1", owner: "u1", kind: "applications", updatedAt: Date.now() - 1000, data: ["one"] });
  writeRecovery(storageProxy, { id: "rec-2", owner: "u1", kind: "applications", updatedAt: Date.now(), data: ["two"] });
  assert.equal(readRecovery(storageProxy, "u1", "applications").length, 2);

  removeRecovery(storageProxy, "rec-1");
  const remaining = readRecovery(storageProxy, "u1", "applications");
  assert.deepEqual(remaining.map((item) => item.id), ["rec-2"]);
});

test("isRedundantApplicationRecovery only prunes entries canonically identical to the saved app", () => {
  const saved = sampleApp();
  const reorderedSame = {
    ...saved,
    cvLayout: {
      alignment: "left" as const,
      background: "white" as const,
      margin: "normal" as const,
      spacing: "compact" as const,
      lineHeight: 1.5,
      heading: 24,
      size: 11,
      mode: "ats" as const,
      font: "arial" as const,
    },
  };
  assert.equal(
    isRedundantApplicationRecovery([{ changes: { kind: "save", app: reorderedSame }, meta: {} }], saved),
    true,
  );

  // Even 1 char difference or a different app ID or a delete op must NOT be pruned.
  assert.equal(
    isRedundantApplicationRecovery(
      [{ changes: { kind: "save", app: sampleApp({ letterText: saved.letterText + "!" }) }, meta: {} }],
      saved,
    ),
    false,
  );
  assert.equal(
    isRedundantApplicationRecovery(
      [{ changes: { kind: "save", app: sampleApp({ id: "22222222-2222-4222-8222-222222222222" }) }, meta: {} }],
      saved,
    ),
    false,
  );
  assert.equal(
    isRedundantApplicationRecovery([{ changes: { kind: "delete", id: ID }, meta: {} }], saved),
    false,
  );
  assert.equal(
    isRedundantApplicationRecovery(
      [
        { changes: { kind: "save", app: saved }, meta: {} },
        { changes: { kind: "unknown" }, meta: {} },
      ],
      saved,
    ),
    false,
  );
});

test("summarizeApplicationRecoveryPreview highlights over-length drafts, skill deltas, and letter snippets", () => {
  const current = sampleApp({
    tailoredCv: {
      title: "Lead Engineer",
      summary: "Expérience confirmée.",
      experiences: [{ id: "exp-1", description: "Pilotage RAG." }],
      skills: ["C#", ".NET", "Recherche d'information"],
      experienceOrder: "recent",
    },
  });

  const overLengthDraft = sampleApp({ letterText: "x".repeat(35000) });
  const overLengthPreview = summarizeApplicationRecoveryPreview(
    [{ changes: { kind: "save", app: overLengthDraft }, meta: {} }],
    "fr",
    current,
  );
  assert.match(overLengthPreview, /35[\s\u00a0\u202f]000 car\./);
  assert.match(overLengthPreview, /30 000 car\./);

  const skillDiffDraft = sampleApp({
    tailoredCv: {
      title: "Lead Engineer",
      summary: "Expérience confirmée.",
      experiences: [{ id: "exp-1", description: "Pilotage RAG." }],
      skills: ["C#", ".NET", "clustering"],
      experienceOrder: "recent",
    },
  });
  const skillDiffPreview = summarizeApplicationRecoveryPreview(
    [{ changes: { kind: "save", app: skillDiffDraft }, meta: {} }],
    "fr",
    current,
  );
  assert.match(skillDiffPreview, /\+ clustering/);
  assert.match(skillDiffPreview, /- Recherche d'information/);

  const otherDossierPreview = summarizeApplicationRecoveryPreview(
    [{ changes: { kind: "save", app: sampleApp({ id: "22222222-2222-4222-8222-222222222222" }) }, meta: {} }],
    "en",
    current,
  );
  assert.match(otherDossierPreview, /Letter:/);
  assert.match(otherDossierPreview, /Madame, Monsieur/);

  // Same dossier letter diff excerpt must isolate the changed text.
  const sameDossierLetterDiff = summarizeApplicationRecoveryPreview(
    [{ changes: { kind: "save", app: sampleApp({ letterText: current.letterText + " [MARQUEUR-LOCAL]" }) }, meta: {} }],
    "fr",
    current,
  );
  assert.match(sameDossierLetterDiff, /MARQUEUR-LOCAL/);
});

test("summarizeCareerRecoveryPreview lists touched profile sections in FR and EN", () => {
  const entries = [
    {
      changes: {
        profile: { ...EMPTY_DATA.profile, name: "Adam", title: "Lead" },
        skills: [{ id: "11111111-1111-4111-8111-111111111112", name: "SQL", category: "Data", notes: "", position: 0 }],
        deletes: { experiences: ["11111111-1111-4111-8111-111111111113"] },
      },
      meta: {},
    },
  ];
  assert.equal(summarizeCareerRecoveryPreview(entries, "fr"), "Profil · Expériences · Compétences");
  assert.equal(summarizeCareerRecoveryPreview(entries, "en"), "Profile · Experience · Skills");
});

test("summarizeCareerRecoveryPreview reports field-level profile deltas, role/skill names and CV import filename", () => {
  const current = {
    ...EMPTY_DATA,
    profile: {
      ...EMPTY_DATA.profile,
      name: "Adam",
      title: "Engineer",
      summary: "Short bio.",
    },
  };
  const entries = [
    {
      changes: {
        profile: {
          ...current.profile,
          title: "Tech Lead IA",
          summary: "Short bio. Extended with RAG and architecture leadership.",
        },
        experiences: [
          {
            id: "11111111-1111-4111-8111-111111111114",
            role: "Tech Lead IA",
            company: "Acme",
            location: "Paris",
            startDate: "2023",
            endDate: "",
            current: true,
            description: "RAG platform",
            position: 0,
          },
        ],
        skills: [
          { id: "11111111-1111-4111-8111-111111111115", name: "SQL", category: "Data", notes: "", position: 0 },
          { id: "11111111-1111-4111-8111-111111111116", name: "Docker", category: "Cloud", notes: "", position: 1 },
        ],
        cvImport: {
          id: "11111111-1111-4111-8111-111111111117",
          fileName: "adam-cv.pdf",
          method: "ai",
          extractedText: "Adam Tech Lead",
          unassignedText: "",
        },
      },
      meta: {},
    },
  ];

  const frPreview = summarizeCareerRecoveryPreview(entries, "fr", current);
  assert.match(frPreview, /Profil \(Titre, Présentation \(\+47 car\.\)\)/);
  assert.match(frPreview, /Expériences : Tech Lead IA/);
  assert.match(frPreview, /Compétences : SQL, Docker/);
  assert.match(frPreview, /Import CV : adam-cv\.pdf/);

  const enPreview = summarizeCareerRecoveryPreview(entries, "en", current);
  assert.match(enPreview, /Profile \(Title, Summary \(\+47 chars\)\)/);
  assert.match(enPreview, /Experience: Tech Lead IA/);
  assert.match(enPreview, /Skills: SQL, Docker/);
  assert.match(enPreview, /CV import: adam-cv\.pdf/);
});

test("getLetterLengthStatus classifies ok, warning, and over states with exact excess", () => {
  assert.deepEqual(getLetterLengthStatus(0), { length: 0, max: 30000, remaining: 30000, excess: 0, status: "ok" });
  assert.deepEqual(getLetterLengthStatus(27999), { length: 27999, max: 30000, remaining: 2001, excess: 0, status: "ok" });
  assert.deepEqual(getLetterLengthStatus(28000), { length: 28000, max: 30000, remaining: 2000, excess: 0, status: "warning" });
  assert.deepEqual(getLetterLengthStatus(30000), { length: 30000, max: 30000, remaining: 0, excess: 0, status: "warning" });
  assert.deepEqual(getLetterLengthStatus(30001), { length: 30001, max: 30000, remaining: 0, excess: 1, status: "over" });
  assert.deepEqual(getLetterLengthStatus(31250), { length: 31250, max: 30000, remaining: 0, excess: 1250, status: "over" });
});

test("CareerWorkspace declares currentApplication before recoveredItems (prevents TDZ crash)", () => {
  const source = readFileSync(new URL("../components/career-workspace.tsx", import.meta.url), "utf8");
  const currentAppIdx = source.indexOf("const currentApplication: Application =");
  const recoveredItemsIdx = source.indexOf("const recoveredItems: RecoveredItem[] =");
  assert.ok(currentAppIdx > -1, "currentApplication declaration should exist");
  assert.ok(recoveredItemsIdx > -1, "recoveredItems declaration should exist");
  assert.ok(
    currentAppIdx < recoveredItemsIdx,
    "currentApplication must be initialized before recoveredItems evaluates synchronously",
  );
});
