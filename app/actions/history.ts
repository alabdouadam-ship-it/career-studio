"use server";

import { applicationInputSchema, applicationToRow } from "@/lib/career/applications";
import { HISTORY_COLUMNS, historyEntryFromRow, historyInputSchema, historyToRow, type HistoryEntry } from "@/lib/career/history";
import { createClient } from "@/lib/supabase/server";
import { upsertApplicationRow } from "@/lib/career/server";
import type { SaveResult } from "./career";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function session() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return { supabase, userId: data.claims.sub };
}

// Records one history entry. The application is saved first so the entry
// always points to an existing application with the job it was made for.
export async function recordHistory(input: { application: unknown; entry: unknown }): Promise<SaveResult> {
  const application = applicationInputSchema.safeParse(input?.application);
  const entry = historyInputSchema.safeParse(input?.entry);
  if (!application.success || !entry.success) return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  const auth = await session();
  if (!auth) return { ok: false, error: "Please sign in again.", retryable: true };
  const saved = await upsertApplicationRow(auth.supabase, { ...applicationToRow(application.data), user_id: auth.userId });
  if (saved.error) {
    console.error("recordHistory application failed", saved.error.code);
    return { ok: false, error: "Your application could not be saved. Please try again.", retryable: !saved.error.code?.startsWith("23") };
  }
  const inserted = await auth.supabase
    .from("application_events")
    .upsert({ ...historyToRow(entry.data, application.data), user_id: auth.userId }, { onConflict: "id", ignoreDuplicates: true });
  if (inserted.error) {
    console.error("recordHistory event failed", inserted.error.code);
    return { ok: false, error: "The history entry could not be saved. Please try again.", retryable: !inserted.error.code?.startsWith("23") };
  }
  return { ok: true };
}

export async function loadHistoryEntry(id: string): Promise<HistoryEntry | null> {
  if (!UUID.test(id)) return null;
  const auth = await session();
  if (!auth) return null;
  const { data } = await auth.supabase.from("application_events").select(HISTORY_COLUMNS).eq("id", id).maybeSingle();
  return historyEntryFromRow(data);
}

export async function deleteHistoryEntry(id: string): Promise<SaveResult> {
  if (!UUID.test(id)) return { ok: false, error: "Request not allowed.", retryable: false };
  const auth = await session();
  if (!auth) return { ok: false, error: "Please sign in again.", retryable: true };
  const { error } = await auth.supabase.from("application_events").delete().eq("id", id);
  if (error) {
    console.error("deleteHistoryEntry failed", error.code);
    return { ok: false, error: "The history entry could not be deleted. Please try again.", retryable: true };
  }
  return { ok: true };
}
