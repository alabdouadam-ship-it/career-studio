import { test } from "node:test";
import assert from "node:assert/strict";
import { DocumentReadError, NOT_ADAPTED_MESSAGE, extractDocumentText, pageItemsToText } from "../lib/document-text.ts";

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
