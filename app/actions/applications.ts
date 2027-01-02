"use server";

import { saveFailure } from "@/lib/career/save-errors";
import { saveSession } from "@/lib/career/save-session";

import { z } from "zod";
import { generateAI } from "@/lib/ai/controller";
import { AIError } from "@/lib/ai/engine";
import { buildBoundedNameApplicationContext } from "@/lib/ai/free-abuse-guards";
import { applicationNameSchema } from "@/lib/ai/schemas";
import { loadApplicationRowResult, loadApplicationSummariesOnly, loadHistory, updateApplicationRowChecked, upsertApplicationRow } from "@/lib/career/server";
import {
  MAX_APPLICATION_NAME,
  applicationInputSchema,
  applicationToRow,
  canonicalApplicationJson,
  cleanApplicationName,
  isMissingColumn,
  type Application,
  type ApplicationSummary,
} from "@/lib/career/applications";
import type { HistorySummary } from "@/lib/career/history";
import { createClient } from "@/lib/supabase/server";
import type { SaveResult } from "./career";

export type NameResult = { ok: true; name: string } | { ok: false; error: string };

const nameInput = z.object({
  jobTitle: z.string().max(300),
  company: z.string().max(300),
  jobOffer: z.string().max(60000),
  language: z.enum(["fr", "en"]),
});

// Asks AI for a short name from the job details. Needs at least one of them.
async function aiName(userId: string, input: z.infer<typeof nameInput>): Promise<NameResult> {
  if (!input.jobTitle.trim() && !input.company.trim() && !input.jobOffer.trim()) {
    return { ok: false, error: "Add a job title, a company, or a job offer first." };
  }
  try {
    const result = await generateAI({
      task: "name_application",
      // The start of an offer is enough to name it and keeps the request within the 4,000-char ceiling.
      context: buildBoundedNameApplicationContext(input),
      language: input.language,
    }, { userId });
    const name = cleanApplicationName(applicationNameSchema.parse(JSON.parse(result.text)).name);
    return name ? { ok: true, name } : { ok: false, error: "AI returned an unusable response. Please try again." };
  } catch (error) {
    return { ok: false, error: error instanceof AIError ? error.message : "AI could not complete this request. Please try again." };
  }
}

/** Suggests a name for the application being edited (not saved by this action). */
export async function suggestApplicationName(input: unknown): Promise<NameResult> {
  const parsed = nameInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the task and supplied information." };
  const auth = await session();
  if (!auth) return { ok: false, error: "Please sign in again." };
  return aiName(auth.userId, parsed.data);
}

/** Names a saved application with AI. With onlyIfUnnamed, a name the user set meanwhile is kept. */
export async function nameSavedApplication(input: { id: string; language: "fr" | "en"; onlyIfUnnamed: boolean }): Promise<NameResult> {
  if (!UUID.test(input?.id ?? "") || !["fr", "en"].includes(input?.language)) return { ok: false, error: "Request not allowed." };
  const auth = await session();
  if (!auth) return { ok: false, error: "Please sign in again." };
  const { data } = await auth.supabase.from("applications").select("job_title, company, job_offer").eq("id", input.id).maybeSingle();
  if (!data) return { ok: false, error: "This application could not be opened." };
  const named = await aiName(auth.userId, {
    jobTitle: String(data.job_title ?? ""), company: String(data.company ?? ""), jobOffer: String(data.job_offer ?? ""), language: input.language,
  });
  if (!named.ok) return named;
  let update = auth.supabase.from("applications").update({ name: named.name }).eq("id", input.id);
  if (input.onlyIfUnnamed) update = update.eq("name", "");
  const { error } = await update;
  if (error) {
    console.error("nameSavedApplication failed", error.code);
    return { ok: false, error: "Your application could not be saved. Please try again." };
  }
  return named;
}

/** Renames a saved application that is not open in the editor. */
export async function renameApplication(input: { id: string; name: string }): Promise<SaveResult> {
  const name = typeof input?.name === "string" ? cleanApplicationName(input.name) : null;
  if (!UUID.test(input?.id ?? "") || name === null || name.length > MAX_APPLICATION_NAME) {
    return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  }
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const { error } = await auth.supabase.from("applications").update({ name }).eq("id", input.id);
  if (error) {
    console.error("renameApplication failed", error.code);
    return saveFailure(error, "Your application could not be saved. Please try again.");
  }
  return { ok: true };
}

/**
 * Syncs archive flag across devices when the 20270102160000_applications_archived migration is applied.
 * Falls back cleanly (synced: false) when the column does not yet exist in the database.
 */
export async function setApplicationsArchived(input: {
  ids: string[];
  archived: boolean;
}): Promise<{ ok: true; synced: boolean } | { ok: false; error: string }> {
  const ids = Array.isArray(input?.ids) ? input.ids.filter((id) => UUID.test(id)).slice(0, 100) : [];
  if (!ids.length) return { ok: true, synced: false };
  const auth = await saveSession();
  if (!auth.ok) return { ok: false, error: auth.error };
  const { error } = await auth.supabase.from("applications").update({ archived: Boolean(input.archived) }).in("id", ids);
  if (error) {
    if (isMissingColumn(error)) return { ok: true, synced: false };
    console.error("setApplicationsArchived failed", error.code);
    return { ok: false, error: "Could not update archive status." };
  }
  return { ok: true, synced: true };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function session() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (!error && data?.claims?.sub) return { supabase, userId: data.claims.sub };
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (!userError && userData?.user?.id) return { supabase, userId: userData.user.id };
  return null;
}

export type SaveApplicationResult =
  | { ok: true; updatedAt?: string }
  | { ok: false; error: string; retryable: boolean; conflict?: false }
  | { ok: false; conflict: true; latest: Application; latestUpdatedAt: string; error: string; retryable: false };

// Creates or updates one application. RLS ensures it belongs to the caller.
export async function saveApplication(
  input: unknown,
  options?: { expectedUpdatedAt?: string },
): Promise<SaveApplicationResult> {
  const parsed = applicationInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const row = { ...applicationToRow(parsed.data), user_id: auth.userId };
  const expected = typeof options?.expectedUpdatedAt === "string" ? options.expectedUpdatedAt.trim() : "";

  if (expected) {
    const checked = await updateApplicationRowChecked(auth.supabase, row, auth.userId, expected);
    if (checked.error) {
      console.error("saveApplication checked update failed", checked.error.code);
      return saveFailure(checked.error, "Your application could not be saved. Please try again.");
    }
    if (checked.data && typeof checked.data.updated_at === "string") {
      return { ok: true, updatedAt: checked.data.updated_at };
    }
    const latest = await loadApplicationRowResult(auth.supabase, parsed.data.id);
    if (latest.ok) {
      if (canonicalApplicationJson(latest.data) === canonicalApplicationJson(parsed.data)) {
        return { ok: true, updatedAt: latest.updatedAt };
      }
      return {
        ok: false,
        conflict: true,
        latest: latest.data,
        latestUpdatedAt: latest.updatedAt,
        error: "A newer version of this application was saved in another tab.",
        retryable: false,
      };
    }
    if (latest.reason !== "not_found") {
      return {
        ok: false,
        error: "Your application could not be saved. Please try again.",
        retryable: latest.reason === "network",
      };
    }
  }

  const saved = await upsertApplicationRow(auth.supabase, row);
  if (saved.error) {
    console.error("saveApplication failed", saved.error.code);
    return saveFailure(saved.error, "Your application could not be saved. Please try again.");
  }
  return {
    ok: true,
    updatedAt: saved.data && typeof saved.data.updated_at === "string" ? saved.data.updated_at : undefined,
  };
}

export type LoadApplicationOutcome =
  | { ok: true; data: Application; updatedAt: string }
  | { ok: false; reason: "session" | "not_found" | "network" };

export async function loadApplicationResult(id: string): Promise<LoadApplicationOutcome> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, reason: "not_found" };
  const auth = await session();
  if (!auth) return { ok: false, reason: "session" };
  const res = await loadApplicationRowResult(auth.supabase, id);
  if (!res.ok) {
    console.error("[loadApplicationResult] failed", { reason: res.reason, code: res.code });
    return { ok: false, reason: res.reason };
  }
  return { ok: true, data: res.data, updatedAt: res.updatedAt };
}

export async function loadApplication(id: string): Promise<Application | null> {
  const res = await loadApplicationResult(id);
  return res.ok ? res.data : null;
}

export async function syncWorkspaceLists(): Promise<
  { ok: true; applications: ApplicationSummary[]; history: HistorySummary[] } | { ok: false }
> {
  const auth = await session();
  if (!auth) return { ok: false };
  try {
    const [applications, history] = await Promise.all([
      loadApplicationSummariesOnly(auth.supabase, auth.userId),
      loadHistory(auth.supabase, auth.userId, true),
    ]);
    return { ok: true, applications, history };
  } catch {
    return { ok: false };
  }
}

export async function deleteApplication(id: string): Promise<SaveResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Request not allowed.", retryable: false };
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const { error } = await auth.supabase.from("applications").delete().eq("id", id);
  if (error) {
    console.error("deleteApplication failed", error.code);
    return saveFailure(error, "The application could not be deleted. Please try again.");
  }
  return { ok: true };
}
