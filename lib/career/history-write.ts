import type { SupabaseClient } from "@supabase/supabase-js";

/** A history snapshot may initialize an unsaved draft, but never update it.
 * ON CONFLICT DO NOTHING also protects a draft saved concurrently in another tab.
 * Retrying either insert is idempotent; the event retains its original snapshot.
 */
export async function writeHistory(
  client: Pick<SupabaseClient, "from">,
  application: Record<string, unknown>,
  event: Record<string, unknown>,
) {
  const saved = await client.from("applications").upsert(application, { onConflict: "id", ignoreDuplicates: true });
  if (saved.error) return { error: saved.error, stage: "application" as const };
  const inserted = await client.from("application_events").upsert(event, { onConflict: "id", ignoreDuplicates: true });
  return { error: inserted.error, stage: "history" as const };
}
