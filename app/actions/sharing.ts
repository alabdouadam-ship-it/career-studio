"use server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { shareSettingsSchema, sharedCvSchema, snapshotFingerprint, type CvShare } from "@/lib/career/sharing";

// Publication date, settings and fingerprint come from a later migration; until
// it is applied, links are listed and saved without them.
const fields = "id,token,label,active,updated_at,published_at,settings,fingerprint";
const legacyFields = "id,token,label,active,updated_at";
const missingColumn = (error: { code?: string } | null) => error?.code === "42703" || error?.code === "PGRST204";
const failure = "Sharing could not be saved. Check your connection and the database migration.";

/** A stored link as the owner sees it; unreadable settings count as a link from before they were stored. */
function shareFromRow(row: Record<string, unknown>): CvShare {
  const settings = shareSettingsSchema.safeParse(row.settings);
  return {
    id: String(row.id), token: String(row.token), label: String(row.label ?? ""), active: row.active === true, updated_at: String(row.updated_at ?? ""),
    published_at: typeof row.published_at === "string" ? row.published_at : undefined,
    settings: settings.success ? settings.data : null,
    fingerprint: typeof row.fingerprint === "string" ? row.fingerprint : "",
  };
}

export async function listCvShares(): Promise<{ ok: true; shares: CvShare[] } | { ok: false; error: string }> {
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const list = (columns: string) => client.from("shared_cvs").select(columns).eq("user_id", auth.user.id).order("updated_at", { ascending: false });
    let result = await list(fields);
    if (missingColumn(result.error)) result = await list(legacyFields);
    if (result.error) return { ok: false, error: failure };
    return { ok: true, shares: ((result.data ?? []) as unknown as Record<string, unknown>[]).map(shareFromRow) };
  } catch { return { ok: false, error: failure }; }
}

/**
 * Creates a link, or replaces the version an existing link shows (same token).
 * The fingerprint is computed here from the validated snapshot.
 */
export async function publishCv(input: unknown): Promise<{ ok: true; share: CvShare } | { ok: false; error: string }> {
  const parsed = z.object({ id: z.string().uuid().optional(), label: z.string().trim().min(1).max(120), snapshot: sharedCvSchema, settings: shareSettingsSchema.optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the shared documents name and content." };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const { id, label, snapshot, settings } = parsed.data;
    const now = new Date().toISOString();
    const legacy = { label, snapshot, updated_at: now };
    const values = { ...legacy, published_at: now, settings: settings ?? {}, fingerprint: settings ? snapshotFingerprint(snapshot) : "" };
    const save = (row: Record<string, unknown>, columns: string) => id
      ? client.from("shared_cvs").update(row).eq("id", id).eq("user_id", auth.user.id).select(columns).single()
      : client.from("shared_cvs").insert({ ...row, user_id: auth.user.id, token: randomBytes(32).toString("hex") }).select(columns).single();
    let result = await save(values, fields);
    if (missingColumn(result.error)) result = await save(legacy, legacyFields);
    return result.error ? { ok: false, error: failure } : { ok: true, share: shareFromRow(result.data as unknown as Record<string, unknown>) };
  } catch { return { ok: false, error: failure }; }
}

async function setCvShareActive(id: string, active: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: failure };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const { error } = await client.from("shared_cvs").update({ active, updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", auth.user.id).select("id").single();
    return error ? { ok: false, error: failure } : { ok: true };
  } catch { return { ok: false, error: failure }; }
}

/** Changes access only: the token, published snapshot and publication date stay unchanged. */
export async function deactivateCvShare(id: string) {
  return setCvShareActive(id, false);
}
export async function reactivateCvShare(id: string) {
  return setCvShareActive(id, true);
}
