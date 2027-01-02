import test from "node:test";
import assert from "node:assert/strict";
import { createQuickExportController } from "../lib/career/quick-export.ts";

test("B2 quick-export controller: zero downloads after Cancel/Annuler and opening another folder", () => {
  const ctrl = createQuickExportController();
  const downloads: Array<{ id: string; format: string; doc: string }> = [];

  // 1. User chooses Word Letter on dossier 79
  ctrl.request({ id: "app-79", format: "word", doc: "letter" });
  ctrl.onOpenFinished(true);
  const ready = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-79",
    outputTab: "letter",
    switching: false,
  });
  assert.deepEqual(ready, { id: "app-79", format: "word", doc: "letter" });

  // 2. Warning dialog appears; user clicks Annuler before download executes
  ctrl.cancel();
  assert.equal(ctrl.peek().pending, null);
  assert.equal(ctrl.peek().pendingWord, null);

  // 3. User returns to Mes documents and opens CV for dossier 78
  ctrl.onDirectNavigate();
  const stale = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    switching: false,
  });
  const staleWord = ctrl.consumeWordWhenReady({
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    wordBusy: false,
    busy: false,
  });
  if (staleWord) downloads.push({ id: staleWord.id, format: "word", doc: staleWord.doc });
  assert.equal(stale, null);
  assert.equal(staleWord, null);
  assert.equal(downloads.length, 0);
});

test("B2 quick-export controller: zero downloads after Escape/close, revisit, or failed open; then exactly one download for explicit new request", () => {
  const ctrl = createQuickExportController();
  const downloads: Array<{ id: string; format: string; doc: string }> = [];

  // Escape / dialog close before readiness
  ctrl.request({ id: "app-79", format: "word", doc: "letter" });
  ctrl.cancel();
  const afterClose = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-79",
    outputTab: "letter",
    switching: false,
  });
  assert.equal(afterClose, null);
  assert.equal(downloads.length, 0);

  // Failed open clears pending request so opening dossier 78 never inherits it
  ctrl.request({ id: "app-79", format: "pdf", doc: "cv" });
  ctrl.onOpenFinished(false);
  assert.equal(ctrl.peek().pending, null);
  const afterFail = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-79",
    outputTab: "cv",
    switching: false,
  });
  assert.equal(afterFail, null);
  assert.equal(downloads.length, 0);

  // Explicit new export request on dossier 78 triggers exactly ONE download
  ctrl.request({ id: "app-78", format: "word", doc: "cv" });
  ctrl.onOpenFinished(true);
  const ready78 = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    switching: false,
  });
  assert.deepEqual(ready78, { id: "app-78", format: "word", doc: "cv" });
  const word78 = ctrl.consumeWordWhenReady({
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    wordBusy: false,
    busy: false,
  });
  if (word78) downloads.push({ id: word78.id, format: "word", doc: word78.doc });

  // Re-checking produces zero duplicate downloads
  const duplicate = ctrl.consumeWordWhenReady({
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    wordBusy: false,
    busy: false,
  });
  assert.equal(duplicate, null);
  assert.deepEqual(downloads, [{ id: "app-78", format: "word", doc: "cv" }]);
});
