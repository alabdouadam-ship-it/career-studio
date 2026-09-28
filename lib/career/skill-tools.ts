import { parseExperienceSkills } from "../experience-skills.ts";
import { skillSuggestions, suggestionKey } from "../suggestions.ts";
import type { CareerChanges, CareerData, Skill } from "./types.ts";

// Tools for long skill lists: search, category filter, sorting, and merging
// duplicates the user has reviewed. Nothing here merges on its own.

export type SkillSort = "category" | "name" | "saved";
/** "" filters skills without a category; null shows every category. */
export type SkillCategoryFilter = string | null;

const MAX_SKILL_NOTES = 4000;

/** Categories in use, alphabetically, with how many skills each has ("" = no category). */
export function skillCategories(skills: Skill[], locale: string): Array<{ category: string; count: number }> {
  const counts = new Map<string, { category: string; count: number }>();
  for (const skill of skills) {
    const category = skill.category.trim();
    const key = suggestionKey(category);
    const found = counts.get(key);
    if (found) found.count += 1;
    else counts.set(key, { category, count: 1 });
  }
  return [...counts.values()].sort((a, b) => {
    // Uncategorized skills are listed last.
    if (!a.category || !b.category) return a.category ? -1 : b.category ? 1 : 0;
    return a.category.localeCompare(b.category, locale, { sensitivity: "base" });
  });
}

/** Skills matching the search (name, category, notes; accents and case ignored) and category. */
export function filterSkills(skills: Skill[], query: string, category: SkillCategoryFilter): Skill[] {
  const key = suggestionKey(query);
  const categoryKey = category === null ? null : suggestionKey(category);
  return skills.filter((skill) =>
    (categoryKey === null || suggestionKey(skill.category) === categoryKey) &&
    (!key || suggestionKey(`${skill.name} ${skill.category} ${skill.notes ?? ""}`).includes(key)),
  );
}

/** "saved" keeps the profile order; the others sort by name (by category first for "category"). */
export function sortSkills(skills: Skill[], sort: SkillSort, locale: string): Skill[] {
  if (sort === "saved") return [...skills];
  const byName = (a: Skill, b: Skill) => a.name.localeCompare(b.name, locale, { sensitivity: "base" });
  if (sort === "name") return [...skills].sort(byName);
  const order = new Map(skillCategories(skills, locale).map((entry, index) => [suggestionKey(entry.category), index]));
  return [...skills].sort((a, b) =>
    (order.get(suggestionKey(a.category)) ?? 0) - (order.get(suggestionKey(b.category)) ?? 0) || byName(a, b));
}

// Letters, digits, + and # only: "Node.js" and "NodeJS" compare equal, "C++" and "C" do not.
const compact = (name: string) => suggestionKey(name).replace(/[^a-z0-9+#]/g, "");

/** Keys under which two skill names count as the same skill. */
function duplicateKeys(name: string): string[] {
  const keys = ["name:" + compact(name)];
  const key = suggestionKey(name);
  skillSuggestions.forEach((entry, index) => {
    // The English and French wording of the same catalog skill ("Project management" / "Gestion de projet").
    const labels = [suggestionKey(entry.en), suggestionKey(entry.fr)];
    if (entry.en.endsWith(" programming")) labels.push(suggestionKey(entry.en.replace(/ programming$/, "")));
    if (labels.includes(key)) keys.push("catalog:" + index);
  });
  return keys;
}

/**
 * Groups of skills that are probably the same (same letters once spacing,
 * punctuation, case, and accents are ignored, or the two languages of one
 * catalog skill). Each group has at least two skills, in profile order.
 */
export function findDuplicateSkills(skills: Skill[]): Skill[][] {
  const parent = skills.map((_, index) => index);
  const root = (index: number): number => (parent[index] === index ? index : (parent[index] = root(parent[index])));
  const firstByKey = new Map<string, number>();
  skills.forEach((skill, index) => {
    for (const key of duplicateKeys(skill.name)) {
      if (key === "name:") continue;
      const first = firstByKey.get(key);
      if (first === undefined) firstByKey.set(key, index);
      else parent[root(index)] = root(first);
    }
  });
  const groups = new Map<number, Skill[]>();
  skills.forEach((skill, index) => groups.set(root(index), [...(groups.get(root(index)) ?? []), skill]));
  return [...groups.values()].filter((group) => group.length > 1);
}

/** Stable identity of a duplicate group, used to remember "keep separate". */
export const duplicateGroupKey = (group: Skill[]) => group.map((skill) => skill.id).sort().join("+");

/**
 * Merges skills into the one kept: experiences using a merged skill use the
 * kept one instead, the kept skill takes a missing category and the other
 * notes, and the merged skills are deleted. One save, one transaction.
 */
export function mergeSkills(data: CareerData, keepId: string, mergeIds: string[]): { data: CareerData; changes: CareerChanges } | null {
  const kept = data.skills.find((skill) => skill.id === keepId);
  const merged = data.skills.filter((skill) => skill.id !== keepId && mergeIds.includes(skill.id));
  if (!kept || !merged.length) return null;
  const mergedNames = new Set(merged.map((skill) => skill.name.toLocaleLowerCase()));
  const notes = Array.from(new Set([kept, ...merged].map((skill) => (skill.notes ?? "").trim()).filter(Boolean)))
    .join("\n").slice(0, MAX_SKILL_NOTES);
  const nextSkill: Skill = {
    ...kept,
    category: kept.category.trim() || merged.find((skill) => skill.category.trim())?.category.trim() || "",
    notes,
    edited: true,
  };
  const mergedIds = new Set(merged.map((skill) => skill.id));
  const skills = data.skills.flatMap((skill) => (skill.id === keepId ? [nextSkill] : mergedIds.has(skill.id) ? [] : [skill]));
  const changedExperiences = new Set<string>();
  const experiences = data.experiences.map((experience) => {
    const names = experience.skills ?? [];
    if (!names.some((name) => mergedNames.has(name.toLocaleLowerCase()))) return experience;
    changedExperiences.add(experience.id);
    return { ...experience, skills: parseExperienceSkills(names.map((name) => (mergedNames.has(name.toLocaleLowerCase()) ? kept.name : name))) };
  });
  const idByName = new Map(skills.map((skill) => [skill.name.toLocaleLowerCase(), skill.id]));
  return {
    data: { ...data, skills, experiences },
    changes: {
      skills: [{ ...nextSkill, position: data.skills.indexOf(kept) }],
      experienceSkills: experiences
        .filter((experience) => changedExperiences.has(experience.id))
        .map((experience) => ({
          experienceId: experience.id,
          skillIds: Array.from(new Set((experience.skills ?? []).flatMap((name) => idByName.get(name.toLocaleLowerCase()) ?? []))),
        })),
      deletes: { skills: merged.map((skill) => skill.id) },
    },
  };
}

/** How many experiences use a skill, to help choose which name to keep. */
export function skillUsage(data: CareerData, name: string): number {
  const key = name.toLocaleLowerCase();
  return data.experiences.filter((experience) => (experience.skills ?? []).some((item) => item.toLocaleLowerCase() === key)).length;
}
