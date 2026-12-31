import { createClient } from "@/lib/supabase/server";
import { checkOrigin } from "@/lib/points/server";
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try { checkOrigin(request); } catch { return new Response(null, { status: 403, headers }); }
  const db = await createClient();
  if (!(await db.auth.getUser()).data.user) return new Response(null, { status: 401, headers });
  const { error } = await db.rpc("touch_account_activity");
  return new Response(null, { status: error ? 503 : 204, headers });
}
