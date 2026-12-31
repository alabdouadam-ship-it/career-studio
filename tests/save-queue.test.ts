import { test } from "node:test";
import assert from "node:assert/strict";
import { REJECTED_MESSAGE, SaveQueue, type SaveResult } from "../lib/save-queue.ts";
import { authSaveFailure, saveFailure, SESSION_SAVE_ERROR } from "../lib/career/save-errors.ts";
import { clearAfterPendingSaves } from "../lib/career/clear-workspace.ts";

const ok: SaveResult = { ok: true };
const rejected: SaveResult = { ok: false, error: "Some information is invalid or too long.", retryable: false };
const offline: SaveResult = { ok: false, error: "Your changes could not be saved. Please try again.", retryable: true };

test("clearing waits for the active write and discards pending writes only after success", async () => {
  const calls: string[] = [];
  let finish!: (result: SaveResult) => void;
  const queue = new SaveQueue<string>(value => {
    calls.push(value);
    return new Promise(resolve => { finish = resolve; });
  });
  queue.save("active");
  queue.save("pending");
  queue.saveDebounced("profile", "typing", { delay: 5 });
  const clearing = clearAfterPendingSaves([queue], async () => {
    calls.push("delete");
    assert.deepEqual(queue.recoverable.map(entry => entry.changes), ["pending", "typing"]);
    return ok;
  });
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.deepEqual(calls, ["active"], "no writes or deletion can overtake the in-flight request");
  finish(ok);
  assert.deepEqual(await clearing, ok);
  await queue.flush();
  assert.deepEqual(calls, ["active", "delete"]);
  assert.deepEqual(queue.recoverable, []);
});

for (const throws of [false, true]) {
  test(`failed deletion preserves pending work and recovery copies (${throws ? "network throw" : "server refusal"})`, async () => {
    const queue = new SaveQueue<string>(async () => offline);
    queue.save("unsaved", { key: "profile" });
    await queue.flush();
    let journal: string[] = [];
    queue.setJournal(entries => { journal = entries.map(entry => entry.changes); });
    queue.saveDebounced("profile", "typing", { delay: 5 });
    const result = await clearAfterPendingSaves([queue], async () => {
      await new Promise(resolve => setTimeout(resolve, 15));
      assert.deepEqual(journal, ["unsaved", "typing"]);
      if (throws) throw new Error("Network lost");
      return rejected;
    });
    await queue.flush();
    assert.equal(result.ok, false);
    assert.deepEqual(queue.recoverable.map(entry => entry.changes), ["unsaved", "typing"]);
    assert.deepEqual(journal, ["unsaved", "typing"]);
    assert.equal(queue.status.state, "error");
  });
}

test("known permanent service errors require intervention, while temporary errors remain retryable", () => {
  for (const code of ["42501", "42703", "42P01", "42883", "PGRST202", "PGRST204", "PGRST205", "PGRST301", "PGRST302", "PGRST303", "23505", "22001"]) {
    assert.equal(saveFailure({ code }).retryable, false, code);
  }
  for (const code of ["08006", "40001", "40P01", "57014", "53300", "PGRST000", "PGRST003", ""]) {
    assert.equal(saveFailure({ code }).retryable, true, code);
  }
  for (const status of [429, 500, 503, 504, 0]) assert.equal(authSaveFailure({ status }).retryable, true);
  assert.deepEqual(authSaveFailure({ status: 400 }), SESSION_SAVE_ERROR);
  assert.deepEqual(authSaveFailure({ status: 401 }), SESSION_SAVE_ERROR);
});

test("permission, schema and session failures preserve work without blocking later saves", async () => {
  const failures = [saveFailure({ code: "42501" }), saveFailure({ code: "42703" }), SESSION_SAVE_ERROR];
  for (const failure of failures) {
    const sent: string[] = [];
    const queue: SaveQueue<string> = new SaveQueue<string>(async (value): Promise<SaveResult> => {
      sent.push(value);
      return value === "needs intervention" ? failure : ok;
    });
    queue.save("needs intervention", { key: "profile", label: "Profile" });
    queue.save("later", { key: "skill" });
    await queue.flush();
    assert.deepEqual(sent, ["needs intervention", "later"]);
    assert.equal(queue.status.state, "error");
    assert.equal(queue.status.retryable, false);
    assert.equal(queue.status.rejected[0].reason, failure.error);
    assert.deepEqual(queue.recoverable.map(entry => entry.changes), ["needs intervention"]);
    queue.retry();
    await queue.flush();
    assert.equal(sent.length, 2, "unchanged rejected data is not repeatedly resent");
  }
});

for (const outcome of ["success", "rejected", "offline", "throw"] as const) {
  test(`reset during an in-flight ${outcome} preserves new saves and ignores the old result`, async () => {
    const sent: string[] = [];
    let finish!: (result: SaveResult) => void;
    let fail!: (reason: Error) => void;
    const oldRequest = new Promise<SaveResult>((resolve, reject) => { finish = resolve; fail = reject; });
    const queue = new SaveQueue<string>(async (change) => {
      sent.push(change);
      return change === "old" ? oldRequest : ok;
    });
    queue.save("old", { key: "profile" });
    queue.save("discarded");
    queue.reset();
    queue.save("new", { key: "profile" });
    queue.save("next");
    assert.deepEqual(sent, ["old"], "requests remain serialized across reset");
    assert.deepEqual(queue.recoverable.map(entry => entry.changes), ["new", "next"]);
    if (outcome === "throw") fail(new Error("lost connection"));
    else finish(outcome === "success" ? ok : outcome === "rejected" ? rejected : offline);
    await queue.flush();
    assert.deepEqual(sent, ["old", "new", "next"]);
    assert.equal(queue.status.state, "saved");
    assert.equal(queue.status.error, "");
    assert.deepEqual(queue.recoverable, []);
    assert.equal(queue.hasUnsaved, false);
  });
}

test("reset without new saves does not resurrect a late rejection", async () => {
  let finish!: (result: SaveResult) => void;
  const queue = new SaveQueue<string>(() => new Promise(resolve => { finish = resolve; }));
  queue.save("old");
  queue.reset();
  finish(rejected);
  await queue.flush();
  assert.equal(queue.status.state, "saved");
  assert.deepEqual(queue.recoverable, []);
});

function queueWith(results: Record<string, SaveResult[]>) {
  const sent: string[] = [];
  const queue = new SaveQueue<string>(async (changes) => {
    sent.push(changes);
    return results[changes]?.shift() ?? ok;
  });
  return { queue, sent };
}

test("a rejected save stays in error, naming the record, even after unrelated saves succeed", async () => {
  const { queue, sent } = queueWith({ "bad edit": [rejected] });
  queue.save("bad edit", { key: "experiences:e1", label: "Experience: Analyst" });
  queue.save("good edit", { key: "skills:s1", label: "Skill: SQL" });
  await queue.flush();
  assert.deepEqual(sent, ["bad edit", "good edit"], "later changes are still sent");
  assert.equal(queue.status.state, "error");
  assert.equal(queue.status.error, REJECTED_MESSAGE);
  assert.deepEqual(queue.status.rejected, [
    { key: "experiences:e1", label: "Experience: Analyst", reason: "Some information is invalid or too long." },
  ]);

  queue.save("another good edit", { key: "skills:s2" });
  await queue.flush();
  assert.equal(queue.status.state, "error", "an unrelated successful save does not hide the rejected one");
  assert.equal(queue.hasUnsaved, true, "leaving the page must warn");
});

test("saving the same record again successfully clears its rejection", async () => {
  const { queue } = queueWith({ "too long": [rejected] });
  queue.save("too long", { key: "experiences:e1", label: "Experience: Analyst" });
  await queue.flush();
  assert.equal(queue.status.rejected.length, 1);
  queue.save("fixed", { key: "experiences:e1", label: "Experience: Analyst" });
  await queue.flush();
  assert.deepEqual(queue.status.rejected, []);
  assert.equal(queue.status.state, "saved");
});

test("rejections without a key are each kept; retry never resends them; discarding clears them", async () => {
  const { queue, sent } = queueWith({ a: [rejected], b: [rejected] });
  queue.save("a");
  queue.save("b");
  await queue.flush();
  assert.equal(queue.status.rejected.length, 2);
  queue.retry();
  await queue.flush();
  assert.deepEqual(sent, ["a", "b"], "resending cannot succeed");
  queue.discardRejected();
  assert.equal(queue.status.state, "saved");
  assert.equal(queue.hasUnsaved, false);
});

test("a temporary failure keeps the change queued, in order, until retry succeeds", async () => {
  const { queue, sent } = queueWith({ first: [offline] });
  queue.save("first");
  queue.save("second");
  await queue.flush();
  assert.deepEqual(sent, ["first"], "later changes wait so they stay in order");
  assert.equal(queue.status.state, "error");
  assert.equal(queue.status.retryable, true);
  assert.equal(queue.hasUnsaved, true);
  queue.retry();
  await queue.flush();
  assert.deepEqual(sent, ["first", "first", "second"]);
  assert.equal(queue.status.state, "saved");
  assert.equal(queue.status.error, "");
});

test("a thrown request counts as a temporary failure; reset drops everything", async () => {
  const queue = new SaveQueue<string>(async () => {
    throw new Error("network down");
  });
  queue.save("edit");
  await queue.flush();
  assert.equal(queue.status.retryable, true);
  queue.reset();
  assert.deepEqual({ state: queue.status.state, unsaved: queue.hasUnsaved }, { state: "saved", unsaved: false });
});

test("debounced saves count as unsaved and carry their record key", async () => {
  const states: string[] = [];
  const queue = new SaveQueue<string>(async (changes) => (changes === "bad profile" ? rejected : ok), (status) => states.push(status.state));
  queue.saveDebounced("profile", "bad profile", { delay: 5, label: "Personal profile" });
  assert.equal(queue.status.state, "saving");
  assert.equal(queue.hasUnsaved, true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queue.flush();
  assert.deepEqual(queue.status.rejected.map((item) => item.key), ["profile"]);
  queue.saveDebounced("profile", "fixed profile", { delay: 5 });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queue.flush();
  assert.equal(queue.status.state, "saved");
  assert.equal(states.at(-1), "saved");
});

test("autoRetry retries temporary failures with backoff and recovers automatically", async () => {
  let attempts = 0;
  const queue = new SaveQueue<string>(
    async () => {
      attempts += 1;
      return attempts < 3 ? offline : ok;
    },
    () => {},
    { autoRetry: true, retryBaseDelayMs: 15, retryMaxDelayMs: 60, maxAutoRetries: 4, jitterRatio: 0 },
  );
  queue.save("draft", { key: "app:1" });
  await queue.flush();
  assert.equal(attempts, 1);
  assert.equal(queue.status.state, "error");
  assert.equal(queue.status.retryable, true);

  await new Promise((resolve) => setTimeout(resolve, 120));
  await queue.flush();
  assert.equal(attempts, 3);
  assert.equal(queue.status.state, "saved");
  assert.equal(queue.hasUnsaved, false);
  queue.dispose();
});

test("autoRetry stops at maxAutoRetries until manual retry resets the counter", async () => {
  let attempts = 0;
  let succeed = false;
  const queue = new SaveQueue<string>(
    async () => {
      attempts += 1;
      return succeed ? ok : offline;
    },
    () => {},
    { autoRetry: true, retryBaseDelayMs: 12, retryMaxDelayMs: 25, maxAutoRetries: 2, jitterRatio: 0 },
  );
  queue.save("draft", { key: "app:2" });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(attempts, 3, "1 initial attempt + 2 automatic retries");
  assert.equal(queue.status.state, "error");
  assert.equal(queue.status.retryable, true);

  // Manual retry resets the counter and succeeds once server is healthy.
  succeed = true;
  queue.retry();
  await queue.flush();
  assert.equal(attempts, 4);
  assert.equal(queue.status.state, "saved");
  queue.dispose();
});

test("pause and reset cancel scheduled auto-retry timers", async () => {
  let attempts = 0;
  const queue = new SaveQueue<string>(
    async () => {
      attempts += 1;
      return offline;
    },
    () => {},
    { autoRetry: true, retryBaseDelayMs: 25, retryMaxDelayMs: 50, maxAutoRetries: 3, jitterRatio: 0 },
  );
  queue.save("draft", { key: "app:3" });
  await queue.flush();
  assert.equal(attempts, 1);
  await queue.pause();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(attempts, 1, "no retry fires while paused");
  queue.reset();
  queue.resume();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(attempts, 1, "no retry fires after reset");
  queue.dispose();
});
