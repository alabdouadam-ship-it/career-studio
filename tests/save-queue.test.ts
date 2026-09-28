import { test } from "node:test";
import assert from "node:assert/strict";
import { REJECTED_MESSAGE, SaveQueue, type SaveResult } from "../lib/save-queue.ts";

const ok: SaveResult = { ok: true };
const rejected: SaveResult = { ok: false, error: "Some information is invalid or too long.", retryable: false };
const offline: SaveResult = { ok: false, error: "Your changes could not be saved. Please try again.", retryable: true };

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
