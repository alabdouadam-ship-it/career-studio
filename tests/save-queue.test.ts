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

test("a rejected save stays in error even after later saves succeed", async () => {
  const { queue, sent } = queueWith({ "bad edit": [rejected] });
  queue.save("bad edit");
  queue.save("good edit");
  await queue.flush();
  assert.deepEqual(sent, ["bad edit", "good edit"], "later changes are still sent");
  assert.equal(queue.status.state, "error");
  assert.equal(queue.status.error, REJECTED_MESSAGE);
  assert.equal(queue.status.rejected, 1);
  assert.equal(queue.status.rejectedReason, rejected.ok ? "" : rejected.error);

  queue.save("another good edit");
  await queue.flush();
  assert.equal(queue.status.state, "error", "a successful save does not hide the rejected one");
  assert.equal(queue.hasUnsaved, true, "leaving the page must warn");
});

test("retry does not resend a rejected change; discarding it clears the error", async () => {
  const { queue, sent } = queueWith({ "bad edit": [rejected] });
  queue.save("bad edit");
  await queue.flush();
  queue.retry();
  await queue.flush();
  assert.deepEqual(sent, ["bad edit"], "resending cannot succeed");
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
  assert.deepEqual(
    { state: queue.status.state, unsaved: queue.hasUnsaved },
    { state: "saved", unsaved: false },
  );
});

test("status updates are reported, and debounced saves count as unsaved", async () => {
  const states: string[] = [];
  const queue = new SaveQueue<string>(async () => ok, (status) => states.push(status.state));
  queue.saveDebounced("profile", "typing", 5);
  assert.equal(queue.status.state, "saving");
  assert.equal(queue.hasUnsaved, true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await queue.flush();
  assert.equal(queue.status.state, "saved");
  assert.equal(states.at(-1), "saved");
});
