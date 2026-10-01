import { addExperienceSkills, parseExperienceSkills } from "../experience-skills.ts";
import type { CareerChanges, CareerData, Credential, Education, Experience, Hobby, Skill } from "./types.ts";

// Importing a CV into a profile that already has data.
//
// Each item from the CV is compared with the profile:
//   new       — not in the profile                     → add / skip
//   same      — same item, same details                → keep / take CV
//   changed   — same item, different details           → keep / take CV
//   similar   — probably the same item (to confirm)    → keep / take CV / separate
//   existing  — only in the profile                    → keep / remove
//
// The three modes only change the default choices:
//   merge   — keep everything; CV details replace only items that came from an
//             earlier CV and were never edited
//   replace — like merge, and remove items from earlier CVs that were never edited
//   scratch — take the CV version of every matched item and remove all others
// The user can change every choice before applying. Matched items keep their
// id, so tailored CVs and history that refer to them stay valid.

export type ImportMode = "merge" | "replace" | "scratch";
export const IMPORT_SECTIONS = ["experiences", "education", "skills", "credentials", "hobbies"] as const;
export type ImportSection = (typeof IMPORT_SECTIONS)[number];
export type RecordOf = { experiences: Experience; education: Education; skills: Skill; credentials: Credential; hobbies: Hobby };
export type ImportIncoming = { [K in ImportSection]: RecordOf[K][] };

export type NewItem<T> = { status: "new"; incoming: T; decision: "add" | "skip" };
export type MatchedItem<T> = { status: "same" | "changed" | "similar"; existing: T; incoming: T; decision: "keep" | "cv" | "separate" };
export type ExistingItem<T> = { status: "existing"; existing: T; decision: "keep" | "remove" };
export type PlanItem<T> = NewItem<T> | MatchedItem<T> | ExistingItem<T>;
export type ImportPlan = { mode: ImportMode; sections: { [K in ImportSection]: PlanItem<RecordOf[K]>[] } };

/** Where a profile item comes from: typed by hand, imported then edited, or imported unchanged. */
export type Origin = "manual" | "edited" | "imported";
export function originOf(item: { sourceImportId?: string | null; edited?: boolean }): Origin {
  return !item.sourceImportId ? "manual" : item.edited ? "edited" : "imported";
}

/** Lowercase, no accents or punctuation (keeps + and # for C++ / C#), single spaces. */
export function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();
}

function tokenSimilarity(a: string, b: string) {
  const left = new Set(normalizeText(a).split(" ").filter(Boolean));
  const right = new Set(normalizeText(b).split(" ").filter(Boolean));
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((token) => right.has(token)).length;
  return shared / new Set([...left, ...right]).size;
}

const same = (a: string, b: string) => Boolean(normalizeText(a)) && normalizeText(a) === normalizeText(b);

type Config<T> = {
  /** Identity of an item; an empty key never matches. */
  key: (item: T) => string;
  similar?: (a: T, b: T) => boolean;
  /** Fields compared and merged. */
  fields: Array<keyof T>;
};

const pair = (...parts: string[]) => (parts.some((part) => normalizeText(part)) ? parts.map(normalizeText).join("|") : "");

const CONFIG: { [K in ImportSection]: Config<RecordOf[K]> } = {
  experiences: {
    key: (item) => pair(item.role, item.company, item.startDate),
    similar: (a, b) =>
      (same(a.company, b.company) && (tokenSimilarity(a.role, b.role) >= 0.5 || same(a.startDate, b.startDate))) ||
      (same(a.role, b.role) && same(a.startDate, b.startDate)),
    fields: ["role", "company", "location", "startDate", "endDate", "current", "description", "notes"],
  },
  education: {
    key: (item) => pair(item.qualification, item.institution, item.startDate),
    similar: (a, b) =>
      (same(a.institution, b.institution) && tokenSimilarity(a.qualification, b.qualification) >= 0.5) ||
      (same(a.qualification, b.qualification) && (!normalizeText(a.institution) || !normalizeText(b.institution))),
    fields: ["qualification", "institution", "location", "startDate", "endDate", "details", "notes"],
  },
  skills: {
    key: (item) => normalizeText(item.name),
    fields: ["name", "category", "notes"],
  },
  credentials: {
    key: (item) => normalizeText(item.name),
    similar: (a, b) =>
      tokenSimilarity(a.name, b.name) >= 0.6 && (!normalizeText(a.issuer) || !normalizeText(b.issuer) || same(a.issuer, b.issuer)),
    fields: ["name", "issuer", "type", "issueDate", "expiryDate", "credentialId", "url", "notes"],
  },
  hobbies: {
    key: (item) => normalizeText(item.name),
    fields: ["name", "kind", "details", "notes"],
  },
};

function differs<T>(existing: T, incoming: T, fields: Array<keyof T>) {
  const changed = fields.some((field) => {
    const theirs = incoming[field];
    const mine = existing[field];
    if (typeof theirs === "boolean") return theirs !== mine;
    // A detail missing from the CV is not a difference.
    return typeof theirs === "string" && normalizeText(theirs) !== "" && normalizeText(theirs) !== normalizeText(String(mine ?? ""));
  });
  if (changed) return true;
  const mineSkills = (existing as Experience).skills;
  const theirSkills = (incoming as Experience).skills;
  if (!theirSkills?.length) return false;
  const known = new Set((mineSkills ?? []).map(normalizeText));
  return theirSkills.some((name) => !known.has(normalizeText(name)));
}

function matchedDefault(mode: ImportMode, existing: { sourceImportId?: string | null; edited?: boolean }): MatchedItem<unknown>["decision"] {
  return mode === "scratch" || originOf(existing) === "imported" ? "cv" : "keep";
}

function existingDefault(mode: ImportMode, existing: { sourceImportId?: string | null; edited?: boolean }): ExistingItem<unknown>["decision"] {
  if (mode === "merge") return "keep";
  if (mode === "scratch") return "remove";
  return originOf(existing) === "imported" ? "remove" : "keep";
}

function planSection<T extends { id: string; sourceImportId?: string | null; edited?: boolean }>(
  mode: ImportMode,
  existingList: T[],
  incomingList: T[],
  config: Config<T>,
): PlanItem<T>[] {
  const used = new Set<string>();
  const seen = new Set<string>();
  const items: PlanItem<T>[] = [];
  const incomingUnique = incomingList.filter(incoming => {
    const key = config.key(incoming);
    // Only identical content is redundant; different periods/details need review.
    const signature = JSON.stringify([key, ...config.fields.map(field => incoming[field]), (incoming as unknown as Experience).skills ?? []]);
    if (key) {
      if (seen.has(signature)) return false;
      seen.add(signature);
    }
    return true;
  });
  // Reserve all exact matches before any approximate match can consume them.
  const exactMatches = incomingUnique.map(incoming => {
    const key = config.key(incoming);
    const exact = key ? existingList.find((item) => !used.has(item.id) && config.key(item) === key) : undefined;
    if (exact) used.add(exact.id);
    return exact;
  });
  for (const [index, incoming] of incomingUnique.entries()) {
    const exact = exactMatches[index];
    const match = exact ?? existingList.find((item) => !used.has(item.id) && Boolean(config.similar?.(item, incoming)));
    if (match) {
      used.add(match.id);
      items.push({
        status: !exact ? "similar" : differs(match, incoming, config.fields) ? "changed" : "same",
        existing: match,
        incoming,
        decision: matchedDefault(mode, match),
      });
    } else {
      items.push({ status: "new", incoming, decision: "add" });
    }
  }
  for (const existing of existingList) {
    if (!used.has(existing.id)) items.push({ status: "existing", existing, decision: existingDefault(mode, existing) });
  }
  return items;
}

export function buildImportPlan(data: CareerData, incoming: ImportIncoming, mode: ImportMode): ImportPlan {
  return {
    mode,
    sections: {
      experiences: planSection(mode, data.experiences, incoming.experiences, CONFIG.experiences),
      education: planSection(mode, data.education, incoming.education, CONFIG.education),
      skills: planSection(mode, data.skills, incoming.skills, CONFIG.skills),
      credentials: planSection(mode, data.credentials, incoming.credentials, CONFIG.credentials),
      hobbies: planSection(mode, data.hobbies, incoming.hobbies, CONFIG.hobbies),
    },
  };
}

/** Switches mode: matches are kept, every choice is reset to the new mode's default. */
export function withImportMode(plan: ImportPlan, mode: ImportMode): ImportPlan {
  const reset = <T extends { sourceImportId?: string | null; edited?: boolean }>(item: PlanItem<T>): PlanItem<T> =>
    item.status === "new" ? { ...item, decision: "add" }
      : item.status === "existing" ? { ...item, decision: existingDefault(mode, item.existing) }
        : { ...item, decision: matchedDefault(mode, item.existing) };
  return {
    mode,
    sections: {
      experiences: plan.sections.experiences.map(reset),
      education: plan.sections.education.map(reset),
      skills: plan.sections.skills.map(reset),
      credentials: plan.sections.credentials.map(reset),
      hobbies: plan.sections.hobbies.map(reset),
    },
  };
}

/** Totals shown in the review: items added, updated from the CV, removed, and kept as they are. */
export function planCounts(items: PlanItem<unknown>[]) {
  const counts = { added: 0, updated: 0, removed: 0, kept: 0 };
  for (const item of items) {
    if (item.status === "new") {
      if (item.decision === "add") counts.added += 1;
    } else if (item.status === "existing") counts[item.decision === "remove" ? "removed" : "kept"] += 1;
    else if (item.decision === "separate") { counts.added += 1; counts.kept += 1; }
    else if (item.decision === "cv" && item.status !== "same") counts.updated += 1;
    else counts.kept += 1;
  }
  return counts;
}

const filled = (value: unknown) => (typeof value === "string" ? value.trim() !== "" : value != null);

/** "cv": CV details win where the CV has them. "keep": mine win; empty fields are filled from the CV. */
function combine<T extends object>(existing: T, incoming: T, decision: "keep" | "cv", fields: Array<keyof T>): T {
  const result = { ...existing };
  for (const field of fields) {
    const theirs = incoming[field];
    if (typeof theirs === "boolean") {
      if (decision === "cv") result[field] = theirs;
    } else if (!filled(existing[field])) {
      if (filled(theirs)) result[field] = theirs;
    } else if (
      decision === "cv" && filled(theirs) &&
      // A difference of case, accents, or punctuation keeps the profile's spelling.
      normalizeText(String(theirs)) !== normalizeText(String(existing[field]))
    ) {
      result[field] = theirs;
    }
  }
  return result;
}

type WithMeta = { id: string; sourceImportId?: string | null; edited?: boolean };

/**
 * Applies the reviewed plan. Returns the next profile records and the changes
 * that save them atomically (all records with their final positions, the
 * experience-skill links, and deletions). The caller adds cvImport and profile.
 */
export function applyImportPlan(data: CareerData, plan: ImportPlan, importId: string, createId: () => string) {
  const deletes: NonNullable<CareerChanges["deletes"]> = {};
  const fromImport = <T extends WithMeta>(item: T): T => ({ ...item, sourceImportId: importId, edited: false });

  function resolve<K extends ImportSection>(section: K): RecordOf[K][] {
    const items = plan.sections[section] as PlanItem<RecordOf[K]>[];
    const byExistingId = new Map<string, PlanItem<RecordOf[K]>>();
    for (const item of items) if (item.status !== "new") byExistingId.set(item.existing.id, item);
    const kept: RecordOf[K][] = [];
    const appended: RecordOf[K][] = [];
    const removed: string[] = [];
    for (const existing of data[section] as RecordOf[K][]) {
      const item = byExistingId.get(existing.id);
      if (!item || item.status === "new") kept.push(existing);
      else if (item.status === "existing") {
        if (item.decision === "remove") removed.push(existing.id);
        else kept.push(existing);
      } else if (item.decision === "separate") {
        kept.push(existing);
        appended.push(fromImport(item.incoming));
      } else {
        const merged = combine(existing, item.incoming, item.decision, CONFIG[section].fields);
        kept.push(item.decision === "cv" ? { ...merged, sourceImportId: importId } : merged);
      }
    }
    for (const item of items) if (item.status === "new" && item.decision === "add") appended.push(fromImport(item.incoming));
    if (removed.length) deletes[section] = removed;
    return [...kept, ...appended];
  }

  const education = resolve("education");
  const credentials = resolve("credentials");
  const hobbies = resolve("hobbies");
  let skills = resolve("skills");
  const removedSkills = new Set(
    data.skills.filter((skill) => deletes.skills?.includes(skill.id)).map((skill) => skill.name.toLocaleLowerCase()),
  );

  // Experience skills: removed profile skills are dropped from experiences; a
  // matched experience keeps its skills and gains the CV's.
  const incomingSkills = new Map<string, string[]>();
  for (const item of plan.sections.experiences) {
    if (item.status === "same" || item.status === "changed" || item.status === "similar") {
      if (item.decision !== "separate") incomingSkills.set(item.existing.id, item.incoming.skills ?? []);
    }
  }
  const experiences = resolve("experiences").map((experience) => {
    const own = (experience.skills ?? []).filter((name) => !removedSkills.has(name.toLocaleLowerCase()));
    const skills = parseExperienceSkills([...own, ...(incomingSkills.get(experience.id) ?? [])]);
    return { ...experience, skills, endDate: experience.current ? "" : experience.endDate };
  });

  // Skills named in experiences but missing from the profile are created.
  const before = skills.length;
  skills = addExperienceSkills(skills, experiences.flatMap((experience) => experience.skills ?? []), createId) as Skill[];
  skills = skills.map((skill, index) => (index >= before ? fromImport(skill) : skill));
  const skillIds = new Map(skills.map((skill) => [skill.name.toLocaleLowerCase(), skill.id]));

  const positioned = <T,>(list: T[]) => list.map((item, position) => ({ ...item, position }));
  const changes: CareerChanges = {
    experiences: positioned(experiences),
    education: positioned(education),
    skills: positioned(skills),
    credentials: positioned(credentials),
    hobbies: positioned(hobbies),
    experienceSkills: experiences.map((experience) => ({
      experienceId: experience.id,
      skillIds: Array.from(new Set((experience.skills ?? []).flatMap((name) => skillIds.get(name.toLocaleLowerCase()) ?? []))),
    })),
    deletes,
  };
  return { records: { experiences, education, skills, credentials, hobbies }, changes };
}

/** True when the profile already has records, so the import needs a merge review. */
export function profileHasRecords(data: CareerData) {
  return IMPORT_SECTIONS.some((section) => data[section].length > 0);
}
