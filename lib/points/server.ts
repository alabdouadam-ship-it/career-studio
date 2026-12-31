import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { accountAccess } from "@/lib/account-access";
import { createHash } from "node:crypto";
import { ACTIONS, type PointAction } from "./catalog";
import { budgetContext } from "@/lib/ai/budget-context";
import { notifyLowPointsBalance } from "@/lib/email-notifications";

export const pointsEnabled = () => process.env.POINTS_ENABLED === "true";
export class PointsError extends Error {
  constructor(public code: string, public status = 503) { super(code); }
}
export function pointsDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new PointsError("points_unavailable");
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export async function pointsSession() {
  const client = await createClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new PointsError("unauthorized", 401);
  if (await accountAccess(client) === "account") throw new PointsError("account_suspended",403);
  return { user: data.user, admin: data.user.app_metadata?.role === "admin" };
}
export function checkOrigin(request: Request) {
  if (!process.env.SITE_URL || request.headers.get("origin") !== new URL(process.env.SITE_URL).origin) throw new PointsError("forbidden", 403);
}
export const hashInput = (input: string | Uint8Array) => createHash("sha256").update(input).digest("hex");
export function pointFailure(error: unknown) {
  const e = error instanceof PointsError ? error : new PointsError("points_unavailable");
  return Response.json({ error: { code: e.code, message: e.code } }, { status: e.status, headers: { "Cache-Control": "no-store" } });
}
export async function wallet(userId: string, before?: number) {
  const { data, error } = await pointsDb().rpc("points_wallet", { p_user: userId, p_before: before ?? null });
  if (error) throw new PointsError("points_unavailable");
  return data;
}
export async function paidOperation<T>(args: {
  userId: string; request: Request; action: PointAction; inputHash: string; run: () => Promise<T>;
}): Promise<T> {
  if (!pointsEnabled()) return budgetContext.run({userId:args.userId},args.run);
  const id = args.request.headers.get("x-points-operation");
  const rawPrice = args.request.headers.get("x-points-price");
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || rawPrice === null || !/^\d+$/.test(rawPrice)) throw new PointsError("points_confirmation_required", 400);
  if (!(args.action in ACTIONS)) throw new PointsError("forbidden", 403);
  const db = pointsDb();
  const { data, error } = await db.rpc("points_reserve", { p_user: args.userId, p_id: id, p_action: args.action, p_hash: args.inputHash, p_price: Number(rawPrice) });
  if (error) throw new PointsError(({ P0002: "points_running", P0003: "points_price_changed", P0004: "points_insufficient", P0005: "points_result_deleted" } as Record<string,string>)[error.code] ?? "points_unavailable", 409);
  if (data.state === "succeeded") return data.result as T;
  let result: T;
  try { result = await budgetContext.run({userId:args.userId,operationId:id},args.run); }
  catch (failure) {
    await db.rpc("points_finish", { p_user: args.userId, p_id: id, p_claim: data.claim, p_success: false });
    throw failure;
  }
  // Store the usable result and finalize its charge atomically. Never release a
  // reservation after an ambiguous commit response: retry retrieves the result.
  const finished = await db.rpc("points_finish", { p_user: args.userId, p_id: id, p_claim: data.claim, p_success: true, p_result: result });
  if (finished.error) throw new PointsError("points_recovery_pending");
  void notifyLowPointsBalance(args.userId);
  return result;
}
