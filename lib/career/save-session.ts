import "server-only";
import { createClient } from "@/lib/supabase/server";
import { authSaveFailure, SESSION_SAVE_ERROR } from "./save-errors";

/** Network/auth-service outages differ from a missing or refused session. */
export async function saveSession() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (!error && data?.claims?.sub) {
    return { ok: true as const, supabase, userId: data.claims.sub };
  }
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (!userError && userData?.user?.id) {
    return { ok: true as const, supabase, userId: userData.user.id };
  }
  if (userError) return authSaveFailure(userError);
  if (error) return authSaveFailure(error);
  return SESSION_SAVE_ERROR;
}
