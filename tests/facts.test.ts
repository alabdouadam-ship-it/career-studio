import { test } from "node:test";
import assert from "node:assert/strict";
import { careerFacts, legacyCareerFacts } from "../lib/career/facts.ts";
import { careerDataFromRows } from "../lib/career/rows.ts";
import { saveExperienceChanges, upsertInList } from "../lib/career/changes.ts";
import { fingerprint } from "../lib/career/ids.ts";
import { EMPTY_DATA, type CareerData, type Experience } from "../lib/career/types.ts";

const A = "00000000-0000-4000-8000-00000000000a";
const S1 = "00000000-0000-4000-8000-000000000001";
const S2 = "00000000-0000-4000-8000-000000000002";
const key = (data: CareerData) => fingerprint(JSON.stringify(careerFacts(data)));

// An experience as the form builds it: record metadata first, then its fields.
function typedInForm(): CareerData {
  const item: Experience = {
    id: A, notes: "Remote team", sourceImportId: null, edited: true,
    role: "Engineer", company: "Acme", location: "Paris", startDate: "2019", endDate: "typed before ticking current", current: true,
    description: "APIs", skills: ["typescript", "SQL"],
  };
  const start: CareerData = { ...EMPTY_DATA, skills: [{ id: S1, name: "TypeScript", category: "Tech", notes: "" }] };
  const saved = saveExperienceChanges(start, item, () => S2);
  return { ...start, experiences: upsertInList(start.experiences, item), skills: saved.skills };
}

// The same experience after a reload: built from database rows, in another key order.
function loadedFromDatabase(): CareerData {
  return careerDataFromRows({
    profile: null,
    experiences: [{ id: A, role: "Engineer", company: "Acme", location: "Paris", start_date: "2019", end_date: "", is_current: true, description: "APIs", notes: "Remote team", position: 0, source_import_id: null, edited_at: "2026-09-27T10:00:00Z" }],
    education: [], credentials: [], hobbies: [],
    skills: [{ id: S1, name: "TypeScript", category: "Tech", position: 0 }, { id: S2, name: "SQL", position: 1 }],
    experienceSkills: [{ experience_id: A, skill_id: S1, position: 0 }, { experience_id: A, skill_id: S2, position: 1 }],
    latestImport: null,
  });
}

test("the same facts give the same fingerprint whether typed in a form or loaded from the database", () => {
  const typed = typedInForm();
  const loaded = loadedFromDatabase();
  assert.notEqual(JSON.stringify(legacyCareerFacts(typed)), JSON.stringify(legacyCareerFacts(loaded)), "the raw records differ in shape and key order");
  assert.deepEqual(careerFacts(typed), careerFacts(loaded));
  assert.equal(key(typed), key(loaded));
});

test("bookkeeping does not change the fingerprint; facts do", () => {
  const loaded = loadedFromDatabase();
  const experience = loaded.experiences[0];
  // Unlinking a CV import, the "edited" flag or a list position is not a change of facts.
  const bookkeeping = { ...loaded, experiences: [{ ...experience, sourceImportId: S1, edited: false, position: 3 } as Experience] };
  assert.equal(key(bookkeeping), key(loaded));
  assert.equal(key({ ...loaded, importedText: "raw CV text" }), key(loaded), "imported raw text is not a fact");
  for (const changed of [
    { ...loaded, experiences: [{ ...experience, description: "APIs and data" }] },
    { ...loaded, experiences: [{ ...experience, current: false, endDate: "2024" }] },
    { ...loaded, experiences: [{ ...experience, skills: ["TypeScript"] }] },
    { ...loaded, profile: { ...loaded.profile, title: "Engineer" } },
    { ...loaded, skills: [...loaded.skills, { id: "00000000-0000-4000-8000-000000000003", name: "Go", category: "", notes: "" }] },
  ]) assert.notEqual(key(changed), key(loaded));
});

test("facts sent to AI keep ids and content but no bookkeeping", () => {
  const facts = careerFacts(typedInForm());
  assert.equal(facts.experiences[0].id, A, "the tailored CV refers to experiences by id");
  assert.equal(facts.experiences[0].endDate, "", "a current role has no end date");
  assert.deepEqual(facts.experiences[0].skills, ["TypeScript", "SQL"], "skills are spelled as in the profile");
  assert.equal(JSON.stringify(facts).includes("sourceImportId"), false);
  assert.equal(JSON.stringify(facts).includes("edited"), false);
});

 test("excluded experiences stay in the profile but leave AI facts and change document fingerprints",()=>{
 const data=typedInForm();const before=key(data);const id=data.experiences[0].id;
 data.experiences[0].showOnCv=false;
 assert.equal(careerFacts(data).experiences.some(e=>e.id===id),false);
 assert.equal(legacyCareerFacts(data).experiences.some(e=>e.id===id),false);
 assert.notEqual(key(data),before);
 data.experiences[0].showOnCv=true;assert.equal(key(data),before);
 });
