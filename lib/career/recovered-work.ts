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

/** Short human-readable preview of a recovered profile/career batch. */
export function summarizeCareerRecoveryPreview(rawEntries: unknown, locale: "fr" | "en"): string {
  const fr = locale === "fr";
  const { entries } = usableCareerEntries(rawEntries);
  if (!entries.length) return "";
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
