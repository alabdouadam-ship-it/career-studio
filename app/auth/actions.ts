"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import {cookies} from "next/headers";

export async function signInWithGoogle(formData: FormData) {
  const siteUrl = process.env.SITE_URL;
  if (!getSupabaseConfig() || !siteUrl) {
    console.error("[auth] Google sign-in configuration incomplete", {
      publicSupabaseConfigured: Boolean(getSupabaseConfig()),
      siteUrlConfigured: Boolean(siteUrl),
    });
    redirect("/login?error=configuration");
  }
  const kind=formData.get("accountKind");
  if(kind!=="candidate"&&kind!=="recruiter")redirect("/login?error=kind");
  const cookieStore = await cookies();
  cookieStore.set("career-signin-kind",kind,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:600});
  const nextRaw = formData.get("next");
  if (typeof nextRaw === "string" && nextRaw.startsWith("/exchanges") && !nextRaw.startsWith("//") && !nextRaw.includes("\\") && nextRaw.length <= 500) {
    cookieStore.set("career-signin-next", nextRaw, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
  } else {
    cookieStore.delete("career-signin-next");
  }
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
