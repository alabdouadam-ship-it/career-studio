import { test } from "node:test";
import assert from "node:assert/strict";
import { careerChangesSchema, careerDataFromRows, toRpcPayload } from "../lib/career/rows.ts";
import { saveExperienceChanges, upsertInList } from "../lib/career/changes.ts";
import { fingerprint, newId } from "../lib/career/ids.ts";
import { EMPTY_DATA } from "../lib/career/types.ts";
import { savePayloadFits, MAX_SAVE_BYTES } from "../lib/career/payload-size.ts";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const S1 = "00000000-0000-4000-8000-000000000001";
const S2 = "00000000-0000-4000-8000-000000000002";

test("driving licence round-trips through the profile without exposing a database field",()=>{
 const rows={profile:{driving_license:"B"},experiences:[],education:[],skills:[],credentials:[],hobbies:[],experienceSkills:[],latestImport:null};
 const data=careerDataFromRows(rows);
 assert.equal(data.profile.drivingLicense,"B");assert.equal("driving_license" in data.profile,false);
 const payload=toRpcPayload(careerChangesSchema.parse({profile:{...data.profile,drivingLicense:"A, B"}}));
 assert.equal((payload.profile as {driving_license:string}).driving_license,"A, B");
 assert.equal(careerChangesSchema.safeParse({profile:{drivingLicense:"x".repeat(81)}}).success,false);
});

test("database rows become ordered career data with experience skill names", () => {
  const data = careerDataFromRows({
    profile: { name: "Ada", email: "ada@example.com", title: null },
    experiences: [
      { id: B, role: "Lead", position: 1, is_current: true, source_import_id: null },
      { id: A, role: "Engineer", company: "Acme", start_date: "2019", position: 0, notes: "Remote team", source_import_id: S1 },
    ],
    education: null,
    skills: [{ id: S2, name: "SQL", position: 1 }, { id: S1, name: "TypeScript", category: "Tech", position: 0 }],
    credentials: [],
    hobbies: [{ id: A, name: "Chess", show_on_cv: true, kind: "unknown", position: 0 }],
    experienceSkills: [{ experience_id: A, skill_id: S2, position: 1 }, { experience_id: A, skill_id: S1, position: 0 }],
    latestImport: { file_name: "cv.pdf", extracted_text: "raw", unassigned_text: "left over" },
  });
  assert.equal(data.profile.name, "Ada");
  assert.equal(data.profile.title, "");
  assert.deepEqual(data.experiences.map((item) => item.role), ["Engineer", "Lead"]);
  assert.deepEqual(data.experiences[0].skills, ["TypeScript", "SQL"]);
  assert.equal(data.experiences[0].notes, "Remote team");
  assert.equal(data.experiences[0].sourceImportId, S1);
  assert.equal(data.experiences[1].current, true);
  assert.deepEqual(data.education, []);
  assert.deepEqual(data.skills.map((item) => item.name), ["TypeScript", "SQL"]);
  assert.equal(data.hobbies[0].kind, "hobby");
  assert.equal(data.hobbies[0].showOnCv, true);
  assert.equal(data.importedFileName, "cv.pdf");
  assert.equal(data.unassignedText, "left over");
});

test("missing profile and import rows fall back to empty values", () => {
  const data = careerDataFromRows({ profile: null, experiences: [], education: [], skills: [], credentials: [], hobbies: [], experienceSkills: [], latestImport: null });
  assert.deepEqual(data, EMPTY_DATA);
});

test("changes are validated against database limits", () => {
  assert.equal(careerChangesSchema.safeParse({ experiences: [{ id: "not-a-uuid", position: 0 }] }).success, false);
  assert.equal(careerChangesSchema.safeParse({ skills: [{ id: A, name: "  ", position: 0 }] }).success, false);
  assert.equal(careerChangesSchema.safeParse({ profile: { name: "x".repeat(201) } }).success, false);
  assert.equal(careerChangesSchema.safeParse({ deletes: { skills: [A, "bad"] } }).success, false);
  const parsed = careerChangesSchema.parse({ experiences: [{ id: A, role: "Engineer", position: 0 }] });
  assert.equal(parsed.experiences?.[0].description, "");
});

test("RPC payload uses database column names", () => {
  const payload = toRpcPayload(careerChangesSchema.parse({
    cvImport: { id: B, fileName: "cv.pdf", method: "ai", extractedText: "raw", unassignedText: "" },
    experiences: [{ id: A, role: "Engineer", startDate: "2019", endDate: "2021", current: true, position: 2, sourceImportId: B }],
    hobbies: [{ id: S1, name: "Chess", showOnCv: true, position: 0 }],
    experienceSkills: [{ experienceId: A, skillIds: [S1] }],
    deletes: { credentials: [S2] },
  }));
  assert.deepEqual(payload.cv_import, { id: B, file_name: "cv.pdf", method: "ai", extracted_text: "raw", unassigned_text: "" });
  const experience = (payload.experiences as Array<Record<string, unknown>>)[0];
  assert.equal(experience.start_date, "2019");
  assert.equal(experience.end_date, "", "a current role has no end date");
  assert.equal(experience.is_current, true);
  assert.equal(experience.source_import_id, B);
  assert.equal((payload.hobbies as Array<Record<string, unknown>>)[0].show_on_cv, true);
  assert.deepEqual(payload.experience_skills, [{ experience_id: A, skill_ids: [S1] }]);
  assert.deepEqual(payload.deletes, { credentials: [S2] });
});

test("saving an experience creates missing skills and links existing ones", () => {
  const data = { ...EMPTY_DATA, skills: [{ id: S1, name: "Excel", category: "Tools" }] };
  const { changes, skills } = saveExperienceChanges(data, {
    id: A, role: "Analyst", company: "", location: "", startDate: "", endDate: "", current: false, description: "", skills: ["EXCEL", "SQL"],
  }, () => S2);
  assert.deepEqual(skills.map((skill) => skill.name), ["Excel", "SQL"]);
  assert.deepEqual(changes.skills, [{ id: S2, name: "SQL", category: "", position: 1 }]);
  assert.equal(changes.experiences?.[0].position, 0);
  assert.deepEqual(changes.experienceSkills, [{ experienceId: A, skillIds: [S1, S2] }]);
});

test("edited records keep their place; ids are UUIDs; fingerprints are stable", () => {
  const list = [{ id: "1", name: "a" }, { id: "2", name: "b" }];
  assert.deepEqual(upsertInList(list, { id: "1", name: "A" }).map((item) => item.name), ["A", "b"]);
  assert.deepEqual(upsertInList(list, { id: "3", name: "c" }).map((item) => item.id), ["1", "2", "3"]);
  assert.match(newId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(fingerprint("same"), fingerprint("same"));
  assert.notEqual(fingerprint("a"), fingerprint("b"));
  assert.equal(fingerprint("x").length, 16);
});
test("save size counts encoded bytes and accepts imports above the old 1 MiB transport limit", () => {
  assert.equal(savePayloadFits({ text: "x".repeat(1100000) }), true);
  assert.equal(savePayloadFits({ text: "é".repeat(1600000) }), false);
  assert.equal(savePayloadFits("x".repeat(MAX_SAVE_BYTES - 2)), true);
  assert.equal(savePayloadFits("x".repeat(MAX_SAVE_BYTES - 1)), false);
  assert.equal(savePayloadFits({ text: "\n".repeat(1600000) }), false, "JSON escaping counts too");
});

test("experience visibility persists through loading and edits, with legacy records included",()=>{
 const loaded=careerDataFromRows({profile:{},experiences:[{id:A,show_on_cv:false},{id:B}],education:[],skills:[],credentials:[],hobbies:[],experienceSkills:[],latestImport:null});
 assert.equal(loaded.experiences[0].showOnCv,false);
 assert.notEqual(loaded.experiences[1].showOnCv,false);
 const {changes}=saveExperienceChanges(loaded,{...loaded.experiences[0],description:"Edited"},newId);
 const payload=toRpcPayload(careerChangesSchema.parse(changes));
 assert.equal((payload.experiences as {show_on_cv:boolean}[])[0].show_on_cv,false);
});
