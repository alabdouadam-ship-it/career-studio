import { test } from "node:test";
import assert from "node:assert/strict";
import { readRecovery, writeRecovery, removeRecovery, clearRecovery, RECOVERY_MAX_AGE } from "../lib/recovery.ts";
import { applyCareerEntries, recoveredLabels, usableApplicationEntries, usableCareerEntries } from "../lib/career/recovered-work.ts";
import { SaveQueue } from "../lib/save-queue.ts";
import { emptyApplication } from "../lib/career/applications.ts";
import { EMPTY_DATA, type CareerData } from "../lib/career/types.ts";
import type { ApplicationOperation } from "../lib/career/recovered-work.ts";
import type { SaveEntry, SaveResult } from "../lib/save-queue.ts";
import { saveVoiceRecovery, suspendVoiceRecovery, resumeVoiceRecovery, type VoiceRecoveryRecord } from "../lib/voice/recovery.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("sign-out blocks queued and late audio checkpoints before they access local storage", async () => {
  // Node has no IndexedDB: touching it would reject this test.
  const record: VoiceRecoveryRecord = { id: "audio", owner: "leaving-account", kind: "voice", updatedAt: Date.now(), data: {
    transcript: "My work", originalTranscript: "", questions: [], proposal: null, chosen: [], keepTranscript: false, audio: null,
  } };
  const queued = saveVoiceRecovery(record);
  suspendVoiceRecovery(record.owner);
  await queued;
  await saveVoiceRecovery(record);
  resumeVoiceRecovery(record.owner);
});

test("history deletion waits for insertion and is recoverable immediately during an in-flight save", async () => {
  const app = emptyApplication(id(80));
  const event = { id: id(81), kind: "letter" as const, method: "ai" as const, text: "Letter" };
  const rows = new Set<string>();
  const calls: string[] = [];
  let finish!: () => void;
  const waiting = new Promise<void>(resolve => { finish = resolve; });
  let journal: SaveEntry<ApplicationOperation>[] = [];
  const queue = new SaveQueue<ApplicationOperation>(async operation => {
    calls.push(operation.kind);
    if (operation.kind === "history") { await waiting; rows.add(operation.entry.id); }
    if (operation.kind === "delete_history") rows.delete(operation.id);
    return { ok: true };
  });
  queue.setJournal(entries => { journal = entries; });
  queue.save({ kind: "history", app, entry: event }, { key: "history:" + event.id });
  queue.save({ kind: "delete_history", id: event.id }, { key: "history:" + event.id });
  assert.deepEqual(calls, ["history"]);
  const restored = usableApplicationEntries(JSON.parse(JSON.stringify(journal)));
  assert.equal(restored.skipped, 0);
  assert.deepEqual(restored.entries.map(entry => entry.changes.kind), ["history", "delete_history"]);
  finish();
  await queue.flush();
  assert.deepEqual(calls, ["history", "delete_history"]);
  assert.equal(rows.size, 0);
  assert.equal(queue.status.state, "saved");
});

test("failed history deletion stays recoverable and retries before reporting saved", async () => {
  let attempts = 0;
  const queue = new SaveQueue<ApplicationOperation>(async (): Promise<SaveResult> => ++attempts === 1
    ? { ok: false, error: "Offline", retryable: true } : { ok: true });
  const operation: ApplicationOperation = { kind: "delete_history", id: id(82) };
  queue.save(operation, { key: "history:" + operation.id });
  await queue.flush();
  assert.equal(queue.status.state, "error");
  assert.deepEqual(queue.recoverable[0].changes, operation);
  queue.retry();
  await queue.flush();
  assert.equal(attempts, 2);
  assert.equal(queue.status.state, "saved");
  assert.deepEqual(queue.recoverable, []);
  assert.equal(usableApplicationEntries([{ changes: { kind: "delete_history", id: "invalid" } }]).skipped, 1);
});

test("malformed recovery labels do not prevent access to interrupted work", () => {
  const entries = JSON.parse('[null, {}, {"meta":{"label":12}}, {"meta":{"label":"Experience"}}]');
  assert.deepEqual(recoveredLabels(entries), { labels: ["Experience"], more: 0 });
});

class MemoryStorage {
  private items = new Map<string, string>();
  get length() { return this.items.size; }
  key(index: number) { return [...this.items.keys()][index] ?? null; }
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { this.items.set(key, value); }
  removeItem(key: string) { this.items.delete(key); }
  clear() { this.items.clear(); }
}
// Object.keys(localStorage) lists the stored keys; mimic that on the plain object.
const storage = () => new Proxy(new MemoryStorage(), {
  ownKeys: (target) => [...(target as unknown as { items: Map<string, string> }).items.keys()],
  getOwnPropertyDescriptor: (target, key) => (target as unknown as { items: Map<string, string> }).items.has(String(key)) ? { enumerable: true, configurable: true } : undefined,
}) as unknown as Storage;

test("pending saves are journaled and the copy disappears once everything is saved", async () => {
  const journal: number[] = [];
  let answer: (value: { ok: true }) => void = () => {};
  const queue = new SaveQueue<string>(() => new Promise((resolve) => { answer = resolve; }));
  queue.setJournal((entries) => journal.push(entries.length));
  queue.saveDebounced("profile", "typing", { delay: 10_000, label: "Profile" });
  queue.save("experience", { key: "experiences:1", label: "Experience · Dev" });
  assert.deepEqual(queue.recoverable.map((entry) => entry.changes), ["experience", "typing"]);
  answer({ ok: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  queue.cancel("profile");
  assert.equal(queue.recoverable.length, 0);
  assert.equal(journal.at(-1), 0);
});

test("copies are kept per account and kind, and expire after seven days", () => {
  const local = storage();
  writeRecovery(local, { id: "a", owner: "u1", kind: "career", updatedAt: Date.now() - 1000, data: [1] });
  writeRecovery(local, { id: "b", owner: "u1", kind: "career", updatedAt: Date.now(), data: [2] });
  writeRecovery(local, { id: "c", owner: "u2", kind: "career", updatedAt: Date.now(), data: [3] });
  writeRecovery(local, { id: "d", owner: "u1", kind: "applications", updatedAt: Date.now(), data: [4] });
  writeRecovery(local, { id: "old", owner: "u1", kind: "career", updatedAt: Date.now() - RECOVERY_MAX_AGE - 1, data: [5] });
  local.setItem("career-recovery-v1:broken", "{not json");
  assert.deepEqual(readRecovery(local, "u1", "career").map((item) => item.id), ["b", "a"]);
  assert.equal(local.getItem("career-recovery-v1:old"), null);
  removeRecovery(local, "a");
  clearRecovery(local, "u1");
  assert.deepEqual(readRecovery(local, "u1", "applications"), []);
  assert.deepEqual(readRecovery(local, "u2", "career").map((item) => item.id), ["c"]);
});

test("recovered career saves are checked, then applied in order", () => {
  const data: CareerData = { ...EMPTY_DATA, skills: [{ id: id(1), name: "SQL", category: "" }] };
  const experience = { id: id(10), role: "Développeuse", company: "Acme", location: "", startDate: "2021", endDate: "", current: true, description: "API", position: 0 };
  const { entries, skipped } = usableCareerEntries([
    { changes: { profile: { ...EMPTY_DATA.profile, name: "Ada" } }, meta: { key: "profile", label: "Personal profile" } },
    { changes: { experiences: [experience], experienceSkills: [{ experienceId: id(10), skillIds: [id(1)] }] }, meta: { key: "experiences:" + id(10), label: "Experience · Développeuse" } },
    { changes: { experiences: [{ ...experience, id: "not-a-uuid" }] }, meta: {} },
    "garbage",
  ]);
  assert.equal(entries.length, 2);
  assert.equal(skipped, 2);
  const next = applyCareerEntries(data, entries);
  assert.equal(next.profile.name, "Ada");
  assert.equal(next.experiences[0].role, "Développeuse");
  assert.deepEqual(next.experiences[0].skills, ["SQL"]);
  assert.deepEqual(recoveredLabels(entries), { labels: ["Personal profile", "Experience · Développeuse"], more: 0 });
});

test("recovered studio saves keep only valid operations", () => {
  const app = { ...emptyApplication(id(20)), jobTitle: "Data engineer", letterText: "Madame, Monsieur" };
  const { entries, skipped } = usableApplicationEntries([
    { changes: { kind: "save", app }, meta: { key: "application:" + id(20), label: "Data engineer" } },
    { changes: { kind: "delete", id: id(21) }, meta: {} },
    { changes: { kind: "save", app: { ...app, cvTheme: "neon" } }, meta: {} },
    { changes: { kind: "unknown" } },
  ]);
  assert.deepEqual(entries.map((entry) => entry.changes.kind), ["save", "delete"]);
  assert.equal(skipped, 2);
  // The original application object is kept (every field), not a trimmed copy.
  const saved = entries[0].changes;
  assert.ok(saved.kind === "save" && saved.app.letterText === "Madame, Monsieur");
});
