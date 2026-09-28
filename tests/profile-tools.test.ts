import { test } from "node:test";
import assert from "node:assert/strict";
import { dateValue, sortByRecent } from "../lib/career/chronology.ts";
import { profilePrompts } from "../lib/career/completion.ts";
import { filterSkills, findDuplicateSkills, mergeSkills, skillCategories, sortSkills } from "../lib/career/skill-tools.ts";
import { changesProblem } from "../lib/career/validate.ts";
import { EMPTY_DATA, type CareerData, type Experience, type Skill } from "../lib/career/types.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const skill = (n: number, name: string, category = "", notes = ""): Skill => ({ id: id(n), name, category, notes });
const job = (n: number, startDate: string, endDate: string, current = false, extra: Partial<Experience> = {}): Experience => ({
  id: id(100 + n), role: "Role " + n, company: "Co", location: "", startDate, endDate, current, description: "Did things", ...extra,
});

test("dates written in different ways are read as year and month", () => {
  assert.equal(dateValue("Jan 2022"), 202201);
  assert.equal(dateValue("janv. 2022"), 202201);
  assert.equal(dateValue("septembre 2020"), 202009);
  assert.equal(dateValue("03/2021"), 202103);
  assert.equal(dateValue("2019-11"), 201911);
  assert.equal(dateValue("2018"), 201800);
  assert.equal(dateValue("Aujourd’hui"), null);
  assert.equal(dateValue(""), null);
});

test("most recent first puts ongoing roles first and undated ones last", () => {
  const items = [job(1, "2015", "2017"), job(2, "", ""), job(3, "Mar 2020", "Present"), job(4, "2018", "Feb 2020"), job(5, "Jan 2021", "", true)];
  assert.deepEqual(sortByRecent(items).map((item) => item.role), ["Role 5", "Role 3", "Role 4", "Role 1", "Role 2"]);
});

test("skills are searched without accents or case and filtered by category", () => {
  const skills = [skill(1, "Gestion de projet", "Management"), skill(2, "Python", "Technologies"), skill(3, "Écoute active"), skill(4, "SQL", "technologies")];
  assert.deepEqual(filterSkills(skills, "ecoute", null).map((item) => item.name), ["Écoute active"]);
  assert.deepEqual(filterSkills(skills, "", "Technologies").map((item) => item.name), ["Python", "SQL"]);
  assert.deepEqual(filterSkills(skills, "", "").map((item) => item.name), ["Écoute active"]);
  assert.deepEqual(skillCategories(skills, "fr"), [
    { category: "Management", count: 1 }, { category: "Technologies", count: 2 }, { category: "", count: 1 },
  ]);
  assert.deepEqual(sortSkills(skills, "name", "fr").map((item) => item.name), ["Écoute active", "Gestion de projet", "Python", "SQL"]);
  assert.deepEqual(sortSkills(skills, "category", "fr").map((item) => item.name), ["Gestion de projet", "Python", "SQL", "Écoute active"]);
});

test("likely duplicates are grouped, including both languages of a catalog skill", () => {
  const skills = [skill(1, "Node.js"), skill(2, "Project management"), skill(3, "NodeJS"), skill(4, "Gestion de projet"), skill(5, "C++"), skill(6, "C"), skill(7, "Python"), skill(8, "Programmation Python")];
  assert.deepEqual(findDuplicateSkills(skills).map((group) => group.map((item) => item.name)), [
    ["Node.js", "NodeJS"], ["Project management", "Gestion de projet"], ["Python", "Programmation Python"],
  ]);
});

test("merging keeps one skill, relinks experiences, and deletes the others in one save", () => {
  const data: CareerData = {
    ...EMPTY_DATA,
    skills: [skill(1, "NodeJS", "", "Backend APIs"), skill(2, "SQL"), skill(3, "Node.js", "Technologies", "Since 2019")],
    experiences: [job(1, "2020", "2022", false, { skills: ["Node.js", "SQL"] }), job(2, "2018", "2020", false, { skills: ["NodeJS", "Node.js"] }), job(3, "2016", "2017", false, { skills: ["SQL"] })],
  };
  const result = mergeSkills(data, id(1), [id(3)]);
  assert.ok(result);
  assert.deepEqual(result.data.skills.map((item) => item.name), ["NodeJS", "SQL"]);
  assert.deepEqual(result.data.skills[0], { ...data.skills[0], category: "Technologies", notes: "Backend APIs\nSince 2019", edited: true });
  assert.deepEqual(result.data.experiences.map((item) => item.skills), [["NodeJS", "SQL"], ["NodeJS"], ["SQL"]]);
  assert.deepEqual(result.changes.deletes, { skills: [id(3)] });
  assert.deepEqual(result.changes.experienceSkills, [
    { experienceId: id(101), skillIds: [id(1), id(2)] },
    { experienceId: id(102), skillIds: [id(1)] },
  ]);
  assert.equal(result.changes.skills?.[0].position, 0);
  assert.equal(changesProblem(result.changes), null);
  assert.equal(mergeSkills(data, id(1), [id(1)]), null);
});

test("profile prompts name the record and the missing detail, and ignore optional sections", () => {
  assert.deepEqual(profilePrompts(EMPTY_DATA).map((prompt) => prompt.id), [
    "profile:name", "profile:email", "profile:title", "profile:summary", "experience:new", "education:new", "skill:new",
  ]);
  const data: CareerData = {
    ...EMPTY_DATA,
    profile: { ...EMPTY_DATA.profile, name: "Ada", email: "ada@example.com", title: "Engineer", summary: "Builds things." },
    experiences: [job(1, "2020", "2022"), job(2, "", "", false, { company: "", description: "" })],
    education: [{ id: id(200), qualification: "MSc", institution: "", location: "", startDate: "", endDate: "", details: "" }],
    skills: [skill(1, "SQL")],
  };
  assert.deepEqual(profilePrompts(data).map(({ id: key, subject, field }) => [key, subject, field]), [
    [`experience:${id(102)}:company`, "Role 2", "company"],
    [`experience:${id(102)}:startDate`, "Role 2", "startDate"],
    [`experience:${id(102)}:description`, "Role 2", "description"],
    [`education:${id(200)}:institution`, "MSc", "institution"],
  ]);
  assert.deepEqual(profilePrompts({ ...data, experiences: [job(1, "2020", "2022")], education: [] }).map((prompt) => prompt.id), ["education:new"]);
});
