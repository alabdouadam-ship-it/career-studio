"use server";

import { careerChangesSchema, toRpcPayload } from "@/lib/career/rows";
import { createClient } from "@/lib/supabase/server";

/** retryable is false when resending the same input cannot succeed. */
export type SaveResult = { ok: true } | { ok: false; error: string; retryable: boolean };

async function authenticatedClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return supabase;
}

// Saves a batch of career changes atomically through save_career_records.
// Input is validated here; RLS and table constraints validate again in Postgres.
export async function saveCareerChanges(input: unknown): Promise<SaveResult> {
  const parsed = careerChangesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  const supabase = await authenticatedClient();
  if (!supabase) return { ok: false, error: "Please sign in again.", retryable: true };
  const { error } = await supabase.rpc("save_career_records", { payload: toRpcPayload(parsed.data) });
  if (error) {
    console.error("save_career_records failed", error.code);
    // 23xxx: constraint violations (e.g. duplicate skill); resending cannot succeed.
    const retryable = !error.code?.startsWith("23");
    return { ok: false, error: retryable ? "Your changes could not be saved. Please try again." : "Some information is invalid or too long.", retryable };
  }
  return { ok: true };
}

// Deletes all career records, CV imports, and applications of the caller.
export async function clearCareerData(): Promise<SaveResult> {
  const supabase = await authenticatedClient();
  if (!supabase) return { ok: false, error: "Please sign in again.", retryable: true };
  const { error } = await supabase.rpc("clear_career_data");
  if (error) {
    console.error("clear_career_data failed", error.code);
    return { ok: false, error: "Your data could not be deleted. Please try again.", retryable: true };
  }
  return { ok: true };
}
