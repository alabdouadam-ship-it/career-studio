import { z } from "zod";
import { applicationInputSchema, type Application } from "./applications.ts";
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
