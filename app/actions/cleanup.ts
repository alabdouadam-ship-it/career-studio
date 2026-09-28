"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const inputSchema = z.object({ id: z.string().min(1).max(300), snapshot: z.string().regex(/^[a-f0-9]{64}$/), ignored: z.boolean() });
const failure = "Cleanup preferences could not be saved. Check your connection and database migration.";
export async function loadCleanupDismissals(): Promise<{ ok: true; dismissals: Record<string, string> } | { ok: false; error: string }> {
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getClaims();
    if (!auth?.claims?.sub) return { ok: false, error: "Please sign in again." };
    const { data, error } = await client.from("profile_cleanup_dismissals").select("finding_id,snapshot").eq("user_id", auth.claims.sub);
    if (error) return { ok: false, error: failure };
    return { ok: true, dismissals: Object.fromEntries((data ?? []).map((row) => [row.finding_id, row.snapshot])) };
  } catch { return { ok: false, error: failure }; }
}
export async function saveCleanupDismissal(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: failure };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getClaims();
    if (!auth?.claims?.sub) return { ok: false, error: "Please sign in again." };
    const { id, snapshot, ignored } = parsed.data;
    const { error } = ignored
      ? await client.from("profile_cleanup_dismissals").upsert({ user_id: auth.claims.sub, finding_id: id, snapshot }, { onConflict: "user_id,finding_id" })
      : await client.from("profile_cleanup_dismissals").delete().eq("user_id", auth.claims.sub).eq("finding_id", id);
    return error ? { ok: false, error: failure } : { ok: true };
  } catch { return { ok: false, error: failure }; }
}
