"use server";

import { saveFailure } from "@/lib/career/save-errors";
import { saveSession } from "@/lib/career/save-session";

import { applicationInputSchema, applicationToRow } from "@/lib/career/applications";
import { HISTORY_COLUMNS, historyEntryFromRow, historyInputSchema, historyToRow, type HistoryEntry } from "@/lib/career/history";
import { createClient } from "@/lib/supabase/server";
import { writeHistory } from "@/lib/career/history-write";
import type { SaveResult } from "./career";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function session() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (!error && data?.claims?.sub) return { supabase, userId: data.claims.sub };
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (!userError && userData?.user?.id) return { supabase, userId: userData.user.id };
  return null;
}

// History holds the original snapshot; only autosave updates an existing draft.
export async function recordHistory(input: { application: unknown; entry: unknown }): Promise<SaveResult> {
  const application = applicationInputSchema.safeParse(input?.application);
  const entry = historyInputSchema.safeParse(input?.entry);
  if (!application.success || !entry.success) return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const result = await writeHistory(auth.supabase,
    { ...applicationToRow(application.data), user_id: auth.userId },
    { ...historyToRow(entry.data, application.data), user_id: auth.userId },
  );
  if (result.error) {
    console.error("recordHistory failed", result.stage, result.error.code);
    return saveFailure(result.error, "The history entry could not be saved. Please try again.");
  }
  return { ok: true };
}

export type LoadHistoryOutcome =
  | { ok: true; data: HistoryEntry }
  | { ok: false; reason: "session" | "not_found" | "network" };

export async function loadHistoryEntryResult(id: string): Promise<LoadHistoryOutcome> {
  if (!UUID.test(id)) return { ok: false, reason: "not_found" };
  const auth = await session();
  if (!auth) return { ok: false, reason: "session" };
  const { data, error } = await auth.supabase
    .from("application_events")
    .select(HISTORY_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    const reason = error.code === "PGRST301" || error.code === "PGRST303" ? "session" : "network";
    console.error("[loadHistoryEntryResult] failed", { reason, code: error.code });
    return { ok: false, reason };
  }
  const entry = historyEntryFromRow(data);
  if (!entry) return { ok: false, reason: "not_found" };
  return { ok: true, data: entry };
}

export async function loadHistoryEntry(id: string): Promise<HistoryEntry | null> {
  const res = await loadHistoryEntryResult(id);
  return res.ok ? res.data : null;
}

export async function deleteHistoryEntry(id: string): Promise<SaveResult> {
  if (!UUID.test(id)) return { ok: false, error: "Request not allowed.", retryable: false };
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const { error } = await auth.supabase.from("application_events").delete().eq("id", id);
  if (error) {
    console.error("deleteHistoryEntry failed", error.code);
    return saveFailure(error, "The history entry could not be deleted. Please try again.");
  }
  return { ok: true };
}
