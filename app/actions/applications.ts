"use server";

import { APPLICATION_COLUMNS, applicationFromRow, applicationInputSchema, applicationToRow, type Application } from "@/lib/career/applications";
import { createClient } from "@/lib/supabase/server";
import type { SaveResult } from "./career";

async function session() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return { supabase, userId: data.claims.sub };
}

// Creates or updates one application. RLS ensures it belongs to the caller.
export async function saveApplication(input: unknown): Promise<SaveResult> {
  const parsed = applicationInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  const auth = await session();
  if (!auth) return { ok: false, error: "Please sign in again.", retryable: true };
  const { error } = await auth.supabase
    .from("applications")
    .upsert({ ...applicationToRow(parsed.data), user_id: auth.userId }, { onConflict: "id" });
  if (error) {
    console.error("saveApplication failed", error.code);
    return { ok: false, error: "Your application could not be saved. Please try again.", retryable: !error.code?.startsWith("23") };
  }
  return { ok: true };
}

export async function loadApplication(id: string): Promise<Application | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const auth = await session();
  if (!auth) return null;
  const { data } = await auth.supabase.from("applications").select(APPLICATION_COLUMNS).eq("id", id).maybeSingle();
  return applicationFromRow(data);
}

export async function deleteApplication(id: string): Promise<SaveResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Request not allowed.", retryable: false };
  const auth = await session();
  if (!auth) return { ok: false, error: "Please sign in again.", retryable: true };
  const { error } = await auth.supabase.from("applications").delete().eq("id", id);
  if (error) {
    console.error("deleteApplication failed", error.code);
    return { ok: false, error: "The application could not be deleted. Please try again.", retryable: true };
  }
  return { ok: true };
}
