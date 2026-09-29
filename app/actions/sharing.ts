"use server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { sharedCvSchema, type CvShare } from "@/lib/career/sharing";

const fields = "id,token,label,active,updated_at";
const failure = "Sharing could not be saved. Check your connection and the database migration.";
export async function listCvShares(): Promise<{ ok: true; shares: CvShare[] } | { ok: false; error: string }> {
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const { data, error } = await client.from("shared_cvs").select(fields).eq("user_id", auth.user.id).order("updated_at", { ascending: false });
    return error ? { ok: false, error: failure } : { ok: true, shares: data ?? [] };
  } catch { return { ok: false, error: failure }; }
}
export async function publishCv(input: unknown): Promise<{ ok: true; share: CvShare } | { ok: false; error: string }> {
  const parsed = z.object({ id: z.string().uuid().optional(), label: z.string().trim().min(1).max(120), snapshot: sharedCvSchema }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the shared documents name and content." };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const { id, label, snapshot } = parsed.data;
    const values = { label, snapshot, updated_at: new Date().toISOString() };
    const result = id
      ? await client.from("shared_cvs").update(values).eq("id", id).eq("user_id", auth.user.id).select(fields).single()
      : await client.from("shared_cvs").insert({ ...values, user_id: auth.user.id, token: randomBytes(32).toString("hex") }).select(fields).single();
    return result.error ? { ok: false, error: failure } : { ok: true, share: result.data };
  } catch { return { ok: false, error: failure }; }
}
export async function deactivateCvShare(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: failure };
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return { ok: false, error: "Please sign in again." };
    const { error } = await client.from("shared_cvs").update({ active: false, updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", auth.user.id).select("id").single();
    return error ? { ok: false, error: failure } : { ok: true };
  } catch { return { ok: false, error: failure }; }
}
