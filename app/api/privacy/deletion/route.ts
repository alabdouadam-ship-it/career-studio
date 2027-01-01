import { createClient } from "@/lib/supabase/server";
import { checkOrigin } from "@/lib/points/server";
import { notifyAdminEmail } from "@/lib/email";
import { z } from "zod";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  const db = await createClient();
  if (!(await db.auth.getUser()).data.user) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const { data, error } = await db.rpc("my_account_deletion");
  return Response.json(error ? { error: "unavailable" } : { ...data, mode: process.env.ACCOUNT_PURGE_ENABLED === "true" ? data.mode : "simulation" }, { status: error ? 503 : 200, headers });
}
export async function POST(request: Request) {
  try { checkOrigin(request); } catch { return Response.json({ error: "forbidden" }, { status: 403, headers }); }
  const db = await createClient();
  const userRes = await db.auth.getUser();
  if (!userRes.data.user) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const raw = await request.text();
  const parsed = raw.length <= 500 ? z.object({ action: z.enum(["request", "cancel"]), revision: z.number().int().nonnegative() }).strict().safeParse(await Promise.resolve().then(() => JSON.parse(raw)).catch(() => null)) : null;
  if (!parsed?.success) return Response.json({ error: "invalid" }, { status: 400, headers });
  const { data, error } = await db.rpc("change_my_account_deletion", { p_action: parsed.data.action, p_revision: parsed.data.revision });
  const mode = process.env.ACCOUNT_PURGE_ENABLED === "true" ? data?.mode : "simulation";
  if (!error) {
    const isReq = parsed.data.action === "request";
    void notifyAdminEmail({
      subject: isReq ? "[RGPD] Demande de suppression de compte" : "[RGPD] Annulation de demande de suppression",
      body: [
        `Action : ${parsed.data.action}`,
        `Identifiant compte : ${userRes.data.user.id}`,
        `Mode purge automatique : ${mode ?? "simulation"}`,
        typeof data?.scheduled_for === "string" ? `Échéance prévue : ${data.scheduled_for}` : "",
        "",
        "Ouvrez la console Rétention & Purge pour suivre l’échéance et la procédure manuelle si nécessaire.",
      ].filter(Boolean).join("\n"),
      ctaPath: "/admin/retention",
      ctaLabel: "Ouvrir Rétention & Purge",
    }).catch(() => {});
  }
  return Response.json(error ? { error: error.code === "40001" ? "changed" : error.code === "42501" ? "protected" : "unavailable" } : { ...data, mode }, { status: error ? error.code === "40001" ? 409 : error.code === "42501" ? 403 : 503 : 200, headers });
}
