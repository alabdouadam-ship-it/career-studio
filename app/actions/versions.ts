"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { versionEntitySchema, versionSummarySchema, versionPreviewSchema, type VersionSummary, type VersionPreview } from "@/lib/career/versions";

const unavailable = "Version history is unavailable. Check your connection and the database migration.";
const failure = (code?: string) => code === "40001" ? "This item changed. Reopen the preview before restoring." : code === "P0002" ? "This item no longer exists and cannot be restored here." : unavailable;
export async function listVersions(input: unknown): Promise<{ ok: true; items: VersionSummary[]; more: boolean } | { ok: false; error: string }> {
  const parsed = z.object({ entity: versionEntitySchema.optional(), page: z.number().int().min(0).max(10000) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: unavailable };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    let query = client.from("document_versions").select("id,entity,record_id,label,created_at").eq("user_id", auth.user.id).order("created_at", { ascending: false }).order("id", { ascending: false });
    if (parsed.data.entity) query = query.eq("entity", parsed.data.entity);
    const { data, error } = await query.range(parsed.data.page * 30, parsed.data.page * 30 + 30);
    if (error) return { ok: false, error: unavailable };
    return { ok: true, items: z.array(versionSummarySchema).parse(data).slice(0, 30), more: (data?.length ?? 0) > 30 };
  } catch { return { ok: false, error: unavailable }; }
}
export async function previewVersion(id: string): Promise<{ ok: true; preview: VersionPreview } | { ok: false; error: string }> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: unavailable };
  try {
    const client = await createClient();
    const { data, error } = await client.rpc("preview_document_version", { version_id: id });
    if (error) return { ok: false, error: failure(error.code) };
    return { ok: true, preview: versionPreviewSchema.parse(data) };
  } catch { return { ok: false, error: unavailable }; }
}
export async function restoreVersion(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z.object({ id: z.string().uuid(), revision: z.string().regex(/^[a-f0-9]{32}$/) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: unavailable };
  try {
    const client = await createClient();
    const { error } = await client.rpc("restore_document_version", { version_id: parsed.data.id, expected_revision: parsed.data.revision });
    return error ? { ok: false, error: failure(error.code) } : { ok: true };
  } catch { return { ok: false, error: unavailable }; }
}
