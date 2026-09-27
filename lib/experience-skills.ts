/** Accept comma-, semicolon-, or newline-separated skills, including older backups. */
export function parseExperienceSkills(value: unknown): string[] {
  const entries = typeof value === "string" ? value.split(/[,;\n\r]+/) : Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  return entries.flatMap((entry) => {
    if (typeof entry !== "string") return [];
    const name = entry.trim().replace(/\s+/g, " ");
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return [];
    seen.add(key);
    return [name];
  });
}

type ProfileSkill = { id: string; name: string; category: string };

/** Add new skills without replacing existing categories or removing other profile skills. */
export function addExperienceSkills(
  existing: ProfileSkill[],
  names: string[],
  createId: () => string,
): ProfileSkill[] {
  const keyFor = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const seen = new Set(existing.map((skill) => keyFor(skill.name)));
  const additions = parseExperienceSkills(names).flatMap((name) => {
    const key = keyFor(name);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ id: createId(), name, category: "" }];
  });
  return [...existing, ...additions];
}
