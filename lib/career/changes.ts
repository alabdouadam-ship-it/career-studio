import { addExperienceSkills } from "../experience-skills.ts";
import type { CareerChanges, CareerData, Experience, Skill } from "./types.ts";

type ListKey = "experiences" | "education" | "skills" | "credentials" | "hobbies";

/** Position of a record: its current index, or the end of the list for a new one. */
export function positionOf(list: Array<{ id: string }>, id: string) {
  const index = list.findIndex((entry) => entry.id === id);
  return index >= 0 ? index : list.length;
}

/** Replaces a record in place, or appends it when it is new. */
export function upsertInList<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((entry) => entry.id === item.id)
    ? list.map((entry) => (entry.id === item.id ? item : entry))
    : [...list, item];
}

/** Changes for saving one record that has no linked data. */
export function saveRecordChanges<K extends Exclude<ListKey, "experiences">>(
  data: CareerData,
  key: K,
  item: CareerData[K][number],
): CareerChanges {
  const list = data[key] as Array<{ id: string }>;
  return { [key]: [{ ...item, position: positionOf(list, item.id) }] } as CareerChanges;
}

/**
 * Saving an experience also creates any of its skills missing from the
 * profile and replaces its skill links. Returns the next profile skills.
 */
export function saveExperienceChanges(
  data: CareerData,
  item: Experience,
  createId: () => string,
): { changes: CareerChanges; skills: Skill[] } {
  const skills = addExperienceSkills(data.skills, item.skills ?? [], createId) as Skill[];
  const added = skills.slice(data.skills.length);
  const idByName = new Map(skills.map((skill) => [skill.name.toLocaleLowerCase(), skill.id]));
  const skillIds = Array.from(new Set((item.skills ?? []).flatMap((name) => idByName.get(name.toLocaleLowerCase()) ?? [])));
  return {
    skills,
    changes: {
      skills: added.map((skill, index) => ({ ...skill, position: data.skills.length + index })),
      experiences: [{ ...item, position: positionOf(data.experiences, item.id) }],
      experienceSkills: [{ experienceId: item.id, skillIds }],
    },
  };
}

/** Removes a record locally and describes the deletion for the database. */
export function deleteRecordChanges(key: ListKey, id: string): CareerChanges {
  return { deletes: { [key]: [id] } };
}
