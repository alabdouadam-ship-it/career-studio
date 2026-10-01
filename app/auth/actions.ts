"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

export async function signInWithGoogle() {
  const siteUrl = process.env.SITE_URL;
  if (!getSupabaseConfig() || !siteUrl) redirect("/login?error=configuration");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: new URL("/auth/callback", siteUrl).toString() },
  });
  if (error || !data.url) redirect("/login?error=signin");
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) redirect("/login?error=signout");
  redirect("/login");
}

export async function recoverSession() {
  if (getSupabaseConfig()) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
  redirect("/login?error=session");
}
