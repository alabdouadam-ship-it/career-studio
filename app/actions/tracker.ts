"use server";
import { createClient } from "@/lib/supabase/server";
import { trackerInput, trackerSchema, type Tracker } from "@/lib/career/tracker";

const errorMessage = (code?: string) => ["42P01", "42883", "PGRST202", "PGRST205"].includes(code ?? "")
  ? "Application tracking needs the latest database migration."
  : code === "40001" ? "This application changed elsewhere. Reload the tracker before saving again."
  : "The tracker could not be saved. Your draft is still open.";

export async function loadTrackers(): Promise<{ ok: true; trackers: Tracker[] } | { ok: false; error: string }> {
  const client = await createClient();
  const { data: auth } = await client.auth.getClaims();
  if (!auth?.claims?.sub) return { ok: false, error: "Please sign in again." };
  const { data, error } = await client.from("application_tracking").select("application_id,status,notes,events,revision,reminder").eq("user_id", auth.claims.sub);
  if (error) return { ok: false, error: errorMessage(error.code) };
  const parsed = trackerSchema.array().safeParse(data ?? []);
  return parsed.success ? { ok: true, trackers: parsed.data } : { ok: false, error: "Application tracking data could not be read." };
}

export async function saveTracker(input: unknown): Promise<{ ok: true; tracker: Tracker } | { ok: false; error: string }> {
  const parsed = trackerInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.some((issue) => issue.path[0] === "reminder") ? "Enter a reminder action and a valid date, or clear both fields." : "Check the date and note lengths." };
  const client = await createClient();
  const { data: auth } = await client.auth.getClaims();
  if (!auth?.claims?.sub) return { ok: false, error: "Please sign in again." };
  const { data, error } = await client.rpc("save_application_tracking", { payload: parsed.data });
  if (error) return { ok: false, error: errorMessage(error.code) };
  const saved = trackerSchema.safeParse(data);
  return saved.success ? { ok: true, tracker: saved.data } : { ok: false, error: "Application tracking data could not be read." };
}
