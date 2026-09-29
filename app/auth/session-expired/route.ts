import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

// The database refused the session token (for example an expired or
// not-yet-valid token). The home page sends the browser here: the local
// session cookies are cleared and the user is asked to sign in again, instead
// of seeing a server error. Only this browser is signed out.
export async function GET(request: Request) {
  const origin = process.env.SITE_URL || new URL(request.url).origin;
  if (getSupabaseConfig()) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
  const response = NextResponse.redirect(new URL("/login?error=session", origin));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
