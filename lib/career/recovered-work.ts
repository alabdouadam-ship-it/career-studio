import { z } from "zod";
import { applicationInputSchema, canonicalApplicationJson, type Application } from "./applications.ts";
import { summarizeApplicationConflictDiff } from "./sync-policy.ts";
import { historyInputSchema, type HistoryInput } from "./history.ts";
import { recoverCareerChanges } from "./recover-changes.ts";
import { changesProblem } from "./validate.ts";
import type { CareerChanges, CareerData } from "./types.ts";
import type { SaveEntry } from "../save-queue.ts";

// Work found in this browser after the page was closed before it was saved
// (see hooks/use-career-sync.ts and lib/recovery.ts). Recovered data comes
// from local storage, so it is checked again before it is shown or resent;
// the server still validates everything it receives.

/** Saves of the document studio, sent in order (an entry needs its application). */
export type ApplicationOperation =
  | { kind: "save"; app: Application }
  | { kind: "delete"; id: string }
  | { kind: "delete_history"; id: string }
  | { kind: "history"; app: Application; entry: HistoryInput };

const meta = z.object({ key: z.string().max(300).optional(), label: z.string().max(500).optional() }).catch({});

/** Valid career saves, in order, and how many could not be used. */
export function usableCareerEntries(value: unknown): { entries: SaveEntry<CareerChanges>[]; skipped: number } {
  const list = Array.isArray(value) ? value : [];
  const entries: SaveEntry<CareerChanges>[] = [];
  for (const item of list) {
    const changes = (item as { changes?: unknown })?.changes;
    if (changes && typeof changes === "object" && changesProblem(changes as CareerChanges) === null) {
      entries.push({ changes: changes as CareerChanges, meta: meta.parse((item as { meta?: unknown }).meta ?? {}) });
    }
  }
  return { entries, skipped: list.length - entries.length };
}

// Allow recovering over-length text drafts (e.g. a letter exceeding the server's
// 30,000-char limit) so the user can open, shorten, or discard them instead of
// leaving an unreadable entry stuck in local recovery.
const recoverableApplicationSchema = applicationInputSchema
  .extend({
    jobOffer: z.string(),
    cvInstructions: z.string(),
    letterInstructions: z.string(),
    letterText: z.string(),
  })
  .passthrough();

const applicationOperation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("save"), app: recoverableApplicationSchema }),
  z.object({ kind: z.literal("delete"), id: z.string().uuid() }),
  z.object({ kind: z.literal("delete_history"), id: z.string().uuid() }),
  z.object({ kind: z.literal("history"), app: applicationInputSchema.passthrough(), entry: historyInputSchema }),
]);

/** Valid studio saves, in order, and how many could not be used. */
export function usableApplicationEntries(value: unknown): { entries: SaveEntry<ApplicationOperation>[]; skipped: number } {
  const list = Array.isArray(value) ? value : [];
  const entries: SaveEntry<ApplicationOperation>[] = [];
  for (const item of list) {
    const parsed = applicationOperation.safeParse((item as { changes?: unknown })?.changes);
    // The original object is kept: the schema only checks it.
    if (parsed.success) entries.push({ changes: (item as { changes: ApplicationOperation }).changes, meta: meta.parse((item as { meta?: unknown }).meta ?? {}) });
  }
  return { entries, skipped: list.length - entries.length };
}

/** The workspace after applying recovered career saves, in order. */
export function applyCareerEntries(data: CareerData, entries: SaveEntry<CareerChanges>[]): CareerData {
  return entries.reduce((current, { changes }) => {
    const next = recoverCareerChanges(current, changes);
    return changes.cvImport
      ? { ...next, importedText: changes.cvImport.extractedText, importedFileName: changes.cvImport.fileName, unassignedText: changes.cvImport.unassignedText }
      : next;
  }, data);
}

/** Names of what a recovered set contains, e.g. ["Experience · Developer"], without repeats. */
export function recoveredLabels(entries: Array<SaveEntry<unknown>>, max = 3): { labels: string[]; more: number } {
  const labels = Array.from(new Set(entries.map((entry) => typeof entry?.meta?.label === "string" ? entry.meta.label.trim() : "").filter(Boolean)));
  return { labels: labels.slice(0, max), more: Math.max(0, labels.length - max) };
}

/**
 * True ONLY when every recovered entry is a save for `savedApp.id` whose canonical
 * content already matches `savedApp` byte-for-byte, with zero skipped entries.
 */
export function isRedundantApplicationRecovery(rawEntries: unknown, savedApp: Application): boolean {
  const { entries, skipped } = usableApplicationEntries(rawEntries);
  if (skipped > 0 || entries.length === 0) return false;
  const savedCanon = canonicalApplicationJson(savedApp);
  return entries.every(
    ({ changes }) =>
      changes.kind === "save" &&
      changes.app.id === savedApp.id &&
      canonicalApplicationJson(changes.app) === savedCanon,
  );
}

function compactSnippet(text: string, max = 72): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > max ? clean.slice(0, max - 1).trimEnd() + "…" : clean;
}

/** Short human-readable preview of a recovered application batch so the user can recognize it before resuming or deleting. */
export function summarizeApplicationRecoveryPreview(
  rawEntries: unknown,
  locale: "fr" | "en",
  currentApp?: Application,
): string {
  const fr = locale === "fr";
  const { entries } = usableApplicationEntries(rawEntries);
  const saves = entries
    .map((entry) => entry.changes)
    .filter((op): op is { kind: "save"; app: Application } => op.kind === "save");
  if (!saves.length) {
    if (entries.some((entry) => entry.changes.kind === "delete")) {
      return fr ? "Suppression de dossier en attente" : "Pending dossier deletion";
    }
    if (entries.some((entry) => entry.changes.kind === "history" || entry.changes.kind === "delete_history")) {
      return fr ? "Mise à jour d’historique en attente" : "Pending history update";
    }
    return "";
  }

  const app = saves[saves.length - 1].app;
  const parts: string[] = [];
  if (app.letterText.length > 0) {
    parts.push(
      fr
        ? `Lettre : ${app.letterText.length.toLocaleString("fr-FR")} car.`
        : `Letter: ${app.letterText.length.toLocaleString("en-GB")} chars`,
    );
    if (app.letterText.length > 30000) {
      parts.push(fr ? "⚠ dépasse la limite (30 000 car.)" : "⚠ exceeds limit (30,000 chars)");
    }
  }
  if (app.tailoredCv) {
    parts.push(
      fr
        ? `CV : ${app.tailoredCv.skills.length} compétences`
        : `CV: ${app.tailoredCv.skills.length} skills`,
    );
  }

  if (currentApp && currentApp.id === app.id) {
    const diff = summarizeApplicationConflictDiff(app, currentApp);
    if (diff.skills.onlyInLocal.length > 0 || diff.skills.onlyInRemote.length > 0) {
      const skillParts = [
        ...diff.skills.onlyInLocal.slice(0, 3).map((s) => `+ ${s}`),
        ...diff.skills.onlyInRemote.slice(0, 3).map((s) => `- ${s}`),
      ];
      parts.push((fr ? "Compétences : " : "Skills: ") + skillParts.join(", "));
    }
    if (diff.letter.changed && diff.letter.localExcerpt) {
      const ex = diff.letter.localExcerpt;
      const snippet = compactSnippet(`${ex.hasMoreBefore ? "…" : ""}${ex.prefix}${ex.changed}${ex.suffix}${ex.hasMoreAfter ? "…" : ""}`, 76);
      if (snippet) parts.push(`« ${snippet} »`);
    } else if (
      !diff.letter.changed &&
      diff.skills.onlyInLocal.length === 0 &&
      diff.skills.onlyInRemote.length === 0 &&
      diff.cv.experienceDiffs.length === 0 &&
      !diff.cv.titleDiff &&
      !diff.cv.summaryDiff &&
      diff.otherFields.length === 0
    ) {
      parts.push(fr ? "Identique à la version ouverte" : "Identical to open version");
    }
  } else if (app.letterText.trim()) {
    const snippet = compactSnippet(app.letterText, 76);
    if (snippet) parts.push(`« ${snippet} »`);
  }

  return parts.join(" · ");
}

function formatNamedSection(
  baseLabel: string,
  names: string[],
  deletedCount: number,
  maxNames: number,
  fr: boolean,
): string {
  const unique = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  if (unique.length > 0) {
    const shown = unique.slice(0, maxNames).join(", ") + (unique.length > maxNames ? "…" : "");
    const suffix = deletedCount > 0 ? ` (-${deletedCount})` : "";
    return `${baseLabel}${fr ? " : " : ": "}${shown}${suffix}`;
  }
  if (deletedCount > 0) {
    return `${baseLabel} (-${deletedCount})`;
  }
  return baseLabel;
}

/** Short human-readable preview of a recovered profile/career batch. */
export function summarizeCareerRecoveryPreview(
  rawEntries: unknown,
  locale: "fr" | "en",
  currentData?: CareerData,
): string {
  const fr = locale === "fr";
  const { entries } = usableCareerEntries(rawEntries);
  if (!entries.length) return "";

  if (!currentData) {
    const sections = new Set<string>();
    for (const { changes } of entries) {
      if (changes.profile) sections.add(fr ? "Profil" : "Profile");
      if (changes.experiences?.length || changes.deletes?.experiences?.length) sections.add(fr ? "Expériences" : "Experience");
      if (changes.education?.length || changes.deletes?.education?.length) sections.add(fr ? "Formation" : "Education");
      if (changes.skills?.length || changes.deletes?.skills?.length) sections.add(fr ? "Compétences" : "Skills");
      if (changes.credentials?.length || changes.deletes?.credentials?.length) sections.add(fr ? "Certifications" : "Certificates");
      if (changes.hobbies?.length || changes.deletes?.hobbies?.length) sections.add(fr ? "Loisirs" : "Hobbies");
      if (changes.cvImport) sections.add(fr ? "Import CV" : "CV import");
    }
    return Array.from(sections).join(" · ");
  }

  let latestProfile: CareerData["profile"] | undefined;
  const experienceNames: string[] = [];
  let experienceDeletes = 0;
  const educationNames: string[] = [];
  let educationDeletes = 0;
  const skillNames: string[] = [];
  let skillDeletes = 0;
  const credentialNames: string[] = [];
  let credentialDeletes = 0;
  const hobbyNames: string[] = [];
  let hobbyDeletes = 0;
  let cvImportFileName: string | null = null;
  let hasCvImport = false;

  for (const { changes } of entries) {
    if (changes.profile) latestProfile = changes.profile;
    if (changes.experiences?.length) {
      for (const exp of changes.experiences) {
        const label = exp.role?.trim() || exp.company?.trim();
        if (label) experienceNames.push(label);
      }
    }
    experienceDeletes += changes.deletes?.experiences?.length ?? 0;

    if (changes.education?.length) {
      for (const edu of changes.education) {
        const label = edu.qualification?.trim() || edu.institution?.trim();
        if (label) educationNames.push(label);
      }
    }
    educationDeletes += changes.deletes?.education?.length ?? 0;

    if (changes.skills?.length) {
      for (const skill of changes.skills) {
        if (skill.name?.trim()) skillNames.push(skill.name.trim());
      }
    }
    skillDeletes += changes.deletes?.skills?.length ?? 0;

    if (changes.credentials?.length) {
      for (const cred of changes.credentials) {
        if (cred.name?.trim()) credentialNames.push(cred.name.trim());
      }
    }
    credentialDeletes += changes.deletes?.credentials?.length ?? 0;

    if (changes.hobbies?.length) {
      for (const hobby of changes.hobbies) {
        if (hobby.name?.trim()) hobbyNames.push(hobby.name.trim());
      }
    }
    hobbyDeletes += changes.deletes?.hobbies?.length ?? 0;

    if (changes.cvImport) {
      hasCvImport = true;
      cvImportFileName = changes.cvImport.fileName?.trim() || cvImportFileName;
    }
  }

  const parts: string[] = [];

  if (latestProfile) {
    const cur = currentData.profile;
    const fieldSpecs: Array<{ key: keyof CareerData["profile"]; fr: string; en: string }> = [
      { key: "name", fr: "Nom", en: "Name" },
      { key: "title", fr: "Titre", en: "Title" },
      { key: "summary", fr: "Présentation", en: "Summary" },
      { key: "email", fr: "E-mail", en: "Email" },
      { key: "phone", fr: "Téléphone", en: "Phone" },
      { key: "location", fr: "Lieu", en: "Location" },
      { key: "website", fr: "Site web", en: "Website" },
      { key: "linkedin", fr: "LinkedIn", en: "LinkedIn" },
      { key: "drivingLicense", fr: "Permis", en: "Licence" },
    ];
    const changedFields: string[] = [];
    for (const spec of fieldSpecs) {
      const nextVal = String(latestProfile[spec.key] ?? "");
      const curVal = String(cur[spec.key] ?? "");
      if (nextVal !== curVal) {
        if (spec.key === "summary") {
          const delta = nextVal.length - curVal.length;
          const signed = (delta >= 0 ? "+" : "") + delta;
          changedFields.push(fr ? `${spec.fr} (${signed} car.)` : `${spec.en} (${signed} chars)`);
        } else {
          changedFields.push(fr ? spec.fr : spec.en);
        }
      }
    }
    const base = fr ? "Profil" : "Profile";
    if (changedFields.length > 0) {
      const shown = changedFields.slice(0, 3).join(", ") + (changedFields.length > 3 ? "…" : "");
      parts.push(`${base} (${shown})`);
    } else {
      parts.push(base);
    }
  }

  if (experienceNames.length > 0 || experienceDeletes > 0) {
    parts.push(formatNamedSection(fr ? "Expériences" : "Experience", experienceNames, experienceDeletes, 2, fr));
  }
  if (educationNames.length > 0 || educationDeletes > 0) {
    parts.push(formatNamedSection(fr ? "Formation" : "Education", educationNames, educationDeletes, 2, fr));
  }
  if (skillNames.length > 0 || skillDeletes > 0) {
    parts.push(formatNamedSection(fr ? "Compétences" : "Skills", skillNames, skillDeletes, 3, fr));
  }
  if (credentialNames.length > 0 || credentialDeletes > 0) {
    parts.push(formatNamedSection(fr ? "Certifications" : "Certificates", credentialNames, credentialDeletes, 2, fr));
  }
  if (hobbyNames.length > 0 || hobbyDeletes > 0) {
    parts.push(formatNamedSection(fr ? "Loisirs" : "Hobbies", hobbyNames, hobbyDeletes, 2, fr));
  }
  if (hasCvImport) {
    const base = fr ? "Import CV" : "CV import";
    parts.push(cvImportFileName ? `${base}${fr ? " : " : ": "}${cvImportFileName}` : base);
  }

  return parts.join(" · ");
}
