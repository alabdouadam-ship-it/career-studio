import { test } from "node:test";
import assert from "node:assert/strict";
import { DocumentReadError, NOT_ADAPTED_MESSAGE, extractDocumentText, pageItemsToText, withDocumentTask } from "../lib/document-text.ts";

test("PDF workers are released after load failure, extraction failure and success", async () => {
  for (const stage of ["load", "read", "success"]) {
    let destroyed = 0;
    const failure = new Error(stage);
    const task = { promise: stage === "load" ? Promise.reject(failure) : Promise.resolve("PDF"), destroy: async () => { destroyed++; } };
    const result = withDocumentTask(task, async value => { if (stage === "read") throw failure; return value; });
    if (stage === "success") assert.equal(await result, "PDF");
    else await assert.rejects(result, error => error === failure);
    assert.equal(destroyed, 1);
  }
});

test("a PDF cleanup error does not hide the original loading error", async () => {
  const failure = new Error("Protected PDF");
  await assert.rejects(withDocumentTask({ promise: Promise.reject(failure), destroy: async () => { throw new Error("Cleanup failed"); } }, async value => value), error => error === failure);
});

const item = (str: string, x: number, y: number, width: number, hasEOL = false) =>
  ({ str, transform: [1, 0, 0, 1, x, y], width, height: 10, hasEOL });

test("PDF text keeps line boundaries and word spacing", () => {
  const text = pageItemsToText([
    item("EXPERIENCE", 50, 700, 60, true),
    item("Engineer", 50, 680, 45), item("Acme", 100, 680, 25),
    item("Dévelop", 50, 660, 38), item("pement", 88, 660, 30),
  ]);
  assert.equal(text, "EXPERIENCE\nEngineer Acme\nDéveloppement");
});

test("files without enough selectable text are rejected as not suited", async () => {
  const file = new File(["Photo CV"], "scan.txt", { type: "text/plain" });
  await assert.rejects(extractDocumentText(file), (error: unknown) => error instanceof DocumentReadError && error.message === NOT_ADAPTED_MESSAGE);
});

test("text CVs are read and unsupported formats are refused", async () => {
  const body = "Ada Martin\nEXPERIENCE\n" + "Engineer at Acme, building APIs and data pipelines. ".repeat(5);
  const result = await extractDocumentText(new File([body], "cv.txt"));
  assert.ok(result.text.startsWith("Ada Martin\nEXPERIENCE"));
  assert.equal(result.imageOnlyPages, 0);
  await assert.rejects(extractDocumentText(new File([body], "cv.png")), DocumentReadError);
});

import { descriptionBlocks } from "../lib/career/description-blocks.ts";
test("CV formatting keeps paragraphs and explicit bullets without changing their text", () => {
  assert.deepEqual(descriptionBlocks("Projet C#\r\nSuite du projet\n\n- Analyse\n• Tests\n\n2019-2020 : livraison"), [
    { kind: "paragraph", lines: ["Projet C#", "Suite du projet"] },
    { kind: "list", lines: ["Analyse", "Tests"] },
    { kind: "paragraph", lines: ["2019-2020 : livraison"] },
  ]);
});
