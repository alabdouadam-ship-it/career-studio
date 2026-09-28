import test from "node:test";
import assert from "node:assert/strict";
import { findSuggestions, skillSuggestions, hobbySuggestions } from "../lib/suggestions.ts";

test("search finds French and English labels and technical aliases", () => {
  assert.ok(findSuggestions(skillSuggestions, "fr", "python").includes("Programmation Python"));
  assert.ok(findSuggestions(skillSuggestions, "en", "gestion de projet").includes("Project management"));
  assert.ok(findSuggestions(skillSuggestions, "fr", "csharp").includes("Programmation C#"));
  assert.ok(findSuggestions(hobbySuggestions, "fr", "echecs").includes("Échecs"));
  assert.deepEqual(findSuggestions(skillSuggestions, "en", "C#"), ["C# programming"]);
});

test("existing profile wording is reused and selected skills are excluded", () => {
  assert.deepEqual(findSuggestions(skillSuggestions, "fr", "python", ["Python"]), ["Python"]);
  assert.deepEqual(findSuggestions(skillSuggestions, "fr", "gestion de projet", ["Project management"]), ["Project management"]);
  assert.deepEqual(findSuggestions(skillSuggestions, "fr", "gestion de projet", [], ["Project management"]), []);
  assert.equal(findSuggestions(skillSuggestions, "en", "", ["Custom skill", "custom skill"])[0], "Custom skill");
  assert.deepEqual(findSuggestions(skillSuggestions, "en", "a unique profession"), []);
});
