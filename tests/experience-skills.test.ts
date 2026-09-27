import assert from "node:assert/strict";
import test from "node:test";
import { addExperienceSkills, parseExperienceSkills } from "../lib/experience-skills.ts";

test("experience skills accept multiple separators and preserve technical names", () => {
  assert.deepEqual(parseExperienceSkills(" Excel, excel; C++\nC#\r\n .NET, Project   management, "),
    ["Excel", "C++", "C#", ".NET", "Project management"]);
  assert.deepEqual(parseExperienceSkills(undefined), []);
  assert.deepEqual(parseExperienceSkills([" Excel ", null, "excel"]), ["Excel"]);
});

test("saving and editing experience skills keeps existing profile skills and categories", () => {
  let next = 0;
  const createId = () => String(++next);
  const original = [{ id: "excel", name: "Excel", category: "Tools" }];
  const first = addExperienceSkills(original, parseExperienceSkills("EXCEL, Leadership"), createId);
  assert.deepEqual(first, [...original, { id: "1", name: "Leadership", category: "" }]);
  const reopened = JSON.parse(JSON.stringify({ skills: ["EXCEL", "Leadership"] }));
  assert.equal(parseExperienceSkills(reopened.skills).join(", "), "EXCEL, Leadership");
  const edited = addExperienceSkills(first, parseExperienceSkills("Excel, C++"), createId);
  assert.deepEqual(edited, [...first, { id: "2", name: "C++", category: "" }]);
  assert.deepEqual(addExperienceSkills(edited, [], createId), edited);
  assert.deepEqual(original, [{ id: "excel", name: "Excel", category: "Tools" }]);
});
