import { z } from "zod";
import { checkOrigin, pointFailure, PointsError, pointsSession } from "@/lib/points/server";
import { getGeminiKeyPolicyState, setAiModelOverrides, setGeminiActiveKey } from "@/lib/ai/key-failover";
import { isValidModelSpec } from "@/lib/ai/key-failover-shared";
import { getRuntimeSecretMeta, reloadRuntimeSecrets } from "@/lib/runtime-secrets";
import { notifyAdminEmail } from "@/lib/email";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

const bodySchema = z.union([
  z.object({ action: z.literal("reload") }).strict(),
  z.object({ action: z.literal("test_email") }).strict(),
  z.object({ active_key: z.enum(["primary", "secondary"]) }).strict(),
  z
    .object({
      action: z.literal("update_models"),
      models: z
        .object({
          aiModel: z.string().trim().max(120),
          aiFallbackModel: z.string().trim().max(300),
          aiFastModel: z.string().trim().max(120),
          transcriptionModel: z.string().trim().max(120),
          transcriptionFallbackModel: z.string().trim().max(300),
        })
        .strict(),
    })
    .strict(),
]);

export async function GET() {
  try {
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const state = await getGeminiKeyPolicyState();
    return Response.json(state, { headers });
  } catch (e) {
    return pointFailure(e);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await pointsSession()).admin) throw new PointsError("forbidden", 403);
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) throw new PointsError("invalid_request", 400);

    if ("action" in parsed.data && parsed.data.action === "reload") {
      await reloadRuntimeSecrets();
      const state = await getGeminiKeyPolicyState();
      return Response.json(state, { headers });
    }

    if ("action" in parsed.data && parsed.data.action === "test_email") {
      const res = await notifyAdminEmail({
        subject: "[TEST] Career Studio — Resend opérationnel",
        body: "Cet e-mail confirme que le service d’envoi Resend (careerstudio.botsify.app) et les alertes administrateur fonctionnent correctement.",
        ctaPath: "/admin/budget",
        ctaLabel: "Ouvrir l’administration",
      });
      if (!res.ok) throw new PointsError("email_send_failed", 502);
      return Response.json({ ok: true, id: res.id }, { headers });
    }

    if ("action" in parsed.data && parsed.data.action === "update_models") {
      const m = parsed.data.models;
      if (
        !isValidModelSpec(m.aiModel, false) ||
        !isValidModelSpec(m.aiFallbackModel, true) ||
        !isValidModelSpec(m.aiFastModel, false) ||
        !isValidModelSpec(m.transcriptionModel, false) ||
        !isValidModelSpec(m.transcriptionFallbackModel, true)
      ) {
        throw new PointsError("invalid_model_name", 400);
      }
      const updated = await setAiModelOverrides(m);
      return Response.json(updated, { headers });
    }

    const target = parsed.data.active_key;
    const meta = await getRuntimeSecretMeta(
      target === "primary" ? "GEMINI_API_KEY" : "GEMINI_API_KEY_FALLBACK",
    );
    if (!meta.configured) {
      throw new PointsError("key_not_configured", 400);
    }

    const updated = await setGeminiActiveKey(target);
    return Response.json(updated, { headers });
  } catch (e) {
    return pointFailure(e);
  }
}
