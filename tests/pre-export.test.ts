import { test } from "node:test";
import assert from "node:assert/strict";
import { estimatedA4Pages, preExportWarnings } from "../lib/career/pre-export.ts";
import { EMPTY_PROFILE } from "../lib/career/types.ts";

const profile = { ...EMPTY_PROFILE, name: "Ada", email: "ada@example.com", phone: "+33 1 23 45 67 89", location: "Paris" };
const base = { mode: "both" as const, profile, cvOutdated: false, letterOutdated: false, cvPages: 1, letterText: "Madame, Monsieur" };
const ids = (input: Parameters<typeof preExportWarnings>[0]) => preExportWarnings(input).map((warning) => warning.id);

test("a complete, current, short export has no warnings", () => {
  assert.deepEqual(ids(base), []);
});

test("missing contact details point to the profile field", () => {
  const warnings = preExportWarnings({ ...base, profile: { ...profile, phone: " ", location: "" } });
  assert.deepEqual(warnings.map(({ id, action, field }) => [id, action, field]), [["phone", "contact", "phone"], ["location", "contact", "location"]]);
});

test("outdated documents and length are checked only for the documents exported", () => {
  const long = "mot ".repeat(451);
  const input = { ...base, cvOutdated: true, letterOutdated: true, cvPages: 3, letterText: long };
  assert.deepEqual(ids(input), ["cv-outdated", "cv-length", "letter-outdated", "letter-length"]);
  assert.deepEqual(ids({ ...input, mode: "cv" }), ["cv-outdated", "cv-length"]);
  assert.deepEqual(ids({ ...input, mode: "letter" }), ["letter-outdated", "letter-length"]);
  assert.equal(preExportWarnings(input).find((warning) => warning.id === "cv-length")?.pages, 3);
  assert.deepEqual(ids({ ...base, cvPages: 2, letterText: "mot ".repeat(450) }), []);
  assert.deepEqual(ids({ ...base, mode: "cv", cvPages: null }), ["length-unavailable"]);
});

test("page estimates round up, with a pixel of tolerance for a full page", () => {
  assert.equal(estimatedA4Pages(1123, 1123), 1);
  assert.equal(estimatedA4Pages(1124, 1123), 1);
  assert.equal(estimatedA4Pages(1125, 1123), 2);
  assert.equal(estimatedA4Pages(3000, 1123), 3);
  assert.equal(estimatedA4Pages(0, 1123), null);
  assert.equal(estimatedA4Pages(500, 0), null);
});
