import { pointFailure, pointsDb, pointsSession, PointsError } from "@/lib/points/server";
import {
  summarizeTelemetry,
  type AiTelemetryRow,
  type ModelRateEntry,
  type ProductEventRow,
} from "@/lib/telemetry-shared";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const session = await pointsSession();
    if (!session.admin) throw new PointsError("forbidden", 403);

    const url = new URL(request.url);
    const daysRaw = Number(url.searchParams.get("days") ?? 30);
    const days = daysRaw === 7 ? 7 : 30;
    const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

    const db = pointsDb();
    const [aiRes, evRes, policyRes] = await Promise.all([
      db
        .from("ai_usage_telemetry")
        .select("task,provider,model,input_tokens,output_tokens,latency_ms,status,error_code,created_at")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(5000),
      db
        .from("product_events")
        .select("event_name,user_id,created_at")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(10000),
      db.from("ai_budget_policy").select("rates").eq("id", true).maybeSingle(),
    ]);

    const missingTable =
      (aiRes.error && /does not exist|42P01|PGRST205/i.test(aiRes.error.message + " " + (aiRes.error.code ?? ""))) ||
      (evRes.error && /does not exist|42P01|PGRST205/i.test(evRes.error.message + " " + (evRes.error.code ?? "")));

    if (missingTable) {
      return Response.json(
        {
          days,
          migrationRequired: true,
          summary: summarizeTelemetry([], [], undefined),
        },
        { headers },
      );
    }

    const rates = (policyRes.data as { rates?: Record<string, ModelRateEntry> } | null)?.rates;
    const summary = summarizeTelemetry(
      (aiRes.data ?? []) as AiTelemetryRow[],
      (evRes.data ?? []) as ProductEventRow[],
      rates,
    );

    return Response.json({ days, migrationRequired: false, summary }, { headers });
  } catch (error) {
    return pointFailure(error);
  }
}
