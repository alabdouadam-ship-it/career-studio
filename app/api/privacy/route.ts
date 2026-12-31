import { createClient } from "@/lib/supabase/server";
import { checkOrigin } from "@/lib/points/server";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
export async function GET(request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  if (new URL(request.url).searchParams.get("export") === "1") {
    const { data, error } = await db.rpc("export_my_personal_data");
    if (error) return Response.json({ error: "unavailable" }, { status: 503, headers });
    return Response.json({ exportedAt: new Date().toISOString(), account: { id: user.id, email: user.email, createdAt: user.created_at, profile: user.user_metadata }, data }, { headers: { ...headers, "Content-Disposition": 'attachment; filename="career-studio-personal-data.json"' } });
  }
  const { data, error } = await db.from("privacy_requests").select("id,kind,status,created_at,completed_at").neq("kind","support").order("created_at", { ascending: false }).limit(100);
  return Response.json(error ? { error: "unavailable" } : { requests: data }, { status: error ? 503 : 200, headers });
}
export async function POST(request: Request) {
  try { checkOrigin(request); } catch { return Response.json({ error: "forbidden" }, { status: 403, headers }); }
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const body = await request.json().catch(() => null);
  if (!["access", "rectification", "erasure", "restriction", "objection"].includes(body?.kind)) return Response.json({ error: "invalid" }, { status: 400, headers });
  const { error } = await db.from("privacy_requests").insert({ user_id: user.id, kind: body.kind });
  return Response.json({ ok: !error || error.code === "23505" }, { status: error && error.code !== "23505" ? 503 : 200, headers });
}
