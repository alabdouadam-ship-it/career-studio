import "server-only";
import { pointsDb } from "./server";
import type { PointPack } from "./packs-shared";

export async function listPublicActivePacks(): Promise<PointPack[]> {
  try {
    const db = pointsDb();
    const res = await db
      .from("points_packs")
      .select("*")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("points", { ascending: true });
    if (!res.error && Array.isArray(res.data)) {
      return res.data as PointPack[];
    }
    // Graceful fallback when sort_order column is not yet migrated.
    const fallback = await db
      .from("points_packs")
      .select("id,points,usd_cents,active")
      .eq("active", true)
      .order("points", { ascending: true });
    if (!fallback.error && Array.isArray(fallback.data)) {
      return fallback.data as PointPack[];
    }
  } catch {
    // Public pricing page should never crash if DB is temporarily unreachable.
  }
  return [];
}

const CYCLE_ACTIONS = ["analyze_job", "rewrite_cv", "generate_letter", "prepare_interview"] as const;

export async function getPublicFullCycleCost(): Promise<number> {
  try {
    const db = pointsDb();
    const res = await db
      .from("points_prices")
      .select("action,points")
      .in("action", [...CYCLE_ACTIONS]);
    if (!res.error && Array.isArray(res.data) && res.data.length > 0) {
      const byAction = new Map<string, number>();
      for (const row of res.data as Array<{ action?: string; points?: number }>) {
        if (typeof row.action === "string" && typeof row.points === "number" && Number.isFinite(row.points) && row.points >= 0) {
          byAction.set(row.action, row.points);
        }
      }
      const sum = CYCLE_ACTIONS.reduce((acc, action) => acc + (byAction.get(action) ?? 10), 0);
      if (sum > 0) return sum;
    }
  } catch {
    // Fall back safely to default full-cycle cost.
  }
  return 40;
}
