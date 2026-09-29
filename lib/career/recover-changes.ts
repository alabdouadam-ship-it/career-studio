import type { CareerData, CareerChanges } from "./types.ts";

/** Apply only the recovered records, never replace the entire server profile. */
export function recoverCareerChanges(current: CareerData, changes: CareerChanges): CareerData {
  const next = { ...current, profile: changes.profile ?? current.profile };
  for (const key of ["experiences", "education", "skills", "credentials", "hobbies"] as const) {
    const merged = new Map<string, { id: string }>(current[key].map(item => [item.id, item]));
    for (const item of changes[key] ?? []) merged.set(item.id, { ...merged.get(item.id), ...item });
    for (const id of changes.deletes?.[key] ?? []) merged.delete(id);
    Object.assign(next, { [key]: [...merged.values()] });
  }
  const links = new Map(changes.experienceSkills?.map(item => [item.experienceId, item.skillIds]));
  const removedSkills = new Set(current.skills.filter(s => changes.deletes?.skills?.includes(s.id)).map(s => s.name.toLowerCase()));
  next.experiences = next.experiences.map(item => ({ ...item, skills: links.has(item.id)
    ? next.skills.filter(skill => links.get(item.id)!.includes(skill.id)).map(skill => skill.name)
    : (item.skills ?? []).filter(name => !removedSkills.has(name.toLowerCase())) }));
  return next;
}
