import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createQuickExportController } from "../lib/career/quick-export.ts";
import { makeWordDocument } from "../lib/word-export.ts";

/** Extracts `word/document.xml` text from a generated `.docx` ZIP buffer. */
function extractDocxDocumentXml(zipBuffer: Buffer): string {
  let offset = 0;
  while (offset + 30 <= zipBuffer.length) {
    if (zipBuffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compression = zipBuffer.readUInt16LE(offset + 8);
    const compressedSize = zipBuffer.readUInt32LE(offset + 18);
    const nameLen = zipBuffer.readUInt16LE(offset + 26);
    const extraLen = zipBuffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = zipBuffer.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const dataStart = nameStart + nameLen + extraLen;
    const dataEnd = dataStart + compressedSize;
    if (name === "word/document.xml") {
      const payload = zipBuffer.subarray(dataStart, dataEnd);
      if (compression === 0) return payload.toString("utf8");
      if (compression === 8) return zlib.inflateRawSync(payload).toString("utf8");
    }
    offset = dataEnd;
  }
  throw new Error("word/document.xml not found in DOCX archive");
}

test("B2 unified quick-export controller: zero downloads across Annuler, Escape, failed Word Letter open, and fast nav before 180ms timer; then exactly 1 verified DOCX for explicit CV 78", async () => {
  const ctrl = createQuickExportController();
  const downloads: Array<{ id: string; doc: "cv" | "letter"; xml: string }> = [];

  async function runDownload(id: string, doc: "cv" | "letter") {
    const marker =
      id === "app-78" && doc === "cv"
        ? "MARKER_CV_78_VERIFIED"
        : "MARKER_LETTER_79_FORBIDDEN";
    const blob = await makeWordDocument([{ text: marker }], "fr");
    const buf = Buffer.from(await blob.arrayBuffer());
    downloads.push({ id, doc, xml: extractDocxDocumentXml(buf) });
  }

  // 1. Annuler on Word Letter 79 -> open CV 78 -> 0 downloads
  ctrl.request({ id: "app-79", format: "word", doc: "letter" });
  ctrl.onOpenFinished(true);
  const ready1 = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-79",
    outputTab: "letter",
    switching: false,
  });
  assert.ok(ready1);
  assert.equal(ctrl.isEpochActive(ready1.epoch), true);
  // Dialog opens, user clicks Annuler
  ctrl.cancel();
  assert.equal(ctrl.isEpochActive(ready1.epoch), false);
  ctrl.onDirectNavigate();
  const wordAfterCancel = ctrl.consumeWordWhenReady({
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    wordBusy: false,
    busy: false,
  });
  assert.equal(wordAfterCancel, null);
  assert.equal(downloads.length, 0);

  // 2. Escape / close on Word Letter 79 -> reopen Letter 79 directly -> 0 downloads
  ctrl.request({ id: "app-79", format: "word", doc: "letter" });
  ctrl.onOpenFinished(true);
  const ready2 = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-79",
    outputTab: "letter",
    switching: false,
  });
  assert.ok(ready2);
  ctrl.cancel(); // Escape
  ctrl.onDirectNavigate(); // Reopen 79 Letter directly
  assert.equal(
    ctrl.consumeWordWhenReady({
      step: "review",
      applicationId: "app-79",
      outputTab: "letter",
      wordBusy: false,
      busy: false,
    }),
    null,
  );
  assert.equal(downloads.length, 0);

  // 3. Failed open of Word Letter 79 -> open CV 78 -> 0 downloads
  ctrl.request({ id: "app-79", format: "word", doc: "letter" });
  ctrl.onOpenFinished(false); // simulated loadApplicationResult failure
  assert.equal(ctrl.peek().pending, null);
  assert.equal(ctrl.peek().pendingWord, null);
  ctrl.onDirectNavigate();
  assert.equal(
    ctrl.consumeWhenReady({
      view: "create",
      step: "review",
      applicationId: "app-78",
      outputTab: "cv",
      switching: false,
    }),
    null,
  );
  assert.equal(downloads.length, 0);

  // 4. Fast navigation before 180ms timer expires -> epoch invalidated -> 0 downloads
  ctrl.request({ id: "app-79", format: "word", doc: "letter" });
  ctrl.onOpenFinished(true);
  const readyFast = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-79",
    outputTab: "letter",
    switching: false,
  });
  assert.ok(readyFast);
  // Before 180ms timer fires, user switches away to dossier 78
  ctrl.onDirectNavigate();
  assert.equal(ctrl.isEpochActive(readyFast.epoch), false);
  assert.equal(
    ctrl.consumeWordWhenReady({
      step: "review",
      applicationId: "app-79",
      outputTab: "letter",
      wordBusy: false,
      busy: false,
    }),
    null,
  );
  assert.equal(downloads.length, 0);

  // 5. Positive case: explicit Word CV 78 -> exactly ONE verified DOCX with CV 78 marker and NO Letter 79 text
  ctrl.request({ id: "app-78", format: "word", doc: "cv" });
  ctrl.onOpenFinished(true);
  const ready78 = ctrl.consumeWhenReady({
    view: "create",
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    switching: false,
  });
  assert.ok(ready78);
  assert.equal(ctrl.isEpochActive(ready78.epoch), true);
  const word78 = ctrl.consumeWordWhenReady({
    step: "review",
    applicationId: "app-78",
    outputTab: "cv",
    wordBusy: false,
    busy: false,
  });
  assert.deepEqual(word78, { id: "app-78", doc: "cv" });
  await runDownload(word78.id, word78.doc);

  // Re-render / return to Mes documents and reopen 78 -> zero duplicate downloads
  assert.equal(
    ctrl.consumeWordWhenReady({
      step: "review",
      applicationId: "app-78",
      outputTab: "cv",
      wordBusy: false,
      busy: false,
    }),
    null,
  );
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].xml, /MARKER_CV_78_VERIFIED/);
  assert.doesNotMatch(downloads[0].xml, /MARKER_LETTER_79_FORBIDDEN/);
});

test("B2 UI wiring uses unified quickExportController.consumeWordWhenReady and epoch guard (no parallel unused path)", () => {
  const ws = fs.readFileSync(path.join(process.cwd(), "components", "career-workspace.tsx"), "utf8");
  assert.match(ws, /quickExportController\.consumeWordWhenReady\(/);
  assert.match(ws, /quickExportCtrl\.isEpochActive\(req\.epoch\)/);
  assert.doesNotMatch(ws, /pendingQuickWord/);
});
