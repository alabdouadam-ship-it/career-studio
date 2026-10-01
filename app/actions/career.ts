"use server";

import { saveFailure } from "@/lib/career/save-errors";
import { saveSession } from "@/lib/career/save-session";
import { savePayloadFits, SAVE_SIZE_MESSAGE } from "@/lib/career/payload-size";

import { careerChangesSchema, toRpcPayload } from "@/lib/career/rows";

/** retryable is false when resending the same input cannot succeed. */
export type SaveResult = { ok: true } | { ok: false; error: string; retryable: boolean };

// Saves a batch of career changes atomically through save_career_records.
// Input is validated here; RLS and table constraints validate again in Postgres.
export async function saveCareerChanges(input: unknown): Promise<SaveResult> {
  if (!savePayloadFits(input)) return { ok: false, error: SAVE_SIZE_MESSAGE, retryable: false };
  const parsed = careerChangesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some information is invalid or too long.", retryable: false };
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const { supabase } = auth;
  const { error } = await supabase.rpc("save_career_records", { payload: toRpcPayload(parsed.data) });
  if (error) {
    console.error("save_career_records failed", error.code);
    return saveFailure(error);
  }
  return { ok: true };
}

// Deletes all career records, CV imports, and applications of the caller.
export async function clearCareerData(): Promise<SaveResult> {
  const auth = await saveSession();
  if (!auth.ok) return auth;
  const { supabase } = auth;
  const { error } = await supabase.rpc("clear_career_data");
  if (error) {
    console.error("clear_career_data failed", error.code);
    return saveFailure(error, "Your data could not be deleted. Please try again.");
  }
  return { ok: true };
}
