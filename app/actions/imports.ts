"use server";

import { saveFailure } from "@/lib/career/save-errors";
import { saveSession } from "@/lib/career/save-session";

import { createClient } from "@/lib/supabase/server";
import type { SaveResult } from "./career";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function authenticatedClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  return error || !data?.claims?.sub ? null : supabase;
}

/** The text extracted from one imported CV, and the text AI could not attach to any item. */
export async function loadCvImportText(id: string): Promise<{ text: string; unassignedText: string } | null> {
  if (!UUID.test(id)) return null;
  const supabase = await authenticatedClient();
  if (!supabase) return null;
  const { data } = await supabase.from("cv_imports").select("extracted_text, unassigned_text").eq("id", id).maybeSingle();
  return data ? { text: String(data.extracted_text ?? ""), unassignedText: String(data.unassigned_text ?? "") } : null;
}

/** Deletes an import; with removeUnedited, also the items it created that were never edited. */
export async function deleteCvImport(input: { id: string; removeUnedited: boolean }): Promise<SaveResult> {
  if (!UUID.test(input?.id ?? "") || typeof input?.removeUnedited !== "boolean") {
    return { ok: false, error: "Request not allowed.", retryable: false };
  }
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const { supabase } = auth;
  const { error } = await supabase.rpc("delete_cv_import", { import_id: input.id, remove_unedited: input.removeUnedited });
  if (error) {
    console.error("delete_cv_import failed", error.code);
    return saveFailure(error, "The import could not be deleted. Please try again.");
  }
  return { ok: true };
}
