import { test } from "node:test";
import assert from "node:assert/strict";
import { applyImportPlan, buildImportPlan, normalizeText, originOf, planCounts, withImportMode, type ImportIncoming } from "../lib/career/import-merge.ts";
import { EMPTY_DATA, type CareerData, type Experience, type Skill } from "../lib/career/types.ts";

const OLD = "00000000-0000-4000-8000-0000000000f1";
const NEW = "00000000-0000-4000-8000-0000000000f2";
const exp = (id: string, role: string, company: string, extra: Partial<Experience> = {}): Experience => ({
  id, role, company, location: "", startDate: "", endDate: "", current: false, description: "", ...extra,
});
const skill = (id: string, name: string, extra: Partial<Skill> = {}): Skill => ({ id, name, category: "", ...extra });

test("an earlier approximate match cannot consume a later exact match", () => {
  const existing = exp("saved", "Software engineer", "Acme", { startDate: "2020" });
  const incoming: ImportIncoming = { experiences: [
    exp("approximate", "Senior software engineer", "Acme", { startDate: "2021" }),
    exp("exact", "Software engineer", "Acme", { startDate: "2020" }),
  ], education: [], skills: [], credentials: [], hobbies: [] };
  const plan = buildImportPlan({ ...EMPTY_DATA, experiences: [existing] }, incoming, "merge");
  assert.equal(plan.sections.experiences[0].status, "new");
  const exact = plan.sections.experiences[1];
  assert.ok(exact.status === "same" && exact.existing.id === existing.id);
});

test("two periods at the same employer remain separate and exact periods match", () => {
  const first = exp("first", "Engineer", "Acme", { startDate: "2018", endDate: "2019" });
  const second = exp("second", "Engineer", "Acme", { startDate: "2023", current: true });
  const incoming: ImportIncoming = { experiences: [first, second], education: [], skills: [], credentials: [], hobbies: [] };
  const emptyPlan = buildImportPlan(EMPTY_DATA, incoming, "merge");
  assert.equal(emptyPlan.sections.experiences.length, 2);
  assert.ok(emptyPlan.sections.experiences.every(item => item.status === "new"));
  const plan = buildImportPlan({ ...EMPTY_DATA, experiences: [second, first] }, incoming, "merge");
  assert.deepEqual(plan.sections.experiences.map(item => item.status === "same" ? item.existing.id : null), ["first", "second"]);
});

// Profile: one manual experience, one unedited imported, one edited imported; skills of each origin.
const profile: CareerData = {
  ...EMPTY_DATA,
  experiences: [
    exp("e-manual", "Consultant", "Freelance", { skills: ["Excel"] }),
    exp("e-imported", "Développeur full-stack", "Acme", { startDate: "2020", description: "APIs", sourceImportId: OLD, skills: ["SQL"] }),
    exp("e-edited", "Stagiaire", "Globex", { sourceImportId: OLD, edited: true }),
    exp("e-old", "Vendeur", "Shop", { sourceImportId: OLD }),
  ],
  skills: [skill("s-excel", "Excel"), skill("s-sql", "SQL", { sourceImportId: OLD }), skill("s-php", "PHP", { sourceImportId: OLD })],
};
const cv: ImportIncoming = {
  experiences: [
    exp("n-1", "Developpeur Full Stack", "ACME", { startDate: "2020", endDate: "2024", description: "APIs and React", skills: ["React"] }),
    exp("n-2", "Data engineer", "Initech", { current: true, endDate: "2025", skills: ["Python", "SQL"] }),
    exp("n-3", "Data engineer", "Initech", { current: true, endDate: "2025", skills: ["Python", "SQL"] }),
  ],
  education: [],
  skills: [skill("n-s1", "sql"), skill("n-s2", "Python", { category: "Tech" })],
  credentials: [],
  hobbies: [],
};

test("text normalization ignores accents, case, and punctuation but keeps C++ and C#", () => {
  assert.equal(normalizeText("  Développeur  Full-Stack "), "developpeur full stack");
  assert.equal(normalizeText("C++ / C#"), "c++ c#");
  assert.equal(originOf({}), "manual");
  assert.equal(originOf({ sourceImportId: OLD }), "imported");
  assert.equal(originOf({ sourceImportId: OLD, edited: true }), "edited");
});

test("matching finds the same items despite spelling differences and ignores CV duplicates", () => {
  const plan = buildImportPlan(profile, cv, "merge");
  const experiences = plan.sections.experiences;
  assert.equal(experiences.length, 5, "2 CV items (one duplicate dropped) + 3 profile-only");
  const acme = experiences[0];
  assert.ok(acme.status === "changed" && acme.existing.id === "e-imported");
  assert.equal(experiences[1].status, "new");
  assert.deepEqual(experiences.slice(2).map((item) => item.status), ["existing", "existing", "existing"]);
  const sql = plan.sections.skills[0];
  assert.equal(sql.status, "same");
});

test("default choices follow the mode and the origin of each profile item", () => {
  const merge = buildImportPlan(profile, cv, "merge");
  const decisions = (plan: typeof merge) => Object.fromEntries(plan.sections.experiences.map((item) => [
    item.status === "new" ? item.incoming.id : item.existing.id, item.decision,
  ]));
  // Merge: nothing removed; the unedited imported match takes the CV version.
  assert.deepEqual(decisions(merge), { "e-imported": "cv", "n-2": "add", "e-manual": "keep", "e-edited": "keep", "e-old": "keep" });
  // Replace: only unedited imported items that are not in the new CV are removed.
  assert.deepEqual(decisions(withImportMode(merge, "replace")), { "e-imported": "cv", "n-2": "add", "e-manual": "keep", "e-edited": "keep", "e-old": "remove" });
  // Scratch: everything not in the CV is removed.
  assert.deepEqual(decisions(withImportMode(merge, "scratch")), { "e-imported": "cv", "n-2": "add", "e-manual": "remove", "e-edited": "remove", "e-old": "remove" });
  assert.deepEqual(planCounts(withImportMode(merge, "replace").sections.experiences), { added: 1, updated: 1, removed: 1, kept: 2 });
});

test("applying a replace keeps ids, updates from the CV, links skills, and removes unedited leftovers", () => {
  let next = 0;
  const createId = () => `created-${++next}`;
  const plan = withImportMode(buildImportPlan(profile, cv, "merge"), "replace");
  const { records, changes } = applyImportPlan(profile, plan, NEW, createId);

  const acme = records.experiences.find((item) => item.id === "e-imported");
  assert.ok(acme, "the matched experience keeps its id");
  assert.equal(acme.description, "APIs and React");
  assert.equal(acme.endDate, "2024");
  assert.equal(acme.role, "Développeur full-stack", "a spelling-only difference keeps the profile's version");
  assert.equal(acme.sourceImportId, NEW);
  assert.deepEqual(acme.skills, ["SQL", "React"], "existing skills stay, CV skills are added");

  const added = records.experiences.find((item) => item.id === "n-2");
  assert.equal(added?.sourceImportId, NEW);
  assert.equal(added?.endDate, "", "a current role has no end date");
  assert.ok(!records.experiences.some((item) => item.id === "e-old"));
  assert.ok(records.experiences.some((item) => item.id === "e-manual"));
  assert.ok(records.experiences.some((item) => item.id === "e-edited"));

  // PHP came from the old CV, unedited, not in the new CV: removed. React is created for the experience.
  assert.deepEqual(changes.deletes, { experiences: ["e-old"], skills: ["s-php"] });
  assert.deepEqual(records.skills.map((item) => item.name), ["Excel", "SQL", "Python", "React"]);
  const react = records.skills.find((item) => item.name === "React");
  assert.equal(react?.sourceImportId, NEW);
  const names = records.skills.map((item) => item.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, "no duplicate skill names");

  assert.deepEqual(changes.experiences?.map((item) => item.position), [0, 1, 2, 3]);
  const acmeLinks = changes.experienceSkills?.find((link) => link.experienceId === "e-imported");
  assert.deepEqual(acmeLinks?.skillIds, ["s-sql", react?.id]);
});

test("keep fills only empty fields; separate adds the CV item next to the profile item", () => {
  const plan = buildImportPlan(profile, cv, "merge");
  const acme = plan.sections.experiences[0];
  assert.ok(acme.status === "changed");
  const kept = applyImportPlan(profile, { ...plan, sections: { ...plan.sections, experiences: [{ ...acme, decision: "keep" }] } }, NEW, () => "x");
  const mine = kept.records.experiences.find((item) => item.id === "e-imported");
  assert.equal(mine?.description, "APIs", "my description is kept");
  assert.equal(mine?.endDate, "2024", "an empty field is filled from the CV");
  assert.equal(mine?.sourceImportId, OLD);

  const separate = applyImportPlan(profile, { ...plan, sections: { ...plan.sections, experiences: [{ ...acme, decision: "separate" }] } }, NEW, () => "y");
  assert.ok(separate.records.experiences.some((item) => item.id === "e-imported"));
  assert.ok(separate.records.experiences.some((item) => item.id === "n-1"));
});

test("scratch removes a skill from the experiences that used it", () => {
  const data: CareerData = {
    ...EMPTY_DATA,
    experiences: [exp("e-a", "Analyst", "Acme", { skills: ["Excel", "SQL"] })],
    skills: [skill("s-excel", "Excel"), skill("s-sql", "SQL")],
  };
  const incoming: ImportIncoming = { ...cv, experiences: [exp("n-a", "Analyst", "Acme")], skills: [skill("n-sql", "SQL")] };
  const { records, changes } = applyImportPlan(data, buildImportPlan(data, incoming, "scratch"), NEW, () => "z");
  assert.deepEqual(changes.deletes, { skills: ["s-excel"] });
  assert.deepEqual(records.experiences[0].skills, ["SQL"]);
  assert.equal(records.experiences[0].id, "e-a");
});
