import { test } from "node:test";
import assert from "node:assert/strict";
import { safeSlice, stripLoneSurrogates } from "../lib/text-safe.ts";

test("safeSlice leaves normal ASCII and accented text intact within limit", () => {
  assert.equal(safeSlice("Développeur Senior", 50), "Développeur Senior");
  assert.equal(safeSlice("Développeur Senior", 11), "Développeur");
  assert.equal(safeSlice("hello", 0), "");
  assert.equal(safeSlice("", 10), "");
});

test("safeSlice never splits a UTF-16 surrogate pair emoji at the boundary", () => {
  // "abc" (3 units) + "🚀" (2 units: \uD83D \uDE80) + "def" (3 units)
  const text = "abc🚀def";
  assert.equal(safeSlice(text, 4), "abc");
  assert.equal(safeSlice(text, 5), "abc🚀");
  assert.equal(safeSlice(text, 6), "abc🚀d");

  // Serialized JSON must never contain lone surrogate escapes.
  for (let limit = 0; limit <= text.length; limit += 1) {
    const sliced = safeSlice(text, limit);
    assert.ok(sliced.length <= limit);
    assert.doesNotMatch(JSON.stringify(sliced), /\\u[dD][89a-fA-F][0-9a-fA-F]{2}/);
  }
});

test("stripLoneSurrogates removes orphaned high and low surrogates while keeping valid pairs", () => {
  const dirty = "a\uD83Db\uDE80c🚀d\uD83D";
  assert.equal(stripLoneSurrogates(dirty), "abc🚀d");
  assert.equal(safeSlice(dirty, 100), "abc🚀d");
});
